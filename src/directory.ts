import {tracks,type CourseId} from './catalog.ts'
import {capacity,cleanName,object,publicRoutes,randomKey,validRace,version,type PublicRoutes} from './net-protocol.ts'
import {networkMode} from './link.ts'
import {directoryHost} from './endpoint.ts'

export type RoomKind='private'|'public'|'quick'
export type Listing={code:string,name:string,course:CourseId,laps:number,count:number,routes?:PublicRoutes}
export type DirectoryState={
  status:'connecting'|'online'|'offline',online:number,waiting:number,rooms:Listing[],message:string,sleeping?:boolean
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
    const routes=publicRoutes(r.routes)
    rooms.push({code:r.code,name:cleanName(r.name),course:r.course as CourseId,laps:Number(r.laps),count:Number(r.count),
      ...(routes?{routes}:{})})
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
  const metered=!!document.querySelector('meta[name="lumen-host"][content="makers"]')
  const base=mode==='online'?directoryHost():location.origin
  const url=base+'/lumen/directory'+(mode==='rtc'?'?rtc=1':'')
  const source:Record<string,string>=metered?{'X-Lumen-Origin':location.origin}:{}
  let token='',seq=0,timer=0,running=false,request:AbortController|undefined
  let intent:Intent={op:'watch'}
  let paused=false,present=false,listed=false
  let next=0,lastAction=0,lastSync=-Infinity,failures=0
  // Keep a short, session-local cache. The directory stores the same presence
  // for watch and live. A connection attempt alone needn't write it again.
  const cacheMs=metered?3000:0
  const idleMs=90000
  const casual=()=>intent.op==='watch'||intent.op==='live'
  function cadence(){
    if(!metered)return intent.op==='quick'?1250:intent.op==='watch'?4500:6800
    // Leave slack for network latency within the 9 s and 25 s leases.
    const watch=performance.now()-lastAction<30000?14500:17000
    return (intent.op==='quick'?1800:intent.op==='watch'?watch:15500)+Math.random()*400
  }
  function reset(sleeping=false){
    Object.assign(state,{status:base?'connecting':'offline',rooms:[],online:0,waiting:0,sleeping,
      message:!base?'请从联机版网址进入公共大厅，仍可用房间码约赛':sleeping?'轻触屏幕或按键即可刷新':''})
  }
  function wake(){
    if(!running||paused||!base||!casual())return
    if(document.hidden){
      // Let a pending cancellation reach the server, then stop polling.
      if(timer&&!listed){window.clearTimeout(timer);timer=0}
      return
    }
    const now=performance.now()
    lastAction=now
    if(!timer&&!request){
      if(state.sleeping||now-lastSync>=25000){reset();change()}
      schedule(Math.max(0,lastSync+cacheMs-now))
    }
  }
  function listen(active:boolean){
    if(!metered)return
    for(const event of ['visibilitychange','pointerdown','keydown']){
      if(active)document.addEventListener(event,wake,true)
      else document.removeEventListener(event,wake,true)
    }
  }
  const pack=(data:Intent|{op:'leave'})=>JSON.stringify({...data,token,seq:++seq,v:version})
  function clear(){
    window.clearTimeout(timer);timer=0
    request?.abort()
    request=undefined
  }
  function schedule(delay=0){
    if(!running||paused||!base)return
    clear()
    if(metered&&casual()&&document.hidden&&!listed)return
    timer=window.setTimeout(query,delay)
  }
  async function query(){
    timer=0
    if(!running||paused)return
    if(metered&&casual()&&!listed){
      if(document.hidden)return
      if(performance.now()-lastAction>=idleMs){
        reset(true);change()
        return
      }
    }
    present=true
    // A hidden tab must attempt a pending withdrawal once, but not keep
    // retrying ordinary presence if the service is unreachable.
    listed=!casual()
    const own=new AbortController()
    request=own
    const deadline=window.setTimeout(()=>own.abort(),intent.op==='quick'?4800:7500)
    try{
      const res=await fetch(url,{method:'POST',headers:{...source,'Content-Type':'text/plain;charset=UTF-8'},
        body:pack(intent),credentials:'omit',cache:'no-store',signal:own.signal,referrerPolicy:'origin'})
      if(!res.ok){
        if(metered&&res.status===503&&(await res.json().catch(()=>null))?.error==='quota')throw Error('大厅免费额度已用尽，仍可创建好友房')
        throw Error()
      }
      const data=decodeDirectory(await res.json())
      if(request!==own||!running)return
      if(!data)throw Error()
      if(data.error){
        const warning=data.error==='taken'?'房间号冲突，未在大厅展示':data.error==='busy'?'大厅已满，正在重试':
          data.error==='version'?'大厅已更新，请刷新游戏':'大厅连接中断，正在重试'
        throw new Error(warning)
      }
      const {online,waiting,rooms,pair}=data
      Object.assign(state,{online,waiting,rooms,status:'online',message:'',sleeping:false})
      request=undefined
      failures=0;lastSync=performance.now()
      schedule(cadence())
      change(pair)
    }catch(err){
      if(request!==own||!running)return
      request=undefined
      Object.assign(state,{status:'offline',rooms:[],online:0,waiting:0,message:err instanceof Error&&/^(大厅|房间号)/.test(err.message)?err.message:'大厅连接中断，正在重试'})
      failures=Math.min(5,failures+1)
      const delay=intent.op==='quick'?1150:4500
      schedule(metered?Math.min(60000,delay*2**(failures-1))+Math.random()*550:delay)
      change()
    }finally{window.clearTimeout(deadline)}
  }
  function open(){
    if(running)return
    token=randomKey();seq=0;running=true;paused=false;failures=next=0
    lastSync=-Infinity;lastAction=performance.now();listen(true)
    intent={op:'watch'}
    reset()
    schedule()
  }
  function set(value:Intent){
    if(!running||(!paused&&JSON.stringify(intent)===JSON.stringify(value)))return
    const reuse=metered&&!paused&&casual()&&(value.op==='live'||value.op==='watch')
    const edit=metered&&!paused&&intent.op==='publish'&&value.op==='publish'&&intent.code===value.code
    intent=value;failures=0;lastAction=performance.now()
    paused=false
    if(state.sleeping)reset()
    if(reuse&&request)return
    if(reuse&&lastAction-lastSync<cacheMs){
      schedule(cadence()-(lastAction-lastSync))
      return
    }
    // Never coalesce an unpublish, cancellation, or initial match request.
    lastSync=-Infinity
    schedule(edit&&value.op==='publish'&&value.count<capacity?200:0)
  }
  // Race traffic uses the existing link. Withdraw once without invalidating
  // the relay owner's token. A re-opened room supersedes a delayed leave by seq.
  function pause(){
    if(!running||paused)return
    paused=true
    clear()
    reset()
    if(present)void fetch(url,{method:'POST',headers:source,body:pack({op:'leave'}),keepalive:true,
      credentials:'omit',referrerPolicy:'origin'}).catch(()=>{})
    present=listed=false
  }
  function close(){
    if(!running)return
    pause()
    running=false;listen(false)
  }
  return {state,get token(){return token},open,set,pause,close,refresh(){
    if(!running||paused||!base)return
    const now=performance.now()
    lastAction=now
    if(request||now<next)return
    next=now+750
    if(state.sleeping){reset();change()}
    schedule(Math.max(0,lastSync+cacheMs-now))
  }}
}
