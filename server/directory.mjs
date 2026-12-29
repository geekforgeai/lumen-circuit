import {parseSocial,social} from './social.mjs'
import {localRank} from './rank.mjs'

// One serializable directory per network and protocol version. The caller
// supplies server time and commits each dispatch atomically. No connection
// objects, timers or client clocks belong in this state.
const VERSION=6, SEATS=6, MAX_PLAYERS=256
const LEASE=25000, QUICK_LEASE=9000, HISTORY=30000
const OPEN_TIMEOUT=15000, JOIN_WINDOW=5000
const isCode=s=>typeof s==='string' && /^\d{6}$/.test(s)
const random=n=>crypto.getRandomValues(new Uint32Array(1))[0]%n
const secret=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),
  n=>n.toString(16).padStart(2,'0')).join('')

function listing(body,courses){
  const {name,code,course,laps,count}=body
  if(!isCode(code)||!courses.includes(course)||![1,2,3].includes(laps)||
    !Number.isInteger(count)||count<1||count>SEATS||typeof name!=='string'||name.length>128)return
  const display=Array.from(name.replace(/[\p{Cc}\p{Cf}\p{Cs}<>]/gu,'').trim()).slice(0,8).join('')
  if(!display)return
  const room={code,name:display,course,laps,count}
  if(['direct+relay','domestic+relay','relay'].includes(body.routes))room.routes=body.routes
  return room
}

// Keep the highest sequence after cancellation or expiry. A delayed publish
// or queue heartbeat must not resurrect a player after leaving the lobby.
function expire(state,now){
  const {players,history}=state
  for(const token in history)if(history[token].until<=now)delete history[token]
  for(const token in players){
    const {until,seq}=players[token]
    if(until>now)continue
    delete players[token]
    if(until+HISTORY>now)history[token]={until:until+HISTORY,seq}
  }
}

function regroup(state,now,courses){
  const {players,groups}=state
  const used=new Set(),seats=new Map()
  for(const token in players){
    const {room,quick}=players[token]
    if(room)used.add(room.code)
    if(!quick)continue
    if(quick.avoid)used.add(quick.avoid)
    if(quick.code)seats.set(quick.code,(seats.get(quick.code)??0)+1)
  }

  // Never keep a group without a host, or wait indefinitely for a host that
  // still polls but cannot open its game connection. Rotate that host last.
  const open=[]
  for(const code in groups){
    const g=groups[code],owner=players[g.host]?.quick
    const stalled=g.readyAt===undefined && now-g.created>=OPEN_TIMEOUT
    used.add(code)
    if(owner?.code!==code || (seats.get(code)??0)<2 || stalled){
      if(stalled && owner?.code===code)owner.order=++state.order
      delete groups[code]
    }else if(g.readyAt===undefined || now-g.readyAt<JOIN_WINDOW)open.push(code)
  }
  open.sort((a,b)=>groups[a].created-groups[b].created)

  const queue=[]
  for(const token in players){
    const q=players[token].quick
    if(!q||groups[q.code])continue
    delete q.code
    queue.push(token)
  }
  const pick=token=>players[token].quick
  queue.sort((a,b)=>pick(a).order-pick(b).order)
  const waiting=[]
  for(const token of queue){
    const q=pick(token)
    const code=open.find(c=>seats.get(c)<SEATS && c!==q.avoid &&
      (q.course==='any'||q.course===groups[c].course))
    if(code){
      q.code=code
      seats.set(code,seats.get(code)+1)
      continue
    }
    const index=waiting.findIndex(other=>{
      const course=pick(other).course
      return course==='any'||q.course==='any'||course===q.course
    })
    if(index<0){waiting.push(token);continue}
    const [host]=waiting.splice(index,1),first=pick(host)
    const selected=first.course==='any'?q.course:first.course
    const course=selected==='any'?courses[random(courses.length)]:selected
    let n=random(900000)
    while(used.has(String(100000+n)))n=(n+1)%900000
    const next=String(100000+n)
    used.add(next)
    groups[next]={host,course,key:secret(),created:now}
    first.code=q.code=next
    seats.set(next,2)
    open.push(next)
  }
}

