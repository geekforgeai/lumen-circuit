import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {WebSocket} from 'ws'
import {createGameServer} from '../server/http.mjs'
import {openLink} from '../src/link.ts'
import {openLan} from '../src/lan-link.ts'
import {probeRelay} from '../src/relay-probe.ts'

test('early joins retry known misses, but never replay an unconfirmed ticket to a reused code',async t=>{
  const sockets=[],failures=[],links=[]
  const original=Object.getOwnPropertyDescriptor(globalThis,'WebSocket')
  class Socket{
    static OPEN=1
    readyState=1
    sent=[]
    constructor(){sockets.push(this)}
    send(data){this.sent.push(JSON.parse(data))}
    receive(msg){this.onmessage({data:JSON.stringify(msg)})}
    close(){this.readyState=3}
  }
  Object.defineProperty(globalThis,'WebSocket',{configurable:true,value:Socket})
  t.after(()=>Object.defineProperty(globalThis,'WebSocket',original))
  let now=1
  t.mock.method(performance,'now',()=>now)
  t.mock.timers.enable({apis:['setInterval']})
  const retry=()=>{now+=1200;t.mock.timers.tick(1200)}
  const open=()=>openLan('123456',false,{
    relayJoin:()=>({t:'join',key:'ticket'}),connected:l=>links.push(l),closed(){},
    fail:reason=>failures.push(reason)
  },'https://relay.example.com',undefined,true)
  const dial=()=>{
    const socket=sockets.at(-1)
    socket.onopen()
    assert.deepEqual(socket.sent.map(p=>p.type),['join','packet'])
    return socket
  }
  const stop=open()
  await Promise.resolve()
  for(const type of ['missing','retry']){
    dial().receive({type})
    retry()
  }
  assert.equal(sockets.length,3)
  dial().receive({type:'ready',session:'confirmed'})
  assert.equal(links[0].joinSent,true)
  sockets.at(-1).onclose()
  retry()
  const resumed=sockets.at(-1)
  resumed.onopen()
  assert.deepEqual(resumed.sent,[{type:'join',code:'123456',session:'confirmed'}])
  resumed.receive({type:'ready',session:'confirmed'})
  assert.equal(links[1].joinSent,false)
  assert.deepEqual(failures,[])
  stop()
  const cancel=open()
  await Promise.resolve()
  const unconfirmed=dial()
  unconfirmed.onclose()
  retry()
  assert.equal(failures.length,1)
  assert.equal(sockets.at(-1),unconfirmed)
  cancel()
})

test('an external relay only handles game sockets and never receives the lobby owner token',async t=>{
  const game='https://race.example.com'
  const relay='https://relay.example.com'
  const site=new URL('http://127.0.0.1')
  const server=createGameServer({site,origins:new Set([game])},'<head></head>','relay')
  t.after(()=>server.close())
  server.service.listen(0,'127.0.0.1')
  await once(server.service,'listening')
  site.port=String(server.service.address().port)
  const target=site.origin.replace('http:','ws:')+'/lumen/relay'
  assert.equal((await fetch(site.origin+'/healthz')).status,200)
  for(const path of ['/','/lumen/directory']){
    const res=await fetch(site.origin+path,{method:path==='/'?'GET':'POST',headers:{Origin:game}})
    assert.equal(res.status,404)
  }
  await assert.rejects(once(new WebSocket(target,{origin:'https://unrelated.example.com'}),'open'),/403/)

  // Substitute loopback only at the socket boundary. Keep the real relay,
  // client routing and origin check. Never print keys in assertion errors.
  const credential=randomBytes(16).toString('hex')
  let meta=relay,usedLobbyKey=false,registrations=0
  const globals={
    location:new URL(game+'/?relay=https://unrelated.example.com'),
    document:{querySelector(q){
      if(q.includes('lumen-lobby'))return {content:'self'}
      if(q.includes('lumen-relay'))return {content:meta}
      return null
    }},
    WebSocket:class extends WebSocket{
      constructor(url){
        assert.equal(url,meta.replace('https:','wss:')+'/lumen/relay')
        super(target,{origin:game})
      }
      send(data){
        const m=JSON.parse(data)
        if(m.type==='host'){
          registrations++
          usedLobbyKey=m.key===credential
        }
        super.send(data)
      }
    }
  }
  for(const [key,value] of Object.entries(globals)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key])
  }
  assert.ok(Number.isFinite(await probeRelay(relay,new AbortController().signal)))
  async function host(code){
    const {promise,resolve,reject}=Promise.withResolvers()
    const stop=openLink(code,true,{
      opened:resolve,fail:reason=>reject(Error(reason)),
      connected(){},closed(){},packet(){},status(){}
    },credential)
    try{await promise}finally{stop()}
  }
  await host('418352')
  assert.equal(registrations,1)
  assert.equal(usedLobbyKey,false)
  meta=game
  await host('527413')
  assert.equal(registrations,2)
  assert.equal(usedLobbyKey,true,'a same-origin relay still binds the room to the directory owner')
})
