import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openDual,openPreferred,type Route} from '../src/transport.ts'
import type {Events,Link} from '../src/link.ts'

function setup(host:boolean,occupied=false){
  const channels={} as Record<'direct'|'relay',Events>
  const log:string[]=[]
  const start=(route:'direct'|'relay')=>(e:Events)=>{
    channels[route]=e
    log.push('start '+route)
    return ()=>{log.push('stop '+route)}
  }
  const stop=openDual(host,{
    seal(){if(occupied)log.push('sealed');return occupied},
    opened(){log.push('opened')},
    connected(link){log.push('connected '+link.route)},
    closed(link){log.push('closed '+link.route)},
    packet(link){log.push('data '+link.route)},
    fail(_,collision){log.push(collision?'collision':'failed')},
    status(){}
  },start('direct'),start('relay'))
  const link=():Link=>({send(){},close(){log.push('discarded')}})
  return {stop,log,channels,link}
}

test('a cancelled room starts no connections',async()=>{
  const {stop,log}=setup(true)
  stop()
  await Promise.resolve()
  assert.deepEqual(log,[])
})

test('a mixed room opens once and retains the working route',async()=>{
  const {channels,link,stop,log}=setup(true)
  await Promise.resolve()
  const a=link(),b=link()
  channels.relay.opened()
  channels.direct.opened()
  channels.direct.connected(a)
  channels.relay.connected(b)
  channels.relay.fail('offline')
  channels.relay.packet(b,{t:'late'})
  channels.direct.packet(a,{t:'ping'})
  stop()
  assert.deepEqual(log,['start relay','start direct','opened','connected direct',
    'connected relay','stop relay','closed relay','data direct','stop direct'])
})

test('a collision before admission requests a new code',async()=>{
  const {channels,log}=setup(true)
  await Promise.resolve()
  channels.direct.opened()
  channels.relay.fail('taken',true)
  assert.deepEqual(log,['start relay','start direct','opened','stop direct','stop relay','collision'])
})

test('a pending connection without a seat cannot lock an empty room',async()=>{
  const {channels,link,log}=setup(true)
  await Promise.resolve()
  channels.relay.opened()
  channels.relay.connected(link())
  channels.direct.fail('taken',true)
  assert.equal(log.at(-1),'collision')
  assert.ok(!log.includes('sealed'))
})

for(const route of ['direct','relay'] as const){
  test('late secondary collision preserves active '+route+' racers',async()=>{
    const {channels,log,link,stop}=setup(true,true)
    await Promise.resolve()
    const other=route==='relay'?'direct':'relay'
    const a=link()
    channels[route].opened()
    channels[route].connected(a)
    channels[other].fail('taken',true)
    channels[route].packet(a,{t:'input'})
    stop()
    assert.deepEqual(log,['start relay','start direct','opened','connected '+route,
      'sealed','stop '+other,'data '+route,'stop '+route])
  })
}

test('a guest can send its join ticket on only one channel',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {channels,log,link,stop}=setup(false)
  await Promise.resolve()
  t.mock.timers.tick(3500)
  const a=link(),b=link()
  channels.relay.connected(b)
  channels.direct.connected(a)
  channels.direct.packet(a,{t:'late'})
  channels.relay.packet(b,{t:'welcome'})
  stop()
  assert.deepEqual(log,['start direct','start relay','stop direct','connected relay',
    'discarded','data relay','stop relay'])
})

for(const winner of ['direct','domestic'] as const){
  test('a signalling miss starts domestic immediately, keeps direct alive and admits only '+winner,async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    const channels={} as Record<Route,Events>,started:Route[]=[],connected:Link[]=[]
    const start=(route:Route)=>(e:Events)=>{
      started.push(route)
      channels[route]=e
      return ()=>{}
    }
    const stop=openPreferred(false,{
      opened(){},connected(l){connected.push(l)},closed(){},packet(){},status(){},fail(){assert.fail()}
    },start('direct'),start('domestic'),start('relay'))
    await Promise.resolve()
    t.mock.timers.tick(120)
    channels.direct.directMiss?.()
    assert.deepEqual(started,['direct','domestic'])
    channels.direct.directMiss?.()
    t.mock.timers.tick(7499)
    assert.deepEqual(started,['direct','domestic'])
    const other=winner==='direct'?'domestic':'direct'
    channels[winner].connected({send(){},close(){}})
    channels[other].connected({send(){},close(){}})
    channels.direct.directMiss?.()
    t.mock.timers.tick(20000)
    assert.deepEqual(connected.map(l=>l.route),[winner])
    assert.equal(started.length,2)
    stop()
  })
}

test('a direct miss cannot start a non-opted-in fallback early',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {channels,log,stop}=setup(false)
  await Promise.resolve()
  channels.direct.directMiss?.()
  t.mock.timers.tick(3499)
  assert.deepEqual(log,['start direct'])
  t.mock.timers.tick(1)
  assert.deepEqual(log,['start direct','start relay'])
  stop()
})
