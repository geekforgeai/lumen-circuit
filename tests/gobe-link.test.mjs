import test from 'node:test'
import assert from 'node:assert/strict'
import {openGobe} from '../src/gobe-link.ts'
import {openPreferred} from '../src/transport.ts'
import {createRoomDecoder,encodeRoomMessage} from '../src/room-codec.ts'

async function fixture(t,host=true,{integrated=false,first='join',proof,initialError,sdk={},request}={}){
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const listeners={},sent=[],links=[],packets=[],ops=[],status=[],errors=[]
  const calls=[],sdkArgs=[],collisions=[],sealed=[],opened=[],closed=[]
  let registryError=initialError,dismiss=0,destroyed=0
  const room={roomId:'id',ownerId:'host',playerId:host?'host':'guest',removeAllListeners(){},
    async reconnect(){await sdk.reconnect?.()},async sendToClient(m){sent.push(m)}}
  for(const name of ['onRecvFromClient','onJoin','onJoinFailed','onConnect','onLeave','onDisconnect','onDismiss','onSendToClientFailed'])
    room[name]=fn=>listeners[name]=fn
  class Client{
    constructor(opts){sdkArgs.push(opts)}
    onInitResult(f){this.ready=f}
    async init(){await sdk.init?.();this.ready(0);return {playerId:room.playerId}}
    async createRoom(opts){sdkArgs.push(opts);await sdk.create?.();return room}
    async joinRoom(id){sdkArgs.push(id);return room}
    async dismissRoom(){dismiss++;await sdk.dismiss?.()}
    async leaveRoom(){}
    destroy(){destroyed++;return sdk.destroy?.()}
  }
  const globals={window:{GOBE:{Client}},location:new URL('https://race.example.com'),fetch:async(url,init)=>{
    assert.equal(url,'/lumen/gobe')
    const body=JSON.parse(init.body)
    calls.push(body)
    const {op}=body
    ops.push(op)
    if(request)await request(op,init.signal)
    if(op==='lookup'&&registryError)return Response.json({error:registryError},
      {status:registryError==='denied'?403:registryError==='unavailable'?503:200})
    return Response.json(op==='auth'?{appId:'game',clientId:'id',accessToken:'test'}:
      op==='lookup'?{roomId:'id',ownerId:'host'}:op==='claim'&&registryError?{error:registryError}:{ok:true})
  }}
  for(const [k,value] of Object.entries(globals)){
    const before=Object.getOwnPropertyDescriptor(globalThis,k)
    Object.defineProperty(globalThis,k,{configurable:true,value})
    t.after(()=>{if(before)Object.defineProperty(globalThis,k,before);else delete globalThis[k]})
  }
  const wait=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r))}
  const events={
    opened(){opened.push(true)},connected(link){links.push(link)},closed(link){closed.push(link)},
    packet(_,p){packets.push(p)},status:s=>status.push(s),
    fail(msg,retry){errors.push(msg);collisions.push(retry)},
    seal(){if(!links.length)return false;sealed.push(true);return true}
  }
  const domestic=e=>openGobe('114477',host,e,proof)
  const standby=e=>{e.opened();return ()=>{}}
  const stop=integrated?openPreferred(host,events,standby,domestic,standby):domestic(events)
  await wait()
  if(first==='join')listeners.onJoin({playerId:room.playerId})
  if(first==='connect')listeners.onConnect()
  await wait()
  return {listeners,sent,links,packets,ops,status,errors,stop,wait,counts:()=>[dismiss,destroyed],
    reopen:()=>domestic(events),instances:()=>sdkArgs.filter(x=>x?.openId).length,
    calls,sdkArgs,collisions,sealed,opened,closed,registryError:value=>{registryError=value}}
}

const socketConnecting=()=>Object.assign(new Error('webSocket is connecting'),{code:91001})

