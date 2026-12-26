// Local WebSocket relay and optional WebRTC signalling for a trusted LAN.
import {randomBytes} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import {WebSocket,WebSocketServer} from 'ws'

const room=/^lumen09-\d{6}$/
const guest=/^lumen09-p-[0-9a-f]{32}$/
const privateIP=/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/
const ipNumber=ip=>ip.split('.').reduce((n,i)=>(n<<8)|Number(i),0)
const ipv4=ip=>ip?.replace(/^::ffff:/,'')

function localRequest(req){
  const local=ipv4(req.socket.localAddress)
  const remote=ipv4(req.socket.remoteAddress)
  const port=req.socket.localPort
  const loopback=local==='127.0.0.1'||local==='::1'
  const ipHost=local==='::1'?'[::1]':local
  const host=req.headers.host
  if(host!==ipHost+':'+port && !(loopback && host==='localhost:'+port))return false
  if(req.headers.origin!=='http://'+host)return false
  if(loopback)return local===remote
  if(!privateIP.test(local)||!privateIP.test(remote))return false
  return Object.values(networkInterfaces()).some(ips=>ips?.some(n=>
    n.address===local && ((ipNumber(remote)^ipNumber(local))&ipNumber(n.netmask))===0))
}

function validPayload(type,p){
  if(p?.type!=='data'||typeof p.connectionId!=='string'||p.connectionId.length>128)return false
  if(type==='CANDIDATE')return typeof p.candidate?.candidate==='string'
  if(type!=='OFFER' && type!=='ANSWER')return false
  if(type==='OFFER' && p.serialization!=='json')return false
  return p.sdp?.type===type.toLowerCase() && typeof p.sdp.sdp==='string'
}

// Only the host simulates races. This relay forwards opaque JSON game packets
// between each guest and its own host, binding the source to the socket.
function createRelay(){
  const rooms=new Map(),sockets=new Set()
  const send=(ws,message)=>{
    if(ws?.readyState!==WebSocket.OPEN)return
    if(ws.bufferedAmount>512*1024)return ws.terminate()
    ws.send(JSON.stringify(message))
  }
  function end(ws,type){
    send(ws,{type})
    ws.close()
  }
  function pause(r){
    r.host=null
    r.expires=Date.now()+18000
    // Both sides must create fresh Links on resume. The room layer restores
    // each guest's seat from the ticket it kept in the same browser tab.
    for(const ws of r.guests.values())end(ws,'retry')
    r.guests.clear()
  }
  function connect(ws){
    sockets.add(ws)
    const created=Date.now()
    let r,id=0,alive=true,period=created,budget=120
    ws.on('error',()=>ws.terminate())
    ws.on('pong',()=>{alive=true})
    ws.on('close',()=>{
      sockets.delete(ws)
      if(!r)return
      if(r.host===ws)pause(r)
      if(r.guests.get(id)===ws){
        r.guests.delete(id)
        send(r.host,{type:'leave',id})
      }
    })
    function enter({type,code,key,session}){
      if(typeof code!=='string'||!/^\d{6}$/.test(code))return ws.close(1008)
      const existing=rooms.get(code)
      // A reconnect cannot deliver the guest's ticket to a newly created
      // room with the same public code. Only the host holds the private key.
      if(session!==undefined && existing?.session!==session)return end(ws,'ended')
      if(type==='host'){
        if(typeof key!=='string'||!/^[0-9a-f]{32}$/.test(key))return ws.close(1008)
        if(existing){
          if(!session||existing.key!==key)return end(ws,'taken')
          if(existing.host){
            existing.host.terminate()
            pause(existing)
          }
          r=existing
        }else{
          if(rooms.size>=24)return end(ws,'busy')
          r={code,key,session:randomBytes(16).toString('hex'),guests:new Map(),next:0}
          rooms.set(code,r)
        }
        r.host=ws
      }else if(type==='join'){
        if(!existing)return end(ws,'missing')
        if(existing.host?.readyState!==WebSocket.OPEN)return end(ws,'retry')
        if(existing.guests.size>=8)return end(ws,'busy')
        r=existing
        id=++r.next
        r.guests.set(id,ws)
        send(r.host,{type:'enter',id})
      }else return ws.close(1008)
      send(ws,{type:'ready',session:r.session})
    }
    ws.on('message',(data,binary)=>{
      if(ws.readyState!==WebSocket.OPEN)return
      const now=Date.now()
      if(now-period>=1000){period=now;budget=id?120:360}
      if(binary||--budget<0)return ws.close(1008)
      let msg
      try{msg=JSON.parse(data.toString())}catch{return ws.close(1007)}
      if(!msg||typeof msg.type!=='string')return ws.close(1008)
      if(!r)return enter(msg)
      const host=r.host===ws
      if(!host && r.guests.get(id)!==ws)return ws.close(1008)
      if(host && msg.type==='close'){
        rooms.delete(r.code)
        for(const client of r.guests.values())end(client,'ended')
        r.guests.clear()
        r.host=null
        return ws.close()
      }
      if(host && msg.type==='drop')return r.guests.get(msg.id)?.close()
      const {packet}=msg
      if(msg.type!=='packet'||typeof packet?.t!=='string')return ws.close(1008)
      if(host)send(r.guests.get(msg.id),{type:'packet',packet})
      else send(r.host,{type:'packet',id,packet})
    })
    const heartbeat=setInterval(()=>{
      if(!alive || (!r && Date.now()-created>=5000))return ws.terminate()
      if(ws.readyState!==WebSocket.OPEN)return ws.terminate()
      alive=false
      ws.ping()
      // Browser WebSockets cannot observe native pings. This also lets
      // them detect a silent loss of the route to the sharing computer.
      if(r)send(ws,{type:'pulse'})
    },3500)
    heartbeat.unref()
    ws.once('close',()=>clearInterval(heartbeat))
  }
  const sweep=setInterval(()=>{
    for(const [code,r] of rooms)if(!r.host && Date.now()>r.expires)rooms.delete(code)
  },1000)
  sweep.unref()
  return {connect,get size(){return sockets.size},stop(){clearInterval(sweep);rooms.clear()}}
}

