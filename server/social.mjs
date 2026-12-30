import {vehicles} from '../src/catalog.ts'

// A small opt-in address book per deployment. Only the caller's bearer
// credential selects their row. An eight-digit driver ID is public and is
// never an authentication factor, including when supplied by a race host.
const activeMs=75_000,inviteMs=30_000
// One bounded, short-lived journal per directory, never one copy per
// recipient. Read-only polls must enforce the same deadline as writers.
const messageMs=300_000,maxMessages=1024,maxPair=20,maxSnapshot=40
export const keepMs=90*86400_000
const maxPeople=1024,maxFriends=32,maxPending=16,maxBlocked=32
const limits={lookup:30,request:10,invite:12,like:40,message:20,dnd:12}
const direct=['message','askJoin','quick']
const actions=['sync','lookup','request','accept','reject','remove','block','unblock','invite','dismiss','like','dnd',...direct]
const key=value=>typeof value==='string'&&/^[0-9a-f]{32}$/.test(value)
const id=value=>typeof value==='string'&&/^[1-9]\d{7}$/.test(value)
const object=value=>value&&typeof value==='object'&&!Array.isArray(value)
const error=code=>({error:code})

// Project the request onto the protocol fields. Never persist a client
// supplied UID, likes, lists, timestamps or nested profile properties.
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
  // A generic 'room' presence also includes non-joinable screens. An
  // older client can issue an invite but cannot receive a join request.
  const {activity,card}=body
  if(activity!==undefined&&(state!=='room'||!['mahjong','gomoku'].includes(activity)))return
  const joinable=state==='room'&&!activity&&body.joinable===true
  const input={owner:body.key,action,state,profile,joinable}
  if(activity)input.activity=activity
  // Keep self-reported local milestones out of the public ranking profile.
  if(card!==undefined){
    if(!object(card)||typeof card.signature!=='string'||card.signature.length>48||
      /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u.test(card.signature)||Array.from(card.signature).length>24||
      ![card.race,card.gomoku,card.mahjong].every(v=>Number.isInteger(v)&&v>=0&&v<=999999))return
    input.card={signature:card.signature.trim(),race:card.race,gomoku:card.gomoku,mahjong:card.mahjong}
  }
  if(action==='dismiss'||action==='quick'){
    if(!key(inviteId))return
    input.inviteId=inviteId
  }
  if(action==='dnd'){
    if(typeof body.dnd!=='boolean')return
    input.dnd=body.dnd
  }else if(action!=='sync'&&action!=='dismiss'){
    if(!id(target))return
    input.target=target
  }
  if(direct.includes(action)){
    if(state!=='online'&&(action!=='message'||state!=='room'))return
    if(action==='askJoin')input.text='我想加入你的房间'
    else if(action==='quick'){
      if(!['稍等一下','跑完叫我'].includes(body.text))return
      input.text=body.text
    }else{
      if(typeof body.text!=='string'||body.text.length>128)return
      const text=body.text.trim()
      if(!text||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u.test(text)||Array.from(text).length>64)return
      input.text=text
    }
  }
  if(action==='invite'){
    if(state!=='room'||activity||body.joinable===false||!object(room)||typeof room.code!=='string'||!/^\d{6}$/.test(room.code)||
      !courses.includes(room.course)||![1,2,3].includes(room.laps))return
    input.room={code:room.code,course:room.course,laps:room.laps}
  }
  return input
}

function status(user,now){
  return now-user.at<activeMs?user.state:'offline'
}

function snapshot(state,me,now,found){
  const {users}=state
  function person(user){
    const visible=user===me||me.friends.includes(user.uid)&&user.friends.includes(me.uid)&&
      !user.blocked.includes(me.uid)&&!me.blocked.includes(user.uid)
    const presence=visible?status(user,now):'offline'
    return {...user.profile,uid:user.uid,state:presence,
      ...(visible&&user.card?{card:user.card}:{}),
      ...(presence==='room'&&user.activity?{activity:user.activity}:{}),
      ...(user.dnd&&(user===me||presence!=='offline')?{dnd:true}:{}),
      ...(presence==='room'&&user.joinable&&!user.dnd?{joinable:true}:{}),
      likes:user.likes.length,liked:user.likes.includes(me.uid)}
  }
  const people=ids=>ids.map(uid=>users[uid]).filter(Boolean).map(person)
  const outgoing=Object.keys(users).filter(uid=>users[uid].requests.includes(me.uid))
  const invites=me.invites.filter(r=>r.expires>now&&me.friends.includes(r.sender)&&
    status(users[r.sender],now)==='room').map(({sender,...rest})=>({...rest,from:person(users[sender])}))
  const messages=(state.messages??[]).filter(m=>{
    if(m.at<=now-messageMs||m.from!==me.uid&&m.to!==me.uid)return false
    const uid=m.from===me.uid?m.to:m.from
    return me.friends.includes(uid)&&users[uid]?.friends.includes(me.uid)&&
      !me.blocked.includes(uid)&&!users[uid].blocked.includes(me.uid)
  }).slice(-maxSnapshot)
  return {serverTime:now,me:person(me),friends:people(me.friends),requests:people(me.requests),outgoing,messages,
    blocked:people(me.blocked),invites,...(found?{found:person(found)}:{})}
}

