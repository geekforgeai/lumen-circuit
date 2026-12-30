import {tracks,vehicles,type CourseId} from './catalog'
import {directoryHost} from './endpoint'
import {networkMode} from './link'
import {cleanName,object,randomKey,validRace} from './net-protocol'
import type {NetStanding} from './net-race'
import {avatar,portrait} from './social-art'

type Activity='mahjong'|'gomoku'
type Presence='online'|'room'|'racing'|'offline'|Activity
type Card={signature:string,race:number,gomoku:number,mahjong:number}
type Playmate={uid?:string,name:string,avatar?:number,car?:number}
type Screen='garage'|'lobby'|'room'|'racing'|'results'|'other'
type Best={course:CourseId,time:number}
type RaceRoom={code:string,course:CourseId,laps:number}
export type Person={uid:string,name:string,avatar:number,car:number,best?:Best,card?:Card,state:Presence,dnd?:boolean,joinable?:boolean,likes:number,liked:boolean}
export type Invitation=RaceRoom & {id:string,from:Person,expires:number}
export type Direct={id:string,from:string,to:string,at:number,text:string}
type State={me:Person,friends:Person[],requests:Person[],outgoing:string[],blocked:Person[],invites:Invitation[],
  messages:Direct[],recent:Person[],liked:string[],found?:Person,error:string,busy:boolean,available:boolean,screen:Screen}
type BasicAction='sync'|'lookup'|'request'|'accept'|'reject'|'remove'|'block'|'unblock'|'invite'|'like'
type Action=BasicAction|'dismiss'|'message'|'quick'|'askJoin'|'dnd'
type Details={room?:RaceRoom,inviteId?:string,text?:string,dnd?:boolean}
type Bridge={host:()=>Promise<RaceRoom|undefined>,join:(code:string)=>boolean}
const mode=networkMode()
const base=mode==='online'?directoryHost():location.origin
// A social key must never be sent to a third-party directory, a peer or an
// invite URL. The LAN, LAN RTC and mainland directories are separate worlds.
const available=!!base&&base===location.origin&&/^https?:$/.test(location.protocol)
const endpoint=base+'/lumen/directory'+(mode==='rtc'?'?rtc=1':'')
const storage='lumen.social.v1.'+mode
function read(key:string){
  try{return localStorage.getItem(key)||''}catch{return ''}
}
function save(key:string,value:string){
  try{localStorage.setItem(key,value)}catch{/* An ephemeral session still plays. */}
}
function restore(){
  try{return JSON.parse(read(storage))||{}}catch{return {}}
}
const saved=restore()
const validId=(x:unknown):x is string=>typeof x==='string'&&/^[1-9]\d{7}$/.test(x)
const face=(x:unknown)=>typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<6?x:0
function best(x:unknown):Best|undefined{
  if(object(x)&&typeof x.time==='number'&&x.time>0&&x.time<=86400&&tracks.some(t=>t.id===x.course))
    return {course:x.course as CourseId,time:x.time}
}
const validSignature=(v:unknown):v is string=>typeof v==='string'&&v.length<=48&&
  !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u.test(v)&&Array.from(v).length<=24
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=999999
function card(v:unknown):Card|undefined{
  if(object(v)&&validSignature(v.signature)&&count(v.race)&&count(v.gomoku)&&count(v.mahjong))
    return {signature:v.signature.trim(),race:v.race,gomoku:v.gomoku,mahjong:v.mahjong}
}
function person(v:unknown):Person|undefined{
  if(!object(v)||!validId(v.uid)||!cleanName(v.name)||!vehicles.some(c=>c.id===v.car))return
  return {uid:v.uid,name:cleanName(v.name),car:Number(v.car),avatar:face(v.avatar),best:best(v.best),card:card(v.card),
    state:v.state==='room'&&(v.activity==='mahjong'||v.activity==='gomoku')?v.activity:
      v.state==='online'||v.state==='room'||v.state==='racing'?v.state:'offline',
    dnd:v.dnd===true,joinable:v.state==='room'&&!v.activity&&v.joinable===true&&v.dnd!==true,
    likes:typeof v.likes==='number'&&Number.isSafeInteger(v.likes)&&v.likes>=0?v.likes:0,liked:v.liked===true}
}
const people=(a:unknown):Person[]=>Array.isArray(a)?a.slice(0,32).map(person).filter((p):p is Person=>!!p):[]
// Never cache a friend's signature, activity or milestones in recent players.
function publicContact({uid,name,avatar,car,likes,liked,best}:Person):Person{
  return {uid,name,avatar,car,likes,liked,best,state:'offline'}
}
const key=typeof saved.key==='string'&&/^[a-f0-9]{32}$/.test(saved.key)?saved.key:randomKey()
const initial:Person={uid:'',name:cleanName(read('lumen.friend.name'))||'车手'+(1000+Math.floor(Math.random()*9000)),avatar:face(saved.avatar),car:7,
  state:'online',likes:0,liked:false,best:best(saved.best),card:card(saved.card)??{signature:'',race:0,gomoku:0,mahjong:0}}
