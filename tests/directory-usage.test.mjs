import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'
import {createDirectory} from '../src/directory.ts'
import {getCourse} from '../src/courses.ts'
import {createDrive} from '../src/drive.ts'
import {roomVersion,version} from '../src/net-protocol.ts'
import {dispatch} from '../server/directory.mjs'

const listing={op:'publish',code:'425108',course:'harbor',name:'海风',laps:1,count:1}
const quick={op:'quick',course:'harbor'}
const tracks=['harbor']

// Drive the real client scheduler and server directory without a browser,
// sleeps, credentials or any network. Time advances only on tick().
function harness(t,{metered=true}={}){
  const clock=t.mock.timers
  clock.enable({apis:['Date','setTimeout','setInterval'],now:100000})
  const origin='https://race.example.com'
  const document=Object.assign(new EventTarget(),{
    hidden:false,querySelector(selector){
      if(selector.includes('lumen-host'))return metered?{content:'makers'}:null
      if(selector.includes('lumen-lobby'))return {content:'self'}
      return null
    }
  })
  const window=Object.assign(new EventTarget(),{setTimeout,clearTimeout,setInterval,clearInterval})
  const calls=[],socialCalls=[],server={}
  const fixtures={
    document,window,location:new URL(origin),performance:{now:Date.now},
    localStorage:{getItem:()=>null,setItem(){}},
    async fetch(url,opts){
      assert.equal(url,origin+'/lumen/directory')
      const body=JSON.parse(opts.body)
      if(body.op==='social')socialCalls.push({action:body.action,state:body.state})
      else calls.push(body)
      const result=dispatch(server,body,Date.now(),tracks)
      return Response.json(result)
    }
  }
  for(const [name,value] of Object.entries(fixtures)){
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,name,old):delete globalThis[name])
  }
  async function tick(ms=1){
    clock.tick(ms)
    await new Promise(resolve=>setImmediate(resolve))
  }
  function hidden(value){
    document.hidden=value
    document.dispatchEvent(new Event('visibilitychange'))
  }
  return {calls,socialCalls,server,tick,hidden,ops:()=>calls.map(c=>c.op)}
}

test('Makers reuses fresh listings and pauses hidden or idle browsing until interaction',async t=>{
  const {ops,tick,hidden}=harness(t)
  const d=createDirectory(()=>{})
  d.open()
  await tick()
  assert.equal(d.state.online,1)
  d.set({op:'live'})
  d.set({op:'watch'})
  d.refresh()
  await tick(2000)
  assert.deepEqual(ops(),['watch'])
  await tick(1100)
  assert.deepEqual(ops(),['watch','watch'])
  hidden(true)
  await tick(60000)
  assert.equal(ops().length,2)
  hidden(false)
  assert.equal(d.state.online,0,'expired totals are not displayed on resume')
  await tick()
  assert.equal(d.state.online,1)
  for(let i=0;i<110;i++)await tick(1000)
  assert.equal(d.state.sleeping,true)
  assert.equal(d.state.online,0)
  const n=ops().length
  assert.ok(n<=9)
  await tick(180000)
  assert.equal(ops().length,n)
  d.refresh()
  await tick()
  assert.equal(d.state.sleeping,false)
  assert.equal(ops().length,n+1)
  d.close()
  document.dispatchEvent(new Event('pointerdown'))
  await tick(30000)
  assert.equal(ops().at(-1),'leave')
})

test('quick queue heartbeats bypass the list cache, even when hidden, until cancellation',async t=>{
  const {calls,server,tick,hidden,ops}=harness(t)
  const d=createDirectory(()=>{})
  d.open()
  await tick()
  d.set(quick)
  await tick()
  hidden(true)
  await tick(2201)
  assert.deepEqual(ops(),['watch','quick','quick'])
  assert.ok(server.players[d.token].quick)
  d.set({op:'watch'})
  await tick()
  assert.equal(server.players[d.token].quick,undefined)
  await tick(25000)
  assert.equal(calls.length,4)
  hidden(false)
  await tick()
  assert.equal(calls.length,5)
  d.set(quick)
  await tick()
  d.pause()
  assert.equal(server.players[d.token],undefined)
  await tick(30000)
  assert.equal(ops().at(-1),'leave')
  d.close()
})

test('hidden tabs do not loop after a failed cancellation and can refresh on return',async t=>{
  const {tick,hidden,ops}=harness(t)
  const d=createDirectory(()=>{})
  hidden(true)
  d.open()
  await tick()
  assert.deepEqual(ops(),[])
  hidden(false)
  await tick()
  d.set(quick)
  await tick()
  hidden(true)
  const original=fetch
  let attempts=0
  globalThis.fetch=async()=>{attempts++;throw Error('offline')}
  d.set({op:'watch'})
  await tick()
  await tick(60000)
  assert.equal(attempts,1)
  globalThis.fetch=original
  hidden(false)
  await tick()
  assert.equal(d.state.status,'online')
  assert.equal(d.state.waiting,0)
  d.close()
})

