import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {attachSignal} from '../signal.mjs'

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
  return {open,join}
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
