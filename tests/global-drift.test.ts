import test from 'node:test'
import assert from 'node:assert/strict'
import {tracks} from '../src/catalog.ts'
import {createDrive,createLegacyDrive,type DriveInput} from '../src/drive.ts'
import {getCourse} from '../src/track-layout.ts'
import {angleGap,ChaseMotion} from '../src/chase-motion.ts'
import {createCompactTrack,PLANE_ORIGIN} from '../src/compact-track.ts'
import {redEntries} from '../src/compact-drill.ts'

const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const shift={...gas,drift:true}
const right={...shift,steer:1}
const deg=180/Math.PI

// Use real course geometry on the common start straights. A legal U-turn
// goes back down the track, but the car must always be moving nose first.
for(const {id} of tracks)test(`R10 ${id} accepts a full-throttle preloaded U-turn in either direction`,()=>{
  const track=getCourse(id)
  for(const side of [-1,1]){
    const d=createLegacyDrive(track,'deep',62,'R10')
    const eye=new ChaseMotion()
    d.practiceGrid(20,180,-2.1*side)
    function run(input:DriveInput,n:number){
      for(let i=0;i<n;i++){
        const s=d.s,x=d.offset,yaw=eye.yaw
        d.step(input)
        const p=track.sample(d.s,d.offset)
        const tangent=Math.atan2(-p.tx,-p.tz)
        eye.update(1/60,d,tangent,d.slipAngle,false)
        assert.equal(d.hit,0)
        assert.equal(d.brushing,false)
        assert.ok(d.s<track.segments[0].distance)
        assert.ok((d.s-s)*Math.cos(d.heading)+(d.offset-x)*Math.sin(d.heading)>.1)
        assert.ok(Math.abs(angleGap(tangent-d.heading,eye.yaw))*deg<36)
        assert.ok(Math.abs(angleGap(yaw,eye.yaw))*deg<18)
      }
    }
    run(shift,30)
    assert.equal(d.preload,1)
    assert.ok(d.speed*3.6>=180)
    assert.equal(d.travelYaw,0)
    const start=d.s
    run({...shift,steer:side},37)
    assert.ok(Math.abs(side*d.travelYaw*deg-180)<3)
    run({...gas,steer:-side},8)
    run(gas,40)
    assert.ok(start-d.s>10)
    assert.ok(side*d.offset>1.5 && side*d.offset<3.5)
    assert.ok(Math.abs(side*d.travelYaw*deg-180)<1)
  }
})

test('R10 builds lock gradually while driving straight and releases it on a Shift lift',()=>{
  const track=getCourse('frost')
  function entry(held:number,lift=false){
    const d=createLegacyDrive(track,'deep',62,'R10')
    d.practiceGrid(20,180,-2.1)
    // Same entry speed and position for every trial, including the control.
    for(let i=0;i<(lift?30:31)-held;i++)d.step(gas)
    for(let i=0;i<held;i++)d.step(shift)
    if(lift)d.step(gas)
    const load=d.preload
    for(let i=0;i<15;i++)d.step(right)
    assert.equal(d.pivotLoad,load)
    return {load,turn:d.travelYaw*deg,speed:d.speed}
  }
  const normal=entry(0)
  assert.ok(normal.turn<15)
  assert.deepEqual(entry(9),normal)
  assert.deepEqual(entry(30,true),normal)
  let prev=normal
  for(let held=10;held<=30;held++){
    const next=entry(held)
    assert.ok(next.load>prev.load && next.load-prev.load<.17)
    assert.ok(next.turn>=prev.turn && next.turn-prev.turn<25)
    assert.ok(next.speed<=prev.speed)
    prev=next
  }
  assert.equal(prev.load,1)
  assert.ok(prev.turn>85)
})

test('R10 all three preloaded red-line starts tolerate steering up to two ticks before Shift',()=>{
  for(const [index,entry] of redEntries.entries())for(const lead of [0,1,2]){
    const d=createLegacyDrive(createCompactTrack(true),'deep',62,'R10')
    d.practiceGrid(PLANE_ORIGIN+entry.f,entry.speed,entry.x,true)
    const run=(input:DriveInput,n:number)=>{
      for(let i=0;i<n&&!d.compact!.finished;i++)d.step(input)
    }
    run(gas,[0,41,34][index])
    run({...gas,steer:1},lead)
    assert.equal(d.preload,1)
    run(right,37)
    run({...gas,steer:-1},8)
    run(gas,200)
    assert.ok(d.compact!.finished && d.compact!.clean,`${entry.speed} km/h, ${lead} ticks early`)
    assert.equal(d.compact!.hits,0)
    assert.ok(Math.abs(d.travelYaw*deg-180)<1)
  }
})

const plane={length:5000,halfWidth:500,sample:(x:number)=>({x,z:0,tx:1,tz:0})}

