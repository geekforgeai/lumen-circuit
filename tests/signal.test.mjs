import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {EventEmitter,once} from 'node:events'
import {WebSocket} from 'ws'
import {attachSignal} from '../signal.mjs'
import {networkMode,openLink} from '../src/link.ts'

const room='lumen09-012345'
const guest='lumen09-p-'+'a'.repeat(32)
const offer={type:'data',connectionId:'dc_a',serialization:'json',sdp:{type:'offer',sdp:'v=0'}}
const answer={type:'data',connectionId:'dc_a',sdp:{type:'answer',sdp:'v=0'}}
const candidate={type:'data',connectionId:'dc_a',candidate:{candidate:'candidate:0'}}
const read=async ws=>JSON.parse((await once(ws,'message',{signal:AbortSignal.timeout(2500)}))[0].toString())
const send=(ws,message)=>ws.send(JSON.stringify(message))

async function fixture(t){
  const service=createServer()
  const stop=attachSignal(service)
  t.after(()=>{stop();service.close()})
  service.listen(0,'127.0.0.1')
  await once(service,'listening')
  const host='127.0.0.1:'+service.address().port
  const open=(id,origin='http://'+host)=>new WebSocket(
    'ws://'+host+'/lumen/peerjs?key=peerjs&id='+id+'&token=a&version=1.5.5',{origin})
  const join=async id=>{
    const peer=open(id)
    assert.deepEqual(await read(peer),{type:'OPEN'})
    return peer
  }
  const relay=(origin='http://'+host)=>new WebSocket('ws://'+host+'/lumen/relay',{origin})
  return {open,join,relay,host}
}

test('local signaling rejects foreign origins, invalid IDs and duplicate rooms',async t=>{
  const {join,open}=await fixture(t)
  for(const [id,origin,status] of [[room,'https://other.invalid',403],['another-game',undefined,400]]){
    const [,response]=await once(open(id,origin),'unexpected-response',{signal:AbortSignal.timeout(2500)})
    assert.equal(response.statusCode,status)
    response.destroy()
  }
  await join(room)
  assert.deepEqual(await read(open(room)),{type:'ID-TAKEN'})
})

test('only linked peers exchange data-channel signals with socket-bound identities',async t=>{
  const {join}=await fixture(t)
  const client=await join(guest)
  send(client,{type:'OFFER',dst:room,payload:offer})
  assert.deepEqual(await read(client),{type:'EXPIRE',src:room})
  const host=await join(room)
  send(client,{type:'CANDIDATE',dst:room,payload:candidate})
  send(client,{type:'OPEN',dst:room})
  send(client,{type:'OFFER',dst:room,src:'forged',payload:offer})
  assert.deepEqual(await read(host),{type:'OFFER',dst:room,src:guest,payload:offer})
  send(host,{type:'ANSWER',dst:guest,payload:answer})
  assert.deepEqual(await read(client),{type:'ANSWER',dst:guest,src:room,payload:answer})
  send(client,{type:'CANDIDATE',dst:room,payload:candidate})
  assert.deepEqual(await read(host),{type:'CANDIDATE',dst:room,src:guest,payload:candidate})
  host.close()
  assert.deepEqual(await read(client),{type:'LEAVE',src:room})
  await join(room)
})

test('relay locks rooms and sender identities to local sockets',async t=>{
  const {relay}=await fixture(t)
  const [,response]=await once(relay('https://other.invalid'),'unexpected-response')
  assert.equal(response.statusCode,403)
  response.destroy()
  async function enter(msg){
    const ws=relay()
    await once(ws,'open')
    send(ws,msg)
    return [ws,await read(ws)]
  }
  const code='912643',key='b'.repeat(32)
  const [host,ack]=await enter({type:'host',code,key})
  assert.equal(ack.type,'ready')
  assert.ok(!JSON.stringify(ack).includes(key))
  const {session}=ack
  assert.equal((await enter({type:'join',code:'999999'}))[1].type,'missing')
  assert.equal((await enter({type:'host',code,key:'c'.repeat(32),session}))[1].type,'taken')
  assert.equal((await enter({type:'join',code,session:'stale'}))[1].type,'ended')
  const entered=read(host)
  const [client]=await enter({type:'join',code})
  const {id}=await entered
  const entry2=read(host)
  const [other]=await enter({type:'join',code})
  const {id:otherID}=await entry2
  assert.notEqual(id,otherID)
  const packet={t:'input',data:{frame:60,words:[1]}}
  send(client,{type:'packet',id:otherID,packet})
  assert.deepEqual(await read(host),{type:'packet',id,packet})
  const state={t:'state',round:2}
  send(host,{type:'packet',id:otherID,packet:state})
  assert.deepEqual(await read(other),{type:'packet',packet:state})
  send(client,{type:'close'})
  assert.equal((await once(client,'close'))[0],1008)
  const done=read(other)
  send(host,{type:'close'})
  assert.deepEqual(await done,{type:'ended'})
  const [,newRoom]=await enter({type:'host',code,key})
  assert.notEqual(session,newRoom.session)
  assert.equal((await enter({type:'join',code,session}))[1].type,'ended')
})

test('LAN mode needs no WebRTC and both peers can resume after a lost socket',async t=>{
  const {host}=await fixture(t)
  const sockets=[]
  class BrowserSocket extends WebSocket{
    constructor(url){
      assert.equal(url,'ws://'+host+'/lumen/relay')
      super(url,{origin:'http://'+host})
      sockets.push(this)
    }
  }
  const globals={WebSocket:BrowserSocket,location:{host,hostname:'127.0.0.1',port:'4177',protocol:'http:',search:''}}
  const stops=[]
  t.after(()=>stops.forEach(stop=>stop()))
  for(const [name,value] of Object.entries(globals)){
    const original=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    t.after(()=>original?Object.defineProperty(globalThis,name,original):delete globalThis[name])
  }
  assert.equal(networkMode(),'lan')
  location.search='?lan=rtc'
  assert.equal(networkMode(),'rtc')
  location.search='?lan=1'
  location.protocol='https:'
  assert.equal(networkMode(),'online')
  location.protocol='http:'
  assert.equal(networkMode(),'lan')
  const failures=[]
  function peer(owner){
    const e=new EventEmitter()
    const stop=openLink('854196',owner,{
      opened:()=>e.emit('open'),connected:link=>e.emit('link',link),
      packet:(_,p)=>e.emit('packet',p),closed:()=>e.emit('lost'),
      fail:reason=>failures.push(reason),status:()=>{}
    })
    stops.push(stop)
    return e
  }
  const wait=async(e,event)=>(await once(e,event,{signal:AbortSignal.timeout(6500)}))[0]
  const h=peer(true)
  await wait(h,'open')
  const g=peer(false)
  async function handshake(){
    const [a,b]=await Promise.all([wait(h,'link'),wait(g,'link')])
    const join={t:'join',key:'abc'}
    b.send(join)
    assert.deepEqual(await wait(h,'packet'),join)
    const state={t:'state',data:{frame:123}}
    a.send(state)
    assert.deepEqual(await wait(g,'packet'),state)
  }
  await handshake()
  for(const socket of [sockets[1],sockets[0]]){
    const lost=Promise.all([wait(h,'lost'),wait(g,'lost')])
    socket.terminate()
    await lost
    await handshake()
  }
  assert.deepEqual(failures,[])
})