for(const slower of ['lookup','init']){
  test('guest starts lookup alongside SDK login after auth, waiting for '+slower+' before joining',async t=>{
    const auth=Promise.withResolvers(),gate=Promise.withResolvers()
    const proof={kind:'quick',match:'queue-digest'}
    let initializing=false
    const f=await fixture(t,false,{first:'pending',proof,
      request(op){if(op==='auth')return auth.promise;if(op===slower)return gate.promise},
      sdk:{init(){initializing=true;if(slower==='init')return gate.promise}}
    })
    assert.deepEqual(f.ops,['auth'])
    assert.equal(f.instances(),0)
    auth.resolve()
    await f.wait()
    assert.equal(initializing,true)
    assert.deepEqual(f.calls[1],{op:'lookup',code:'114477',proof})
    assert.equal(f.sdkArgs.length,1,'no join while either operation is pending')
    gate.resolve()
    await f.wait()
    assert.equal(f.sdkArgs[1],'id')
    assert.deepEqual(f.ops,['auth','lookup'])
    assert.deepEqual(f.errors,[])
    f.stop()
    await f.wait()
  })
}

test('cancelling during parallel guest login aborts lookup and handles a late SDK rejection',async t=>{
  const init=Promise.withResolvers()
  let aborted=false
  const f=await fixture(t,false,{first:'pending',sdk:{init:()=>init.promise},
    request(op,signal){
      if(op==='lookup')return new Promise((_,reject)=>signal.addEventListener('abort',()=>{
        aborted=true
        reject(signal.reason)
      },{once:true}))
    }
  })
  f.stop()
  assert.equal(aborted,true)
  init.reject(Error('late login failure'))
  t.mock.timers.tick(8000)
  await f.wait()
  assert.deepEqual(f.ops,['auth','lookup'])
  assert.equal(f.sdkArgs.length,1)
  assert.deepEqual(f.counts(),[0,1])
  assert.deepEqual(f.errors,[])
})

test('a missing guest lookup waits for SDK login before its first retry',async t=>{
  t.mock.method(performance,'now',()=>0)
  const init=Promise.withResolvers()
  const f=await fixture(t,false,{first:'pending',initialError:'missing',sdk:{init:()=>init.promise}})
  t.mock.timers.tick(800)
  await f.wait()
  assert.deepEqual(f.ops,['auth','lookup'])
  f.registryError(undefined)
  init.resolve()
  await f.wait()
  t.mock.timers.tick(399)
  await f.wait()
  assert.equal(f.ops.length,2)
  t.mock.timers.tick(1)
  await f.wait()
  assert.deepEqual(f.ops,['auth','lookup','lookup'])
  assert.equal(f.sdkArgs[1],'id')
  f.stop()
  await f.wait()
})

for(const elapsed of [240,900]){
  test('a first room miss credits '+elapsed+' ms of overlapping SDK login',async t=>{
    let now=0
    t.mock.method(performance,'now',()=>now)
    const init=Promise.withResolvers()
    const f=await fixture(t,false,{first:'pending',initialError:'missing',sdk:{init:()=>init.promise}})
    now=elapsed
    t.mock.timers.tick(now)
    assert.deepEqual(f.ops,['auth','lookup'])
    f.registryError(undefined)
    init.resolve()
    await f.wait()
    if(elapsed<400){
      t.mock.timers.tick(399-elapsed)
      await f.wait()
      assert.equal(f.ops.length,2)
      t.mock.timers.tick(1)
      await f.wait()
    }
    assert.deepEqual(f.ops,['auth','lookup','lookup'])
    assert.equal(f.sdkArgs[1],'id')
    f.stop()
    await f.wait()
  })
}