for(const {id} of tracks)test(`R11 ${id}: a single chord sweeps a forward U-turn without a wall or a second spin`,()=>{
  const track=getCourse(id)
  for(const side of [-1,1]){
    const d=createDrive(track,'deep',62)
    const eye=new ChaseMotion()
    d.practiceGrid(36,180)
    let prev=0,rate=0,farthest=d.s
    for(let i=1;i<=120;i++){
      const x=d.offset,s=d.s,body=d.heading,yaw=eye.yaw
      d.step({...right,steer:side})
      const p=track.sample(d.s,d.offset)
      const tangent=Math.atan2(-p.tx,-p.tz)
      eye.update(1/60,d,tangent,d.slipAngle,false)
      assert.ok(!d.hit && !d.brushing && d.s<track.segments[0].distance)
      assert.ok((d.s-s)*Math.cos(d.heading)+(d.offset-x)*Math.sin(d.heading)>.1)
      assert.ok(Math.abs(angleGap(tangent-d.heading,eye.yaw))*deg<36)
      assert.ok(Math.abs(angleGap(yaw,eye.yaw))*deg<14)
      assert.ok(Math.abs(d.heading-body)*deg<9 && Math.abs(d.slipAngle)*deg<55)
      const arc=side*d.travelYaw*deg
      const step=arc-prev
      assert.ok(step>=-1e-6 && step<8 && Math.abs(step-rate)<1.3)
      assert.ok(Math.abs(arc-d.driftTurn*deg)<.01 && arc<=180.0001)
      if(i===15)assert.ok(arc>4 && arc<14)
      if(i===30)assert.ok(arc>35 && arc<60)
      if(i===36)assert.ok(arc>75 && arc<110)
      if(i===60)assert.ok(arc>170)
      if(i>=90)assert.ok(arc>179.95)
      rate=step;prev=arc
      farthest=Math.max(farthest,d.s)
    }
    assert.ok(farthest>55 && farthest-d.s>19)
  }
})

test('R11 holding Shift on its own never banks tighter steering or changes the next arc',()=>{
  for(const side of [-1,1])for(const kph of [95,160,180,240]){
    const a=createDrive(plane,'deep',62),b=createDrive(plane,'deep',62)
    for(const d of [a,b])d.practiceGrid(2000,kph)
    for(let i=0;i<45;i++){a.step(gas);b.step(shift)}
    assert.equal(b.preload,0)
    assert.equal(b.pivotLoad,0)
    for(let i=0;i<95;i++){
      for(const d of [a,b])d.step({...right,steer:side})
      assert.deepEqual([a.travelYaw,a.slipAngle,a.speed,a.offset],[b.travelYaw,b.slipAngle,b.speed,b.offset])
    }
  }
})

test('R11 turn duration controls the actual path, with distinct lift and countersteering lines',()=>{
  for(const side of [-1,1])for(const speed of [120,160,180,210,250]){
    let previous=0
    for(const frames of [12,18,23,27,31,35,40,47,61,90]){
      const [coast,pull]=[0,-side].map(steer=>{
        const d=createDrive(plane,'deep',62)
        d.practiceGrid(2000,speed)
        for(let i=0;i<frames;i++)d.step({...right,steer:side})
        const initial=side*d.travelYaw*deg, slip=side*d.slipAngle
        for(let i=0;i<8;i++){
          d.step({...gas,steer})
          if(i===0 && frames<36)assert.ok(side*d.slipAngle>slip*.75)
        }
        return {initial,turn:side*d.travelYaw*deg,slip:side*d.slipAngle}
      })
      assert.ok(coast.initial>previous && coast.initial<=180.001,`${speed} km/h, ${frames} frames`)
      if(frames>=18 && frames<=35){
        assert.ok(coast.turn>coast.initial+3 && coast.turn>pull.turn+2)
        assert.ok(coast.slip>pull.slip)
      }
      previous=coast.initial
    }
  }
})

test('R11 two consecutive U-turns work equally in either direction after the first reversal',()=>{
  for(const first of [-1,1])for(const second of [-1,1]){
    const d=createDrive(plane,'deep',62)
    d.practiceGrid(2000,180)
    for(let i=0;i<90;i++)d.step({...right,steer:first})
    for(let i=0;i<220;i++)d.step(gas)
    const start=d.travelYaw
    for(let i=0;i<90;i++)d.step({...right,steer:second})
    assert.ok(Math.abs((d.travelYaw-start)*deg*second-180)<.1)
  }
})

test('R11 the red line starts with no stored grip, even when a direction arrives two ticks early',()=>{
  for(const [index,entry] of redEntries.entries())for(const lead of [0,1,2]){
    const d=createDrive(createCompactTrack(true),'deep',62)
    d.practiceGrid(PLANE_ORIGIN+entry.f,entry.speed,entry.x)
    for(let i=0;i<[0,41,34][index];i++)d.step(gas)
    for(let i=0;i<lead;i++)d.step({...gas,steer:1})
    assert.equal(d.pivotLoad,0)
    for(let i=0;i<37;i++)d.step(right)
    for(let i=0;i<8;i++)d.step({...gas,steer:-1})
    for(let i=0;i<200&&!d.compact!.finished;i++)d.step(gas)
    assert.ok(d.compact!.finished && d.compact!.clean,`${entry.speed} km/h lead ${lead}`)
    assert.ok(Math.abs(d.travelYaw*deg-180)<1)
  }
})

test('R11 feathering across 90 degrees does not reverse the steering reference',()=>{
  for(const side of [-1,1]){
    const offsets=[33,34].map(frames=>{
      const d=createDrive(plane,'deep',62)
      d.practiceGrid(2000,180)
      for(let i=0;i<frames;i++)d.step({...right,steer:side})
      for(let i=0;i<10;i++)d.step(shift)
      for(let i=0;i<90;i++)d.step({...right,steer:side})
      assert.ok(Math.abs(d.travelYaw*side*deg-180)<.1)
      return d.offset
    })
    assert.ok(Math.abs(offsets[0]-offsets[1])<1.5)
  }
})
