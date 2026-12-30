import test from 'node:test'
import assert from 'node:assert/strict'
import { canLaunch, capacity, cleanName, invite, parseLobby, player, roomCode } from '../src/net-protocol.ts'

const host={name:'房主',profile:'sport',car:7,id:0,ready:true,online:true,ping:0}
const guest={name:'访客',profile:'assist',car:39,id:2,ready:true,online:true,ping:45}
const room={course:'bridge',laps:2,players:[host,guest]}

test('room invitations parse only the exact six digit route; opening one does not join',()=>{
  const id=roomCode()
  assert.match(id,/^[1-9]\d{5}$/)
  assert.equal(invite('#room='+id),id)
  for(const s of ['#room=ABCDEF','#room=1234567','#room=12345','#room=123456&other=1'])assert.equal(invite(s),'')
})

test('a room member has one assigned slot, a valid car, paint and profile',()=>{
  assert.equal(cleanName('  小车\u0000手\u202E  '),'小车手')
  assert.equal(cleanName('abcdefghijklmnopqrst'),'abcdefgh')
  assert.equal(player({...guest,id:0},3)?.id,3)
  for(const edit of [{car:0},{paint:1.2},{paint:2**24},{name:' '},{profile:'cheat'}]){
    assert.equal(player({...guest,...edit},2),undefined)
  }
})

test('route badges come only from a validated host roster and ignore unknown or stale hints',()=>{
  for(const route of ['direct','domestic','relay','lan','bogus',undefined,{}]){
    const raw={...room,players:[{...host,route},{...guest,route}]}
    const [h,g]=parseLobby(raw,2)!.players
    assert.equal(h.route,undefined)
    assert.equal(g.route,typeof route==='string'&&route!=='bogus'?route:undefined)
    assert.ok(!('route' in player({...guest,route},2)!))
    assert.equal(parseLobby({...raw,players:[host,{...guest,route,online:false}]},2)!.players[1].route,undefined)
  }
})

test('start requires a complete online roster and a fresh ready state from every guest',()=>{
  const normal=parseLobby(room,2)!
  assert.ok(canLaunch(normal))
  assert.ok(!canLaunch({...normal,players:[normal.players[0]]}))
  for(const field of ['online','ready'] as const){
    const invalid=structuredClone(normal)
    invalid.players[1][field]=false
    assert.ok(!canLaunch(invalid))
  }
  assert.equal(parseLobby(room,1),undefined)
  for(const edit of [{course:'moon'},{laps:0},{laps:5},{players:[guest]},{players:[host,guest,guest]},
    {players:[host,{...guest,ping:NaN}]},{players:[host,{...guest,id:capacity}]}]){
    assert.equal(parseLobby({...room,...edit},0),undefined)
  }
})

test('six seats survive gaps and reordering, with every guest required to be ready',()=>{
  assert.equal(capacity,6)
  const players=[host,...[5,3,1,4,2].map(id=>({...guest,id}))]
  const full=parseLobby({...room,players},5)!
  assert.deepEqual(full.players.map(p=>p.id),[0,1,2,3,4,5])
  assert.ok(canLaunch(full))
  full.players[5].ready=false
  assert.ok(!canLaunch(full))
  const gap=parseLobby({...room,players:[host,players[1]]},5)!
  assert.ok(canLaunch(gap))
  const extra={...gap.players[1],id:6}
  const overflow={...full,players:[...gap.players,...full.players.slice(1,5),extra]}
  assert.equal(parseLobby(overflow,5),undefined)
  assert.ok(!canLaunch(overflow))
  assert.ok(!canLaunch({...full,players:full.players.slice(1,4)}))
})
