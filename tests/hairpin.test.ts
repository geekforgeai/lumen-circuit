import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,type Track} from '../src/drive.ts'
import {getCourse} from '../src/courses.ts'

const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const line:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const degrees=(angle:number)=>angle*180/Math.PI

test('deep steering preserves a tap, builds real curvature, coasts and gives priority to the pull',()=>{
  for(const side of [-1,1])for(const kph of [120,180,280]){
    const cars=(['deep','sport'] as const).map(profile=>createDrive(line,profile))
    const [deep,classic]=cars
    for(const d of cars){
      d.speed=kph/3.6
      if(kph===280)d.nitro=2
    }
    const steer={...gas,steer:side,drift:true}
    for(let i=1;i<=60;i++){
      const before=deep.slipAngle
      for(const d of cars)d.step(steer)
      assert.ok(Math.abs(degrees(deep.slipAngle-before))<4)
      if(i<=35){
        assert.equal(deep.travelYaw,classic.travelYaw)
        assert.equal(deep.slipAngle,classic.slipAngle)
      }
    }
    const peak=degrees(deep.slipAngle)*side
    assert.ok(peak>58 && peak<65 && peak-degrees(classic.slipAngle)*side>14)
    const radii=cars.map(d=>{
      const before=d.travelYaw
      d.step(steer)
      return d.speed/60/(side*(d.travelYaw-before))
    })
    assert.ok(radii[0]<radii[1]-2)
    for(let i=0;i<6;i++)deep.step(gas)
    assert.ok(deep.coastingDrift && side*degrees(deep.slipAngle)>peak*.85)
    for(let i=0;i<10;i++)deep.step({...gas,steer:-side})
    assert.ok(Math.abs(degrees(deep.slipAngle))<4)
    assert.equal(deep.shots,2)
  }
})

test('the harbor turn prompt leaves time to initiate and pull back in deep mode',()=>{
  const t=getCourse('harbor')
  const d=createDrive(t,'deep')
  const entry=t.segments.find(seg=>seg.k)!.s
  let counter=0
  for(let i=0;i<700 && d.s<390;i++){
    if(d.s<entry)d.step(gas)
    else if(d.s<268)d.step({...gas,drift:true,steer:1})
    else if(counter++<6)d.step({...gas,drift:true,steer:-1})
    else d.step(gas)
    assert.equal(d.hit,0)
  }
  assert.ok(d.s>=390)
})

// Analytic U-turn with two straight tangents. No bend information, turn assist
// or target line is available to the car. Measure world heading after the exit.
for(const side of [-1,1]){
  test('one held drift through a 180 degree '+(side===1?'right':'left')+' hairpin, then a cut and two sprays',()=>{
    const r=68,entry=55,end=entry+Math.PI*r
    const track:Track={length:1000,halfWidth:10,sample(s){
      const u=s-entry
      if(u<0)return {x:u,z:0,tx:1,tz:0}
      if(s>=end)return {x:end-s,z:2*r*side,tx:-1,tz:0}
      const a=u/r
      return {x:Math.sin(a)*r,z:(1-Math.cos(a))*r*side,tx:Math.cos(a),tz:side*Math.sin(a)}
    }}
    const d=createDrive(track,'deep',7)
    d.speed=50
    let exit=0,peak=0
    for(let i=0;i<600 && d.s<end+25;i++){
      if(d.s<46.5)d.step(gas)
      else if(d.s<end-2 && !exit)d.step({...gas,steer:side,drift:true})
      else{
        exit++
        d.step({...gas,steer:exit<=5?-side:0,drift:exit<=5||exit===7,spray:exit===9||exit===22})
      }
      peak=Math.max(peak,side*degrees(d.slipAngle))
      assert.equal(d.hit,0)
      assert.ok(Math.abs(d.offset)<3)
    }
    assert.ok(peak>60 && d.s>end+25)
    const p=track.sample(d.s)
    assert.ok(Math.abs(Math.abs(degrees(Math.atan2(p.tz,p.tx)+d.travelYaw))-180)<2)
    assert.equal(d.bankCount,1)
    assert.equal(d.miniCount,2)
    assert.equal(d.switchCount,0)
  })
}
