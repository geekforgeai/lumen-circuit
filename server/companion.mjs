import {WebSocket,WebSocketServer} from 'ws'

const controls=new Set(['start','stop','send','drop','opened','connected','closed','packet','fail','status'])
const invalid=4400,missing=4404,timeout=4408,conflict=4409,disconnected=4410,overload=4429

// A LAN-only, one-to-one bridge. A key identifies a waiting computer, never
// a destination supplied on a control packet. There is no outbound dialling.
export function attachCompanion(service,authorize){
  const hub=new WebSocketServer({noServer:true,maxPayload:32768,perMessageDeflate:false})
  const games=new Map(),active=new Set()
  function release(side,code){
    if(!active.delete(side))return
    clearTimeout(side.deadline)
    if(side.key){
      games.delete(side.key)
      side.key=undefined
    }
    const peer=side.peer
    if(peer){
      side.peer=peer.peer=undefined
      release(peer,disconnected)
    }
    if(code&&side.ws.readyState===WebSocket.OPEN)side.ws.close(code)
  }
  function pair(side,{type,role,key}){
    if(type!=='pair'||typeof key!=='string'||!/^[a-f0-9]{32}$/.test(key))return release(side,invalid)
    const game=games.get(key)
    if(role==='game'){
      if(game)return release(side,conflict)
      side.key=key
      games.set(key,side)
      clearTimeout(side.deadline)
      side.deadline=setTimeout(()=>release(side,timeout),120000).unref()
      side.ws.send('{"type":"waiting"}')
      return
    }
    if(role!=='phone')return release(side,invalid)
    if(!game||game.ws.readyState!==WebSocket.OPEN)return release(side,missing)
    if(game.peer)return release(side,conflict)
    clearTimeout(game.deadline)
    clearTimeout(side.deadline)
    game.peer=side
    side.peer=game
    game.ws.send('{"type":"paired"}')
    side.ws.send('{"type":"paired"}')
  }
  function connect(ws){
    const side={ws,alive:true}
    active.add(side)
    side.deadline=setTimeout(()=>release(side,timeout),5000).unref()
    ws.on('close',()=>release(side))
    ws.on('error',()=>release(side))
    ws.on('pong',()=>{side.alive=true})
    let period=Date.now(),packets=0,bytes=0
    ws.on('message',(data,binary)=>{
      if(!active.has(side)||ws.readyState!==WebSocket.OPEN)return
      if(binary)return release(side,1003)
      const now=Date.now()
      if(now-period>=1000){period=now;packets=bytes=0}
      bytes+=data.length
      // A six-player host can emit 5 * 30 state packets per second, plus
      // lobby, ping and checkpoint traffic. Bound both bursts and slow readers.
      if(++packets>360||bytes>2*1024*1024)return release(side,overload)
      let message
      try{message=JSON.parse(data.toString())}catch{return release(side,1007)}
      if(typeof message?.type!=='string')return release(side,invalid)
      if(!side.key&&!side.peer)return pair(side,message)
      if(message.type==='pair')return release(side,conflict)
      if(!side.peer||!controls.has(message.type))return release(side,invalid)
      const other=side.peer.ws
      if(other.readyState!==WebSocket.OPEN)return release(side,disconnected)
      if(other.bufferedAmount>512*1024)return release(side,overload)
      other.send(data,{binary:false})
    })
  }
  function upgrade(req,socket,head){
    if(req.url!=='/lumen/companion')return
    socket.on('error',()=>socket.destroy())
    if(!authorize(req))return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    if(hub.clients.size>=48)return socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n')
    hub.handleUpgrade(req,socket,head,connect)
  }
  const heartbeat=setInterval(()=>{
    for(const side of active){
      if(!side.alive){
        release(side)
        side.ws.terminate()
      }else if(side.ws.readyState===WebSocket.OPEN){
        side.alive=false
        side.ws.ping()
      }
    }
  },10000).unref()
  let stopped=false
  function stop(){
    if(stopped)return
    stopped=true
    service.off('upgrade',upgrade)
    service.off('close',stop)
    clearInterval(heartbeat)
    for(const side of active)release(side)
    for(const ws of hub.clients)ws.terminate()
    hub.close()
  }
  service.on('upgrade',upgrade)
  service.once('close',stop)
  return stop
}