for(const registered of [true,false]){
  test('a slow login rechecks a stale first miss only once, host registered='+registered,async t=>{
    let now=0
    t.mock.method(performance,'now',()=>now)
    const init=Promise.withResolvers()
    const f=await fixture(t,false,{first:'pending',initialError:'missing',sdk:{init:()=>init.promise}})
    now=8000
    t.mock.timers.tick(now)
    await f.wait()
    assert.deepEqual(f.ops,['auth','lookup'])
    if(registered)f.registryError(undefined)
    init.resolve()
    await f.wait()
    assert.deepEqual(f.ops,['auth','lookup','lookup'])
    assert.equal(f.sdkArgs[1],registered?'id':undefined)
    assert.equal(f.errors.length,registered?0:1)
    t.mock.timers.tick(3000)
    await f.wait()
    assert.equal(f.ops.length,3)
    f.stop()
    await f.wait()
  })
}

test('a host registering after 2 s is found by a sparse guest retry',async t=>{
  t.mock.method(performance,'now',()=>0)
  const f=await fixture(t,false,{first:'pending',initialError:'missing'})
  for(const ms of [400,800,800]){t.mock.timers.tick(ms);await f.wait()}
  assert.deepEqual(f.ops,['auth','lookup','lookup','lookup'])
  assert.deepEqual(f.errors,[])
  f.registryError(undefined)
  t.mock.timers.tick(400)
  await f.wait()
  assert.equal(f.sdkArgs.at(-1),'id')
  f.listeners.onJoin({playerId:'guest'})
  const {challenge}=createRoomDecoder()(f.sent[0].msg)
  const [msg]=encodeRoomMessage({t:'roomReady',challenge},1)
  f.listeners.onRecvFromClient({roomId:'id',sendPlayerId:'host',msg})
  t.mock.timers.tick(8000)
  await f.wait()
  assert.equal(f.links.length,1)
  assert.equal(f.ops.filter(op=>op==='lookup').length,4)
  assert.deepEqual(f.errors,[])
  f.stop()
  await f.wait()
})

test('a missing mapping consumes at most six lookups over seven seconds',async t=>{
  t.mock.method(performance,'now',()=>0)
  const f=await fixture(t,false,{first:'pending',initialError:'missing'})
  for(const ms of [400,800,1200,2000,2599]){t.mock.timers.tick(ms);await f.wait()}
  assert.equal(f.ops.filter(op=>op==='lookup').length,5)
  assert.deepEqual(f.errors,[])
  t.mock.timers.tick(1)
  await f.wait()
  assert.equal(f.ops.filter(op=>op==='lookup').length,6)
  assert.equal(f.errors.length,1)
})

for(const initialError of ['mismatch','denied','unavailable']){
  test('a domestic lookup rejected as '+initialError+' fails without a retry',async t=>{
    const f=await fixture(t,false,{first:'pending',initialError})
    assert.equal(f.errors.length,1)
    t.mock.timers.tick(8000)
    await f.wait()
    assert.deepEqual(f.ops,['auth','lookup'])
  })
}

test('cancelling an absent listing stops the remaining probes',async t=>{
  const f=await fixture(t,false,{first:'pending',initialError:'missing'})
  f.stop()
  f.registryError(undefined)
  t.mock.timers.tick(8000)
  await f.wait()
  assert.deepEqual(f.ops,['auth','lookup'])
  assert.deepEqual(f.errors,[])
  assert.deepEqual(f.counts(),[0,1])
})

test('a first room registration can finish beyond 12 s and cancels its 20 s timeout',async t=>{
  const f=await fixture(t,true,{first:'pending'})
  t.mock.timers.tick(19999)
  f.listeners.onJoin({playerId:'host'})
  await f.wait()
  t.mock.timers.tick(1000)
  assert.equal(f.opened.length,1)
  assert.deepEqual(f.errors,[])
  f.stop()
  await f.wait()
})

test('a domestic guest without an owner response stops at 20 s',async t=>{
  const f=await fixture(t,false)
  t.mock.timers.tick(19999)
  assert.deepEqual(f.errors,[])
  t.mock.timers.tick(1)
  await f.wait()
  assert.equal(f.errors.length,1)
  assert.deepEqual(f.counts(),[0,1])
})

