import type {Events,Link} from './link.ts'

type Route='direct'|'relay'
type Start=(events:Events)=>()=>void
type Path={start:Start,stop?:()=>void,started:boolean,ready:boolean,error:string,links:Set<Link>}

// A room can have direct and relayed guests at the same time. The host
// registers the same room on both transports. Only one transport may ever
// send a guest's join ticket, even if two channels open in the same turn.
export function openDual(host:boolean,events:Events,direct:Start|undefined,relay:Start){
  const path=(start:Start):Path=>({start,started:false,ready:false,error:'',links:new Set()})
  const paths={relay:path(relay),direct:direct?path(direct):undefined}
  let disposed=false,opened=false,selected:Route|undefined
  let timer:ReturnType<typeof setTimeout>|undefined
  function close(p?:Path){
    if(!p)return
    const stop=p.stop
    p.stop=undefined
    p.links.clear()
    stop?.()
  }
  function stop(){
    if(disposed)return
    disposed=true
    clearTimeout(timer)
    close(paths.direct);close(paths.relay)
  }
  function fail(message:string,collision=false){
    stop()
    events.fail(message,collision)
  }
  function start(route:Route){
    const p=paths[route]
    if(!p||disposed||p.started||selected)return
    const other=paths[route==='relay'?'direct':'relay']
    p.started=true
    const live=()=>!disposed&&!p.error&&(!selected||selected===route)
    const handle=p.start({
      opened(){
        if(!live())return
        p.ready=true
        if(!opened){opened=true;events.opened()}
        if(host)events.route?.(route,true)
      },
      connected(link){
        if(!live()){link.close();return}
        if(!host&&!selected){
          selected=route
          clearTimeout(timer)
          close(other)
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
        if(host&&other?.ready||!host&&!selected&&route==='direct'&&paths.relay.started)return
        events.status(text)
      },
      fail(reason,collision){
        if(!live())return
        // A cold secondary service can report a collision after the other
        // transport has admitted guests. Never reset an occupied grid.
        if(collision&&(!host||!events.seal?.()))return fail(reason,true)
        p.error=reason
        const links=[...p.links]
        close(p)
        for(const link of links)events.closed(link)
        if(disposed)return
        if(host)events.route?.(route,false)
        if(selected||!other||other.error){
          fail(selected?reason:paths.relay.error||reason)
        }else if(!host&&route==='direct'){
          fallback()
        }else if(host&&other.ready){
          if(collision)return events.status('另一条线路房间号冲突，已保留当前连接，请勿继续分享房间码')
          events.status(route==='relay'?'中转暂不可用，当前只接受直连':'直连暂不可用，已启用服务器中转')
        }
      }
    })
    if(live())p.stop=handle
    else handle()
  }
  function fallback(){
    if(disposed||selected||paths.relay.started)return
    events.status(direct?'直连未建立，正在尝试中转…':'正在通过服务器中转…')
    start('relay')
  }
  // Defer startup so synchronous capability failures cannot orphan an
  // attempt if the room is cancelled or assigned a new code immediately.
  queueMicrotask(()=>{
    if(disposed)return
    if(host){
      start('relay')
      start('direct')
    }else if(direct){
      timer=setTimeout(fallback,3500)
      start('direct')
    }else fallback()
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
