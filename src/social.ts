import {tracks,vehicles,type CourseId} from './catalog'
import {directoryHost} from './endpoint'
import {networkMode} from './link'
import {cleanName,object,randomKey,validRace} from './net-protocol'
import type {NetStanding} from './net-race'
import {avatar,portrait} from './social-art'

type Presence='online'|'room'|'racing'|'offline'
type Screen='garage'|'lobby'|'room'|'racing'|'results'|'other'
type Best={course:CourseId,time:number}
type RaceRoom={code:string,course:CourseId,laps:number}
export type Person={uid:string,name:string,avatar:number,car:number,best?:Best,state:Presence,likes:number,liked:boolean}
export type Invitation=RaceRoom & {id:string,from:Person,expires:number}
type State={me:Person,friends:Person[],requests:Person[],outgoing:string[],blocked:Person[],invites:Invitation[],
  recent:Person[],liked:string[],found?:Person,error:string,busy:boolean,available:boolean,screen:Screen}
type Action='sync'|'lookup'|'request'|'accept'|'reject'|'remove'|'block'|'unblock'|'invite'|'like'|'dismiss'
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
function person(v:unknown):Person|undefined{
  if(!object(v)||!validId(v.uid)||!cleanName(v.name)||!vehicles.some(c=>c.id===v.car))return
  return {uid:v.uid,name:cleanName(v.name),car:Number(v.car),avatar:face(v.avatar),best:best(v.best),
    state:v.state==='online'||v.state==='room'||v.state==='racing'?v.state:'offline',
    likes:typeof v.likes==='number'&&Number.isSafeInteger(v.likes)&&v.likes>=0?v.likes:0,liked:v.liked===true}
}
const people=(a:unknown):Person[]=>Array.isArray(a)?a.slice(0,32).map(person).filter((p):p is Person=>!!p):[]
const key=typeof saved.key==='string'&&/^[a-f0-9]{32}$/.test(saved.key)?saved.key:randomKey()
const initial:Person={uid:'',name:cleanName(read('lumen.friend.name'))||'车手'+(1000+Math.floor(Math.random()*9000)),avatar:face(saved.avatar),car:7,
  state:'online',likes:0,liked:false,best:best(saved.best)}
if(!read('lumen.friend.name'))save('lumen.friend.name',initial.name)
const state:State={me:initial,friends:[],requests:[],outgoing:[],blocked:[],invites:[],recent:people(saved.recent),
  liked:[],error:'',busy:false,available,screen:'garage'}
