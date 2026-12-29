import assert from 'node:assert/strict'
import {test} from 'node:test'
import {openPreferred,relayJoinDeadline,type Route} from '../src/transport.ts'
import type {Events,Link} from '../src/link.ts'

type Options={
  host?:boolean,occupied?:boolean,rtc?:boolean,domestic?:boolean
  onStart?:(route:Route,events:Events)=>void
}

function run({host=false,occupied=false,rtc=true,domestic=true,onStart}:Options={}){
  const channels={} as Record<Route,Events>
  const started:Route[]=[],stopped:Route[]=[],joined:string[]=[],log:string[]=[]
  const path=(name:Route)=>(events:Events)=>{
    started.push(name)
    channels[name]=events
    onStart?.(name,events)
    return ()=>{stopped.push(name)}
  }
  const link=():Link=>({
    send(p){joined.push(String(p.t))},
    close(){log.push('discarded')}
  })
  const stop=openPreferred(host,{
    relayJoin:()=>({t:'join'}),
    opened(){log.push('opened')},
    connected(l){
      log.push('connected '+l.route)
      if(!host)l.send({t:'join',key:'private-ticket'})
    },
    closed(l){log.push('closed '+l.route)},
    packet(l){log.push('packet '+l.route)},
    status(){},
    route(name,ready){log.push(name+' '+ready)},
    fail(message,retry){log.push(retry?'new code':'failed '+message)},
    seal(){if(occupied)log.push('sealed');return occupied},
  },rtc?path('direct'):undefined,domestic?path('domestic'):undefined,path('relay'))
  return {channels,link,started,stopped,joined,log,stop}
}

test('relay may pipeline a join only when no other route can still win',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const sole=run({rtc:false,domestic:false}),r=run(),host=run({host:true})
  await Promise.resolve()
  assert.equal(sole.channels.relay.relayJoin?.()?.t,'join')
  assert.equal(host.channels.relay.relayJoin?.(),undefined)
  t.mock.timers.tick(3500)
  t.mock.timers.tick(7500)
  assert.equal(r.channels.relay.relayJoin?.(),undefined)
  r.channels.direct.fail('error')
  assert.equal(r.channels.relay.relayJoin?.(),undefined)
  r.channels.domestic.fail('error')
  assert.equal(r.channels.relay.relayJoin?.()?.t,'join')
  r.stop();host.stop();sole.stop()
  assert.equal(r.channels.relay.relayJoin?.(),undefined)
})

test('WebRTC success before its deadline never opens either guest relay',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=run()
  await Promise.resolve()
  t.mock.timers.tick(3499)
  r.channels.direct.connected(r.link())
  t.mock.timers.tick(10000)
  r.stop()
  assert.deepEqual(r.started,['direct'])
  assert.deepEqual(r.stopped,['direct'])
  assert.deepEqual(r.joined,['join'])
})

for(const rtc of [true,false]){
  test('a 5.9 s domestic login beats a warm backup, WebRTC enabled: '+rtc,async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    const r=run({rtc})
    await Promise.resolve()
    if(rtc)t.mock.timers.tick(3500)
    t.mock.timers.tick(5900)
    r.channels.domestic.connected(r.link())
    t.mock.timers.tick(20000)
    assert.deepEqual(r.started,rtc?['direct','domestic']:['domestic'])
    assert.deepEqual(r.joined,['join'])
    r.stop()
  })
}

test('a missing domestic configuration retains the direct-only timetable and cold backup budget',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=run({domestic:false})
  await Promise.resolve()
  t.mock.timers.tick(3499)
  assert.deepEqual(r.started,['direct'])
  t.mock.timers.tick(1)
  assert.deepEqual(r.started,['direct','relay'])
  assert.equal(relayJoinDeadline(false),82000)
  assert.equal(relayJoinDeadline(true),90000)
  assert.ok(relayJoinDeadline(true)-3500-7500>=75000)
  r.stop()
})

test('a domestic failure starts the backup immediately even without WebRTC',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=run({rtc:false})
  await Promise.resolve()
  t.mock.timers.tick(850)
  r.channels.domestic.fail('offline')
  assert.deepEqual(r.started,['domestic','relay'])
  r.channels.relay.connected(r.link())
  t.mock.timers.tick(8000)
  assert.deepEqual(r.joined,['join'])
  r.stop()
})

test('no WebRTC goes straight to domestic and can rejoin only after the old link closes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=run({rtc:false})
  await Promise.resolve()
  const cn=r.channels.domestic,first=r.link()
  cn.connected(first)
  cn.connected(first)
  cn.connected(r.link())
  assert.deepEqual(r.joined,['join'])
  cn.closed(first)
  cn.packet(first,{t:'late'})
  cn.connected(r.link())
  t.mock.timers.tick(10000)
  r.stop()
  assert.deepEqual(r.started,['domestic'])
  assert.deepEqual(r.joined,['join','join'])
  assert.deepEqual(r.log,['connected domestic','discarded','closed domestic','connected domestic'])
})

test('late direct failure does not shorten the domestic timeout, first connection wins',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=run()
  await Promise.resolve()
  t.mock.timers.tick(3500)
  r.channels.direct.fail('late failure')
  t.mock.timers.tick(7499)
  assert.deepEqual(r.started,['direct','domestic'])
  t.mock.timers.tick(1)
  assert.deepEqual(r.started,['direct','domestic','relay'])
  const winner=r.link(),loser=r.link()
  r.channels.domestic.connected(winner)
  r.channels.relay.connected(loser)
  r.channels.relay.packet(loser,{t:'late'})
  r.channels.relay.fail('stale',true)
  r.channels.domestic.packet(winner,{t:'welcome'})
  r.stop()
  assert.deepEqual(r.stopped,['direct','relay','domestic'])
  assert.deepEqual(r.joined,['join'])
  assert.deepEqual(r.log,['connected domestic','discarded','packet domestic'])
})

