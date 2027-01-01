import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ChaseMotion,angleGap,impactStrength} from '../src/chase-motion.ts'
import {createDrive} from '../src/drive.ts'
import {createTrainingCourse} from '../src/training-course.ts'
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
  assert.ok(eye.yaw>.08&&eye.yaw<.09)
  eye.reset()
  eye.update(1/60,road,0,0,false)
  assert.equal(eye.yaw,0)
})

test('pausing on a countersteer preserves framing until a seek explicitly resets the view',()=>{
  const eye=new ChaseMotion()
  eye.update(0,road,0,1,false)
  for(let i=1;i<=8;i++)eye.update(1/60,road,0,1-i/8,false)
  const view=()=>[eye.yaw,eye.pan,eye.back,eye.fov,eye.roll]
  const paused=view()
  assert.ok(Math.abs(eye.yaw-eye.pan)>.05)
  for(let i=0;i<5;i++)eye.update(0,road,0,0,false)
  assert.deepEqual(view(),paused)
  eye.reset()
  eye.update(0,road,0,0,false)
  assert.equal(eye.yaw,0)
})

// The rendered yaw includes both the orbit and the independent lens pan.
const facing=(view:ChaseMotion)=>view.yaw-view.pan
const deg=Math.PI/180

test('drifting, lifting and reversing preserve the straight-road height, pitch, distance and zoom',()=>{
  for(const mobile of [true,false])for(const reduced of [false,true]){
    for(const profile of ['deep','sport','assist'] as const){
      const view=new ChaseMotion(mobile)
      const q={...road,profile,free:profile!=='assist'}
      view.update(0,q,0,0,reduced)
      const frame=()=>[view.rise,view.pitch,view.back,view.fov]
      const straight=frame()
      for(const drift of [1,0,-1,0,1]){
        for(let i=0;i<24;i++){
          const slip=drift*.85
          view.update(1/30,{...q,heading:slip,drift},0,slip,reduced,profile==='deep',true)
          assert.deepEqual(frame(),straight)
          if(mobile||reduced)assert.equal(view.roll,0)
        }
      }
    }
  }
})

test('a 240 km/h 12 m hairpin keeps the phone horizon steady as speed changes',()=>{
  const track=createTrainingCourse('hairpin')
  for(const hz of [30,60,120]){
    const d=createDrive(track,'deep',62)
    d.practiceGrid(160,240)
    const eye=new ChaseMotion(true)
    // Normalized horizon, measured from the top of a landscape phone.
    const horizon=()=>.5-.5*Math.tan(eye.pitch)/Math.tan(eye.fov*deg/2)
    eye.update(0,d,0,0,false,true,true)
    const start=horizon(),rise=eye.rise
    let previous=start,ticks=0
    for(let frame=1;frame<=hz*1.5;frame++){
      while(ticks<Math.floor(frame*60/hz)){
        d.step({steer:1,throttle:true,brake:false,drift:true,nitro:false,spray:false})
        ticks++
      }
      const p=track.sample(d.s)
      eye.update(1/hz,d,Math.atan2(-p.tx,-p.tz),d.slipAngle,false,true,true)
      assert.ok(Math.abs(eye.rise-rise)<.05)
      assert.ok(Math.abs(horizon()-start)<.012)
      assert.ok(Math.abs(horizon()-previous)*390<1)
      previous=horizon()
    }
    assert.ok(d.s>210 && Math.abs(angleGap(eye.yaw,Math.PI))<2*deg)
  }
})

test('a fast entry shows the exit without swinging the view across the approaching road',()=>{
  for(const side of [-1,1]){
    const eye=new ChaseMotion()
    eye.update(0,road,0,0,false)
    let previous=0
    for(let tick=1;tick<=60;tick++){
      const travel=side*tick*.75*deg
      const slip=side*Math.min(1,tick/30)*1.4
      eye.update(1/60,{...road,speed:77,boost:1,travelYaw:travel,heading:travel+slip},0,slip,false)
      const view=-side*facing(eye)
      assert.ok(view>previous && view-previous<2*deg)
      const ahead=view-side*travel
      if(tick>=18)assert.ok(ahead>3*deg && ahead<13*deg)
      previous=view
    }
    assert.ok(eye.fov>58 && eye.fov<65)
  }
})

