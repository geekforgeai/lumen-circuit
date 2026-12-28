import {dispatch} from './directory.mjs'
import {parseSocial,readSocial,social} from './social.mjs'
import {parseRank,boardKey,checkWeek,authorizeRank,rankBoard} from './rank.mjs'

// Pages Blob has no conditional writes. Each invocation publishes its own
// lease before inspecting a strongly consistent list. A contender may write
// ONLY if it sees itself as the sole live claimant. Never cache these reads.
const lobbyPrefix='v6/',socialPrefix='social-v1/'
const strong={consistency:'strong'}
const privateWrite={cacheControl:'private, no-store'}
// A contender may see a clock slightly ahead of an existing holder. Keep
// the old claim visible past its owner's write deadline to absorb skew.
const lease=2400,waitLimit=3600,skew=500
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const busy=()=>({online:0,waiting:0,rooms:[],error:'busy'})
const stamp=n=>String(n).padStart(16,'0')

// A failed cleanup cannot invalidate an already committed snapshot. Both
// old snapshots and abandoned claims are collected by subsequent writers.
async function remove(store,key){
  try{await store.delete(key)}catch{}
}

async function attempt(store,prefix,run,limit){
  const claim=prefix+'claim-',snapshot=prefix+'state-'
  const expires=key=>Number(key.slice(claim.length,claim.length+16))
  const end=Math.min(Date.now()+lease,limit)
  const ticket=stamp(end)+'-'+crypto.randomUUID()
  const mine=claim+ticket
  await store.set(mine,'1',privateWrite)
  let garbage=[]
  try{
    while(Date.now()<end){
      const {blobs,cursor}=await store.list({...strong,prefix,paginate:true})
      const now=Date.now()
      // A truncated listing is not proof of ownership.
      if(cursor||now>=end)return busy()
      const keys=blobs.map(b=>b.key)
      const active=keys.filter(k=>k.startsWith(claim)&&expires(k)+skew>now).sort()
      if(active[0]!==mine)return
      if(active.length>1){
        // Let only the oldest contender keep waiting. Later contenders
        // withdraw and retry with jitter, even when they arrived together.
        await pause(15+Math.random()*20)
        continue
      }
      const versions=keys.filter(k=>k.startsWith(snapshot)).sort()
      const head=versions.pop()
      garbage=keys.filter(k=>k.startsWith(claim)&&expires(k)+skew<=now).concat(versions)
      const state=head?await store.get(head,{...strong,type:'json'}):{}
      if(!state||Date.now()>=end)return busy()
      const result=await run(state,Date.now(),head)
      if(result.error||result.changed===false)return result

      // Fence delayed PUTs with an immutable, ordered key. Two processes
      // reading the same head after a stall produce the same revision, but
      // the later lease sorts last. A stale writer never replaces that key.
      const revision=head?Number(head.slice(snapshot.length,snapshot.length+16))+1:1
      if(!Number.isSafeInteger(revision)||Date.now()+120>=end)return busy()
      await store.setJSON(snapshot+stamp(revision)+'-'+ticket,state,privateWrite)
      if(Date.now()>=end)return busy()
      if(head)garbage.unshift(head)
      return result
    }
    return busy()
  }finally{
    await Promise.all([mine,...garbage.slice(0,4)].map(key=>remove(store,key)))
  }
}

async function commit(store,prefix,run){
  const limit=Date.now()+waitLimit
  for(let retry=0;retry<12&&Date.now()<limit;retry++){
    const result=await attempt(store,prefix,run,limit)
    if(result)return result
    await pause(40+Math.random()*Math.min(320,60*(retry+1)))
  }
  return busy()
}

async function fingerprint(input){
  // Persist a one-way fingerprint, never the device's bearer credential.
  const bytes=new TextEncoder().encode('lumen-social-v1:'+input.owner)
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  input.owner=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}

async function latest(store,folder){
  const prefix=folder+'state-'
  const {blobs,cursor}=await store.list({...strong,prefix,paginate:true})
  if(cursor)return
  const head=blobs.map(b=>b.key).filter(k=>k.startsWith(prefix)).sort().pop()
  const state=head?await store.get(head,{...strong,type:'json'}):{}
  return {head,state}
}

async function exchangeSocial(store,input){
  await fingerprint(input)
  if(input.action==='sync'){
    // Checking for new invitations usually needs only two reads. When a
    // writer retires this head between list/get, re-read under the lease.
    const current=await latest(store,socialPrefix)
    if(!current)return {error:'busy'}
    const {state}=current
    const result=state&&readSocial(state,input,Date.now())
    if(result)return result
  }
  const result=await commit(store,socialPrefix,(state,now)=>{
    let charged=false
    const reply=social(state,input,now,()=>{charged=true})
    // A failed ID search spends rate budget, while an unknown credential,
    // a throttled client or an invalid operation cannot force a blind write.
    return reply.error&&!charged?reply:{reply}
  })
  return result.error?{error:result.error}:result.reply
}

async function readRankState(store,prefix){
  const snapshot=await latest(store,prefix)
  // Another invocation can retire the chosen head between list and get.
  if(snapshot&&!snapshot.state)return latest(store,prefix)
  return snapshot
}

async function exchangeRank(store,input){
  const denied=checkWeek(input,Date.now())
  if(denied)return denied
  await fingerprint(input)
  const prefix='rank-v1/'+boardKey(input)+'/'
  // Read the address book after the board. A new registrant's first lap
  // must not be pruned just because a writer saw an older address book.
  const board=await readRankState(store,prefix)
  if(!board?.state)return {error:'busy'}
  const social=await readRankState(store,socialPrefix)
  if(!social?.state)return {error:'busy'}
  const users=social.state.users??{}
  const verified=authorizeRank(users,input,Date.now())
  if(verified.error)return verified
  const preview=rankBoard(board.state,users,verified,Date.now())
  // No write, not even a lease, for viewing, ghosts or a slower lap.
  if(!preview.changed)return preview.reply??preview
  const result=await commit(store,prefix,async(state,now,head)=>{
    if(head===board.head)return rankBoard(state,users,verified,now)
    const fresh=await readRankState(store,socialPrefix)
    if(!fresh?.state)return {error:'busy'}
    return rankBoard(state,fresh.state.users??{},verified,Date.now())
  })
  return result.reply??result
}

export async function exchange(store,body,courses){
  // Invalid input should not consume the free storage operation budget.
  if(body?.op==='rank'){
    const input=parseRank(body,courses)
    return input?exchangeRank(store,input):{error:'invalid'}
  }
  if(body?.op==='social'){
    const input=parseSocial(body,courses)
    return input?exchangeSocial(store,input):{error:'invalid'}
  }
  const check=dispatch({},body,Date.now(),courses)
  if(check.error)return check
  return commit(store,lobbyPrefix,(state,now)=>dispatch(state,body,now,courses))
}
