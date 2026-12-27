import {tracks,type CourseId} from './catalog.ts'
import {capacity,cleanName,object,randomKey,validRace,version} from './net-protocol.ts'
import {networkMode} from './link.ts'
import {directoryHost} from './endpoint.ts'

export type RoomKind='private'|'public'|'quick'
export type Listing={code:string,name:string,course:CourseId,laps:number,count:number}
export type DirectoryState={
  status:'connecting'|'online'|'offline',online:number,waiting:number,rooms:Listing[],message:string
}
export type Pair={code:string,course:CourseId,key:string,host:boolean,size:number}
type Intent=({op:'watch'|'live'}|{op:'quick',course:CourseId|'any',code?:string,ready?:boolean,avoid?:string}|
  ({op:'publish'}&Listing))
const digits=(s:unknown):s is string=>typeof s==='string'&&/^\d{6}$/.test(s)
const num=(v:unknown,max=100000)=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=max
const courseId=(v:unknown):v is CourseId=>tracks.some(t=>t.id===v)

export function decodeDirectory(raw:unknown){
  if(!object(raw)||!Array.isArray(raw.rooms)||!num(raw.online)||!num(raw.waiting))return
  const rooms:Listing[]=[]
  for(const r of raw.rooms.slice(0,256)){
    if(!object(r)||!digits(r.code)||!validRace(r.course,r.laps)||!num(r.count,capacity)||
      !r.count||!cleanName(r.name)||rooms.some(x=>x.code===r.code))continue
    rooms.push({code:r.code,name:cleanName(r.name),course:r.course as CourseId,laps:Number(r.laps),count:Number(r.count)})
  }
  const m=raw.match
  let pair:Pair|undefined
  if(m!==undefined){
    if(!object(m)||!digits(m.code)||!courseId(m.course)||typeof m.key!=='string'||
      !/^[a-f0-9]{32}$/.test(m.key)||typeof m.host!=='boolean'||!num(m.size,capacity)||Number(m.size)<2)return
    pair={code:m.code,course:m.course,key:m.key,host:m.host,size:Number(m.size)}
  }
  return {online:Number(raw.online),waiting:Number(raw.waiting),rooms,pair,error:raw.error}
}

// Presence has its own short-lived credential. No race ticket, saved paint,
// private code or nickname is sent when browsing or queuing.
export function createDirectory(change:(pair?:Pair)=>void){
  const state:DirectoryState={status:'connecting',online:0,waiting:0,rooms:[],message:''}
  const mode=networkMode()
  const base=mode==='online'?directoryHost():location.origin
  const url=base+'/lumen/directory'+(mode==='rtc'?'?rtc=1':'')
  let token='',seq=0,timer=0,running=false,request:AbortController|undefined
  let intent:Intent={op:'watch'}
  let next=0
  const pack=(data:Intent|{op:'leave'})=>JSON.stringify({...data,token,seq:++seq,v:version})
  function clear(){
    window.clearTimeout(timer)
    request?.abort()
    request=undefined
  }
  function schedule(delay=0){
    if(!running||!base)return
    clear()
    timer=window.setTimeout(query,delay)
  }
  async function query(){
    if(!running)return
    const own=new AbortController()
    request=own
    const deadline=window.setTimeout(()=>own.abort(),intent.op==='quick'?4800:7500)
    try{
      const res=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},
        body:pack(intent),credentials:'omit',cache:'no-store',signal:own.signal,referrerPolicy:'origin'})
      if(!res.ok)throw Error()
      const data=decodeDirectory(await res.json())
      if(request!==own||!running)return
      if(!data)throw Error()
      if(data.error){
        const warning=data.error==='taken'?'房间号冲突，未在大厅展示':data.error==='busy'?'大厅已满，正在重试':
          data.error==='version'?'大厅已更新，请刷新游戏':'大厅连接中断，正在重试'
        throw new Error(warning)
      }
      const {online,waiting,rooms,pair}=data
      Object.assign(state,{online,waiting,rooms,status:'online',message:''})
      request=undefined
      schedule(intent.op==='quick'?1250:intent.op==='watch'?4500:6800)
      change(pair)
    }catch(err){
      if(request!==own||!running)return
      request=undefined
      Object.assign(state,{status:'offline',rooms:[],online:0,waiting:0,message:err instanceof Error&&/^(大厅|房间号)/.test(err.message)?err.message:'大厅连接中断，正在重试'})
      schedule(intent.op==='quick'?1150:4500)
      change()
    }finally{window.clearTimeout(deadline)}
  }
  function open(){
    if(running)return
    token=randomKey();seq=0;running=true
    intent={op:'watch'}
    Object.assign(state,{status:base?'connecting':'offline',message:base?'':'请从联机版网址进入公共大厅，仍可用房间码约赛',
      online:0,waiting:0,rooms:[]})
    schedule()
  }
  function set(value:Intent){
    if(!running || JSON.stringify(intent)===JSON.stringify(value))return
    intent=value
    schedule()
  }
  function close(){
    if(!running)return
    running=false;clear()
    if(base)void fetch(url,{method:'POST',body:pack({op:'leave'}),keepalive:true,
      credentials:'omit',referrerPolicy:'origin'}).catch(()=>{})
  }
  return {state,get token(){return token},open,set,close,refresh(){
    if(performance.now()<next||request)return
    next=performance.now()+750
    schedule()
  }}
}
