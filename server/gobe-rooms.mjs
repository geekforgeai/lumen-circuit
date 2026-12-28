// GOBE needs a room ID and owner ID. Keep only short leases in a fixed
// number of buckets so unrelated rooms can update independently, and even
// a long stream of different six-digit codes leaves bounded idle storage.
const buckets=32,capacity=64,ttl=90000
const strong={consistency:'strong'},privateWrite={cacheControl:'private, no-store'}
const stamp=n=>String(n).padStart(16,'0')
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const busy=()=>({error:'busy'})
const validId=s=>typeof s==='string'&&/^[a-zA-Z0-9_.:-]{1,128}$/.test(s)
const isDigest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)

function validProof(op,proof){
  if(proof===undefined)return true // private room or a manually entered code
  if(!proof||!['public','quick'].includes(proof.kind))return false
  if(op==='claim')return isDigest(proof.owner)&&proof.match===undefined
  return op==='lookup'&&proof.owner===undefined&&
    (proof.kind==='quick'?isDigest(proof.match):proof.match===undefined)
}

function valid(data){
  if(!data||typeof data!=='object'||Array.isArray(data)||
    typeof data.code!=='string'||!/^\d{6}$/.test(data.code)||!validProof(data.op,data.proof))return false
  if(data.op==='lookup')return true
  if(typeof data.key!=='string'||!/^[a-f0-9]{32}$/.test(data.key))return false
  return data.op==='release'||data.op==='claim'&&validId(data.roomId)&&validId(data.ownerId)
}

async function fingerprint(key){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}

// The GOBE registration may precede the first publication or quick ready
// heartbeat. Bind at lookup, before the guest can send any join credentials.
// This is the same immutable snapshot order as server/makers-store.mjs.
async function lookup(store,{code,proof},row,now){
  const ids={roomId:row.roomId,ownerId:row.ownerId}
  const mismatch={error:'mismatch'}
  if(!row.proof)return proof?mismatch:ids
  const {kind,owner}=row.proof
  // An invitation can target a public room, but never a quick assignment.
  if(kind!==(proof?.kind??'public'))return mismatch
  const prefix='v6/state-'
  const {blobs,cursor}=await store.list({...strong,prefix,paginate:true})
  if(cursor)return busy()
  const head=blobs.map(b=>b.key).filter(k=>k.startsWith(prefix)).sort().pop()
  if(!head)return mismatch
  const snapshot=await store.get(head,{...strong,type:'json'})
  if(!snapshot)return // A concurrent lobby update retired this head. Retry.
  const players=snapshot.players??{}
  let token,match=''
  if(kind==='quick'){
    const group=snapshot.groups?.[code]
    token=group?.host
    if(group?.readyAt===undefined||!group.key||players[token]?.quick?.code!==code||
      !(players[token].until>now))return mismatch
    match=group.key
    if(proof.match!==await fingerprint(`gobe-guest-v1:${code}:${match}`))return mismatch
  }else{
    token=Object.keys(players).find(id=>players[id].room?.code===code&&players[id].until>now)
    if(!token)return mismatch
  }
  return owner===await fingerprint(`gobe-host-v1:${kind}:${code}:${match}:${token}`)?ids:mismatch
}

async function remove(store,key){
  try{await store.delete(key)}catch{} // A later write collects abandoned versions.
}

// Pages Blob does not enforce onlyIfNew. As in makers-store, writers need
// an uncontested lease and an immutable revision to fence delayed PUTs.
// Lookups take no lock and perform no writes, including on expired codes.
async function attempt(store,data,now,owner,limit){
  const {op,code,roomId,ownerId,proof}=data
  const prefix='gobe-v1/'+Number(code)%buckets+'/',lock=prefix+'claim-',state=prefix+'state-'
  const end=Math.min(Date.now()+2200,limit)
  const ticket=owner?stamp(end)+'-'+crypto.randomUUID():''
  const mine=owner?lock+ticket:undefined
  let garbage=[],waits=0
  try{
    if(mine)await store.set(mine,'1',privateWrite)
    while(Date.now()<end){
      const {blobs,cursor}=await store.list({...strong,prefix,paginate:true})
      const time=Date.now()
      if(cursor||time>=end)return busy()
      const keys=blobs.map(b=>b.key)
      const versions=keys.filter(k=>k.startsWith(state)).sort()
      const head=versions.pop()
      if(mine){
        const locks=keys.filter(k=>k.startsWith(lock))
        const expired=k=>Number(k.slice(lock.length,lock.length+16))+500<=time
        const live=locks.filter(k=>!expired(k)).sort()
        if(live[0]!==mine)return
        if(live.length>1){
          if(++waits>4)return busy()
          await pause(25)
          continue
        }
        garbage=locks.filter(expired).concat(versions)
      }
      const rooms=head?await store.get(head,{...strong,type:'json'}):{}
      // A concurrent writer may have retired this version between list and get.
      if(!rooms)return
      if(typeof rooms!=='object'||Array.isArray(rooms))return busy()
      const old=rooms[code]
      if(op==='lookup'){
        if(!old||old.until<=now)return {error:'missing'}
        return lookup(store,data,old,now)
      }
      for(const id in rooms)if(rooms[id].until<=now)delete rooms[id]
      if(rooms[code]&&rooms[code].owner!==owner)return {error:'taken'}
      if(op==='release'){
        if(!rooms[code])return {error:'missing'}
        delete rooms[code]
      }else{
        if(!rooms[code]&&Object.keys(rooms).length>=capacity)return busy()
        if(rooms[code]&&(old.roomId!==roomId||old.ownerId!==ownerId||
          old.proof?.kind!==proof?.kind||old.proof?.owner!==proof?.owner))return {error:'taken'}
        rooms[code]={roomId,ownerId,owner,until:Math.max(now+ttl,rooms[code]?.until??0)}
        if(proof)rooms[code].proof={kind:proof.kind,owner:proof.owner}
      }
      const rev=head?Number(head.slice(state.length,state.length+16))+1:1
      if(!Number.isSafeInteger(rev)||Date.now()+120>=end)return busy()
      // Publish even an empty snapshot. Removing the last revision would
      // allow an old in-flight claim to reappear after an explicit release.
      await store.setJSON(state+stamp(rev)+'-'+ticket,rooms,privateWrite)
      if(Date.now()>=end)return busy()
      if(head)garbage.unshift(head)
      return {ok:true}
    }
    return busy()
  }finally{
    if(mine)await Promise.all([mine,...garbage.slice(0,4)].map(k=>remove(store,k)))
  }
}

export async function mapRoom(store,data,now=Date.now()){
  if(!valid(data))return {error:'invalid'}
  const owner=data.op==='lookup'?undefined:await fingerprint(data.key)
  const limit=Date.now()+3000
  for(let i=0;i<6&&Date.now()<limit;i++){
    const result=await attempt(store,data,now,owner,limit)
    if(result)return result
    await pause(30+Math.random()*60)
  }
  return busy()
}
