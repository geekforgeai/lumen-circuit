import {vehicles} from '../src/catalog.ts'

// A small opt-in address book per deployment. Only the caller's bearer
// credential selects their row. An eight-digit driver ID is public and is
// never an authentication factor, including when supplied by a race host.
const activeMs=75_000,inviteMs=30_000
export const keepMs=90*86400_000
const maxPeople=1024,maxFriends=32,maxPending=16,maxBlocked=32
const limits={lookup:30,request:10,invite:12,like:40}
const actions=['sync','lookup','request','accept','reject','remove','block','unblock','invite','dismiss','like']
const key=value=>typeof value==='string'&&/^[0-9a-f]{32}$/.test(value)
const id=value=>typeof value==='string'&&/^[1-9]\d{7}$/.test(value)
const object=value=>value&&typeof value==='object'&&!Array.isArray(value)
const error=code=>({error:code})

// Project the request onto the protocol fields. Never persist a client
// supplied UID, totals, lists, timestamps or nested profile properties.
export function parseSocial(body,courses){
  const {profile:p,action,state,target,room,inviteId}=body
  if(!key(body.key)||!actions.includes(action)||!object(p)||
    !['online','room','racing','offline'].includes(state)||
    typeof p.name!=='string'||p.name.length>128||
    !Number.isInteger(p.avatar)||p.avatar<0||p.avatar>5||!vehicles.some(v=>v.id===p.car))return
  const name=Array.from(p.name.replace(/[\p{Cc}\p{Cf}\p{Cs}<>]/gu,'').trim()).slice(0,8).join('')
  if(!name)return
  const profile={name,avatar:p.avatar,car:p.car}
  if(p.best!==undefined){
    if(!object(p.best)||!courses.includes(p.best.course)||!Number.isFinite(p.best.time)||
      p.best.time<=0||p.best.time>86400)return
    profile.best={course:p.best.course,time:p.best.time}
  }
  const input={owner:body.key,action,state,profile}
  if(action==='dismiss'){
    if(!key(inviteId))return
    input.inviteId=inviteId
  }else if(action!=='sync'){
    if(!id(target))return
    input.target=target
  }
  if(action==='invite'){
    if(state!=='room'||!object(room)||typeof room.code!=='string'||!/^\d{6}$/.test(room.code)||
      !courses.includes(room.course)||![1,2,3].includes(room.laps))return
    input.room={code:room.code,course:room.course,laps:room.laps}
  }
  return input
}

function status(user,now){
  return now-user.at<activeMs?user.state:'offline'
}

function snapshot(users,me,now,found){
  function person(user){
    const visible=user===me||me.friends.includes(user.uid)
    return {...user.profile,uid:user.uid,state:visible?status(user,now):'offline',
      likes:user.likes.length,liked:user.likes.includes(me.uid)}
  }
  const people=ids=>ids.map(uid=>users[uid]).filter(Boolean).map(person)
  const outgoing=Object.keys(users).filter(uid=>users[uid].requests.includes(me.uid))
  const invites=me.invites.filter(r=>r.expires>now&&me.friends.includes(r.sender)&&
    status(users[r.sender],now)==='room').map(({sender,...rest})=>({...rest,from:person(users[sender])}))
  return {serverTime:now,me:person(me),friends:people(me.friends),requests:people(me.requests),outgoing,
    blocked:people(me.blocked),invites,...(found?{found:person(found)}:{})}
}

// A read-only sync can skip the Blob writer lease entirely. Always recheck
// invitation deadlines and presence at read time, even on a quiet directory.
export function readSocial(state,input,now){
  const users=state.users??{}
  const me=Object.values(users).find(u=>u.owner===input.owner)
  if(input.state==='offline'){
    if(!me||now-me.at>=keepMs)return error('missing')
    if(status(me,now)==='offline')return snapshot(users,me,now)
  }
  if(me&&now-me.at<28_000&&me.state===input.state&&
    JSON.stringify(me.profile)===JSON.stringify(input.profile))return snapshot(users,me,now)
}

function expire(users,now){
  const retired=Object.keys(users).filter(uid=>now-users[uid].at>=keepMs)
  for(const uid of retired)delete users[uid]
  for(const user of Object.values(users)){
    user.invites=user.invites.filter(i=>i.expires>now&&users[i.sender])
    if(retired.length)for(const k of ['friends','requests','blocked','likes']){
      user[k]=user[k].filter(uid=>users[uid])
    }
  }
}