function summary(state,token,error){
  const rooms=[]
  const code=state.players[token]?.quick?.code
  let waiting=0,online=0,size=0
  for(const p of Object.values(state.players)){
    online++
    if(p.quick)waiting++
    if(code && p.quick?.code===code)size++
    if(p.room && p.room.count<SEATS)rooms.push({...p.room})
  }
  const response={online,waiting,rooms}
  if(error)return {...response,error}
  const g=state.groups[code]
  // The group key never appears in a listing, nor is it released to a
  // guest until the selected host confirms ownership of this room number.
  if(g && (g.host===token || g.readyAt!==undefined)){
    response.match={host:g.host===token,code,course:g.course,key:g.key,size}
  }
  return response
}

export function dispatch(state,body,now,courses){
  const invalid={online:0,waiting:0,rooms:[],error:'invalid'}
  if(!body||typeof body!=='object'||Array.isArray(body)||!Array.isArray(courses)||!courses.length)return invalid
  // Node and LAN hosts keep a separate, process-local address book. Normal
  // matchmaking never publishes these names, IDs, leases or private rooms.
  if(body.op==='social'){
    const input=parseSocial(body,courses)
    return input?social(state.social??={},input,now):{error:'invalid'}
  }
  if(body.op==='rank')return localRank(state,body,now,courses)
  if(body.v!==VERSION)return {...invalid,error:'version'}
  const {token,seq,op,ready,code,avoid}=body
  if(typeof token!=='string'||!/^[0-9a-f]{32}$/.test(token)||
    !Number.isSafeInteger(seq)||seq<0||!['watch','publish','quick','live','leave'].includes(op))return invalid
  const room=op==='publish'?listing(body,courses):undefined
  if(op==='publish'&&!room)return invalid
  const course=body.course===undefined?'any':body.course
  if(op==='quick' && (
    (course!=='any'&&!courses.includes(course))||
    (ready!==undefined && typeof ready!=='boolean')||
    (ready&&!isCode(code)) || (avoid!==undefined && !isCode(avoid))
  ))return invalid

  state.players??={}
  state.history??={}
  state.groups??={}
  state.order??=0
  expire(state,now)
  const {players,groups,history}=state,old=players[token]
  if(seq<=(old?.seq??history[token]?.seq??-1))return summary(state,token,'stale')
  if(op==='leave'){
    delete players[token]
    history[token]={seq,until:now+HISTORY}
  }else{
    if(!old && Object.keys(players).length>=MAX_PLAYERS)return summary(state,token,'busy')
    const next={seq,until:now+(op==='quick'?QUICK_LEASE:LEASE)}
    if(room){
      // A publisher may be the first request after the quick group expired.
      // Reclaim its number even if nobody else is polling the directory.
      if(groups[code])regroup(state,now,courses)
      if(groups[code] || Object.keys(players).some(id=>id!==token&&players[id].room?.code===code)){
        return summary(state,token,'taken')
      }
      next.room=room
    }else if(op==='quick'){
      const previous=old?.quick
      const changed=previous && previous.course!==course &&
        course!=='any' && course!==groups[previous.code]?.course
      if(!previous||changed||previous.code && previous.code===avoid){
        next.quick={course,order:++state.order}
        if(avoid)next.quick.avoid=avoid
        // On a two-person connection failure, try the reverse direction.
        // In a larger group let unaffected drivers continue their race.
        if(avoid&&previous?.code===avoid&&groups[avoid]?.readyAt!==undefined){
          const host=groups[avoid].host
          const owner=players[host]?.quick
          if(host!==token&&owner?.code===avoid&&
            Object.values(players).filter(p=>p.quick?.code===avoid).length===2)owner.order=++state.order
        }
      }else{
        next.quick=previous
        previous.course=course
        const group=groups[previous.code]
        if(ready && code===previous.code && group?.host===token)group.readyAt??=now
      }
    }
    players[token]=next
    delete history[token]
  }
  // Bound even a burst of one-off, out-of-order leave requests.
  const retired=Object.keys(history)
  for(let i=0;i<retired.length-2*MAX_PLAYERS;i++)delete history[retired[i]]
  regroup(state,now,courses)
  return summary(state,token)
}
