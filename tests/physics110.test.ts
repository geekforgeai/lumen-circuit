import assert from 'node:assert/strict'
import test from 'node:test'
import {vehicles} from '../src/catalog.ts'
import {createDrive,createLegacyDrive,type DriveInput,type Handling,type Track} from '../src/drive.ts'

const road:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas:DriveInput={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const turn=(side:number)=>({...gas,steer:side,drift:true})
const deg=180/Math.PI
const models=['R5','R6','R7'] as const
type Model=typeof models[number]
function drive(model:Model,track:Track,car:number,profile:Handling='deep'){
  return model==='R7'?createDrive(track,profile,car):createLegacyDrive(track,profile,car,model)
}
function run(d:ReturnType<typeof createDrive>,ticks:number,input=gas){
  for(let i=0;i<ticks;i++)d.step(input)
}

// Equal speed under nitro isolates tire response from engine ratings.
// Measure lateral displacement in the velocity frame at release.
function sample(model:Model,car:number,profile:Handling='deep'){
  const d=drive(model,road,car,profile)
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

for(const model of models)test(`${model} deep tire tuning changes the arc, rear carry and tank gain without changing sport`,()=>{
  const owl=sample(model,62),base=sample(model,7),night=sample(model,88)
  assert.ok(owl.radius<base.radius && base.radius<night.radius)
  assert.ok(owl.tank>base.tank && base.tank>night.tank)
  assert.ok(owl.angle<base.angle && base.angle<night.angle)
  assert.ok(owl.inside<base.inside && base.inside<night.inside)
  assert.ok(night.inside-owl.inside>.18 && night.inside-owl.inside<.5)
  assert.deepEqual(sample(model,62,'sport'),sample(model,88,'sport'))
})

for(const model of ['R6','R7'] as const)test(`${model} Snow Owl reaches a smaller peak at boost speed and settles as the path turns`,()=>{
  for(const side of [-1,1])for(const boost of [false,true]){
    const d=drive(model,road,62)
    d.speed=boost?83:50
    if(boost)d.nitro=3
    let peak=0
    for(let tick=0;tick<115;tick++){
      d.step(turn(side))
      peak=Math.max(peak,side*d.slipAngle*deg)
    }
    if(model==='R7')assert.ok(boost ? peak>46 && peak<50 : peak>53 && peak<57)
    else assert.ok(boost ? peak>62 && peak<68 : peak>71 && peak<76)
    assert.ok(side*d.slipAngle*deg<peak-5 && side*d.travelYaw*deg>65)
    assert.ok(d.doubleReady && !d.bankCount)
  }
})

test('R7 Snow Owl widens its U-turn progressively from a tight pivot to a fast drift',()=>{
  // Measure the path at 180° of travel, independently of when the nose gets
  // there. R6 jumped from 19 m to 26 m across a single 103–104 km/h step.
  for(const side of [-1,1]){
    const input=turn(side)
    let previous=0
    for(let kph=94;kph<=150;kph++){
      const d=drive('R7',road,62)
      d.speed=kph/3.6
      for(let tick=0;tick<300 && side*d.travelYaw<Math.PI;tick++)d.step(input)
      assert.ok(side*d.travelYaw>=Math.PI,`unfinished turn at ${kph} km/h`)
      const width=side*d.offset
      if(kph===94)assert.ok(width>12 && width<15)
      if(kph===110)assert.ok(width>25 && width<30)
      if(kph===150)assert.ok(width>110 && width<140)
      if(previous){
        const delta=width-previous
        assert.ok(delta>0 && delta<(kph<=110?2:5),`${kph} km/h: ${previous} m → ${width} m`)
      }
      previous=width
    }
  }
})

// Compare the same steering sequence at a loaded angle for each physics model.
for(const {model,target,trimMin,trimMax,pullTicks} of [
  {model:'R4',target:80,trimMin:9,trimMax:16,pullTicks:28},
  {model:'R4',target:145,trimMin:12,trimMax:16,pullTicks:42},
  {model:'R5',target:80,trimMin:12,trimMax:16,pullTicks:28},
  {model:'R6',target:70,trimMin:4,trimMax:9,pullTicks:28},
  // With less lead to unwind, R7 reaches the opposite slide's taper earlier.
  {model:'R7',target:53,trimMin:4,trimMax:9,pullTicks:22}
] as const){
  test(`${model} catches a loaded slide after a 100 ms trim and crosses centre smoothly (${target}°)`,()=>{
    for(const side of [-1,1])for(const boost of [false,true]){
      const d=model==='R7'?createDrive(road,'deep',62):createLegacyDrive(road,'deep',62,model)
      d.speed=boost?83:50
      if(boost)d.nitro=3
      const angle=()=>d.slipAngle*side*deg
      const entry=boost && model==='R7'?46:boost && model==='R6'?62:target
      for(let i=0;i<75 && angle()<entry;i++)d.step(turn(side))
      const peak=angle()
      assert.ok(peak>=entry && peak<entry+4)
      run(d,6,turn(0))
      assert.ok(angle()<peak-trimMin && angle()>peak-trimMax)
      for(let i=0;i<(model==='R4'?12:16) && angle()<peak-1;i++)d.step(turn(side))
      assert.ok(Math.abs(angle()-peak)<2)
      run(d,8,turn(-side))
      if(model==='R4')assert.ok(angle()>Math.max(60,peak-25) && angle()<peak-10)
      else if(model==='R5')assert.ok(angle()>peak-27 && angle()<peak-18)
      else assert.ok(angle()>peak-22 && angle()<peak-13)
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

for(const model of [...models,'R8','R9'] as const)test(`${model} shallow strikes shed less speed and preserve some slip but still cancel boosts`,()=>{
  for(const side of [-1,1]){
    const approach=(ticks:number)=>{
      const lane={...road,halfWidth:10}
      const d=model==='R9'?createDrive(lane,'deep',62):createLegacyDrive(lane,'deep',62,model)
      d.speed=50
      run(d,ticks,turn(side))
      const speed=d.speed
      d.offset=8.9*side
      d.nitro=1
      d.step(gas)
      assert.ok(d.travelYaw*side<0)
      const result={hit:d.hit,angle:d.slipAngle*deg*side,ratio:d.speed/speed,boost:d.nitro}
      if(model==='R9' && ticks===18){
        // A hard hit cancels the boost immediately, but the nose must
        // unwind over several ticks instead of snapping onto the rail.
        run(d,20,gas)
        assert.ok(Math.abs(d.slipAngle)<.01)
      }
      return result
    }
    const brush=approach(6),shallow=approach(9),hard=approach(18)
    assert.equal(brush.hit,0)
    assert.ok(shallow.hit && shallow.angle>10 && shallow.ratio>.88)
    assert.ok(hard.hit && hard.ratio<.8)
    if(model==='R9')assert.ok(hard.angle>40 && hard.angle<60)
    else assert.equal(Math.abs(hard.angle),0)
    assert.ok(brush.ratio>shallow.ratio && shallow.ratio>hard.ratio)
    assert.ok(brush.boost>0)
    assert.equal(shallow.boost+hard.boost,0)
  }
})

for(const model of models)test(`${model} lets the whole deep grid feint, cut and spend a timed Link double at the same input ticks`,()=>{
  for(const {id} of vehicles){
    const d=drive(model,road,id)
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