test('a fast countersteer crosses centre once without a snap or rebound',()=>{
  const eye=new ChaseMotion()
  eye.update(0,road,0,1.5,false)
  let previous=facing(eye)
  assert.ok(previous < -6*deg)
  for(let tick=1;tick<=36;tick++){
    eye.update(1/60,road,0,-1.5,false)
    const next=facing(eye)
    assert.ok(next>=previous && next-previous<2.5*deg)
    if(tick===3)assert.ok(next<0)
    if(tick===12)assert.ok(next>0)
    previous=next
  }
  assert.ok(previous>6*deg && previous<10*deg)
})

test('turn preview follows world travel across tangent seams at phone and desktop rates',()=>{
  function sample(hz:number,variableTangent:boolean){
    const eye=new ChaseMotion(),angles:number[]=[]
    for(let i=0;i<=hz*2;i++){
      // The physics clock is 60 Hz even on a higher refresh display.
      const t=Math.floor(i*60/hz)/60
      const slip=1.32*Math.sin(1.5*Math.PI*t)
      const travel=.18*(1-Math.cos(1.5*Math.PI*t))
      const tangent=variableTangent?angleGap(0,3.07+.47*t):3.07
      const travelYaw=tangent-3.07+travel
      eye.update(i?1/hz:0,{...road,travelYaw,heading:travelYaw+slip},tangent,slip,false)
      if(i%(hz/30)===0)angles.push(facing(eye))
    }
    return angles
  }
  const reference=sample(60,false)
  for(const hz of [30,60,120]){
    sample(hz,true).forEach((angle,i)=>{
      assert.ok(Math.abs(angleGap(reference[i],angle))<(hz===60?1e-7:1.15*deg))
    })
  }
})

test('small alternating corrections stay quiet and reduced motion ignores body swing',()=>{
  for(const reduced of [false,true]){
    const eye=new ChaseMotion()
    eye.update(0,road,0,0,reduced)
    for(let i=0;i<90;i++){
      const slip=(i%2?1:-1)*(reduced?1.5:.05)
      eye.update(1/60,{...road,heading:slip,drift:Math.sign(slip)},0,slip,reduced)
      assert.ok(Math.abs(facing(eye))<.1*deg)
      if(reduced)assert.deepEqual([eye.pan,eye.yaw,eye.fov,eye.roll],[0,0,53,0])
    }
  }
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

test('deep hairpins keep the rear in view through a fast 180° turn and a wrapped replay',()=>{
  for(const hz of [30,60,120])for(const side of [-1,1])for(const reduced of [false,true]){
    const eye=new ChaseMotion(),replay=new ChaseMotion()
    const frames=hz*.4,start=side*-3.12
    for(let i=0;i<=frames;i++){
      const turn=side*Math.PI*i/frames
      const tangent=angleGap(0,start-turn*.4)
      const travelYaw=angleGap(0,tangent-start+turn)
      const slip=(reduced?45:35)*deg*Math.sin(turn)
      const heading=angleGap(0,travelYaw+slip)
      const q={...road,travelYaw,heading,drift:side}
      const last=eye.yaw
      eye.update(1/hz,{...q,profile:'deep'},tangent,slip,reduced)
      replay.update(1/hz,q,tangent,slip,reduced,true)
      assert.equal(eye.yaw,replay.yaw)
      assert.equal(eye.pan,0)
      const rear=angleGap(tangent-heading,eye.yaw)
      assert.ok(Math.abs(rear)<35*deg)
      if(i===frames/2)assert.ok(rear*side>27*deg)
      if(i){
        const move=-side*(eye.yaw-last)
        assert.ok(move>0&&move<660*deg/hz)
      }
      if(reduced)assert.deepEqual([eye.fov,eye.roll,eye.kick],[53,0,0])
    }
    assert.ok(Math.abs(angleGap(start-side*Math.PI,eye.yaw))<2*deg)
  }
})

test('deep countersteer and impacts keep the orbit behind the actual body without a lens pan',()=>{
  const eye=new ChaseMotion()
  for(const [turn,slipAngle,hit] of [[149,42,0],[162,17,0],[173,-5,0],[179,-24,0],
    [181,-43,0],[178,0,1],[34,0,1],[36,65,.8],[74,0,0]]){
    const travelYaw=turn*deg,slip=slipAngle*deg,heading=angleGap(0,travelYaw+slip)
    eye.update(1/30,{...road,profile:'deep',travelYaw,heading,hit},0,slip,false)
    assert.ok(Math.abs(angleGap(-heading,eye.yaw))<35*deg)
    assert.equal(facing(eye),eye.yaw)
  }
  const paused=eye.yaw
  eye.update(0,road,0,0,false,true)
  assert.equal(eye.yaw,paused)
  eye.reset()
  eye.update(0,road,0,0,false,true)
  assert.equal(eye.yaw,0)
})
