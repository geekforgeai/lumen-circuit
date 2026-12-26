import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,type Track,type DriveInput} from '../src/drive.ts'
import {createCourse} from '../src/harbor.ts'
import {createRhythmDriver} from './rhythmDriver.ts'

const wide:Track={length:10000,halfWidth:5000,sample:s=>({x:s,z:0,tx:1,tz:0})}
const gas:DriveInput={throttle:true,brake:false,steer:0,drift:false,spray:false,nitro:false}
const right={...gas,drift:true,steer:1},left={...right,steer:-1}
const shot={...gas,spray:true}
type Car=ReturnType<typeof createDrive>
function run(car:Car,n:number,keys=gas){for(let i=0;i<n;i++)car.step(keys)}
function slide(speed=48,frames=40,keys=right){
  const car=createDrive(wide,'sport')
  car.speed=speed
  run(car,frames,keys)
  return car
}
const deg=(angle:number)=>180*angle/Math.PI

test('each speed builds an adjustable slip angle, with more carry after a fast release',()=>{
  const samples=[20,48,83].map(v=>{
    const car=slide(v,10)
    const small=deg(car.slipAngle)
    run(car,30,right)
    const peak=deg(car.slipAngle)
    // Deep lock crosses the original 34° cap. A short turn must still stay
    // well below the sustained angle at all three speeds.
    assert.ok(small<32 && peak-small>14 && peak>=42 && peak<52)
    const yaw=car.travelYaw
    const coast={...gas,throttle:false}
    let frames=0
    while(car.drift && frames<60){car.step(coast);frames++}
    assert.ok(!car.drift && frames>=30 && frames<60)
    const carry=deg(car.travelYaw-yaw)
    run(car,30,coast)
    const settled=car.travelYaw
    run(car,15,coast)
    assert.ok(Math.abs(car.travelYaw-settled)<1e-5)
    return {small,peak,frames,carry}
  })
  const [slow,medium,fast]=samples
  assert.ok(slow.peak>medium.peak && medium.peak>fast.peak)
  assert.ok(slow.frames<medium.frames && medium.frames<fast.frames)
  assert.ok(fast.carry>medium.carry && medium.carry>slow.carry)
  assert.ok(slow.carry>2 && fast.carry<10)
})

test('feathering steering trims angle without changing sides, a short correction is reversible',()=>{
  const d=slide(),peak=d.slipAngle
  run(d,10,{...gas,drift:true})
  assert.ok(d.slipAngle>0 && d.slipAngle<peak*.6)
  run(d,26,right)
  assert.ok(d.slipAngle>peak*.95)
  const correction=slide()
  run(correction,6,left)
  assert.ok(correction.drift>0 && correction.drift<.2)
  run(correction,15,right)
  assert.equal(correction.drift,1)
  run(correction,10,left)
  run(correction,10,right)
  assert.equal(correction.drift,0)
})

test('opposite transition crosses neutral promptly and cannot charge the new side before crossing',()=>{
  for(const first of [left,right]){
    const next=first===left?right:left
    const d=slide(48,10,first)
    assert.ok(!d.driftReady)
    d.step(gas)
    const stock=d.gas
    let ticks=0
    while(d.drift*next.steer<0 && ticks<10){
      d.step(next)
      assert.equal(d.gas,stock)
      ticks++
    }
    assert.ok(ticks<=5)
    run(d,22,next)
    assert.equal(d.drift,next.steer)
    assert.ok(d.gas>stock && d.driftReady)
  }
})

test('a new drift accepts a single remaining manual tap on entry or up to 100 ms later',()=>{
  for(const side of [right,left])for(const lag of [0,1,6,7]){
    const d=slide(48,40,side)
    run(d,12)
    run(d,lag,side)
    run(d,3,{...side,spray:true})
    assert.equal(d.miniCount,lag<=6?1:0)
    assert.equal(d.shots,0)
    assert.ok(!d.canLinkSpray)
    run(d,16,side)
    assert.equal(d.driftChain,2)
    assert.ok(d.driftReady)
  }
})

