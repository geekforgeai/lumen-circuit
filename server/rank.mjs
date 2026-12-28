import {vehicles} from '../src/catalog.ts'
import {weeklyChallenge} from '../src/rank.ts'
import {isRankTape,verifyLap} from '../src/rank-replay.ts'
import {keepMs} from './social.mjs'

// Only a replay upload can exceed the original directory request budget.
export const maxBody=12800
export const tooLarge=(size,body)=>size>2048&&!(body?.op==='rank'&&body.action==='submit'&&size<=maxBody)
const ghostCount=10
const invalid={error:'invalid'}
const missing={error:'missing'}

export function parseRank(body,courses){
  const {key,action,course,kind,week,target,profile,car,tape}=body
  if(typeof key!=='string'||!/^[0-9a-f]{32}$/.test(key)||!courses.includes(course)||
    !['manual','assist','weekly'].includes(kind)||!['list','submit','remove','ghost'].includes(action))return
  const input={owner:key,action,course,kind}
  if(kind==='weekly'){
    if(!Number.isSafeInteger(week))return
    input.week=week
  }
  if(action==='ghost'){
    if(typeof target!=='string'||!/^[1-9]\d{7}$/.test(target))return
    input.target=target
  }
  if(action==='submit'){
    if(!vehicles.some(v=>v.id===car)||!isRankTape(tape))return
    if(kind==='assist'?profile!=='assist':kind==='weekly'?profile!=='deep':!['deep','sport'].includes(profile))return
    Object.assign(input,{car,profile,tape})
  }
  return input
}

// One rotating weekly snapshot, and separate all-time boards per track.
export const boardKey=({kind,course})=>kind==='weekly'?kind:kind+'/'+course
export function checkWeek(input,now){
  if(input.kind!=='weekly')return
  const {week,course,car}=weeklyChallenge(now)
  if(input.week!==week)return {error:'expired',serverTime:now}
  if(input.course!==course||(input.action==='submit'&&input.car!==car))return invalid
}

// Limit CPU spent on replaying untrusted input. This is per warm process,
// so invalid attempts never create persistent rate records or Blob writes.
const attempts=new Map()
function allowReplay(uid,now){
  let rate=attempts.get(uid)
  if(!rate||rate.until<=now){
    if(attempts.size>=2048)attempts.delete(attempts.keys().next().value)
    attempts.set(uid,rate={until:now+60000,count:0})
  }
  return ++rate.count<=8
}

// Only a registered social device can post. Ignore client times, UID,
// nickname, avatar and claimed rank. Verify once, outside any Blob lease.
export function authorizeRank(users,input,now){
  const denied=checkWeek(input,now)
  if(denied)return denied
  const me=Object.values(users).find(u=>u.owner===input.owner)
  if(!me||now-me.at>=keepMs)return missing
  input.uid=me.uid
  if(input.action==='submit'){
    if(!allowReplay(me.uid,now))return {error:'rate'}
    input.time=verifyLap(input.course,input.car,input.profile,input.tape)
    if(!Number.isFinite(input.time)||input.time<=0)return invalid
  }
  return input
}

// Re-evaluate against the winning snapshot after a concurrent submission.
// Only the private rank state stores inputs, and only for the first ten.
export function rankBoard(state,users,input,now){
  const denied=checkWeek(input,now)
  if(denied)return denied
  const {uid,action,course,kind,week,car,profile,time,tape,target}=input
  const me=users[uid]
  if(!me||me.owner!==input.owner||now-me.at>=keepMs)return missing
  const scores=state.week===week?state.scores??{}:{}
  for(const id of Object.keys(scores)){
    const u=users[id]
    if(!u||now-u.at>=keepMs||(u.born??0)!==scores[id].born)delete scores[id]
  }
  const ordered=()=>Object.keys(scores).sort((a,b)=>
    scores[a].time-scores[b].time||scores[a].at-scores[b].at||Number(a)-Number(b))
  function entry(id,index){
    const {name,avatar}=users[id].profile
    const {car,profile,time,tape}=scores[id]
    return {uid:id,name,avatar,car,profile,time,rank:index+1,ghost:!!tape}
  }
  const board={course,kind,serverTime:now,rows:[],friends:[]}
  if(kind==='weekly')board.week=week
  const prior=scores[uid]
  let changed=false
  if(action==='submit'){
    const before=prior&&ordered().indexOf(uid)
    if(prior)board.previous=entry(uid,before)
    board.improved=!prior||time<prior.time
    // An old eleventh place can return to the top ten after a withdrawal.
    // An identical lap can restore its ghost without resetting tie order.
    if(board.improved){
      scores[uid]={born:me.born??0,at:now,time,car,profile,tape}
      changed=true
    }else if(!prior.tape&&before<ghostCount&&prior.time===time&&prior.car===car&&prior.profile===profile){
      prior.tape=tape
      changed=true
    }
  }else if(action==='remove'&&prior){
    delete scores[uid]
    changed=true
  }
  if(changed){
    state.scores=scores
    if(kind==='weekly')state.week=week
  }
  let above
  for(const [index,id] of ordered().entries()){
    if(index>=ghostCount)delete scores[id].tape
    // Blocking hides both identities and replays in both directions.
    // Rank numbers still reflect the complete field.
    if(me.blocked.includes(id)||users[id].blocked.includes(uid))continue
    const row=entry(id,index)
    if(action==='ghost'&&id===target&&row.ghost)return {reply:{entry:row,tape:scores[id].tape}}
    if(index<50)board.rows.push(row)
    if(id===uid||me.friends.includes(id))board.friends.push(row)
    if(id===uid){
      board.me=row
      if(above)board.above=above
    }
    above=row
  }
  return action==='ghost'?missing:{reply:board,changed}
}

export function localRank(state,body,now,courses){
  const parsed=parseRank(body,courses)
  if(!parsed)return invalid
  const users=state.social?.users??{}
  const input=authorizeRank(users,parsed,now)
  if(input.error)return input
  const key=boardKey(input)
  const board=state.ranks?.[key]??{}
  const result=rankBoard(board,users,input,now)
  if(result.changed)(state.ranks??={})[key]=board
  return result.reply??result
}
