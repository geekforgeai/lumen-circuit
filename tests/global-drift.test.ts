import test from 'node:test'
import assert from 'node:assert/strict'
import {tracks} from '../src/catalog.ts'
import {createDrive,type DriveInput} from '../src/drive.ts'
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
    const d=createDrive(track,'deep',62)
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
    const d=createDrive(track,'deep',62)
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

test('all three preloaded red-line starts tolerate steering up to two ticks before Shift',()=>{
  for(const [index,entry] of redEntries.entries())for(const lead of [0,1,2]){
    const d=createDrive(createCompactTrack(true),'deep',62)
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