test('late queue replies cannot restart matching or claim a slot after race withdrawal',async t=>{
  const {tick,server,ops}=harness(t)
  let changes=0
  const d=createDirectory(()=>{changes++})
  d.open()
  await tick()
  const original=fetch
  const response=Promise.withResolvers()
  globalThis.fetch=async(...args)=>{
    const result=await original(...args)
    await response.promise
    return result
  }
  d.set(quick)
  await tick()
  globalThis.fetch=original
  d.pause()
  response.resolve()
  await tick()
  await tick(30000)
  assert.deepEqual(ops(),['watch','quick','leave'])
  assert.equal(changes,1)
  assert.equal(server.players[d.token],undefined)
  d.close()
})

test('a delayed race withdrawal cannot unpublish the rematch or change its relay owner',async t=>{
  const {calls,server,tick,ops}=harness(t)
  const d=createDirectory(()=>{})
  d.open()
  d.set(listing)
  await tick()
  const token=d.token
  const original=fetch
  let release
  globalThis.fetch=(url,options)=>new Promise(resolve=>{
    release=()=>resolve(original(url,options))
  })
  d.pause()
  globalThis.fetch=original
  d.set(listing)
  await tick()
  release()
  await tick()
  assert.deepEqual(ops(),['publish','publish','leave'])
  assert.ok(calls[1].seq>calls[2].seq)
  assert.equal(d.token,token)
  assert.equal(server.players[token].room.code,listing.code)
  d.pause()
  d.close()
  assert.equal(calls.length,4,'closing a suspended room does not withdraw twice')
})

test('the unmetered directory keeps its short refresh interval',async t=>{
  const {ops,tick}=harness(t,{metered:false})
  const d=createDirectory(()=>{})
  d.open()
  await tick()
  await tick(4501)
  assert.deepEqual(ops(),['watch','watch'])
  d.close()
})

