import {test} from 'node:test'
import assert from 'node:assert/strict'
import {FinishTake} from '../src/finish-take.ts'

const pose=(s:number,offset=0)=>({s,speed:42,offset,heading:0,drift:0,steer:0,boost:0})
test('the final tracking shot follows the recorded line, including wrapped traffic',()=>{
  const take=new FinishTake(1200)
  const me={...pose(1188,3),heading:3.13}
  const opponent={id:1,name:'杏',state:pose(1191)}
  const ghost={id:0,name:'幽灵',state:pose(1180)}
  take.capture(-12,me,[opponent,ghost])
  me.s=.5;me.heading=-3.13
  opponent.state.s=3.5
  take.capture(.5,me,[opponent,ghost])
  assert.ok(take.ready)
  me.offset=-7;opponent.state.s=215
  const first=take.sample(0),last=take.sample(1)
  assert.equal(first.player.s,1188)
  assert.equal(first.others[0].state.s,1191)
  assert.equal(last.others.length,1)
  assert.equal(last.side,-1)
  assert.equal(last.player.offset,3)
  assert.ok(Math.abs(take.sample(.5).player.heading)>3)
  assert.ok(last.player.s<.00001||last.player.s>1199.9999)
  assert.ok(Math.abs(last.others[0].state.s-3)<.00001)
  take.reset()
  assert.ok(!take.ready)
})
test('no false finish on a prior lap, reset, reverse or a teleport across the line',()=>{
  const take=new FinishTake(1200)
  take.capture(-1200,pose(0),[])
  take.capture(0,pose(0),[])
  assert.ok(!take.ready)
  take.reset()
  take.capture(-34,pose(1166),[])
  take.capture(.2,pose(.2),[])
  assert.ok(!take.ready)
  take.reset()
  take.capture(-12,pose(1188),[])
  take.capture(-16,pose(1184),[])
  assert.ok(!take.ready)
  take.capture(0,pose(0),[])
  assert.equal(take.sample(0).player.s,1187)
})
test('a repeated near-zero frame and parked car cannot replace a confirmed clip',()=>{
  const take=new FinishTake(1200)
  take.capture(-6,pose(1194),[])
  take.capture(-.04,pose(1199.96),[])
  take.capture(.04,pose(.04),[])
  assert.ok(take.ready)
  for(let i=0;i<200;i++)take.capture(.04,pose(.04,4),[])
  assert.equal(take.sample(1).player.offset,0)
})
test('a close rival crossing first remains in view without restoring previous winners',()=>{
  const take=new FinishTake(1200)
  const winner={id:2,name:'杏',state:pose(.1)}
  const rival={id:1,name:'蓝',state:pose(1196)}
  take.capture(-7,pose(1193),[rival])
  rival.state.s=.2
  take.capture(-3,pose(1197),[],()=>[winner,rival])
  take.capture(.1,pose(.1),[],()=>[winner,rival])
  assert.deepEqual(take.sample(1).others.map(r=>r.id),[1])
  assert.ok(Math.abs(take.sample(1).others[0].state.s-.2)<1e-6)
})