test('SDK socket reopening retries only 91001 with backoff, stopping after the local connect event',async t=>{
  let attempts=0
  const f=await fixture(t,true,{sdk:{reconnect(){if(++attempts<3)throw socketConnecting()}}})
  f.listeners.onDisconnect({playerId:'host'})
  await f.wait()
  assert.equal(attempts,1)
  for(const [ms,n] of [[249,1],[1,2],[499,2],[1,3]]){
    t.mock.timers.tick(ms)
    await f.wait()
    assert.equal(attempts,n)
  }
  f.listeners.onConnect({playerId:'host'})
  t.mock.timers.tick(4000)
  await f.wait()
  assert.equal(attempts,3)
  assert.equal(f.status.at(-1),'')
  assert.deepEqual(f.errors,[])
  f.stop()
  await f.wait()
})

test('a permanent SDK reconnect failure bypasses retries',async t=>{
  let attempts=0
  const f=await fixture(t,true,{sdk:{reconnect(){attempts++;throw Object.assign(Error(),{code:100105})}}})
  f.listeners.onDisconnect({playerId:'host'})
  await f.wait()
  assert.equal(attempts,1)
  assert.equal(f.errors.length,1)
  assert.deepEqual(f.counts(),[1,1])
})

test('an old rejected attempt cannot interrupt a new recovery, or retry after cancellation',async t=>{
  const old=Promise.withResolvers()
  let attempts=0
  const f=await fixture(t,true,{sdk:{reconnect(){if(++attempts===1)return old.promise;throw socketConnecting()}}})
  f.listeners.onDisconnect({playerId:'host'})
  await f.wait()
  f.listeners.onJoin({playerId:'host'})
  f.listeners.onDisconnect({playerId:'host'})
  await f.wait()
  old.reject(Error('obsolete reconnect'))
  await f.wait()
  assert.deepEqual(f.errors,[])
  assert.equal(attempts,2)
  f.stop()
  t.mock.timers.tick(2000)
  await f.wait()
  assert.equal(attempts,2)
  assert.deepEqual(f.counts(),[1,1])
})

test('repeated 91001 errors have a hard limit even when the performance clock is stationary',async t=>{
  let attempts=0
  const f=await fixture(t,true,{sdk:{reconnect(){attempts++;throw socketConnecting()}}})
  f.listeners.onDisconnect({playerId:'host'})
  for(let i=0;i<15;i++){await f.wait();t.mock.timers.tick(1000)}
  await f.wait()
  assert.ok(attempts>1&&attempts<=13)
  assert.equal(f.errors.length,1)
  assert.deepEqual(f.counts(),[1,1])
})

test('a replacement client waits for both room dismissal and asynchronous SDK destruction',async t=>{
  const dismiss=Promise.withResolvers(),destroy=Promise.withResolvers()
  const f=await fixture(t,true,{sdk:{dismiss:()=>dismiss.promise,destroy:()=>destroy.promise}})
  f.stop()
  const close=f.reopen()
  await f.wait()
  assert.equal(f.instances(),1)
  assert.deepEqual(f.counts(),[1,0])
  dismiss.resolve()
  await f.wait()
  assert.deepEqual(f.counts(),[1,1])
  assert.equal(f.instances(),1)
  destroy.resolve()
  await f.wait()
  assert.equal(f.instances(),2)
  assert.deepEqual(f.errors,[])
  close()
  await f.wait()
})

for(const step of ['init','create']){
  test('cancelling during '+step+' cleans up a late SDK result before another client starts',async t=>{
    const gate=Promise.withResolvers()
    const f=await fixture(t,true,{first:'pending',sdk:{[step]:()=>gate.promise}})
    f.stop()
    const close=f.reopen()
    await f.wait()
    assert.equal(f.instances(),1)
    assert.deepEqual(f.counts(),[0,0])
    gate.resolve()
    await f.wait()
    assert.deepEqual(f.counts(),[step==='create'?1:0,1])
    assert.equal(f.instances(),2)
    assert.deepEqual(f.errors,[])
    close()
    await f.wait()
  })
}