function register(state,owner,now){
  if(Object.keys(state.users).length>=maxPeople)return
  if(!state.created||state.created.until<=now)state.created={until:now+60000,count:0}
  if(state.created.count>=64)return
  for(let i=0;i<16;i++){
    const uid=String(10_000_000+crypto.getRandomValues(new Uint32Array(1))[0]%90_000_000)
    if(state.users[uid])continue
    state.created.count++
    // A recycled public ID must never inherit an expired racer's scores.
    return state.users[uid]={owner,uid,born:now,friends:[],requests:[],blocked:[],likes:[],invites:[],rates:{}}
  }
}

function remove(user,field,uid){
  user[field]=user[field].filter(id=>id!==uid)
}

function disconnect(a,b){
  remove(a,'friends',b.uid)
  remove(a,'requests',b.uid)
  a.invites=a.invites.filter(i=>i.sender!==b.uid)
}

function apply(me,other,{action,target,room},now){
  if(!other)return 'missing'
  if(me===other)return 'invalid'
  if(action==='unblock'){
    remove(me,'blocked',target)
    return
  }
  if(other.blocked.includes(me.uid)||me.blocked.includes(target))return 'missing'
  const friends=me.friends.includes(target)
  switch(action){
    case 'request':
      if(friends||other.requests.includes(me.uid))return
      if(me.requests.includes(target))return 'pending'
      if(other.requests.length>=maxPending||me.friends.length>=maxFriends||
        other.friends.length>=maxFriends)return 'full'
      other.requests.push(me.uid)
      return
    case 'accept':
      if(friends)return
      if(!me.requests.includes(target))return 'missing'
      if(me.friends.length>=maxFriends||other.friends.length>=maxFriends)return 'full'
      remove(me,'requests',target)
      me.friends.push(target)
      other.friends.push(me.uid)
      return
    case 'reject':
      remove(me,'requests',target)
      return
    case 'block':
      if(me.blocked.length>=maxBlocked)return 'full'
      me.blocked.push(target)
      // Likes are historical, not a follow relationship. Keep the unique
      // attribution through a block/unblock cycle to prevent double counts.
      disconnect(me,other)
      disconnect(other,me)
      return
    case 'remove':
      disconnect(me,other)
      disconnect(other,me)
      return
    case 'like':
      if(!other.likes.includes(me.uid))other.likes.push(me.uid)
      return
    case 'invite': {
      if(!friends)return 'not_friend'
      if(status(other,now)!=='online')return 'offline'
      const old=other.invites.find(i=>i.sender===me.uid)
      if(old&&old.code===room.code&&old.course===room.course&&old.laps===room.laps)return
      other.invites=other.invites.filter(i=>i.sender!==me.uid)
      other.invites.push({...room,id:crypto.randomUUID().replaceAll('-',''),sender:me.uid,expires:now+inviteMs})
    }
  }
}

export function social(state,input,now,charged=()=>{}){
  const {owner,action,target,inviteId,profile}=input
  const users=state.users??={}
  expire(users,now)
  let me=Object.values(users).find(u=>u.owner===owner)
  if(!me){
    if(action!=='sync'||input.state==='offline')return error('missing')
    me=register(state,owner,now)
    if(!me)return error('busy')
  }
  if(action==='dismiss'){
    me.invites=me.invites.filter(i=>i.id!==inviteId)
  }else if(action!=='sync'){
    if(limits[action]){
      const rate=me.rates[action]
      if(rate?.until>now&&rate.count>=limits[action])return error('rate')
      if(!rate||rate.until<=now)me.rates[action]={count:1,until:now+60000}
      else rate.count++
      // Charge attempts including unknown and blocked IDs. Otherwise a
      // client could enumerate IDs by trying only nonexistent accounts.
      charged()
    }
    if(action==='request'&&!users[target]?.requests.includes(me.uid)&&
      Object.values(users).filter(u=>u.requests.includes(me.uid)).length>=maxPending){
      return error('full')
    }
    const problem=apply(me,users[target],input,now)
    if(problem)return error(problem)
  }
  if(me.state==='room'&&input.state!=='room'){
    for(const uid of me.friends)users[uid].invites=users[uid].invites.filter(i=>i.sender!==me.uid)
  }
  if(input.state!=='online')me.invites=[]
  me.profile=profile
  me.state=input.state
  me.at=now
  return snapshot(users,me,now,action==='lookup'?users[target]:undefined)
}