if(!read('lumen.friend.name'))save('lumen.friend.name',initial.name)
const state:State={me:initial,friends:[],requests:[],outgoing:[],blocked:[],invites:[],messages:[],recent:people(saved.recent).map(publicContact).slice(0,12),
  liked:[],error:'',busy:false,available,screen:'garage'}
let enabled=available&&key===saved.key,focused=false,connected=false
let playing:Activity|undefined
let chatOpen=false,chatSupported=false,joinable=false,lastConversation=0
let bridge:Bridge,open:((uid?:string)=>void)|undefined
let timer=0,failures=0,running=0,changed=0,lastRefresh=0,lastInput=Date.now()
const subscribers=new Set<()=>void>()
const emit=()=>{for(const f of subscribers)f()}
const persist=()=>save(storage,JSON.stringify({key:enabled?key:undefined,avatar:state.me.avatar,best:state.me.best,card:state.me.card,recent:state.recent.map(publicContact)}))
const errors:Record<string,string>={
  invalid:'请检查车手 ID 和资料',missing:'暂时找不到这位车手',not_friend:'请先互加好友',
  away:'对方不在线或正在比赛',quiet:'对方已开启勿扰',closed:'对方的房间暂不可加入',expired:'邀请已过期',
  own_quiet:'请先关闭勿扰，再申请加入房间',
  offline:'对方暂时无法接收邀请',pending:'对方已申请，请到好友申请中接受',full:'列表已满，请先清理',
  rate:'操作太频繁，请稍后再试',busy:'好友服务繁忙，请稍后重试',quota:'免费额度已用尽，仍可用房间码联机'
}
function presence():Presence{
  if(state.screen==='racing')return 'racing'
  if(playing||state.screen==='room'||state.screen==='results'||state.screen==='other')return 'room'
  return 'online'
}
function schedule(){
  clearTimeout(timer)
  if(!enabled||document.hidden||state.screen==='racing')return
  // Idle players don't need a permanent heartbeat. Someone with no friends
  // can still receive requests, and opening the panel always refreshes.
  const idle=Date.now()-lastInput
  if(idle>=180000)return
  const active=state.friends.length||state.outgoing.length||state.requests.length
  // Only a visible, recently used conversation needs fast polling. An
  // invitation gets a short reply window, without an extra polling loop.
  const chat=chatSupported&&state.friends.length&&!state.me.dnd
  const delay=failures?Math.min(60000,5000*2**failures):
    chat&&chatOpen&&idle<45000?2500:focused?5000:
    state.screen==='room'?(chat&&Date.now()-lastConversation<45000?6000:chat&&joinable?15000:33000):
    state.screen==='results'||active?10000:35000
  timer=window.setTimeout(()=>{if(Date.now()-lastInput<180000)void sync()},delay)
}
const validText=(text:unknown):text is string=>typeof text==='string'&&text.length>0&&text.length<=128&&
  !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u.test(text)&&Array.from(text).length<=64