test('a stuck teardown times out only the pending route and a cancelled wait never starts a client',async t=>{
  const gate=Promise.withResolvers()
  const f=await fixture(t,true,{sdk:{destroy:()=>gate.promise}})
  f.stop()
  const cancel=f.reopen()
  await f.wait()
  cancel()
  f.reopen()
  await f.wait()
  t.mock.timers.tick(2500)
  await f.wait()
  assert.equal(f.errors.length,1)
  assert.equal(f.instances(),1)
  gate.resolve()
  await f.wait()
  assert.equal(f.instances(),1)
  const close=f.reopen()
  await f.wait()
  assert.equal(f.instances(),2)
  close()
  await f.wait()
})

test('a temporary registry outage never dismisses a racing room and renewal retries',async t=>{
  const f=await fixture(t)
  f.registryError('busy')
  t.mock.timers.tick(30000)
  await f.wait()
  assert.deepEqual(f.counts(),[0,0])
  assert.match(f.status.at(-1),/续期/)
  f.registryError(undefined)
  t.mock.timers.tick(8000)
  await f.wait()
  assert.equal(f.status.at(-1),'')
  f.stop();f.stop()
  await f.wait()
  assert.deepEqual(f.ops,['auth','claim','claim','claim','release'])
  assert.deepEqual(f.counts(),[1,1])
  assert.deepEqual(f.errors,[])
})
test('a departed guest is removed from queued group messages during reconnection',async t=>{
  const f=await fixture(t)
  for(const playerId of ['one','two','pending'])f.listeners.onJoin({playerId})
  f.listeners.onDisconnect({playerId:'host'})
  f.links[0].sendGroup(f.links.slice(0,2),{t:'state',data:{serial:1}},true)
  f.links[0].sendGroup(f.links.slice(0,2),{t:'state',data:{serial:2}},true)
  f.listeners.onLeave({playerId:'two'})
  f.listeners.onSendToClientFailed({})
  assert.equal(f.sent.length,0)
  f.listeners.onJoin({playerId:'host'})
  assert.equal(f.sent.length,1)
  assert.deepEqual(f.sent[0].recvPlayerIdList,['one'])
  assert.deepEqual(f.errors,[])
  f.stop()
  await f.wait()
})

test('a six-seat host keeps room and result packets through a 10 s outage without a stale ping burst',async t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  const f=await fixture(t)
  for(let i=0;i<5;i++)f.listeners.onJoin({playerId:'guest'+i})
  f.listeners.onDisconnect({playerId:'host'})
  const [first]=f.links
  for(let i=0;i<7;i++){
    for(const link of f.links)link.send({t:'ping',time:now})
    first.sendGroup(f.links,{t:'lobby',revision:i})
    now+=i===6?400:1600
    t.mock.timers.tick(i===6?400:1600)
  }
  first.sendGroup(f.links,{t:'state',round:1})
  assert.equal(f.sent.length,0)
  f.listeners.onConnect()
  first.send({t:'ping',time:now})
  const decode=createRoomDecoder()
  const received=f.sent.map(m=>decode(m.msg))
  assert.deepEqual(received.slice(0,7).map(p=>p.revision),[0,1,2,3,4,5,6])
  assert.deepEqual(received.slice(7),[{t:'state',round:1},{t:'ping',time:10000}])
  assert.deepEqual(f.errors,[])
  f.stop()
  await f.wait()
})

