import type {Events,Link,Packet} from './link.ts'
import {object,randomKey} from './net-protocol.ts'

// One WebSocket per browser, one virtual Link per opponent on the host.
// Nothing on this path imports PeerJS at runtime or needs an ICE server.
export function openLan(code:string,host:boolean,events:Events,server='',credential?:string,dual=false){
  const url=(server||location.protocol+'//'+location.host).replace(/^http/,'ws')+'/lumen/relay'
  const key=host?(credential??randomKey()):undefined
  const links=new Map<number,Link>()
  let session:string|undefined,socket:WebSocket|undefined
  let stopped=false,retryAt=0,last=0,waiting:number|undefined=performance.now()

  const started=performance.now()
  let slow=false,firstMissing=0,joinSent=false
  function send(msg:Packet){
    if(stopped||socket?.readyState!==WebSocket.OPEN)return
    if(socket.bufferedAmount>512*1024){lost(socket);return}
    try{socket.send(JSON.stringify(msg))}catch{lost(socket)}
  }
  function lost(ws:WebSocket){
    if(stopped || ws!==socket)return
    socket=undefined
    retryAt=performance.now()+850
    if(session && waiting===undefined)waiting=performance.now()
    ws.close()
    // The previous host might already have the ticket. Without a confirmed
    // session, retrying by public code could hand it to a replacement host.
    if(joinSent&&!session){
      stopped=true
      clearInterval(pulse)
      return events.fail('入房确认中断，请重新加入')
    }
    const old=[...links.values()]
    links.clear()
    for(const link of old)events.closed(link)
    if(host && session)events.status('连接中断，正在恢复房间…')
  }
  function add(id:number){
    if(links.has(id))return
    const link:Link={route:'relay',joinSent,
      send(packet){if(links.get(id)===link)send({type:'packet',id,packet})},
      close(){
        if(links.get(id)!==link)return
        if(host){
          links.delete(id)
          send({type:'drop',id})
          events.closed(link)
        }else if(socket)lost(socket)
      }
    }
    links.set(id,link)
    events.connected(link)
  }
  function receive(ws:WebSocket,msg:Packet){
    switch(msg.type){
      case 'ready':{
        if(typeof msg.session!=='string'||!msg.session||waiting===undefined)return
        const first=!session
        session=msg.session
        waiting=undefined
        if(host){
          if(first)events.opened()
          else events.status('')
        }else add(0)
        return
      }
      case 'taken':return events.fail('该房间号已被使用，请重试',host&&!session)
      case 'ended':return events.fail('房间已关闭，请重新建房')
      case 'missing':
        joinSent=false
        // A direct host can announce its code before the relay has woken up.
        if(dual&&!session){
          // A cold service can receive the guest before the host, even
          // after the initial handshake has already taken tens of seconds.
          const now=performance.now()
          firstMissing||=now
          if(now-firstMissing<5500)return lost(ws)
        }
        return events.fail(server?'未找到房间，请核对房间码':'未找到房间，请核对房间码和电脑分享地址')
      case 'busy':return events.fail('当前连接较多，请稍后重试')
      case 'retry':joinSent=false;return lost(ws)
      case 'pulse':return
    }
    const id=host?msg.id:0
    if(waiting!==undefined || typeof id!=='number'||!Number.isSafeInteger(id))return
    if(host && msg.type==='enter')return add(id)
    const link=links.get(id)
    if(!link)return
    if(host && msg.type==='leave'){
      links.delete(id)
      events.closed(link)
    }
    if(msg.type==='packet' && object(msg.packet) && typeof msg.packet.t==='string'){
      events.packet(link,msg.packet)
    }
  }
  function dial(){
    last=performance.now()
    let ws:WebSocket
    try{ws=new WebSocket(url)}
    catch{events.fail(server?'无法连接比赛服务器':'浏览器无法连接局域网，请从电脑分享的网址进入');return}
    socket=ws
    ws.onopen=()=>{
      if(ws!==socket)return
      joinSent=false
      send({type:host?'host':'join',code,key,session})
      // The relay handles frames in order and only forwards after admission.
      // Keep reconnects behind the server's session check and wait for ready
      // before exposing the link to the room, even for a pipelined join.
      if(ws!==socket||host||session||!dual)return
      const packet=events.relayJoin?.()
      if(packet){
        joinSent=true
        send({type:'packet',id:0,packet})
      }
    }
    ws.onmessage=e=>{
      if(ws!==socket||stopped)return
      last=performance.now()
      let msg:unknown
      try{msg=JSON.parse(e.data)}catch{return lost(ws)}
      if(object(msg))receive(ws,msg)
    }
    ws.onclose=()=>lost(ws)
  }
  const pulse=setInterval(()=>{
    const now=performance.now()
    if(dual&&!session&&!slow&&now-started>6500){
      slow=true
      events.status('中转服务可能正在唤醒，首次连接约需 1 分钟，可取消')
    }
    if(waiting!==undefined && now-waiting>(session?16500:dual?75000:8500)){
      events.fail(server?'比赛服务器连接超时，请检查网络':'局域网连接超时，请检查分享窗口和 Wi-Fi')
    }else if(!socket && now>retryAt)dial()
    else if(socket && now-last>(dual&&!session?70000:9000))lost(socket)
  },400)
  queueMicrotask(()=>{if(!stopped)dial()})
  return ()=>{
    stopped=true
    clearInterval(pulse)
    links.clear()
    if(host && socket?.readyState===WebSocket.OPEN)socket.send('{"type":"close"}')
    socket?.close()
    socket=undefined
  }
}