export function attachSignal(service){
  const hub=new WebSocketServer({noServer:true,maxPayload:32768,perMessageDeflate:false})
  const peers=new Map()
  const relay=createRelay()
  function send(peer,message){
    const ws=peer?.socket
    if(ws?.readyState!==WebSocket.OPEN)return
    if(ws.bufferedAmount>128*1024)return ws.terminate()
    ws.send(JSON.stringify(message))
  }
  function unlink(peer,other){
    if(peer.links.delete(other)){
      other.links.delete(peer)
      send(other,{type:'LEAVE',src:peer.id})
    }
  }
  function connect(socket,id){
    socket.on('error',()=>socket.terminate())
    if(peers.has(id)){
      socket.send(JSON.stringify({type:'ID-TAKEN'}))
      socket.close()
      return
    }
    const peer={id,socket,links:new Set(),alive:true,budget:160}
    peers.set(id,peer)
    socket.on('close',()=>{
      peers.delete(id)
      for(const other of peer.links)unlink(peer,other)
    })
    socket.on('pong',()=>{peer.alive=true})
    socket.on('message',(data,binary)=>{
      if(binary||--peer.budget<0)return socket.close(1008)
      let message
      try{message=JSON.parse(data.toString())}catch{return socket.close(1007)}
      const {type,dst,payload}=message??{}
      if(type==='HEARTBEAT')return
      const other=peers.get(dst)
      if(type==='LEAVE' && other)return unlink(peer,other)
      if(!validPayload(type,payload))return
      // Only a guest can initiate a connection, and only to one room.
      // The sender is bound to the socket, regardless of a supplied src.
      if(type==='OFFER' && guest.test(id) && room.test(dst)){
        if(!other)return send(peer,{type:'EXPIRE',src:dst})
        for(const prev of peer.links)if(prev!==other)unlink(peer,prev)
        peer.links.add(other)
        other.links.add(peer)
      }else if(type==='OFFER'||!peer.links.has(other))return
      send(other,{type,src:id,dst,payload})
    })
    send(peer,{type:'OPEN'})
  }
  function upgrade(req,socket,head){
    if(!localRequest(req)){
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    let url
    try{url=new URL(req.url,'http://localhost')}catch{return socket.destroy()}
    if(req.url==='/lumen/relay' && relay.size<48){
      hub.handleUpgrade(req,socket,head,relay.connect)
      return
    }
    const id=url.searchParams.get('id')
    if(url.pathname!=='/lumen/peerjs'||url.searchParams.get('key')!=='peerjs'||
      !(room.test(id)||guest.test(id))||peers.size>=48){
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
      return
    }
    hub.handleUpgrade(req,socket,head,ws=>connect(ws,id))
  }
  const timer=setInterval(()=>{
    for(const peer of peers.values()){
      if(!peer.alive)peer.socket.terminate()
      else{
        peer.alive=false
        peer.budget=160
        peer.socket.ping()
      }
    }
  },15000)
  timer.unref()
  function stop(){
    service.off('upgrade',upgrade)
    service.off('close',stop)
    clearInterval(timer)
    relay.stop()
    for(const socket of hub.clients)socket.terminate()
    hub.close()
  }
  service.on('upgrade',upgrade)
  service.once('close',stop)
  return stop
}
