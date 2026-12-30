import type {DomesticRoomProof,Events,Link,Packet} from './link.ts'
import {object,randomKey} from './net-protocol.ts'
import {createRoomDecoder,encodeRoomMessage} from './room-codec.ts'

type Peer={playerId:string}
type Room={
  roomId:string,playerId:string,ownerId:string
  onConnect?:(fn:(who?:Peer)=>void)=>void
  onJoin:(fn:(who:Peer)=>void)=>void
  onJoinFailed?:(fn:(error:unknown)=>void)=>void
  onLeave:(fn:(who:Peer)=>void)=>void
  onDisconnect:(fn:(who:Peer)=>void)=>void
  onDismiss:(fn:()=>void)=>void
  onRecvFromClient:(fn:(data:{roomId:string,sendPlayerId:string,msg:string})=>void)=>void
  onSendToClientFailed:(fn:()=>void)=>void
  sendToClient:(message:{type:2,msg:string,recvPlayerIdList:string[]})=>void|Promise<void>
  reconnect:()=>Promise<unknown>
  removeAllListeners:()=>void
}
type Client=Peer & {
  onInitResult:(fn:(code:number)=>void)=>void
  init:()=>Promise<Client>
  createRoom:(settings:{maxPlayers:number,isPrivate:number,isLock:number,roomType:string,roomName:string})=>Promise<Room>
  joinRoom:(roomId:string)=>Promise<Room>
  dismissRoom:()=>Promise<unknown>
  leaveRoom:()=>Promise<unknown>
  destroy:()=>void|Promise<void>
}
type SDK={Client:new (opts:{appId:string,clientId:string,openId:string,accessToken:string})=>Client}
const sdk=()=>(window as Window & {GOBE?:SDK}).GOBE
let loading:Promise<SDK>|undefined
// Huawei shares the player store and socket across clients in one SDK.
// Wait only for clients already being destroyed. An active session is not
// a lock, and a stalled teardown must let the caller try the backup route.
const retiring=new WeakMap<SDK,Set<Promise<void>>>()
function retire(vendor:SDK,cleanup:Promise<void>){
  const tasks=retiring.get(vendor)??new Set<Promise<void>>()
  retiring.set(vendor,tasks)
  tasks.add(cleanup)
  const done=()=>{tasks.delete(cleanup);if(!tasks.size)retiring.delete(vendor)}
  void cleanup.then(done,done)
}
async function waitForCleanup(tasks:Set<Promise<void>>,signal:AbortSignal){
  let abort!:()=>void
  const stopped=new Promise<never>((_,reject)=>{abort=()=>reject(Error('SDK shutdown pending'))})
  const timer=setTimeout(abort,2500)
  signal.addEventListener('abort',abort,{once:true})
  try{
    while(tasks.size)await Promise.race([Promise.all(tasks),stopped])
  }finally{
    clearTimeout(timer)
    signal.removeEventListener('abort',abort)
  }
}
function loadSDK(){
  const active=sdk()
  if(active)return Promise.resolve(active)
  // Only the opt-in Makers artifact contains the locally verified vendor file.
  if(!loading)loading=new Promise<SDK>((resolve,reject)=>{
    const script=document.createElement('script')
    const fail=()=>{script.remove();loading=undefined;reject(Error('SDK unavailable'))}
    script.src='/lumen/gobe-sdk.js'
    script.onload=()=>{const value=sdk();if(value?.Client)resolve(value);else fail()}
    script.onerror=fail
    document.head.append(script)
  })
  return loading
}

async function api(data:Packet,signal?:AbortSignal){
  const r=await fetch('/lumen/gobe',{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',
    signal,keepalive:data.op==='release',headers:{'Content-Type':'text/plain','X-Lumen-Origin':location.origin},
    body:JSON.stringify(data)})
  if(!r.ok)throw Error('GOBE unavailable')
  const reply:unknown=await r.json()
  if(!object(reply))throw Error('Invalid GOBE response')
  return reply
}