// A read-only sync can skip the Blob writer lease entirely. Always recheck
// invitation deadlines and presence at read time, even on a quiet directory.
export function readSocial(state,input,now){
  const users=state.users??{}
  const me=Object.values(users).find(u=>u.owner===input.owner)
  if(input.state==='offline'){
    if(!me||now-me.at>=keepMs)return error('missing')
    if(status(me,now)==='offline')return snapshot(state,me,now)
  }
  if(me&&now-me.at<28_000&&me.state===input.state&&!!me.joinable===input.joinable&&
    me.activity===input.activity&&(!input.card||JSON.stringify(me.card)===JSON.stringify(input.card))&&
    JSON.stringify(me.profile)===JSON.stringify(input.profile))return snapshot(state,me,now)
}

function expire(state,now){
  const {users}=state
  const retired=Object.keys(users).filter(uid=>now-users[uid].at>=keepMs)
  for(const uid of retired)delete users[uid]
  if(state.messages)state.messages=state.messages.filter(m=>m.at>now-messageMs&&users[m.from]&&users[m.to])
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

function privateMessage(state,me,other,{action,text,inviteId},now){
  if(!me.friends.includes(other.uid)||!other.friends.includes(me.uid))return 'not_friend'
  if(other.dnd)return 'quiet'
  const presence=status(other,now)
  if(action==='quick'){
    const offer=me.invites.find(i=>i.id===inviteId&&i.sender===other.uid&&i.expires>now)
    if(!offer||presence!=='room')return 'expired'
    // Consuming a specific invitation and replying are one operation.
    me.invites=me.invites.filter(i=>i!==offer)
  }else if(action==='askJoin'){
    if(presence!=='room'||!other.joinable)return 'closed'
  }else if(presence!=='online'&&presence!=='room')return 'away'
  const messages=state.messages??=[]
  const from=me.uid,to=other.uid
  const pair=m=>m.from===from&&m.to===to||m.from===to&&m.to===from
  if(messages.filter(pair).length>=maxPair)messages.splice(messages.findIndex(pair),1)
  messages.push({id:crypto.randomUUID().replaceAll('-',''),from,to,text,at:now})
  if(messages.length>maxMessages)messages.shift()
}

function apply(state,me,other,input,now){
  const {action,target,room}=input
  if(!other)return 'missing'
  if(me===other)return 'invalid'
  if(action==='unblock'){
    remove(me,'blocked',target)
    return
  }
  if(other.blocked.includes(me.uid)||me.blocked.includes(target))return 'missing'
  const friends=me.friends.includes(target)
  if(direct.includes(action))return privateMessage(state,me,other,input,now)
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
    case 'remove':
      if(action==='block'){
        if(me.blocked.length>=maxBlocked)return 'full'
        me.blocked.push(target)
      }
      // Likes are historical. Direct messages are not restored on re-add.
      disconnect(me,other)
      disconnect(other,me)
      if(state.messages)state.messages=state.messages.filter(m=>
        !(m.from===me.uid&&m.to===target||m.from===target&&m.to===me.uid))
      return
    case 'like':
      if(!other.likes.includes(me.uid))other.likes.push(me.uid)
      return
    case 'invite': {
      if(!friends)return 'not_friend'
      if(other.dnd)return 'quiet'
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
  expire(state,now)
  let me=Object.values(users).find(u=>u.owner===owner)
  if(!me){
    if(action!=='sync'||input.state==='offline')return error('missing')
    me=register(state,owner,now)
    if(!me)return error('busy')
  }
  // A join request requires an invitation in return. Check the stored
  // preference even if another tab has not yet seen the change.
  if(action==='askJoin'&&me.dnd)return error('own_quiet')
  const bucket=direct.includes(action)?'message':action
  if(limits[bucket]){
    const rate=me.rates[bucket]
    if(rate?.until>now&&rate.count>=limits[bucket])return error('rate')
    if(!rate||rate.until<=now)me.rates[bucket]={count:1,until:now+60000}
    else rate.count++
    // Charge attempts including unknown and blocked IDs. Otherwise a
    // client could enumerate IDs by trying only nonexistent accounts.
    charged()
  }
  if(action==='dismiss'){
    me.invites=me.invites.filter(i=>i.id!==inviteId)
  }else if(action==='dnd'){
    me.dnd=input.dnd
  }else if(action!=='sync'){
    if(action==='request'&&!users[target]?.requests.includes(me.uid)&&
      Object.values(users).filter(u=>u.requests.includes(me.uid)).length>=maxPending){
      return error('full')
    }
    const problem=apply(state,me,users[target],input,now)
    if(problem)return error(problem)
  }
  if(me.state==='room'&&(input.state!=='room'||me.joinable&&!input.joinable)){
    for(const uid of me.friends)users[uid].invites=users[uid].invites.filter(i=>i.sender!==me.uid)
  }
  if(input.state!=='online'||me.dnd)me.invites=[]
  if(input.card)me.card=input.card
  me.activity=input.activity
  me.profile=profile
  me.state=input.state
  me.joinable=input.joinable
  me.at=now
  return snapshot(state,me,now,action==='lookup'?users[target]:undefined)
}
