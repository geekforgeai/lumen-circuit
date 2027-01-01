import assert from 'node:assert/strict'
import test from 'node:test'
import {createLegacyDrive,type Track} from '../src/drive.ts'
import {getCourse} from '../src/courses.ts'
import {createTrainingCourse} from '../src/training-course.ts'

// No road curvature, centre-line force or wall to turn the car.
const plane:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas={throttle:true,steer:0,drift:false,nitro:false,brake:false,spray:false}
const degrees=(angle:number)=>angle*180/Math.PI
const versions=['R4','R5','R6'] as const
type Version=typeof versions[number]
const snowOwl=(track:Track,version:Version)=>createLegacyDrive(track,'deep',62,version)
const start=(kph:number,version:Version='R6')=>{
  const d=snowOwl(plane,version)
  d.speed=kph/3.6
  return d
}

test('R4 one continuous press opens smoothly past 70, 90 and 150 degrees without banking a jet',()=>{
  for(const kph of [120,180,240,280])for(const side of [-1,1]){
    const d=start(kph,'R4')
    for(let t=1;t<=160;t++){
      const before=side*degrees(d.slipAngle)
      d.step({...gas,drift:true,steer:side})
      const angle=side*degrees(d.slipAngle)
      assert.ok(angle<180.0001 && angle-before<4)
      if(before>38 && before<178)assert.ok(angle-before>.4,`${kph} km/h: ${before} → ${angle}`)
    }
    assert.ok(side*degrees(d.slipAngle)>179)
    assert.deepEqual([d.bankCount,d.miniCount,d.switchCount],[0,0,0])
  }
})

test('R6 holds one smooth forward arc with less sideslip on faster entries',()=>{
  for(const side of [-1,1]){
    let previousPeak=84
    for(const kph of [120,180,240,280]){
      const d=start(kph)
      let peak=0
      for(let i=0;i<300 && side*degrees(d.travelYaw)<177;i++){
        const nose=d.heading,travel=d.travelYaw
        d.step({...gas,drift:true,steer:side})
        const turn=side*degrees(d.travelYaw-travel)
        const rotation=side*degrees(d.heading-nose)
        assert.ok(turn>0 && turn<1.5)
        assert.ok(rotation>0 && rotation<4.2)
        peak=Math.max(peak,side*degrees(d.slipAngle))
      }
      assert.ok(peak>62 && peak<previousPeak-2)
      previousPeak=peak
      assert.ok(side*degrees(d.travelYaw)>=177 && Math.abs(degrees(d.slipAngle))<8)
      assert.deepEqual([d.bankCount,d.miniCount,d.switchCount],[0,0,0])
    }
  }
})

test('R6 lifting Shift into a bend keeps steering authority without a sudden inward hook',()=>{
  for(const kph of [120,180,240,280])for(const side of [-1,1]){
    const hold={...gas,steer:side,drift:true}
    const [lift,held,coast]=[{...gas,steer:side},hold,gas].map(input=>{
      const d=start(kph)
      for(let i=0;i<60;i++)d.step(hold)
      const angle=d.travelYaw
      for(let i=0;i<30;i++){
        const previous=d.travelYaw
        d.step(input)
        assert.ok(side*degrees(d.travelYaw-previous)<1)
      }
      assert.equal(d.miniCount,0)
      return side*degrees(d.travelYaw-angle)
    })
    assert.ok(lift>18 && lift<27)
    assert.ok(Math.abs(lift-held)<5 && lift>coast+10)
  }
})

for(const version of versions)test(`${version} Snow Owl opens early and bends its actual path before the apex`,()=>{
  for(const side of [-1,1]){
    const d=start(180,version)
    const checkpoints=new Map(version==='R4'
      ? [[6,18],[12,35],[18,52],[30,80],[48,115],[60,140],[90,175]]
      : version==='R5'
        ? [[6,18],[12,35],[18,50],[30,74],[48,84],[60,86],[90,86]]
        : [[6,17],[12,33],[18,49],[30,66],[48,73],[60,74],[90,68]])
    for(let i=1;i<=90;i++){
      d.step({...gas,drift:true,steer:side})
      const expected=checkpoints.get(i)
      if(expected)assert.ok(Math.abs(side*degrees(d.slipAngle)-expected)<5, 'frame '+i)
      if(i===30)assert.ok(side*degrees(d.travelYaw)>17 && side*d.offset>3)
      if(i===60)assert.ok(side*degrees(d.travelYaw)>37 && side*d.offset>13)
    }
    assert.ok(d.speed*3.6>175)
    assert.equal(d.bankCount,0)
  }
})