test('a missing rejoin notification still prompts the suspended seat and expires without proof',async t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  const f=await fixture(t)
  f.listeners.onJoin({playerId:'one'})
  const [one]=f.links
  one.send({t:'welcome'})
  f.listeners.onDisconnect({playerId:'one'})
  const decode=createRoomDecoder()
  let nonce
  for(let i=1;i<=7;i++){
    now=i*1000
    t.mock.timers.tick(1000)
    one.send({t:'state'})
    if(i>6)break
    assert.equal(f.sent.length,i+1)
    const prompt=decode(f.sent.at(-1).msg)
    nonce??=prompt.challenge
    assert.deepEqual(prompt,{t:'resumeRoom',challenge:nonce})
  }
  assert.equal(f.sent.length,7)
  assert.deepEqual(f.closed,[one])
  assert.deepEqual(f.errors,[])
  f.stop()
  await f.wait()
})

for(const outcome of ['welcome','reject','disconnect','silence']){
  test('a lost guest admission retries the selected owner only, then stops on '+outcome,async t=>{
    let now=0
    t.mock.method(performance,'now',()=>now)
    const f=await fixture(t,false)
    const decode=createRoomDecoder()
    const {challenge}=decode(f.sent[0].msg)
    const receive=(packet,n)=>{
      const [msg]=encodeRoomMessage(packet,n)
      f.listeners.onRecvFromClient({roomId:'id',sendPlayerId:'host',msg})
    }
    receive({t:'roomReady',challenge},1)
    const join={t:'join',key:'original-ticket'}
    f.links[0].send(join)
    now=1000
    t.mock.timers.tick(1000)
    assert.equal(f.sent.length,3)
    if(outcome==='disconnect')f.listeners.onDisconnect({playerId:'guest'})
    else if(outcome!=='silence')receive({t:outcome},2)
    for(let i=0;i<5;i++){
      now+=1000
      t.mock.timers.tick(1000)
    }
    assert.equal(f.sent.length,outcome==='silence'?4:3)
    for(const m of f.sent.slice(1)){
      assert.deepEqual(m.recvPlayerIdList,['host'])
      assert.deepEqual(decode(m.msg),join)
    }
    assert.deepEqual(f.ops,['auth','lookup'])
    assert.deepEqual(f.errors,[])
    f.stop()
    await f.wait()
  })
}

test('only a valid packet from the room owner clears a guest’s waiting status',async t=>{
  const f=await fixture(t,false)
  const {challenge}=createRoomDecoder()(f.sent[0].msg)
  const send=(sendPlayerId,packet,n)=>{
    const [msg]=encodeRoomMessage(packet,n)
    f.listeners.onRecvFromClient({roomId:'id',sendPlayerId,msg})
  }
  send('host',{t:'roomReady',challenge},1)
  f.listeners.onDisconnect({playerId:'host'})
  send('other',{t:'ping'},2)
  assert.match(f.status.at(-1),/等待房主/)
  send('host',{t:'ping'},2)
  assert.equal(f.status.at(-1),'')
  f.stop()
  await f.wait()
})
test('a guest accepts only the mapped owner in this room, once per packet',async t=>{
  const f=await fixture(t,false)
  assert.equal(f.links.length,0)
  const {challenge}=createRoomDecoder()(f.sent[0].msg)
  const [response]=encodeRoomMessage({t:'roomReady',challenge},0)
  f.listeners.onRecvFromClient({roomId:'id',sendPlayerId:'guest2',msg:response})
  assert.equal(f.links.length,0)
  f.listeners.onRecvFromClient({roomId:'id',sendPlayerId:'host',msg:response})
  assert.equal(f.links.length,1)
  const [msg]=encodeRoomMessage({t:'ping',time:1},1)
  for(const [roomId,sendPlayerId] of [['other','host'],['id','intruder'],['id','host'],['id','host']])
    f.listeners.onRecvFromClient({roomId,sendPlayerId,msg})
  assert.deepEqual(f.packets,[{t:'ping',time:1}])
  f.stop()
  await f.wait()
  assert.deepEqual(f.ops,['auth','lookup'])
  assert.deepEqual(f.counts(),[0,1])
})

