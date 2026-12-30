import type {Events,Link} from './link.ts'

export type Route='direct'|'domestic'|'relay'
type Start=(events:Events)=>()=>void
type Path={route:Route,start:Start,stop?:()=>void,started:boolean,ready:boolean,error?:string,links:Set<Link>}
const directWait=3500,domesticWait=7500

// Keep the backup's 75 s cold-start allowance plus time for the welcome.
// Deployments without the domestic path retain the original 82 s ceiling.
export const relayJoinDeadline=(domestic:boolean)=>domestic?directWait+domesticWait+75000+4000:82000

export function openDual(host:boolean,events:Events,direct:Start|undefined,relay:Start){
  return openPreferred(host,events,direct,undefined,relay)
}

// Hosts register the same room on all enabled transports so mixed grids
// work. Guests give each preferred route a head start. Only the first live
// link may send a join ticket, even if two channels open in the same turn.
export function openPreferred(host:boolean,events:Events,direct:Start|undefined,domestic:Start|undefined,relay:Start){
  const path=(route:Route,start:Start):Path=>({route,start,started:false,ready:false,links:new Set()})
  const paths:Path[]=[]
  if(direct)paths.push(path('direct',direct))
  if(domestic)paths.push(path('domestic',domestic))
  const backup=path('relay',relay)
  paths.push(backup)
  let disposed=false,opened=false,selected:Path|undefined,latest:Path|undefined
  let timer:ReturnType<typeof setTimeout>|undefined
  function close(p:Path){
    const stop=p.stop
    p.stop=undefined
    p.links.clear()
    stop?.()
  }
  function stop(){
    if(disposed)return
    disposed=true
    clearTimeout(timer)
    for(const p of paths)close(p)
  }
  function fail(message:string,collision=false){
    stop()
    events.fail(message,collision)
  }
  function start(p:Path){
    if(disposed||p.started||selected)return
    const {route}=p
    p.started=true
    const live=()=>!disposed&&p.error===undefined&&(!selected||selected===p)
    const otherReady=()=>paths.some(other=>other!==p&&other.ready)
    const callbacks:Events={
      directMiss(){
        // The signalling server has no host yet. Start the opted-in domestic
        // path now, while direct keeps retrying. A late miss must not skip
        // the domestic window or disturb a connection already in use.
        if(!host&&domestic&&route==='direct'&&live()&&!selected&&p===latest)advance()
      },
      relayJoin(){
        // A still-pending direct or domestic connection can win even after
        // the relay starts. Only the sole remaining route may send early.
        if(!host&&p===backup&&live()&&paths.every(q=>q===p||q.error!==undefined))
          return events.relayJoin?.()
      },
      seal(){
        // A live host can stop new admissions while keeping an existing
        // transport running after it loses its directory registration.
        return host&&live()&&!!events.seal?.()
      },
      opened(){
        if(!live()||p.ready)return
        p.ready=true
        if(!opened){opened=true;events.opened()}
        if(host&&live())events.route?.(route,true)
      },
      connected(link){
        if(p.links.has(link))return
        if(!live()){link.close();return}
        if(!host){
          if(p.links.size){link.close();return}
          selected=p
          clearTimeout(timer)
          for(const other of paths)if(other!==p)close(other)
          if(!live()){link.close();return}
        }
        link.route=route
        p.links.add(link)
        events.connected(link)
      },
      closed(link){
        if(live()&&p.links.delete(link))events.closed(link)
      },
      packet(link,packet){
        if(live()&&p.links.has(link))events.packet(link,packet)
      },
      status(text){
        if(!live())return
        if(host&&p.ready)events.route?.(route,!text)
        if(!live()||(host?otherReady():!selected&&p!==latest))return
        events.status(text)
      },
      fail(reason,collision){
        if(!live())return
        // A cold secondary service can report a collision after the other
        // transport has admitted guests. Never reset an occupied grid.
        if(collision){
          // Only an empty host can re-roll a code. A joining guest must
          // never be turned into a new host by a failed registration.
          if(!host)return fail(reason)
          if(!events.seal?.())return fail(reason,true)
        }
        p.error=reason
        p.ready=false
        const links=[...p.links]
        close(p)
        for(const link of links)if(!disposed)events.closed(link)
        if(disposed)return
        if(host)events.route?.(route,false)
        if(disposed)return
        if(selected||paths.every(other=>other.error!==undefined)){
          fail(selected?reason:backup.error||reason)
        }else if(!host){
          // A late error on a previous attempt must not cut short the
          // current attempt's head start.
          if(p===latest)advance()
        }else if(otherReady()){
          if(collision)return events.status('另一条线路房间号冲突，已保留当前连接，请勿继续分享房间码')
          if(domestic)return events.status('部分线路暂不可用，仍可通过其他线路连接')
          events.status(route==='relay'?'中转暂不可用，当前只接受直连':'直连暂不可用，已启用服务器中转')
        }
      }
    }
    let handle:()=>void
    try{handle=p.start(callbacks)}
    catch{callbacks.fail('无法启动联机线路，请检查网络');return}
    if(live())p.stop=handle
    else handle()
  }
  function advance(){
    if(disposed||selected)return
    clearTimeout(timer)
    const p=paths.find(candidate=>!candidate.started)
    if(!p)return
    latest=p
    // Arm before start(): explicit failures can advance synchronously.
    if(p!==backup)timer=setTimeout(advance,p.route==='direct'?directWait:domesticWait)
    if(p.route==='domestic')events.status(direct?'直连未建立，正在尝试国内中转…':'正在通过国内中转连接…')
    if(p===backup)events.status(domestic?'国内中转未建立，正在尝试备用中转…':
      direct?'直连未建立，正在尝试中转…':'正在通过服务器中转…')
    start(p)
  }
  // Defer startup so synchronous capability failures cannot orphan an
  // attempt if the room is cancelled or assigned a new code immediately.
  queueMicrotask(()=>{
    if(host)for(const p of paths.slice().reverse())start(p)
    else advance()
  })
  return stop
}

export function directSupport(){
  if(typeof RTCPeerConnection!=='function')return '接口不可用'
  let pc:RTCPeerConnection|undefined
  try{
    pc=new RTCPeerConnection({iceServers:[]})
    pc.createDataChannel('check').close()
    return ''
  }catch{return pc?'数据通道受限':'连接被阻止'}
  finally{pc?.close()}
}