let enabled=available&&key===saved.key,focused=false,connected=false
let bridge:Bridge,open:((uid?:string)=>void)|undefined
let timer=0,failures=0,running=0,changed=0,lastRefresh=0,lastInput=Date.now()
const subscribers=new Set<()=>void>()
const emit=()=>{for(const f of subscribers)f()}
const persist=()=>save(storage,JSON.stringify({key:enabled?key:undefined,avatar:state.me.avatar,best:state.me.best,recent:state.recent}))
const errors:Record<string,string>={
  invalid:'请检查车手 ID 和资料',missing:'暂时找不到这位车手',not_friend:'请先互加好友',
  offline:'对方暂时无法接收邀请',pending:'对方已申请，请到好友申请中接受',full:'列表已满，请先清理',
  rate:'操作太频繁，请稍后再试',busy:'好友服务繁忙，请稍后重试',quota:'免费额度已用尽，仍可用房间码联机'
}
function presence():Presence{
  if(state.screen==='racing')return 'racing'
  if(state.screen==='room'||state.screen==='results'||state.screen==='other')return 'room'
  return 'online'
}
function schedule(){
  clearTimeout(timer)
  if(!enabled||document.hidden||state.screen==='racing')return
  // Idle players don't need a permanent heartbeat. Someone with no friends
  // can still receive requests, and opening the panel always refreshes.
  if(Date.now()-lastInput>=180000)return
  const active=state.friends.length||state.outgoing.length||state.requests.length
  const delay=failures?Math.min(60000,5000*2**failures):focused?5000:
    state.screen==='room'?33000:state.screen==='results'||active?10000:35000
  timer=window.setTimeout(()=>{if(Date.now()-lastInput<180000)void sync()},delay)
}
function readSnapshot(raw:unknown,op:Action,revision:number){
  if(!object(raw))throw Error()
  if(typeof raw.error==='string')return errors[raw.error]||'好友服务暂不可用'
  const me=person(raw.me)
  if(!me||!Array.isArray(raw.friends)||!Array.isArray(raw.invites))throw Error()
  connected=true
  if(revision!==changed)Object.assign(me,profile())
  state.me=me
  state.friends=people(raw.friends)
  state.requests=people(raw.requests)
  state.outgoing=Array.isArray(raw.outgoing)?raw.outgoing.filter(validId).slice(0,32):[]
  state.blocked=people(raw.blocked)
  const now=Date.now(),server=typeof raw.serverTime==='number'?raw.serverTime:now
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
  if(state.found)state.found=known.find(p=>p.uid===state.found!.uid)??state.found
  state.recent=state.recent.filter(p=>!state.blocked.some(b=>b.uid===p.uid)&&p.uid!==me.uid)
    .map(p=>known.find(f=>f.uid===p.uid)??p)
  state.liked=[...new Set([...state.liked,...known.filter(p=>p.liked).map(p=>p.uid)])].slice(-64)
  persist()
  lastRefresh=now
  return ''
}
function profile(){
  const {name,avatar,car,best}=state.me
  return {name,avatar,car,best}
}
function payload(action:Action,target?:string,room?:RaceRoom,inviteId?:string){
  return {op:'social',key,profile:profile(),state:presence(),action,target,room,inviteId}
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
async function send(op:Action,target?:string,room?:RaceRoom,inviteId?:string){
  const revision=changed
  const controller=new AbortController()
  const timeout=window.setTimeout(()=>controller.abort(),8500)
  try{
    const response=await fetch(endpoint,{method:'POST',headers,credentials:'omit',redirect:'error',
      referrerPolicy:'no-referrer',cache:'no-store',signal:controller.signal,
      body:JSON.stringify(payload(op,target,room,inviteId))})
    const data=await response.json()
    if(!response.ok&&data?.error!=='quota')throw Error()
    const problem=readSnapshot(data,op,revision)
    if(problem){
      if(op==='lookup')state.found=undefined
      if(op==='sync')failures++
      return problem
    }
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
function dispatch(op:Action,target?:string,room?:RaceRoom,inviteId?:string){
  if(!available)return Promise.resolve('请在联机站点或局域网版使用好友功能')
  if(!enabled){enabled=true;persist()}
  clearTimeout(timer)
  running++
  state.busy=true
  const run=async()=>{
    let error=''
    try{
      if(!connected&&op!=='sync')error=await send('sync')
      if(!error)error=await send(op,target,room,inviteId)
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
function screen(next:Screen){
  if(state.screen===next)return
  const before=presence()
  state.screen=next
  if(next==='racing'||next==='room')state.invites=[]
  if(next==='lobby'&&available&&!enabled){enabled=true;persist()}
  if(enabled&&(before!==presence()||!connected&&!running))void dispatch('sync')
  emit()
}
async function action(op:Exclude<Action,'dismiss'>,target?:string){
  if(op==='lookup')state.found=undefined
  if(op==='invite'){
    if(!target||!state.friends.some(p=>p.uid===target))return errors.not_friend
    const room=await bridge.host()
    if(!room)return '房间已满或暂不可邀请，请检查房间状态'
    return dispatch('invite',target,room)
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
  return dispatch('dismiss',undefined,undefined,invite.id)
}
function recordLap(course:CourseId,time:number){
  if(!Number.isFinite(time)||time<=0||time>86400||state.me.best&&state.me.best.time<=time)return
  state.me.best={course,time}
  changed++;persist()
}
function remember(result:NetStanding[],self:number,course:CourseId){
  const mine=result.find(p=>p.id===self)
  if(mine?.times.length)recordLap(course,Math.min(...mine.times))
  for(const p of result){
    if(p.id===self||!p.uid||p.uid===state.me.uid||state.blocked.some(b=>b.uid===p.uid))continue
    const old=state.friends.find(f=>f.uid===p.uid)??state.recent.find(f=>f.uid===p.uid)
    const entry:Person={name:p.name,avatar:face(p.avatar),uid:p.uid,car:p.car,state:'offline',
      likes:old?.likes??0,liked:old?.liked??false,best:old?.best}
    state.recent=[entry,...state.recent.filter(v=>v.uid!==p.uid)].slice(0,12)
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
  state,avatar,portrait,screen,remember,recordLap,rename,action,reply,rankRequest,
  init(hooks:Bridge){
    bridge=hooks
    for(const event of ['pointerdown','keydown'])window.addEventListener(event,wake,{passive:true})
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){clearTimeout(timer);return}
      lastInput=Date.now()
      if(state.screen!=='racing'&&lastInput-lastRefresh>4500)void sync()
      else schedule()
    })
    window.addEventListener('pagehide',()=>{
      clearTimeout(timer)
      if(!connected)return
      void fetch(endpoint,{method:'POST',headers,keepalive:true,credentials:'omit',redirect:'error',
        body:JSON.stringify({...payload('sync'),state:'offline'})}).catch(()=>{})
    })
    void sync()
  },
  setCar(id:number){if(id!==state.me.car){state.me.car=id;changed++}},
  async edit(name:string,index:number){
    if(!cleanName(name))return '请输入昵称'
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
