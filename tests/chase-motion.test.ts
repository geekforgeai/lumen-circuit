import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ChaseMotion,angleGap,impactStrength} from '../src/chase-motion.ts'
import {RenderBudget} from '../src/render-budget.ts'

const road={speed:55,boost:0,airHeight:0,burstFlash:0,burstKind:'' as const,free:true,
  drift:0,travelYaw:0,heading:0,hit:0}

test('the chase follows travel across a wrapped tangent and damps sudden countersteer',()=>{
  const eye=new ChaseMotion()
  eye.update(0,road,3.13,0,false)
  eye.update(1/60,{...road,travelYaw:Math.PI*2-6.26},-3.13,0,false)
  assert.ok(Math.abs(angleGap(eye.yaw,3.13))<1e-7)
  eye.reset()
  eye.update(0,road,0,1,false)
  const before=eye.yaw
  eye.update(1/60,road,0,-1,false)
  assert.ok(eye.yaw>before&&eye.yaw<0)
  for(let i=0;i<30;i++)eye.update(1/60,road,0,-1,false)
  assert.ok(eye.yaw>.22&&eye.yaw<.24)
  eye.reset()
  eye.update(1/60,road,0,0,false)
  assert.equal(eye.yaw,0)
})

test('pausing on a countersteer preserves framing until a seek explicitly resets the view',()=>{
  const eye=new ChaseMotion()
  eye.update(0,road,0,1,false)
  for(let i=1;i<=8;i++)eye.update(1/60,road,0,1-i/8,false)
  const view=()=>[eye.yaw,eye.back,eye.fov,eye.roll]
  const paused=view()
  assert.ok(Math.abs(eye.yaw)>.05)
  for(let i=0;i<5;i++)eye.update(0,road,0,0,false)
  assert.deepEqual(view(),paused)
  eye.reset()
  eye.update(0,road,0,0,false)
  assert.equal(eye.yaw,0)
})

test('a second jet reads over nitro, relaxes gently, and is stable at phone refresh rates',()=>{
  const nitro={...road,boost:1,speed:83}
  const jet={...nitro,burstKind:'combo' as const,burstFlash:1}
  const views=[30,60,120].map(hz=>{
    const eye=new ChaseMotion()
    eye.update(0,nitro,0,0,false)
    const baseline=eye.fov
    for(let i=0;i<hz/10;i++)eye.update(1/hz,jet,0,0,false)
    const max=eye.fov
    assert.ok(max>baseline+1&&max<64)
    for(let i=0;i<hz/10;i++)eye.update(1/hz,nitro,0,0,false)
    assert.ok(eye.fov>(baseline+max)/2&&eye.fov<max)
    return eye.fov
  })
  assert.ok(Math.max(...views)-Math.min(...views)<1e-6)
})

test('glancing hits are quieter and steadier, and reduced motion suppresses all impact shake',()=>{
  assert.ok(impactStrength(50,48)<impactStrength(50,38))
  assert.equal(impactStrength(-50,-48),impactStrength(50,48))
  const hit=(loss:number,reduce=false)=>{
    const lens=new ChaseMotion()
    lens.update(0,road,0,0,reduce)
    lens.update(1/30,{...road,speed:55-loss,hit:.93,drift:1,boost:1},0,.5,reduce)
    return lens
  }
  assert.ok(Math.abs(hit(2).kick)<Math.abs(hit(12).kick)*.25)
  const still=hit(12,true)
  assert.equal(still.roll,0)
  assert.equal(still.kick,0)
  assert.equal(still.fov,53)
  assert.equal(still.back,6.58)
})

test('resolution reacts to sustained slow frames, ignores isolated hiccups and recovers gradually',()=>{
  const b=new RenderBudget()
  const feed=(n:number,dt:number)=>{for(let i=0;i<n;i++)b.sample(dt)}
  b.sample(.7)
  feed(92,1/60)
  assert.equal(b.scale,1)
  b.resetWindow()
  feed(63,1/20)
  assert.equal(b.scale,.75)
  b.resetWindow()
  feed(180,1/60)
  assert.equal(b.scale,.75)
  feed(60,1/60)
  assert.equal(b.scale,.8125)
  feed(900,1/60)
  assert.equal(b.scale,1)
  b.resetWindow()
  feed(180,1/30)
  assert.equal(b.scale,1)
})

test('assisted view eases through tangent seams at both 30 and 120 Hz',()=>{
  const assist={...road,free:false}
  const values=[30,120].map(hz=>{
    const eye=new ChaseMotion()
    eye.update(0,assist,Math.PI-.1,0,false)
    for(let i=0;i<hz/30;i++)eye.update(1/hz,assist,-Math.PI+.1,0,false)
    return angleGap(Math.PI-.1,eye.yaw)
  })
  assert.ok(values[0]>.1&&values[0]<.15)
  assert.ok(Math.abs(values[0]-values[1])<1e-7)
})
