import test from 'node:test'
import assert from 'node:assert/strict'
import {once,on} from 'node:events'
import {createServer} from 'node:http'
import {WebSocket} from 'ws'
import {attachCompanion} from '../server/companion.mjs'
import {attachSignal,attachPublicRelay} from '../signal.mjs'

const key='a'.repeat(32)
const join=(role,token=key)=>({type:'pair',role,key:token})
const send=(ws,data)=>ws.send(JSON.stringify(data))
const wait=(ws,event)=>once(ws,event,{signal:AbortSignal.timeout(4000)})
const closed=async ws=>(await wait(ws,'close'))[0]
async function read(ws){
  const [data,binary]=await wait(ws,'message')
  assert.equal(binary,false)
  return JSON.parse(data)
}

async function fixture(t,attach=attachCompanion){
  const service=createServer()
  let origin
  const stop=attach(service,req=>req.headers.origin===origin)
  if(attach===attachCompanion)service.on('upgrade',(req,socket)=>{
    if(req.url!=='/lumen/companion')socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
  })
  t.after(()=>{stop();service.close()})
  service.listen(0,'127.0.0.1')
  await once(service,'listening')
  const host='127.0.0.1:'+service.address().port
  origin='http://'+host
  async function open(options={},path='/lumen/companion'){
    const ws=new WebSocket('ws://'+host+path,{origin,...options})
    await wait(ws,'open')
    return ws
  }
  async function denied(data,code){
    const ws=await open()
    const result=closed(ws)
    send(ws,data)
    assert.equal(await result,code)
  }
  async function waiting(token=key,options){
    const game=await open(options)
    send(game,join('game',token))
    assert.deepEqual(await read(game),{type:'waiting'})
    return game
  }
  async function pair(token=key){
    const game=await waiting(token)
    const phone=await open()
    const replies=Promise.all([read(game),read(phone)])
    send(phone,join('phone',token))
    assert.deepEqual(await replies,[{type:'paired'},{type:'paired'}])
    return {game,phone}
  }
  return {open,denied,waiting,pair,stop,service}
}

test('companion only upgrades the LAN-authorized exact path',async t=>{
  const {open}=await fixture(t)
  await assert.rejects(open({origin:'https://example.invalid'}),/403/)
  await assert.rejects(open({},'/lumen/companion?x=1'),/404/)
  await assert.rejects(open({},'/lumen/relay'),/404/)
})

test('the LAN signal server authorizes same-origin companion links, the public relay never exposes them',async t=>{
  const lan=await fixture(t,attachSignal)
  const online=await fixture(t,attachPublicRelay)
  await assert.rejects(lan.open({origin:'http://localhost'}),/403/)
  await assert.rejects(online.open(),/404/)
  const {game,phone}=await lan.pair()
  send(game,{type:'start'})
  assert.deepEqual(await read(phone),{type:'start'})
})

test('only a computer may reserve a valid key and only one phone may join',async t=>{
  const {denied,pair,waiting}=await fixture(t)
  await denied(join('phone'),4404)
  for(const value of [null,{},join('other'),join('game',''),join('game',key.toUpperCase()),
    join('phone',key+'0'),join('game',[key]),{type:'start'}])await denied(value,4400)
  const pending=await waiting()
  send(pending,join('game'))
  assert.equal(await closed(pending),4409)
  const {game,phone}=await pair()
  await denied(join('game'),4409)
  await denied(join('phone'),4409)
  const closedBoth=Promise.all([closed(phone),closed(game)])
  send(phone,join('phone'))
  assert.deepEqual(await closedBoth,[4409,4410])
  await denied(join('phone'),4404)
})

test('two pairs relay only their own text controls, including stop without unpairing',async t=>{
  const {pair,denied}=await fixture(t)
  const [a,b]=await Promise.all([pair(),pair('0'.repeat(32))])
  for(const type of ['start','send','drop','stop','opened','connected','closed','packet','fail','status']){
    const [from,to]=['start','send','drop','stop'].includes(type)?['game','phone']:['phone','game']
    const response=Promise.all([read(a[to]),read(b[to])])
    const first={type,id:7,packet:{t:'ping',time:21}},second={type,id:9,message:'同网测试'}
    send(a[from],first)
    send(b[from],second)
    assert.deepEqual(await response,[first,second])
  }
  const peers=Promise.all([closed(a.phone),closed(b.game)])
  a.game.close()
  b.phone.terminate()
  assert.deepEqual(await peers,[4410,4410])
  await denied(join('phone'),4404)
  await denied(join('phone','0'.repeat(32)),4404)
})

test('reject pre-pair controls, unknown types, binary, malformed JSON and oversized messages',async t=>{
  const {waiting,pair}=await fixture(t)
  const pending=await waiting()
  send(pending,{type:'start'})
  assert.equal(await closed(pending),4400)
  for(const [payload,code] of [
    ['{"type":"paired"}',4400],['{"type":"other"}',4400],['{',1007],
    [Buffer.from('{"type":"send"}'),1003],['a'.repeat(32769),1009],
  ]){
    const {game,phone}=await pair()
    const result=Promise.all([closed(game),closed(phone)])
    game.send(payload)
    assert.deepEqual(await result,[code,4410])
  }
})

test('allow a 32 KiB control and six-player 30 Hz traffic, close flooders',async t=>{
  const {game,phone}=await (await fixture(t)).pair()
  const big={type:'send',text:''}
  big.text='x'.repeat(32768-Buffer.byteLength(JSON.stringify(big)))
  send(game,big)
  assert.deepEqual(await read(phone),big)
  const packets=on(phone,'message',{signal:AbortSignal.timeout(4000)})
  for(let i=0;i<150;i++)send(game,{type:'send',id:i,packet:'a'.repeat(1800)})
  let received=0
  for await(const [data] of packets){
    assert.equal(JSON.parse(data).id,received++)
    if(received===150)break
  }
  const result=Promise.all([closed(game),closed(phone)])
  for(let i=0;i<800;i++)send(phone,{type:'status'})
  assert.deepEqual(await result,[4410,4429])
})

test('initial handshake and two-minute pairing deadlines expire, paired clients stay connected',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {open,waiting,pair,denied}=await fixture(t)
  const idle=await open()
  const idleCode=closed(idle)
  t.mock.timers.tick(5000)
  assert.equal(await idleCode,4408)
  const pending=await waiting()
  const pendingCode=closed(pending)
  t.mock.timers.tick(120000)
  assert.equal(await pendingCode,4408)
  await denied(join('phone'),4404)
  const {game,phone}=await pair()
  t.mock.timers.tick(125000)
  send(game,{type:'start'})
  assert.deepEqual(await read(phone),{type:'start'})
})

test('heartbeat removes silent reservations and shutdown only detaches this bridge',async t=>{
  t.mock.timers.enable({apis:['setInterval']})
  const {waiting,denied,pair,stop,service}=await fixture(t)
  const silent=await waiting(key,{autoPong:false})
  const ping=wait(silent,'ping')
  t.mock.timers.tick(10000)
  await ping
  const disconnected=closed(silent)
  t.mock.timers.tick(10000)
  await disconnected
  await denied(join('phone'),4404)
  const {game,phone}=await pair()
  const ended=Promise.all([closed(game),closed(phone)])
  stop()
  stop()
  await ended
  assert.ok(service.listening)
  assert.equal(service.listenerCount('upgrade'),1)
})