test('using a second spray on re-entry cannot copy it, even with a held key',()=>{
  const d=slide()
  d.step(shot)
  run(d,11)
  run(d,17,{...right,spray:true})
  assert.equal(d.miniCount,2)
  assert.equal(d.burstKind,'double')
  assert.equal(d.driftChain,2)
  run(d,12,shot)
  assert.equal(d.miniCount,2)
  d.step(gas)
  d.step(shot)
  assert.equal(d.miniCount,3)
})

test('an early second press remains buffered across entry, but no new press is invented',()=>{
  const d=slide()
  d.step(shot)
  d.step(gas)
  d.step(shot)
  run(d,6,right)
  assert.equal(d.miniCount,2)
  const hold=slide()
  run(hold,4,shot)
  run(hold,15,{...right,spray:true})
  assert.equal(hold.miniCount,1)
})

test('briefly re-tapping Shift preserves pending sprays but never extends their window',()=>{
  const d=slide()
  d.step(shot)
  d.step(gas)
  d.step({...right,spray:true})
  run(d,10)
  assert.equal(d.miniCount,2)
  assert.equal(d.bankCount,1)
  const short=slide()
  run(short,10)
  short.step(right)
  short.step(shot)
  assert.equal(short.miniCount,1)
  assert.equal(short.bankCount,1)
  const expired=slide()
  run(expired,10)
  for(let i=0;i<4;i++){expired.step(right);expired.step(gas)}
  expired.step(shot)
  assert.equal(expired.miniCount,0)
  assert.equal(expired.bankCount,1)
})

test('a cut double bridging into a new drift belongs to the earlier exit only',()=>{
  const d=slide()
  run(d,2)
  d.step(left)
  d.step(shot)
  run(d,8)
  d.step({...right,spray:true})
  assert.ok(d.cutExit && d.shotIndex===2)
  assert.equal(d.bankCount,1)
  run(d,20,right)
  d.step(gas)
  assert.ok(!d.cutExit)
  assert.equal(d.bankCount,2)
})

test('a continuation needs a charged exit, real steering and a timely next drift',()=>{
  for(const gap of [1,12,21,22]){
    const d=slide()
    run(d,gap)
    run(d,24,right)
    assert.equal(d.driftChain,gap<=21?2:1)
    assert.equal(d.miniCount,0)
  }
  const d=slide()
  run(d,2)
  d.step(right)
  assert.ok(d.canLinkSpray)
  d.step({...gas,brake:true})
  assert.ok(!d.canLinkSpray)
  d.step({...right,spray:true})
  assert.equal(d.miniCount,0)
  assert.equal(d.driftChain,0)
  d.respawn()
  assert.equal(d.slipAngle,0)
  const insufficient=slide(48,5)
  insufficient.step(gas)
  run(insufficient,22,right)
  assert.equal(insufficient.driftChain,1)
})

test('same-tick Shift release and re-press can join a fully charged drift with an exit spray',()=>{
  const d=slide()
  d.step({...right,driftTap:true,sprayTap:true})
  assert.equal(d.miniCount,1)
  assert.equal(d.shots,0)
  run(d,18,right)
  assert.equal(d.driftChain,2)
  d.reset()
  assert.equal(d.driftChain,0)
  assert.equal(d.canLinkSpray,false)
})

test('two long bends accept chained drifts without breaking subsequent cut doubles',()=>{
  const track=createCourse(),d=createDrive(track,'sport'),next=createRhythmDriver(track)
  let cuts=0,links=0,doubles=0,nitros=0
  for(let i=0;i<3600 && d.lap===1;i++){
    const oldChain=d.driftChain,oldCount=d.miniCount
    d.step(next(d))
    if(d.driftChain>oldChain && d.driftChain>1)links++
    if(d.cutFlash===1)cuts++
    if(d.miniCount>oldCount && d.shotIndex===2 && d.cutExit){
      doubles++
      if(d.burstKind==='combo')nitros++
    }
    assert.equal(d.hit,0)
  }
  assert.equal(d.lap,2)
  assert.equal(d.bankCount,10)
  assert.deepEqual([links,cuts,doubles,nitros,d.miniCount],[2,8,8,3,18])
})