test('a host-only disconnect withholds queued and new messages until a fresh admission succeeds',async t=>{
  const f=await fixture(t)
  f.listeners.onJoin({playerId:'one'})
  f.listeners.onJoin({playerId:'two'})
  const [one,two]=f.links
  one.send({t:'welcome'})
  two.send({t:'welcome'})
  f.listeners.onDisconnect({playerId:'host'})
  one.sendGroup([one,two],{t:'lobby'})
  f.listeners.onDisconnect({playerId:'one'})
  f.listeners.onConnect({playerId:'host'})
  assert.deepEqual(f.sent.at(-1).recvPlayerIdList,['two'])
  f.listeners.onJoin({playerId:'one'})
  const prompt=createRoomDecoder()(f.sent.at(-1).msg)
  assert.equal(prompt.t,'resumeRoom')
  assert.deepEqual(f.sent.at(-1).recvPlayerIdList,['one'])
  const count=f.sent.length
  let sequence=0
  const receive=packet=>{
    for(const msg of encodeRoomMessage(packet,++sequence))
      f.listeners.onRecvFromClient({roomId:'id',sendPlayerId:'one',msg})
  }
  receive({t:'input'})
  receive({t:'join'})
  receive({t:'join',resume:'stale'})
  one.send({t:'ping'})
  one.sendGroup([one],{t:'state'})
  assert.equal(f.sent.length,count)
  assert.deepEqual(f.packets,[])
  const join={t:'join',resume:prompt.challenge}
  receive(join)
  assert.deepEqual(f.packets,[join])
  // A correct challenge alone cannot authorize gameplay. The room must
  // still accept the original ticket and issue a new welcome.
  one.send({t:'state'})
  assert.equal(f.sent.length,count)
  one.send({t:'welcome'})
  one.send({t:'state'})
  assert.equal(f.sent.length,count+2)
  receive(join)
  assert.deepEqual(f.packets,[join])
  f.listeners.onDisconnect({playerId:'one'})
  f.listeners.onJoin({playerId:'one'})
  assert.notEqual(createRoomDecoder()(f.sent.at(-1).msg).challenge,prompt.challenge)
  receive(join)
  assert.deepEqual(f.packets,[join])
  f.listeners.onLeave({playerId:'one'})
  assert.deepEqual(f.closed,[one])
  f.stop()
  await f.wait()
})

test('join failures affect a local join or recovery, not unrelated arrivals in an active room',async t=>{
  const f=await fixture(t)
  f.listeners.onJoinFailed({})
  assert.equal(f.errors.length,0)
  f.listeners.onDisconnect({playerId:'host'})
  f.listeners.onJoinFailed({})
  await f.wait()
  assert.equal(f.errors.length,1)
  assert.deepEqual(f.counts(),[1,1])
})

for(const initial of [true,false]){
  test('an empty multi-route host must change codes on '+(initial?'registration':'renewal')+' collision',async t=>{
    const f=await fixture(t,true,{integrated:true,initialError:initial?'taken':undefined})
    if(!initial){
      f.registryError('taken')
      t.mock.timers.tick(30000)
      await f.wait()
    }
    assert.deepEqual(f.collisions,[true])
    assert.deepEqual(f.sealed,[])
    assert.deepEqual(f.counts(),[1,1])
    assert.ok(!f.ops.includes('release'))
    f.stop()
  })
}