test('a synchronous failure at either startup immediately advances without orphaning timers',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=run({onStart(name,e){
    if(name==='direct')throw new Error('blocked')
    if(name==='domestic')e.fail('unavailable')
  }})
  await Promise.resolve()
  assert.deepEqual(r.started,['direct','domestic','relay'])
  r.channels.relay.connected(r.link())
  r.channels.domestic.connected(r.link())
  r.channels.relay.fail('ended')
  t.mock.timers.tick(10000)
  r.stop()
  assert.deepEqual(r.stopped,['domestic','relay'])
  assert.deepEqual(r.joined,['join'])
  assert.deepEqual(r.log,['connected relay','discarded','closed relay','failed ended'])
})

test('late RTC can still win after both relays start',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=run()
  await Promise.resolve()
  t.mock.timers.tick(3500)
  r.channels.domestic.fail('offline')
  assert.deepEqual(r.started,['direct','domestic','relay'])
  r.channels.direct.connected(r.link())
  r.channels.relay.connected(r.link())
  r.stop()
  assert.deepEqual(r.joined,['join'])
  assert.deepEqual(r.log,['connected direct','discarded'])
})

test('failure waits for all active paths and is reported only once',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=run()
  await Promise.resolve()
  t.mock.timers.tick(3500)
  t.mock.timers.tick(7500)
  r.channels.relay.fail('offline')
  r.channels.domestic.fail('offline too')
  assert.deepEqual(r.log,[])
  r.channels.direct.fail('expired')
  r.channels.direct.fail('expired')
  assert.deepEqual(r.log,['failed offline'])
  assert.deepEqual(r.stopped,['relay','domestic','direct'])
})

test('cancelling during fallback isolates a new guest from old timers and callbacks',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const old=run()
  await Promise.resolve()
  t.mock.timers.tick(3500)
  old.stop()
  const current=run({rtc:false,domestic:false})
  await Promise.resolve()
  old.channels.domestic.connected(old.link())
  old.channels.direct.fail('late')
  t.mock.timers.tick(8000)
  current.channels.relay.connected(current.link())
  current.stop()
  assert.deepEqual(old.started,['direct','domestic'])
  assert.deepEqual(old.stopped,['direct','domestic'])
  assert.deepEqual(old.log,['discarded'])
  assert.deepEqual(old.joined,[])
  assert.deepEqual(current.started,['relay'])
  assert.deepEqual(current.joined,['join'])
})

test('a three-route host keeps both surviving channels after a relay failure',async()=>{
  const r=run({host:true})
  await Promise.resolve()
  const a=r.link(),b=r.link(),c=r.link()
  for(const name of ['direct','domestic','relay'] as const)r.channels[name].opened()
  r.channels.direct.connected(a)
  r.channels.domestic.connected(b)
  r.channels.relay.connected(c)
  r.channels.relay.fail('offline')
  r.channels.relay.packet(c,{t:'late'})
  r.channels.direct.packet(a,{t:'input'})
  r.channels.domestic.packet(b,{t:'input'})
  r.stop()
  assert.deepEqual(r.log,['opened','direct true','domestic true','relay true',
    'connected direct','connected domestic','connected relay','closed relay',
    'relay false','packet direct','packet domestic'])
})

test('domestic code collision retries an empty host, but seals an occupied one',async()=>{
  for(const occupied of [false,true]){
    const r=run({host:true,occupied})
    await Promise.resolve()
    const a=r.link()
    r.channels.direct.opened()
    if(occupied)r.channels.direct.connected(a)
    r.channels.domestic.fail('taken',true)
    r.channels.direct.packet(a,{t:'input'})
    assert.equal(r.log.at(-1),occupied?'packet direct':'new code')
    assert.equal(r.log.includes('sealed'),occupied)
    r.stop()
    assert.deepEqual(r.stopped.sort(),['direct','domestic','relay'])
  }
})

test('synchronous host collision stops registration before another path starts',async()=>{
  const r=run({host:true,onStart(name,e){if(name==='domestic')e.fail('taken',true)}})
  await Promise.resolve()
  assert.deepEqual(r.started,['relay','domestic'])
  assert.deepEqual(r.stopped,['relay','domestic'])
  assert.deepEqual(r.log,['new code'])
})

test('a collision on guest admission cannot make the guest create a different room',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=run({rtc:false})
  await Promise.resolve()
  r.channels.domestic.fail('taken',true)
  t.mock.timers.tick(3000)
  assert.deepEqual(r.started,['domestic'])
  assert.deepEqual(r.stopped,['domestic'])
  assert.deepEqual(r.log,['failed taken'])
})

test('only active host paths can seal an occupied grid',async()=>{
  const host=run({host:true,occupied:true})
  const guest=run({rtc:false,occupied:true})
  await Promise.resolve()
  assert.equal(guest.channels.domestic.seal?.(),false)
  assert.equal(host.channels.domestic.seal?.(),true)
  host.channels.domestic.fail('offline')
  assert.equal(host.channels.domestic.seal?.(),false)
  host.stop()
  guest.stop()
  assert.equal(host.channels.direct.seal?.(),false)
  assert.equal(host.log.filter(item=>item==='sealed').length,1)
  assert.deepEqual(guest.log,[])
})
