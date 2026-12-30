import type { DataConnection, Peer } from 'peerjs'
import {object,randomKey,type PublicRoutes} from './net-protocol.ts'
import {allowGobe,directoryHost,onlineHost,relayHost} from './endpoint.ts'
import {directSupport,openPreferred,type Route} from './transport.ts'
import {openGobe} from './gobe-link.ts'
import {assisted,assistedLink} from './companion.ts'
import {openLan} from './lan-link.ts'

export type Packet=Record<string,unknown>
type DomesticScope={kind:'public';routes?:PublicRoutes}|{kind:'quick';key:string}
export type DomesticRoomProof={kind:'public'|'quick';owner?:string;match?:string}
export type Link={
  route?:Route,quickKey?:string,joinSent?:boolean,send:(p:Packet)=>void,close:()=>void
  sendGroup?:(links:Link[],p:Packet,transient?:boolean)=>void
}
export type Events={
  seal?:()=>boolean
  directMiss?:()=>void
  relayJoin?:()=>Packet|undefined
  publicRoutes?:(routes:PublicRoutes)=>void
  route?:(type:Route,available:boolean)=>void
  opened:()=>void, connected:(link:Link)=>void, closed:(link:Link)=>void
  packet:(link:Link,p:Packet)=>void, fail:(message:string,collision?:boolean)=>void
  status:(message:string)=>void
}

// The local helper can serve the bare root as well as a QR/invitation URL.
// Ignore LAN hints on HTTPS Pages, which cannot host the relay.
export function networkMode():'lan'|'rtc'|'online'{
  if(onlineHost()||location.protocol!=='http:')return 'online'
  const lan=new URLSearchParams(location.search).get('lan')
  if(lan==='rtc')return 'rtc'
  const local=/^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(location.hostname)
  return lan==='1'||location.port==='4177'&&(local||location.hostname==='localhost')?'lan':'online'
}

async function fingerprint(input:string){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}

// The registry and the in-game join use separate digests. A quick guest
// knows the group key but cannot produce the host's registration proof.
export async function domesticBinding(code:string,host:boolean,credential:string|undefined,scope:DomesticScope):
  Promise<{proof:DomesticRoomProof;quickKey?:string}>{
  const {kind}=scope
  if(!host&&kind==='public')return {proof:{kind}}
  const match=scope.kind==='quick'?scope.key:''
  if((kind==='quick'&&!/^[a-f0-9]{32}$/.test(match))||(host&&(!credential||!/^[a-f0-9]{32}$/.test(credential))))
    throw Error('Missing room identity')
  const input=host?`gobe-host-v1:${kind}:${code}:${match}:${credential}`:`gobe-guest-v1:${code}:${match}`
  const value=await fingerprint(input)
  const proof=host?{kind,owner:value}:{kind,match:value}
  return {proof,quickKey:match?await fingerprint(`gobe-join-v1:${code}:${match}`):undefined}
}

function domesticLink(code:string,host:boolean,events:Events,credential?:string,scope?:DomesticScope){
  if(!scope)return openGobe(code,host,events)
  let stopped=false,close:(()=>void)|undefined
  void domesticBinding(code,host,credential,scope).then(({proof,quickKey})=>{
    if(!stopped)close=openGobe(code,host,{...events,connected(link){
      link.quickKey=quickKey
      events.connected(link)
    }},proof)
  }).catch(()=>{if(!stopped)events.fail('无法核验国内房间身份')})
  return ()=>{stopped=true;close?.()}
}

// Only start a connection on an explicit Create/Join.
export function openLink(code:string,host:boolean,events:Events,credential?:string,scope?:DomesticScope){
  const mode=networkMode()
  if(mode==='lan'&&assisted())return assistedLink(code,host,events)
  if(mode==='lan')return openLan(code,host,events,'',credential)
  const server=onlineHost()
  if(server)return openLan(code,host,events,server,credential)
  const relay=mode==='online'?relayHost():''
  if(relay){
    const routes=!host&&scope?.kind==='public'?scope.routes:undefined
    const rtc=routes==='relay'||routes==='domestic+relay'||directSupport()?undefined:(e:Events)=>openDirect(code,host,e,false,true)
    // Only a combined lobby and relay verify room ownership together.
    // An external relay gets a fresh room key, never the lobby credential.
    const owner=relay===directoryHost()?credential:undefined
    const domestic=routes!=='relay'&&routes!=='direct+relay'&&allowGobe()?(e:Events)=>domesticLink(code,host,e,credential,scope):undefined
    // Publish configuration only. A slow channel is still an available option.
    if(host&&scope?.kind==='public'&&(!rtc||!domestic))
      events.publicRoutes?.(rtc?'direct+relay':domestic?'domestic+relay':'relay')
    return openPreferred(host,events,rtc,domestic,e=>openLan(code,host,e,relay,owner,true))
  }
  return openDirect(code,host,events,mode==='rtc')
}

