// Private-network signaling only. Race data uses WebRTC between the browsers.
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

export function attachSignal(service){
  const hub=new WebSocketServer({noServer:true,maxPayload:32768,perMessageDeflate:false})
  const peers=new Map()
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
    for(const socket of hub.clients)socket.terminate()
    hub.close()
  }
  service.on('upgrade',upgrade)
  service.once('close',stop)
  return stop
}
