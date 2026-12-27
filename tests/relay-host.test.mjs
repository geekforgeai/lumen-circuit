import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {WebSocket} from 'ws'
import {createGameServer} from '../server/http.mjs'
import {openLink} from '../src/link.ts'
import {probeRelay} from '../src/relay-probe.ts'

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