const validId=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(s)
type Batch={parts:string[],targets:string[],transient:boolean}

function waitForListing(ms:number,signal:AbortSignal){
  return new Promise<void>(resolve=>{
    function done(){
      clearTimeout(timer)
      signal.removeEventListener('abort',done)
      resolve()
    }
    const timer=setTimeout(done,ms)
    signal.addEventListener('abort',done,{once:true})
  })
}

// GOBE's room identity is vendor-assigned. Never publish our invitation
// code, match credential, directory token or guest ticket in its metadata.
export function openGobe(code:string,host:boolean,events:Events,proof?:DomesticRoomProof){
  const controller=new AbortController(),key=randomKey(),links=new Map<string,Link>()
  const decoders=new Map<string,ReturnType<typeof createRoomDecoder>>()
  const admitted=new Set<string>()
  const paused=new Map<string,{nonce:string,until:number,next:number,prompted:boolean}>()
  let library:SDK|undefined
  const pending=new Set<Promise<unknown>>()
  function track<T>(task:Promise<T>){
    pending.add(task)
    const done=()=>pending.delete(task)
    void task.then(done,done)
    return task
  }
  let client:Client|undefined,room:Room|undefined,me='',owner='',active=false,claimed=false
  let stopped=false,joined=false,recovering=false,serial=0,lastActivity=performance.now()
  let recovery=0,retry:ReturnType<typeof setTimeout>|undefined
  let renew:ReturnType<typeof setTimeout>|undefined
  let leaseProblem=false,ownerAway=false,challenge=''
  let pendingJoin:{packet:Packet,next:number,remaining:number}|undefined
  const queue:Batch[]=[],sent:number[]=[]
  let flushTimer:ReturnType<typeof setTimeout>|undefined
  // A first SDK login and room creation can take nearly 11 s. This hard
  // cutoff does not delay the parallel backup once its head start expires.
  const timeout=setTimeout(()=>fail(),20000)
  const health=setInterval(()=>{
    if(stopped)return
    if(!host&&challenge&&!recovering)send([owner],{t:'probeRoom',challenge})
    const now=performance.now()
    // The owner can be reachable even if one fragment of the welcome was
    // lost. Retry only to the same selected owner, never via another route.
    if(pendingJoin&&!recovering&&now>=pendingJoin.next){
      const {packet}=pendingJoin
      if(--pendingJoin.remaining)pendingJoin.next=now+1500
      else pendingJoin=undefined
      send([owner],packet)
    }
    for(const [id,pause] of paused){
      if(now>=pause.until)disconnect(id)
      else if(!recovering&&now>=pause.next)requestResume(id)
    }
    if(!active)return
    if((!host||recovering)&&performance.now()-lastActivity>11000)fail()
  },1000)
  function fail(collision=false){
    if(stopped)return
    stop()
    events.fail(collision?'国内中转房号冲突':'华为国内中转暂不可用',collision)
  }
  function stop(){
    if(stopped)return
    stopped=true;controller.abort()
    pendingJoin=undefined
    clearTimeout(renew);clearTimeout(timeout);clearInterval(health);clearTimeout(flushTimer)
    clearTimeout(retry)
    links.clear();decoders.clear();paused.clear();admitted.clear();queue.length=0
    room?.removeAllListeners()
    if(host&&claimed)void api({op:'release',code,key}).catch(()=>{})
    if(client&&library)retire(library,dispose(client))
  }
  async function dispose(c:Client){
    // init/create/join/reconnect can still write the SDK's shared state
    // after cancellation. Let them settle before destroying that state.
    await Promise.allSettled(pending)
    if(room)try{await (host?c.dismissRoom():c.leaveRoom())}catch{}
    try{await c.destroy()}catch{}
  }
  function disconnect(id:string){
    const link=links.get(id)
    if(!link)return
    if(!host)pendingJoin=undefined
    links.delete(id);decoders.delete(id);admitted.delete(id);paused.delete(id)
    for(const b of queue)b.targets=b.targets.filter(target=>target!==id)
    events.closed(link)
  }
  // A remote disconnect may only be reported to the host. Reserve the
  // link briefly, discard queued data and require a fresh ticket response
  // before it can receive another frame. A player ID alone is insufficient.
  function suspend(id:string){
    if(!admitted.has(id))return disconnect(id)
    for(const b of queue)b.targets=b.targets.filter(target=>target!==id)
    // Some SDK disconnects have no matching join/connect notification on
    // the host. After a brief grace period the heartbeat can still probe.
    const now=performance.now()
    paused.set(id,{nonce:randomKey(),until:now+6500,next:now+800,prompted:false})
  }
  function requestResume(id:string){
    const pause=paused.get(id)
    if(!pause||(pause.prompted&&performance.now()<pause.next))return
    pause.prompted=true
    pause.next=performance.now()+800
    send([id],{t:'resumeRoom',challenge:pause.nonce})
  }
  // Limit actual SDK calls over a rolling second, including fragmented
  // messages. Discard superseded world updates, never lobby or result packets.
  function flush(){
    if(stopped||!room||recovering)return
    clearTimeout(flushTimer)
    while(queue.length){
      const time=performance.now()
      while(sent.length&&time-sent[0]>=1000)sent.shift()
      const b=queue[0]
      if(!b.targets.length){queue.shift();continue}
      if(sent.length+b.parts.length>48){
        flushTimer=setTimeout(flush,Math.max(2,sent[0]+1002-time))
        return
      }
      queue.shift()
      for(const msg of b.parts){
        sent.push(performance.now())
        try{
          void Promise.resolve(room.sendToClient({type:2,msg,recvPlayerIdList:b.targets})).catch(()=>{
            // A guest may leave during a multi-part send. One vanished
            // recipient must not dismantle the other players' room.
            if(!stopped&&!recovering&&!host&&!b.transient)fail()
          })
        }catch{if(!recovering)fail();return}
      }
    }
  }
  function send(targets:string[],packet:Packet,transient=false){
    if(stopped||!room||!targets.length)return
    // Five stale heartbeats per interval can fill the queue during a host
    // outage. The next live heartbeat also gives a meaningful RTT sample.
    if(recovering&&packet.t==='ping')return
    const parts=encodeRoomMessage(packet,++serial)
    if(!parts.length)return fail()
    if(transient){
      const old=queue.findIndex(b=>b.transient)
      if(old>=0)queue.splice(old,1)
    }
    if(queue.length>=32)return fail()
    queue.push({parts,targets,transient})
    flush()
  }
  function sendGroup(members:Link[],packet:Packet,transient=false){
    // Always address the admitted roster. SDK users still awaiting admission
    // must not receive gameplay data, even if present in the vendor room.
    const targets=[...links].filter(([id,link])=>!paused.has(id)&&members.includes(link)).map(([id])=>id)
    send(targets,packet,transient)
  }
  function connect(id:string){
    if(stopped||links.has(id)||!validId(id)||id===me||(!host&&id!==owner)||links.size>=5)return
    const link:Link={
      route:'domestic',sendGroup:host?sendGroup:undefined,
      send(p){
        if(links.get(id)!==link)return
        if(!host&&p.t==='join'&&p.resume===undefined)
          pendingJoin={packet:p,next:performance.now()+1000,remaining:2}
        if(host&&p.t==='welcome'){admitted.add(id);paused.delete(id)}
        if(!paused.has(id))send([id],p,p.t==='input')
      },
      close(){if(links.get(id)===link)disconnect(id)}
    }
    links.set(id,link)
    decoders.set(id,createRoomDecoder())
    events.connected(link)
  }
  async function register(){
    if(!room||stopped||!host)return
    const result=await api({op:'claim',code,key,roomId:room.roomId,ownerId:me,proof},controller.signal)
    if(stopped)return
    if(result.error==='taken'){
      const hadLease=claimed
      claimed=false // Do not try to release the new owner's registration.
      if(!hadLease||!events.seal?.())return fail(true)
      // The original session stays private if a lease expired mid-race.
      events.status('国内房号已过期，本局继续，请勿再分享房号')
      return
    }
    if(!result.ok)throw Error('Claim failed')
    if(leaseProblem){leaseProblem=false;events.status('')}
    scheduleRenew(30000)
    if(!claimed){
      claimed=active=true
      clearTimeout(timeout)
      events.opened()
    }
  }
  function scheduleRenew(ms:number){
    renew=setTimeout(()=>{
      void register().catch(()=>{
        if(stopped)return
        if(!leaseProblem)events.status('国内房号续期中，已连接的车手可继续比赛')
        leaseProblem=true
        scheduleRenew(8000)
      })
    },ms)
  }
  function enter(who:Peer){
    if(stopped||!room||!validId(who?.playerId))return
    if(who.playerId!==me){
      if(host&&active){
        if(paused.has(who.playerId))requestResume(who.playerId)
        else connect(who.playerId)
      }
      return
    }
    if(joined&&!recovering)return
    const first=!joined
    joined=true
    lastActivity=performance.now()
    if(recovering){recovering=false;clearTimeout(retry);events.status('');flush()}
    if(host){if(first)void register().catch(()=>fail())}
    else{
      // Joining the vendor room alone does not prove its owner can reply.
      // No guest ticket leaves the browser until this route wins.
      challenge=randomKey()
      decoders.set(owner,createRoomDecoder())
      send([owner],{t:'probeRoom',challenge})
    }
  }
  async function reconnect(r:Room,cycle:number,until:number,attempt=0){
    const current=()=>!stopped&&recovering&&cycle===recovery
    if(!current())return
    if(performance.now()>=until)return fail()
    try{await track(r.reconnect())}
    catch(error){
      if(!current())return
      // The SDK notifies the room before its own WebSocket has reopened.
      // Retry only that precondition failure, inside the existing 11 s limit.
      const ms=Math.min(1000,250*2**attempt)
      if(!object(error)||error.code!==91001||attempt>=12||performance.now()+ms>=until)return fail()
      retry=setTimeout(()=>void reconnect(r,cycle,until,attempt+1),ms)
    }
  }
  async function start(){
    const signal=controller.signal
    const [vendor,config]=await Promise.all([loadSDK(),api({op:'auth'},signal)])
    if(stopped)return
    const {appId,clientId,accessToken}=config
    if(!validId(appId)||!validId(clientId)||typeof accessToken!=='string'||!accessToken)throw Error('Missing config')
    const cleanup=retiring.get(vendor)
    if(cleanup)await waitForCleanup(cleanup,signal)
    if(stopped)return
    library=vendor
    const c=client=new vendor.Client({appId,clientId,openId:randomKey(),accessToken})
    const init=new Promise<void>((resolve,reject)=>c.onInitResult(n=>n===0?resolve():reject(Error('Init'))))
    // A guest's directory proof is independent of the SDK player ID. Overlap
    // the first read with login, but wait for both before retrying or joining.
    const lookup=async()=>({info:await api({op:'lookup',code,proof},signal),readAt:performance.now()})
    const until=performance.now()+7000
    const [p,,listing]=await Promise.all([track(c.init()),init,host||stopped?undefined:lookup()])
    if(stopped)return
    if(!validId(p?.playerId))throw Error('Missing player')
    me=p.playerId
    let identity=''
    if(host)owner=me
    else{
      // Another host route may publish the code before GOBE has finished
      // registering. Only retry a genuinely missing mapping, up to six reads.
      let read=listing
      for(const delay of [400,800,1200,2000,2600]){
        if(read?.info.error!=='missing'||stopped)break
        const now=performance.now(),remaining=until-now
        // A slow SDK login can outlast the whole lookup window. Recheck a
        // stale first miss once, never burst-retry a freshly missing code.
        if(remaining>0){
          // Login and the initial lookup run together. Credit time already
          // spent logging in after a miss, without compressing later retries.
          const elapsed=read===listing?Math.floor(now-read.readAt):0
          if(elapsed<delay)await waitForListing(Math.min(delay-elapsed,remaining),signal)
        }
        else if(read!==listing||now-read.readAt<delay)break
        if(stopped)return
        read=await lookup()
      }
      const info=read?.info
      if(!info||info.error!==undefined||!validId(info.roomId)||!validId(info.ownerId))throw Error('Missing room')
      identity=info.roomId;owner=info.ownerId
    }
    if(stopped)return
    const r=room=await track(host?c.createRoom({maxPlayers:6,isPrivate:1,isLock:0,roomType:'lumen15',roomName:'Lumen Circuit'}):
      c.joinRoom(identity))
    if(stopped)return
    if(!validId(r.roomId)||(!host&&r.roomId!==identity)||r.playerId!==me||r.ownerId!==owner)throw Error('Room mismatch')
    r.onLeave(who=>{
      if(stopped)return
      if(who.playerId===owner||who.playerId===me)fail()
      else disconnect(who.playerId)
    })
    r.onDisconnect(who=>{
      if(stopped)return
      if(who.playerId===me){
        if(recovering)return
        recovering=true;lastActivity=performance.now()
        events.status('国内线路正在重连…')
        if(!host){challenge='';disconnect(owner)}
        const cycle=++recovery,until=lastActivity+11000
        queueMicrotask(()=>void reconnect(r,cycle,until))
      }else if(host)suspend(who.playerId)
      else if(who.playerId===owner){
        ownerAway=true
        events.status('正在等待房主恢复国内连接…')
      }
    })
    r.onDismiss(()=>fail())
    // This event has no player ID. A local join or recovery can fail here,
    // but a late notification must not tear down an already active room.
    r.onJoinFailed?.(()=>{if(!joined||recovering)fail()})
    r.onSendToClientFailed(()=>{
      // Input and state repeat. Leave the room only after the link goes
      // silent, not after one in-flight packet to a departed player fails.
      if(!host&&!stopped&&!recovering&&!active)fail()
    })
    r.onRecvFromClient(({roomId,sendPlayerId:id,msg})=>{
      if(stopped||(!active&&!challenge)||roomId!==r.roomId||!validId(id)||id===me||(!host&&id!==owner))return
      if(host&&!links.has(id))connect(id)
      const link=links.get(id)
      const packet=decoders.get(id)?.(msg)
      if(!object(packet)||typeof packet.t!=='string')return
      if(host&&link&&packet.t==='probeRoom'){
        if(typeof packet.challenge==='string'&&/^[0-9a-f]{32}$/.test(packet.challenge)){
          send([id],{t:'roomReady',challenge:packet.challenge})
          requestResume(id)
        }
        return
      }
      if(host){
        const pause=paused.get(id)
        if(pause&&(packet.t!=='join'||packet.resume!==pause.nonce))return
        if(!pause&&packet.resume!==undefined)return
      }
      if(!host&&challenge&&packet.t==='roomReady'&&packet.challenge===challenge){
        const first=!active
        challenge='';active=true;lastActivity=performance.now()
        clearTimeout(timeout)
        if(first)events.opened()
        connect(owner)
        return
      }
      if(!link)return
      lastActivity=performance.now()
      if(!host){
        if(packet.t==='welcome'||packet.t==='reject')pendingJoin=undefined
        if(ownerAway){ownerAway=false;events.status('')}
      }
      events.packet(link,packet)
    })
    // Some SDKs announce local readiness via onConnect before onJoin,
    // or only onConnect after reconnect. Install the receiver first so a
    // synchronous challenge response cannot be missed.
    r.onJoin(enter)
    r.onConnect?.(who=>{
      if(who?.playerId===undefined||who.playerId===me)enter({playerId:me})
      else if(host&&paused.has(who.playerId))requestResume(who.playerId)
    })
  }
  void start().catch(()=>fail())
  return stop
}
