import assert from 'node:assert/strict'
import test from 'node:test'
import {vehicles} from '../src/catalog.ts'
import {createDrive,type DriveInput,type Handling,type Track} from '../src/drive.ts'

const road:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas:DriveInput={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const turn=(side:number)=>({...gas,steer:side,drift:true})
const deg=180/Math.PI
function run(d:ReturnType<typeof createDrive>,ticks:number,input=gas){
  for(let i=0;i<ticks;i++)d.step(input)
}

// Equal speed under nitro isolates tire response from engine ratings.
// Measure lateral displacement in the velocity frame at release.
function sample(car:number,profile:Handling){
  const d=createDrive(road,profile,car)
  d.speed=83
  d.nitro=2.5
  run(d,64,turn(1))
  const before=d.travelYaw
  d.step(turn(1))
  const yaw=d.travelYaw,x=d.s,z=d.offset,tank=d.gas
  const radius=d.speed/60/(yaw-before)
  run(d,24)
  assert.equal(d.gas,tank)
  return {radius,tank,angle:d.slipAngle*deg,inside:(d.offset-z)*Math.cos(yaw)-(d.s-x)*Math.sin(yaw)}
}

test('deep tire tuning changes the arc, rear carry and tank gain without changing sport',()=>{
  const owl=sample(62,'deep'),base=sample(7,'deep'),night=sample(88,'deep')
  assert.ok(owl.radius<base.radius && base.radius<night.radius)
  assert.ok(owl.tank>base.tank && base.tank>night.tank)
  assert.ok(owl.angle<base.angle && base.angle<night.angle)
  assert.ok(owl.inside<base.inside && base.inside<night.inside)
  assert.ok(night.inside-owl.inside>.18 && night.inside-owl.inside<.5)
  assert.deepEqual(sample(62,'sport'),sample(88,'sport'))
})

// Compare the same angle at both speeds. At 80° the rear is still swinging
// out faster, so a few degrees of the trim are spent arresting that motion.
for(const {target,trimMin,pullTicks} of [
  {target:80,trimMin:9,pullTicks:28},
  {target:145,trimMin:12,pullTicks:42}
]){
  test(`a 100 ms trim catches ${target}° again and a held pull crosses centre smoothly`,()=>{
    for(const side of [-1,1])for(const boost of [false,true]){
      const d=createDrive(road,'deep',62)
      d.speed=boost?83:50
      if(boost)d.nitro=3
      const angle=()=>d.slipAngle*side*deg
      for(let i=0;i<75 && angle()<target;i++)d.step(turn(side))
      const peak=angle()
      assert.ok(peak>=target && peak<target+4)
      run(d,6,turn(0))
      assert.ok(angle()<peak-trimMin && angle()>peak-16)
      for(let i=0;i<12 && angle()<peak-1;i++)d.step(turn(side))
      assert.ok(Math.abs(angle()-peak)<2)
      run(d,8,turn(-side))
      assert.ok(angle()>Math.max(60,peak-25) && angle()<peak-10)
      for(let i=9;i<=pullTicks;i++){
        const prior=d.slipAngle
        d.step(turn(-side))
        const delta=side*(prior-d.slipAngle)*deg
        assert.ok(delta>2 && delta<5.5)
        assert.equal(d.switchCount,Number(i>=12))
      }
      assert.ok(angle() < -8)
      assert.equal(d.switchCount,1)
      assert.equal(d.miniCount,0)
    }
  })
}

test('a shallow strike sheds less speed and preserves some slip but still cancels boosts',()=>{
  for(const side of [-1,1]){
    const approach=(ticks:number)=>{
      const d=createDrive({...road,halfWidth:10},'deep',62)
      d.speed=50
      run(d,ticks,turn(side))
      const speed=d.speed
      d.offset=8.9*side
      d.nitro=1
      d.step(gas)
      assert.ok(d.travelYaw*side<0)
      return {hit:d.hit,angle:d.slipAngle*deg*side,ratio:d.speed/speed,boost:d.nitro}
    }
    const brush=approach(6),shallow=approach(9),hard=approach(18)
    assert.equal(brush.hit,0)
    assert.ok(shallow.hit && shallow.angle>10 && shallow.ratio>.88)
    assert.ok(hard.hit && hard.angle===0 && hard.ratio<.8)
    assert.ok(brush.ratio>shallow.ratio && shallow.ratio>hard.ratio)
    assert.ok(brush.boost>0)
    assert.equal(shallow.boost+hard.boost,0)
  }
})

test('the whole deep grid can feint, cut and spend a timed Link double at the same input ticks',()=>{
  for(const {id} of vehicles){
    const d=createDrive(road,'deep',id)
    d.speed=83
    d.nitro=3
    run(d,5,turn(1))
    run(d,3,turn(-1))
    run(d,65,turn(1))
    assert.ok(d.sideCount===1 && d.doubleReady)
    d.step(gas)
    d.step(turn(-1))
    assert.ok(d.cutExit && d.shots===2)
    run(d,8)
    d.step({...gas,sprayTap:true})
    assert.ok(d.linkReady)
    run(d,11)
    d.step({...gas,sprayTap:true})
    assert.ok(d.doubleActive && d.linkJet && d.miniCount===2)
  }
})