for(const version of versions)test(`${version} unload, catch the current angle, coast or actively pull at any depth`,()=>{
  for(const t of [26,52,73,100,128])for(const side of [-1,1]){
    const d=start(180,version),hold={...gas,drift:true,steer:side}
    for(let i=0;i<t;i++)d.step(hold)
    const peak=side*degrees(d.slipAngle)
    for(let i=0;i<6;i++)d.step({...gas,drift:true})
    const trim=side*degrees(d.slipAngle)
    const arc=d.driftTurn
    let caught=trim
    for(let i=0;i<18;i++){
      d.step(hold)
      caught=Math.max(caught,side*degrees(d.slipAngle))
    }
    if(version==='R6'){
      // A 100 ms lift eases the tail out of its slide without snapping
      // straight. Reapplying can catch the slide while the path keeps turning.
      assert.ok(trim>peak-10 && trim<peak-2)
      assert.ok(caught>trim+1.5 && caught<trim+15)
      assert.ok(degrees(d.driftTurn-arc)>8)
      assert.equal(d.switchCount,0)
    }else{
      assert.ok(trim<peak-5 && trim>peak-22)
      assert.ok(side*degrees(d.slipAngle)>trim+(version==='R5' && t>=100?5:9))
    }
    const release=side*degrees(d.slipAngle),yaw=d.travelYaw
    for(let i=0;i<6;i++)d.step(gas)
    assert.ok(side*degrees(d.slipAngle)>(version==='R6' ? .9 : .85)*release && (d.travelYaw-yaw)*side>0)
    for(let i=0;i<6;i++)d.step({...gas,steer:-side})
    const pulled=side*degrees(d.slipAngle)
    if(version==='R6')assert.ok(pulled<release-14 && pulled>release-24)
    else assert.ok(pulled<release-9 && pulled>release-36)
    for(let i=0;i<55;i++)d.step(gas)
    assert.ok(Math.abs(degrees(d.slipAngle))<2)
  }
})

for(const version of versions)test(`${version} steering through a lift reverses displacement and drives away on the new heading`,()=>{
  for(const side of [-1,1]){
    let width=0
    const legacy=version==='R4'
    // R4 lifts while rear-first. R5 and R6 unwind the nose during the arc and
    // lift with the final 30 degrees of the path still to turn.
    for(const [speed,ticks] of [[120,116],[180,120],[240,124],[280,119]]){
      const d=start(speed,version)
      for(let i=0;i<(legacy?ticks:300);i++){
        d.step({...gas,steer:side,drift:true})
        if(!legacy && side*degrees(d.travelYaw)>=149.5)break
      }
      if(legacy){
        assert.ok(side*degrees(d.slipAngle)>135)
        assert.ok(side*degrees(d.travelYaw)<135)
      }else{
        assert.ok(Math.abs(side*degrees(d.travelYaw)-150)<2)
        const slip=side*degrees(d.slipAngle)
        if(version==='R6')assert.ok(slip>12 && slip<18)
        else assert.ok(slip>15 && slip<30)
      }
      for(let i=0;i<50;i++)d.step({...gas,steer:side})
      for(let i=0;i<40;i++)d.step(gas)
      assert.ok(Math.abs(side*degrees(d.travelYaw)-180)<3)
      assert.ok(Math.abs(degrees(d.slipAngle))<1)
      assert.ok(d.wrongWay)
      assert.ok(side*d.offset>width+(legacy?3:0))
      width=side*d.offset
      const x=d.raceDistance,z=d.offset
      for(let i=0;i<30;i++)d.step(gas)
      assert.ok(d.raceDistance<x-20 && Math.abs(d.offset-z)<1.5)
      assert.equal(d.hit,0)
    }
  }
})

for(const version of versions)test(`${version} low-speed U-turns fit a real straight and leave along the return direction`,()=>{
  for(const track of [createTrainingCourse(),getCourse('frost'),getCourse('neon')]){
    const road=track.segments.filter(s=>!s.k).sort((a,b)=>b.distance-a.distance)[0]
    for(const kph of [60,75,90])for(const side of [-1,1]){
      const d=snowOwl(track,version)
      d.practiceGrid(road.s+road.distance*.35,kph)
      const edge=track.halfWidth-2.7
      d.offset=-side*edge
      let width=0
      function step(steer:number,drift=false){
        d.step({...gas,steer,drift})
        assert.ok(!d.hit && !d.contact)
        assert.ok(d.s>=road.s && d.s<road.s+road.distance)
        width=Math.max(width,edge+side*d.offset)
      }
      // A single held direction and Shift actually turn the path. The
      // chassis angle on its own would not be sufficient to pass this test.
      for(let i=0;i<110 && side*degrees(d.travelYaw)<177;i++)step(side,true)
      assert.ok(side*degrees(d.travelYaw)>=177)
      if(version==='R4')assert.ok(side*degrees(d.slipAngle)>85)
      else {
        assert.ok(Math.abs(degrees(d.slipAngle))<12)
        assert.ok(Math.abs(side*degrees(d.heading)-180)<12)
      }
      for(let i=0;i<6;i++)step(-side)
      for(let i=0;i<46;i++)step(0)
      assert.ok(d.wrongWay && Math.abs(degrees(d.slipAngle))<1)
      assert.ok(Math.abs(side*degrees(d.travelYaw)-180)<4)
      const s=d.s
      for(let i=0;i<25;i++)step(0)
      assert.ok(d.s<s-8)
      assert.ok(width<14)
    }
  }
})

for(const version of ['R5','R6'] as const)test(version+' brushing or hitting a wall after a U-turn preserves the direction of travel',()=>{
  for(const side of [-1,1])for(const angle of [165,176]){
    const d=start(75,version)
    for(let i=0;i<90 && side*degrees(d.travelYaw)<angle;i++)
      d.step({...gas,steer:side,drift:true})
    assert.ok(side*degrees(d.travelYaw)>160)
    d.offset=side*(plane.halfWidth-.1)
    d.step({...gas,steer:-side})
    assert.equal(d.hit>0,angle===165)
    assert.ok(side*d.offset<plane.halfWidth-1)
    assert.ok(Math.cos(d.travelYaw)<-.9 && side*Math.sin(d.travelYaw)<=0)
    const s=d.s
    for(let i=0;i<10;i++)d.step(gas)
    assert.ok(d.wrongWay && d.s<s)
  }
})
