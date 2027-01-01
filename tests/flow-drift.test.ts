import assert from 'node:assert/strict'
import test from 'node:test'
import {createDrive,createLegacyDrive,type Track} from '../src/drive.ts'
import {createTrainingCourse} from '../src/training-course.ts'

const plane:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas={throttle:true,brake:false,nitro:false,spray:false,steer:0,drift:false}
const drift=(steer:number)=>({...gas,steer,drift:true})
const deg=180/Math.PI
const speeds=[120,180,240,280]
type Car=ReturnType<typeof createDrive>

for(const model of ['R10','R11'] as const)test(model+' lifting Shift with right held follows the training hairpin without diving inside',()=>{
  const track=createTrainingCourse()
  // On a bend the lane tangent rotates too. Compare angular speed in world space.
  const yaw=(d:Car)=>{
    const p=track.sample(d.s)
    return (Math.atan2(p.tz,p.tx)+d.travelYaw)*deg
  }
  const car=()=>createLegacyDrive(track,'deep',62,model)
  // R11 can turn around well before the end of this 68 m radius arc.
  // The control car keeps feathering Shift (14 ticks down, 10 up).
  const corner=(tick:number)=>({...gas,steer:1,drift:model==='R10'||tick%24<14})
  const control=car(),lift=car()
  let rate=0
  for(const d of [control,lift]){
    d.practiceGrid(track.segments[7].s-55,180)
    for(let i=0;i<60;i++)d.step(gas)
    for(let i=0;i<60;i++){
      const before=yaw(d)
      d.step(corner(i))
      rate=yaw(d)-before
    }
    assert.ok(d.sliding && !d.hit && !d.contact)
  }
  for(let tick=1;tick<=39;tick++){
    const base=yaw(control),before=yaw(lift)
    control.step(corner(60+tick-1))
    lift.step({...gas,steer:1})
    const next=yaw(lift)-before
    assert.ok(!control.hit && !control.contact && !lift.hit && !lift.contact,`contact on tick ${tick}`)
    if(tick<=30)assert.ok(Math.abs(lift.offset-control.offset)<2.2,`offset gap on tick ${tick}`)
    assert.ok(next>0 && next<2*(yaw(control)-base),`trajectory rotated ${next}° on tick ${tick}`)
    assert.ok(Math.abs(next-rate)<.25,`abrupt yaw change on tick ${tick}`)
    rate=next
  }
  assert.ok(!lift.sliding && Math.abs(lift.slipAngle)<Math.abs(control.slipAngle))
})

function start(kph:number){
  const d=createDrive(plane,'deep',62)
  d.speed=kph/3.6
  return d
}

test('a short pull settles a loaded slide sooner than coasting, without a tail snap',()=>{
  for(const kph of speeds)for(const side of [-1,1]){
    const [coast,pull]=[0,3].map(taps=>{
      const d=start(kph)
      for(let i=0;i<26;i++)d.step(drift(side))
      const entry=d.travelYaw
      let midway=0
      for(let tick=1;tick<=60;tick++){
        const nose=d.heading,slip=side*d.slipAngle
        d.step({...gas,steer:tick<=taps?-side:0})
        assert.ok(Math.abs(d.heading-nose)*deg<5)
        assert.ok(side*d.slipAngle>=-.02 && side*d.slipAngle<=slip+.005)
        // The shallower low-speed slide has already settled after 12 ticks.
        if(tick===(kph===120?8:12))midway=side*d.slipAngle*deg
      }
      assert.ok(Math.abs(d.slipAngle)*deg<1 && !d.switchCount)
      return {midway,turn:side*(d.travelYaw-entry)*deg}
    })
    assert.ok(coast.turn>3 && pull.turn<coast.turn)
    assert.ok(pull.midway>10 && coast.midway>pull.midway+10)
  }
})

test('a late lift and a short pull drive away on mirrored return lines',()=>{
  // Begin above the speed needed to turn the full 180 degrees.
  for(const kph of [150,180,240,280]){
    const [left,right]=[-1,1].map(side=>{
      const d=start(kph)
      for(let i=0;i<320 && side*d.travelYaw*deg<166;i++)d.step(drift(side))
      assert.ok(Math.abs(side*d.travelYaw*deg-166)<3)
      for(let i=0;i<18;i++)d.step({...gas,steer:side})
      for(let i=0;i<48;i++)d.step({...gas,steer:i<3?-side:0})
      const x=d.raceDistance,z=d.offset
      for(let i=0;i<30;i++)d.step(gas)
      assert.ok(d.raceDistance<x-13 && Math.abs(d.offset-z)<2 && d.wrongWay)
      assert.ok(Math.abs(side*d.heading*deg-180)<5)
      return d
    })
    assert.ok(Math.abs(left.offset+right.offset)<1e-6)
    assert.ok(Math.abs(left.raceDistance-right.raceDistance)<1e-6)
  }
})
