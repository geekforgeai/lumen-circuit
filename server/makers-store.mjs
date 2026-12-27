import {dispatch} from './directory.mjs'

// Pages Blob has no conditional writes. Each invocation publishes its own
// lease before inspecting a strongly consistent list. A contender may write
// ONLY if it sees itself as the sole live claimant. Never cache these reads.
const prefix='v6/',claim=prefix+'claim-',snapshot=prefix+'state-'
const strong={consistency:'strong'}
const privateWrite={cacheControl:'private, no-store'}
// A contender may see a clock slightly ahead of an existing holder. Keep
// the old claim visible past its owner's write deadline to absorb skew.
const lease=2400,waitLimit=3600,skew=500
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const busy=()=>({online:0,waiting:0,rooms:[],error:'busy'})
const stamp=n=>String(n).padStart(16,'0')
const expires=key=>Number(key.slice(claim.length,claim.length+16))

// A failed cleanup cannot invalidate an already committed snapshot. Both
// old snapshots and abandoned claims are collected by subsequent writers.
async function remove(store,key){
  try{await store.delete(key)}catch{}
}

async function attempt(store,body,courses,limit){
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
      const result=dispatch(state,body,Date.now(),courses)
      if(result.error)return result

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

export async function exchange(store,body,courses){
  // Invalid input should not consume the free storage operation budget.
  const check=dispatch({},body,Date.now(),courses)
  if(check.error)return check
  const limit=Date.now()+waitLimit
  for(let retry=0;retry<12&&Date.now()<limit;retry++){
    const result=await attempt(store,body,courses,limit)
    if(result)return result
    await pause(40+Math.random()*Math.min(320,60*(retry+1)))
  }
  return busy()
}