// Only replace the view, art and transport.
async function roomHarness(t){
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
      export {createRooms} from './src/rooms.ts'
      export {social} from './src/social.ts'
    `},format:'esm',bundle:true,write:false,plugins:[{
    name:'test-room-io',setup(builder){
      builder.onResolve({filter:/^\.\/(link|room-view|social-art)(\.ts)?$/},args=>({path:args.path,namespace:'test'}))
      builder.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`
        export const phrases=['hello']
        export function avatar(){}
        export function portrait(){}
        export function createRoomView(actions){window.actions=actions;return {show(){},hide(){},say(){}}}
        export function networkMode(){return 'online'}
        export function openLink(code,host,events){window.events=events;return ()=>{}}
      `}))
    }
  }]})
  const io=harness(t)
  const client=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
  return {...io,...client}
}

// The directory must withdraw on load. Social presence updates once on
// entry, then sleeps until results.
test('public room withdraws once at load, resumes on abort or rematch, and never polls in-race',async t=>{
  const {calls,socialCalls,server,tick,hidden,ops,createRooms,social}=await roomHarness(t)
  social.init({})
  const track=getCourse('harbor')
  let finished=false,samples=0,warmed=false
  const progress=[]
  const rooms=createRooms({
    social,
    warm(){warmed=true},
    progress(...state){progress.push(state)},
    readInput(){
      samples++
      return {throttle:true,steer:0,brake:false,drift:false,nitro:false}
    },
    selected:()=>({course:'harbor',car:7,profile:'sport'}),
    load:async()=>({track,drive:createDrive(track,'sport',7)}),
    begin(){},home(){},finish(){finished=true}
  })
  rooms.open()
  await tick()
  window.actions.publish('房主')
  window.events.opened()
  assert.ok(warmed)
  const guest={send(){},close(){}}
  const send=packet=>window.events.packet(guest,packet)
  const rejected=[]
  const older={send(packet){rejected.push(packet)},close(){}}
  window.events.connected(older)
  window.events.packet(older,{t:'join',v:version,key:'a'.repeat(32),p:{name:'旧版',car:23,profile:'sport'}})
  assert.equal(rejected[0]?.reason,'version')
  window.events.connected(guest)
  send({t:'join',v:roomVersion,key:'e'.repeat(32),p:{name:'朋友',car:23,profile:'sport'}})
  const ready=()=>send({t:'ready',ready:true,revision:0})
  ready()
  await tick(250)
  const owner=calls[0].token
  assert.equal(server.players[owner].room.count,2)
  window.actions.start()
  assert.equal(server.players[owner],undefined)
  assert.equal(ops().at(-1),'leave')
  send({t:'failed',round:1})
  await tick()
  assert.equal(server.players[owner].room.count,2)
  ready()
  window.actions.start()
  await tick()
  send({t:'loaded',round:2})
  assert.ok(rooms.race)
  assert.deepEqual(progress.slice(-3),[[0,2,false],[1,2,true],[2,2,true]])
  const n=calls.length
  const presence=socialCalls.length
  assert.ok(social.state.me.uid)
  assert.deepEqual(socialCalls.at(-1),{action:'sync',state:'racing'})
  assert.equal(ops().at(-1),'leave')
  // There is no animation frame in this harness. If rendering stalls, the
  // transport clock must keep sampling the foreground driver after GO.
  await tick(3100)
  assert.equal(samples,0)
  for(let i=0;i<30;i++)await tick(50)
  assert.ok(samples>=75)
  assert.ok(rooms.race.standings().find(r=>r.id===0).distance>4)
  // Queued socket messages can run before a delayed timer. Use local time
  // only, then accept valid recent input instead of discarding it as future.
  const clock=performance.now
  for(let i=1;i<=10;i++){
    performance.now=()=>clock()+300*i
    const frame=Math.floor(rooms.elapsed*60/1000)
    const data={frame,words:Array(18).fill(4)}
    send({t:'input',round:2,data})
    const count=samples
    send({t:'input',round:2,data})
    assert.equal(samples,count,'a duplicate packet cannot consume another tap')
  }
  assert.ok(rooms.race.standings().find(r=>r.id===1).distance>4)
  performance.now=clock
  await tick(3000)
  const previous=samples
  hidden(true)
  await tick(300)
  assert.equal(samples,previous,'background input must stay neutral')
  hidden(false)
  await tick(30000)
  document.dispatchEvent(new Event('keydown'))
  window.dispatchEvent(new Event('keydown'))
  await tick(30000)
  assert.equal(socialCalls.length,presence,'driving must not restart the social poller')
  rooms.retire()
  send({t:'retire',round:2})
  await tick(100)
  assert.equal(finished,true)
  assert.deepEqual(socialCalls.at(-1),{action:'sync',state:'room'},'social presence resumes at results')
  await tick(30000)
  assert.equal(calls.length,n)
  rooms.back()
  await tick()
  assert.equal(ops().at(-1),'publish')
  assert.equal(server.players[owner].room.count,2)
  rooms.leave()
})

test('domestic relay guest recovers a lost abort and ignores reordered packets from cancelled starts',async t=>{
  const {tick,createRooms}=await roomHarness(t)
  const track=getCourse('harbor')
  const sent=[]
  let loads=0,returns=0,starts=0
  const rooms=createRooms({
    selected:()=>({course:'harbor',car:7,profile:'sport'}),
    async load(){loads++;return {track,drive:createDrive(track,'sport',7)}},
    warm(){},progress(){},home(){returns++},begin(){starts++}
  })
  rooms.open()
  await tick()
  window.actions.join(listing.code,'朋友',true)
  const host={route:'domestic',send(packet){sent.push(packet)},close(){}}
  window.events.connected(host)
  const receive=packet=>window.events.packet(host,packet)
  const lobby={course:'harbor',laps:1,players:['房主','朋友'].map((name,id)=>({
    name,id,car:7,profile:'sport',ready:true,online:true,ping:0
  }))}
  const waiting={...lobby,players:[lobby.players[0],{...lobby.players[1],ready:false}]}
  const idle=round=>receive({t:'lobby',round,idle:true,lobby:waiting,revision:0})
  const load=round=>receive({t:'load',round,lobby})
  const welcome={t:'welcome',kind:'public',id:1,time:performance.now(),revision:0}
  receive({...welcome,round:0,lobby:waiting})
  assert.equal(rooms.id,1)

  load(1)
  await tick()
  assert.deepEqual(sent.at(-1),{t:'loaded',round:1})
  // The next idle heartbeat is the only evidence that the host cancelled.
  idle(1)
  assert.equal(returns,1)
  load(1)
  await tick()
  window.actions.ready(true)
  assert.equal(sent.at(-1).t,'ready','the guest can ready up again in the same room')
  assert.equal(loads,1)

  receive({t:'abort',round:2})
  load(2)
  receive({...welcome,round:2,loading:true,lobby})
  await tick()
  assert.equal(loads,1,'neither late load nor reconnect may reopen a cancelled round')
  assert.equal(rooms.roster[1].ready,false,'a stale welcome cannot restore old readiness')

  load(3)
  idle(1)
  receive({t:'abort',round:2})
  await tick()
  assert.deepEqual(sent.at(-1),{t:'loaded',round:3})
  assert.equal(rooms.roster[1].ready,true)
  receive({t:'go',round:3,at:performance.now()+3200,sent:performance.now()})
  assert.ok(rooms.race)
  assert.deepEqual([loads,returns,starts],[2,1,1])
  rooms.leave()
})