test('a lease collision seals a mixed room and keeps the existing domestic transport alive',async t=>{
  const f=await fixture(t,true,{integrated:true})
  f.listeners.onJoin({playerId:'one'})
  f.registryError('taken')
  t.mock.timers.tick(30000)
  await f.wait()
  assert.deepEqual(f.sealed,[true])
  assert.deepEqual(f.counts(),[0,0])
  assert.deepEqual(f.errors,[])
  const [msg]=encodeRoomMessage({t:'ping',time:1},3)
  f.listeners.onRecvFromClient({roomId:'id',sendPlayerId:'one',msg})
  assert.deepEqual(f.packets,[{t:'ping',time:1}])
  f.listeners.onDisconnect({playerId:'host'})
  f.listeners.onConnect()
  t.mock.timers.tick(60000)
  await f.wait()
  f.stop()
  await f.wait()
  assert.deepEqual(f.ops,['auth','claim','claim'])
  assert.deepEqual(f.counts(),[1,1])
})

test('onConnect alone can register and restore the host, late joins are idempotent',async t=>{
  const f=await fixture(t,true,{first:'connect'})
  assert.deepEqual(f.ops,['auth','claim'])
  assert.equal(f.opened.length,1)
  f.listeners.onJoin({playerId:'host'})
  f.listeners.onJoin({playerId:'one'})
  f.listeners.onDisconnect({playerId:'host'})
  await f.wait()
  f.links[0].send({t:'lobby'})
  f.listeners.onConnect({playerId:'other'})
  assert.equal(f.sent.length,0)
  f.listeners.onConnect()
  f.listeners.onConnect({playerId:'host'})
  f.listeners.onJoin({playerId:'host'})
  assert.equal(f.sent.length,1)
  assert.equal(f.status.at(-1),'')
  assert.equal(f.opened.length,1)
  assert.deepEqual(f.ops,['auth','claim'])
  f.stop()
  await f.wait()
})

for(const first of ['connect','join']){
  test('guests require a fresh owner response after reconnect, initial event '+first,async t=>{
    const f=await fixture(t,false,{first})
    const confirm=(challenge,i)=>{
      const [msg]=encodeRoomMessage({t:'roomReady',challenge},i)
      f.listeners.onRecvFromClient({roomId:'id',sendPlayerId:'host',msg})
    }
    f.listeners.onConnect()
    f.listeners.onJoin({playerId:'guest'})
    assert.equal(f.sent.length,1)
    const initial=createRoomDecoder()(f.sent[0].msg)
    assert.equal(initial.t,'probeRoom')
    assert.equal(f.links.length,0)
    confirm(initial.challenge,1)
    assert.equal(f.links.length,1)
    f.listeners.onDisconnect({playerId:'guest'})
    await f.wait()
    assert.deepEqual(f.closed,[f.links[0]])
    f.listeners.onConnect({playerId:'guest'})
    f.listeners.onConnect()
    assert.equal(f.sent.length,2)
    const second=createRoomDecoder()(f.sent[1].msg)
    assert.notEqual(second.challenge,initial.challenge)
    confirm(initial.challenge,2)
    assert.equal(f.links.length,1)
    confirm(second.challenge,3)
    assert.equal(f.links.length,2)
    assert.equal(f.opened.length,1)
    assert.deepEqual(f.errors,[])
    f.stop()
    await f.wait()
  })
}

for(const host of [true,false]){
  test('directory proof is only sent to same-origin registration or lookup, host='+host,async t=>{
    const proof=host?{kind:'public',owner:'published-digest'}:{kind:'quick',match:'queue-digest'}
    const f=await fixture(t,host,{proof})
    if(host){t.mock.timers.tick(30000);await f.wait()}
    f.stop()
    await f.wait()
    assert.deepEqual(f.ops,host?['auth','claim','claim','release']:['auth','lookup'])
    for(const call of f.calls){
      if(call.op==='claim'||call.op==='lookup')assert.deepEqual(call.proof,proof)
      else assert.ok(!('proof' in call))
    }
    assert.doesNotMatch(JSON.stringify(f.sdkArgs),/digest/)
    for(const {msg} of f.sent)assert.doesNotMatch(JSON.stringify(createRoomDecoder()(msg)),/digest/)
  })
}