export function openDirect(code:string,host:boolean,events:Events,lan:boolean,onlyDirect=false){
  const room='lumen09-'+code
  const ends=new Set<DataConnection>()
  let cancelDial:(()=>void)|undefined
  let peer:Peer|undefined,disposed=false,registered=false,dialing=false
  let reconnectAt=0,disconnectSince=0
  const created=performance.now()
  const timers=new Set<number>()
  function later(fn:()=>void,ms:number){
    const t=window.setTimeout(()=>{timers.delete(t);if(!disposed)fn()},ms)
    timers.add(t)
    return t
  }
  function attach(c:DataConnection){
    if(disposed || ends.size>=8 || c.serialization!=='json'){c.close();return}
    ends.add(c)
    let opened=false,closed=false,received=performance.now(),period=received,packets=0
    const close=()=>{
      if(closed)return
      closed=true
      ends.delete(c)
      if(!host){dialing=false;cancelDial=undefined}
      try{c.close()}catch{}
      if(!disposed && opened)events.closed(link)
      if(!host)reconnectAt=performance.now()+800
    }
    if(!host)cancelDial=close
    const link:Link={close,send(packet){
      if(!c.open||closed||disposed)return
      if(c.dataChannel?.bufferedAmount>512*1024){close();return}
      try{c.send(packet)}catch{close()}
    }}
    const timeout=()=>{
      if(closed||disposed)return
      if(performance.now()-received>(opened?10500:15000))close()
      else later(timeout,1000)
    }
    c.on('close',close)
    c.on('error',close)
    c.on('open',()=>{
      if(closed||disposed){c.close();return}
      if(!host)cancelDial=undefined
      opened=true
      received=performance.now()
      events.connected(link)
    })
    c.on('data',raw=>{
      if(!opened||closed||disposed)return
      const now=performance.now()
      if(now-period>1000){period=now;packets=0}
      if(++packets>140 || !object(raw) || typeof raw.t!=='string'){close();return}
      try{if(JSON.stringify(raw).length>16384){close();return}}catch{close();return}
      received=now
      events.packet(link,raw)
    })
    later(timeout,1000)
  }
  function dial(){
    if(!peer || disposed || host || dialing || !peer.open || ends.size)return
    dialing=true
    try{attach(peer.connect(room,{serialization:'json',reliable:true}))}
    catch{dialing=false;reconnectAt=performance.now()+1200}
  }
  const pulse=window.setInterval(()=>{
    if(disposed)return
    const now=performance.now()
    if(!registered && now-created>16000){
      events.fail(lan?'未连接局域网服务，请从电脑分享的地址进入':'公网信令超时，同一 Wi-Fi 可从电脑分享的局域网网址加入')
      return
    }
    if(!peer || peer.destroyed)return
    if(peer.disconnected){
      if(!disconnectSince)disconnectSince=now
      if(now>reconnectAt){
        reconnectAt=now+3000
        try{peer.reconnect()}catch{}
      }
    }else if(!host && now>reconnectAt)dial()
  },700)
  async function start(){
    try{
      const {Peer}=await import('peerjs')
      if(disposed)return
      peer=new Peer(host?room:'lumen09-p-'+randomKey(),lan?{
        host:location.hostname,port:Number(location.port)||80,secure:false,path:'/lumen/',config:{iceServers:[]}
      }:onlyDirect?{
        // With an explicit fallback, prevent PeerJS defaults from relaying
        // a nominally direct race via a third-party TURN server.
        secure:true,config:{iceServers:[{urls:'stun:stun.l.google.com:19302'}]}
      }:{secure:true})
      peer.on('open',()=>{
        if(disposed)return
        if(!registered)events.opened()
        else if(disconnectSince)events.status('')
        registered=true
        disconnectSince=0
        dial()
      })
      peer.on('connection',c=>{
        if(!host || disposed)c.close()
        else attach(c)
      })
      peer.on('call',c=>c.close())
      peer.on('disconnected',()=>{
        if(!disposed&&host&&registered)events.status('信令暂时中断，正在恢复新成员加入功能')
      })
      peer.on('error',error=>{
        if(disposed)return
        if(error.type==='unavailable-id'){
          events.fail('该房间号已被使用，请重试',host&&!registered)
        }else if(error.type==='peer-unavailable'){
          // EXPIRE is a peer-level error in PeerJS. Without explicitly
          // removing this pending channel, ends.size blocks every retry.
          if(host)return
          cancelDial?.()
          dialing=false
          if(!ends.size)reconnectAt=performance.now()+1500
          events.status('未找到房主，正在重试。请核对房间码和联机方式')
          if(!ends.size)events.directMiss?.()
        }else if(error.type==='browser-incompatible'){
          events.fail('直连不可用，请从网络诊断检查中转或使用局域网转发')
        }else if(peer?.destroyed||!registered){
          events.fail(lan?'请从同一局域网的分享地址进入':'公网信令连接失败，请检查网络或使用局域网转发')
        }
      })
    }catch{if(!disposed)events.fail('浏览器无法建立联机通道，请检查 WebRTC 和网络设置')}
  }
  void start()
  return ()=>{
    disposed=true
    clearInterval(pulse)
    for(const t of timers)clearTimeout(t)
    for(const c of ends)try{c.close()}catch{}
    peer?.destroy()
  }
}