const messageMs=300_000
let expiryTimer=0
// A quiet conversation, offline tab or long race stops polling before the
// five-minute deadline. Expire the local transcript without a network trip.
function scheduleExpiry(now:number){
  clearTimeout(expiryTimer)
  if(state.messages.length)
    expiryTimer=window.setTimeout(expireMessages,state.messages[0].at+messageMs-now)
}
function expireMessages(){
  const now=Date.now()
  const before=state.messages.length
  while(state.messages.length&&state.messages[0].at<=now-messageMs)state.messages.shift()
  scheduleExpiry(now)
  if(state.messages.length!==before)emit()
}
function readMessages(raw:unknown,server:number,now:number){
  const previous=new Map(state.messages.map(m=>[m.id,m]))
  const messages=new Map<string,Direct>()
  const me=state.me.uid
  chatSupported=Array.isArray(raw)
  if(Array.isArray(raw))for(const v of raw.slice(-40)){
    if(!object(v)||typeof v.id!=='string'||!/^[a-f0-9]{32}$/.test(v.id)||messages.has(v.id)||
      !validId(v.from)||!validId(v.to)||v.from===v.to||v.from!==me&&v.to!==me||
      !validText(v.text)||!v.text.trim()||typeof v.at!=='number'||!Number.isSafeInteger(v.at))continue
    const other=v.from===me?v.to:v.from
    if(!state.friends.some(f=>f.uid===other)||state.blocked.some(f=>f.uid===other))continue
    const age=server-v.at
    if(age< -5000||age>=messageMs)continue
    const old=previous.get(v.id)
    // Preserve established local timestamps so small changes in network
    // latency do not make an already-read message look new on refresh.
    const at=old?.at??now-Math.max(0,age)
    if(at<=now-messageMs)continue
    messages.set(v.id,{id:v.id,from:v.from,to:v.to,text:v.text,at})
    if(!old&&age<45000)lastConversation=now
  }
  state.messages=[...messages.values()].sort((a,b)=>a.at-b.at)
  scheduleExpiry(now)
}
function readSnapshot(raw:unknown,op:Action,revision:number){
  if(!object(raw))throw Error()
  if(typeof raw.error==='string')return errors[raw.error]||'好友服务暂不可用'
  const me=person(raw.me)
  if(!me||!Array.isArray(raw.friends)||!Array.isArray(raw.invites))throw Error()
  connected=true
  if(revision!==changed)Object.assign(me,profile())
  // Local play also works offline or against a pre-v0.25 directory.
  me.card=state.me.card
  state.me=me
  state.friends=people(raw.friends)
  state.requests=people(raw.requests)
  state.outgoing=Array.isArray(raw.outgoing)?raw.outgoing.filter(validId).slice(0,32):[]
  state.blocked=people(raw.blocked)
  const now=Date.now(),server=typeof raw.serverTime==='number'&&Number.isSafeInteger(raw.serverTime)?raw.serverTime:now
  readMessages(raw.messages,server,now)
  state.invites=[]
  for(const v of raw.invites.slice(0,32)){
    if(!object(v)||typeof v.id!=='string'||!/^[a-f0-9]{32}$/.test(v.id)||typeof v.code!=='string'||
       !/^\d{6}$/.test(v.code)||!validRace(v.course,v.laps)||typeof v.expires!=='number')continue
    const from=person(v.from),ttl=v.expires-server
    if(!from||!state.friends.some(p=>p.uid===from.uid)||ttl<=0||ttl>30000)continue
    state.invites.push({from,id:v.id,code:v.code,course:v.course as CourseId,laps:Number(v.laps),expires:now+ttl})
  }
  if(op==='lookup')state.found=person(raw.found)
  const known=[...state.friends,...state.requests,...state.blocked]
  if(state.found)state.found=known.find(p=>p.uid===state.found!.uid)??publicContact(state.found)
  state.recent=state.recent.filter(p=>!state.blocked.some(b=>b.uid===p.uid)&&p.uid!==me.uid)
    .map(p=>known.find(f=>f.uid===p.uid)??publicContact(p))
  state.liked=[...new Set([...state.liked,...known.filter(p=>p.liked).map(p=>p.uid)])].slice(-64)
  persist()
  lastRefresh=now
  return ''
}
function profile(){
  const {name,avatar,car,best}=state.me
  return {name,avatar,car,best}
}
function payload(action:Action,target?:string,details?:Details){
  const status=presence()
  return {op:'social',key,profile:profile(),card:state.me.card,state:status,activity:status==='room'?playing:undefined,
    joinable:joinable&&!playing,action,target,...details}
}
const headers={'Content-Type':'text/plain;charset=UTF-8','X-Lumen-Origin':location.origin}
// Keep the private driver key inside this module. Public rankings use the
// same origin and identity as friendships, never the peer/relay transport.
async function rankRequest(body:Record<string,unknown>):Promise<unknown>{
  if(!available)throw Error('当前站点未接入竞速榜')
  if(!connected){
    if(running)await queue
    if(!connected){
      const message=await dispatch('sync')
      if(message)throw Error(message)
    }
  }
  const controller=new AbortController()
  const timeout=window.setTimeout(()=>controller.abort(),12000)
  try{
    const response=await fetch(endpoint,{method:'POST',headers,credentials:'omit',redirect:'error',
      referrerPolicy:'no-referrer',cache:'no-store',signal:controller.signal,
      body:JSON.stringify({...body,op:'rank',key})})
    const result=await response.json()
    if(!response.ok&&!result?.error)throw Error()
    return result
  }catch{throw Error('竞速榜暂时连不上，请稍后重试')}
  finally{clearTimeout(timeout)}
}
const unsupported='当前站点还未升级好友消息，请更新联机服务'
async function send(op:Action,target?:string,details?:Details){
  const requiresChat=op==='message'||op==='quick'||op==='askJoin'||op==='dnd'
  if(requiresChat&&!chatSupported)return unsupported
  if(requiresChat&&state.screen==='racing')return '请在比赛结束后操作'
  const revision=changed
  const controller=new AbortController()
  const timeout=window.setTimeout(()=>controller.abort(),8500)
  try{
    const response=await fetch(endpoint,{method:'POST',headers,credentials:'omit',redirect:'error',
      referrerPolicy:'no-referrer',cache:'no-store',signal:controller.signal,
      body:JSON.stringify(payload(op,target,details))})
    const data=await response.json()
    if(!response.ok&&data?.error!=='quota')throw Error()
    const problem=readSnapshot(data,op,revision)
    if(problem){
      if(op==='lookup')state.found=undefined
      if(op==='sync')failures++
      return problem
    }
    if(requiresChat&&!chatSupported)return unsupported
    if(op==='invite')lastConversation=Date.now()
    if(op==='like'&&target){
      if(!state.liked.includes(target))state.liked.push(target)
      for(const p of [state.found,...state.recent])if(p?.uid===target&&!p.liked){p.liked=true;p.likes++}
    }
    failures=0
    return ''
  }catch{
    failures++
    return '好友服务暂时连不上，可用房间码联机'
  }finally{clearTimeout(timeout)}
}
// Serialize refresh, invitation and relationship mutations so a late poll
// never undoes a newer action, even with a slow edge connection.
let queue=Promise.resolve('')
function dispatch(op:Action,target?:string,details?:Details){
  if(!available)return Promise.resolve('请在联机站点或局域网版使用好友功能')
  if(!enabled){enabled=true;persist()}
  clearTimeout(timer)
  running++
  state.busy=true
  const run=async()=>{
    let error=''
    try{
      if(!connected&&op!=='sync')error=await send('sync')
      if(!error)error=await send(op,target,details)
      if(op==='request'&&error===errors.pending)await send('sync')
      state.error=op==='sync'||failures?error:''
      return error
    }finally{
      state.busy=--running>0
      if(!running)schedule()
      emit()
    }
  }
  return queue=queue.then(run,run)
}
function sync(){
  if(!available||!enabled)return Promise.resolve('')
  if(running)return queue
  return dispatch('sync')
}
function screen(next:Screen,canInvite=next==='room'){
  const seat=next==='room'&&canInvite
  if(state.screen===next&&joinable===seat)return
  const before=presence()
  const seatChanged=joinable!==seat
  joinable=seat
  state.screen=next
  if(joinable&&seatChanged)lastConversation=Date.now()
  if(next==='racing'||next==='room')state.invites=[]
  if(next==='lobby'&&available&&!enabled){enabled=true;persist()}
  if(enabled&&(seatChanged||before!==presence()||!connected&&!running))void dispatch('sync')
  emit()
}
async function action(op:BasicAction,target?:string){
  if(op==='lookup')state.found=undefined
  if(op==='invite'){
    const friend=state.friends.find(p=>p.uid===target)
    if(!friend)return errors.not_friend
    if(friend.dnd)return errors.quiet
    const room=await bridge.host()
    if(!room)return '房间已满或暂不可邀请，请检查房间状态'
    return dispatch('invite',target,{room})
  }
  return dispatch(op,target)
}
async function reply(invite:Invitation,accept:boolean){
  if(accept){
    if(invite.expires<=Date.now()||!state.invites.some(v=>v.id===invite.id))return '邀请已过期'
    if(!bridge.join(invite.code))return '当前无法加入，请先返回大厅'
  }
  state.invites=state.invites.filter(v=>v.id!==invite.id)
  // Room presence acknowledges any pending invitations. Only a decline
  // needs a dedicated request when the local driver stays in the garage.
  if(accept)return ''
  return dispatch('dismiss',undefined,{inviteId:invite.id})
}
async function message(uid:string,text:string){
  const clean=text.trim()
  if(!validText(clean))return '请发 1 至 64 个字符，不含换行、尖括号或控制符'
  if(!state.friends.some(f=>f.uid===uid))return errors.not_friend
  return dispatch('message',uid,{text:clean})
}
async function quick(invite:Invitation,text:'稍等一下'|'跑完叫我'){
  if(invite.expires<=Date.now()||!state.invites.some(v=>v.id===invite.id&&v.from.uid===invite.from.uid))
    return errors.expired
  return dispatch('quick',invite.from.uid,{text,inviteId:invite.id})
}
async function askJoin(uid:string){
  const friend=state.friends.find(f=>f.uid===uid)
  if(!friend)return errors.not_friend
  if(!chatSupported)return unsupported
  if(state.me.dnd)return errors.own_quiet
  if(friend.dnd)return errors.quiet
  if(!friend.joinable||presence()!=='online')return errors.closed
  return dispatch('askJoin',uid)
}
function recordLap(course:CourseId,time:number){
  if(!Number.isFinite(time)||time<=0||time>86400||state.me.best&&state.me.best.time<=time)return
  state.me.best={course,time}
  changed++;persist()
}
function activity(next:Activity|undefined){
  if(playing===next)return
  playing=next
  if(next)state.invites=[]
  if(enabled)void dispatch('sync')
}
// These are personal milestones from completed rounds, never ranking scores.
// Let the next presence update carry them instead of polling on each win.
function played(game:'race'|Activity,won:boolean){
  const stats=state.me.card!
  if(game!=='mahjong'&&!won||stats[game]>=999999)return
  stats[game]++
  persist()
}
function remember(result:NetStanding[],self:number,course:CourseId){
  const mine=result.find(p=>p.id===self)
  if(mine?.times.length)recordLap(course,Math.min(...mine.times))
  notePlayers(result.filter(p=>p.id!==self))
}
function notePlayers(players:readonly Playmate[]){
  for(const p of players){
    if(!validId(p.uid)||p.uid===state.me.uid||state.blocked.some(b=>b.uid===p.uid))continue
    const friend=state.friends.find(f=>f.uid===p.uid)
    const old=friend??state.recent.find(f=>f.uid===p.uid)
    const entry=friend??person({...old,uid:p.uid,name:p.name,avatar:p.avatar??old?.avatar,
      car:p.car??old?.car??7,state:'offline'})
    if(entry)state.recent=[entry,...state.recent.filter(v=>v.uid!==p.uid)].slice(0,12)
  }
  persist()
}
function rename(name:string){
  if(!cleanName(name)||state.me.name===cleanName(name))return
  state.me.name=cleanName(name);changed++
  save('lumen.friend.name',state.me.name)
  emit()
}
function wake(){
  const idle=Date.now()-lastInput
  if(idle<3000)return
  lastInput=Date.now()
  if(document.hidden||!enabled||state.screen==='racing'||running)return
  if(idle>=180000||lastInput-lastRefresh>50000&&!failures)void sync()
}
export const social={
  state,avatar,portrait,screen,activity,played,notePlayers,remember,recordLap,rename,action,reply,rankRequest,message,quick,askJoin,
  dnd(value:boolean){return dispatch('dnd',undefined,{dnd:value})},
  conversation(open:boolean){
    if(chatOpen===open)return
    chatOpen=open
    if(open&&enabled&&!document.hidden&&state.screen!=='racing'&&Date.now()-lastRefresh>1500)void sync()
    if(!running)schedule()
  },
  init(hooks:Bridge){
    bridge=hooks
    for(const event of ['pointerdown','keydown'])window.addEventListener(event,wake,{passive:true})
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){clearTimeout(timer);return}
      expireMessages()
      lastInput=Date.now()
      if(state.screen!=='racing'&&lastInput-lastRefresh>4500)void sync()
      else schedule()
    })
    window.addEventListener('pagehide',()=>{
      clearTimeout(timer)
      if(!connected)return
      void fetch(endpoint,{method:'POST',headers,keepalive:true,credentials:'omit',redirect:'error',
        body:JSON.stringify({...payload('sync'),state:'offline',activity:undefined})}).catch(()=>{})
    })
    void sync()
  },
  setCar(id:number){if(id!==state.me.car){state.me.car=id;changed++}},
  async edit(name:string,index:number,signature=state.me.card!.signature){
    if(!cleanName(name))return '请输入昵称'
    if(!validSignature(signature))return '签名最多 24 个字，不能含换行、尖括号或控制符'
    state.me.card!.signature=signature.trim()
    rename(name)
    state.me.avatar=face(index);changed++;persist();emit()
    return available?dispatch('sync'):''
  },
  subscribe(fn:()=>void){subscribers.add(fn);return ()=>{subscribers.delete(fn)}},
  onOpen(fn:(uid?:string)=>void){open=fn},
  openCard(uid?:string){open?.(uid)},
  focus(active:boolean){
    focused=active
    if(active&&available){
      if(!enabled){enabled=true;persist()}
      if(Date.now()-lastRefresh>1500)void sync()
    }
    schedule()
  }
}
