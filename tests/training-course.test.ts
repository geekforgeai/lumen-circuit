import test from 'node:test'
import assert from 'node:assert/strict'
import { createTrainingCourse } from '../src/training-course.ts'
import { createDrive } from '../src/drive.ts'
import { createLapDriver } from './lapDriver.ts'

test('practice loop joins every tangent and the finish line without a jump',()=>{
  const track=createTrainingCourse()
  assert.ok(track.halfWidth>10)
  assert.equal(track.shortcut,undefined)
  assert.equal(track.divider,undefined)
  let distance=0
  for(const seg of track.segments){
    assert.ok(Math.abs(seg.s-distance)<1e-6)
    assert.ok(seg.distance>1)
    const prev=track.sample(seg.s-.001),next=track.sample(seg.s+.001)
    assert.ok(Math.hypot(next.x-prev.x,next.z-prev.z)<.00201)
    assert.ok(Math.hypot(next.tx-prev.tx,next.tz-prev.tz)<.00004)
    distance+=seg.distance
  }
  assert.ok(Math.abs(distance-track.length)<1e-6)
  assert.deepEqual(track.sample(0),track.sample(track.length))
})

test('the academy has an approach, a slalom, one uninterrupted U-turn and a boost straight',()=>{
  const track=createTrainingCourse()
  const corners=track.segments.filter(s=>s.k)
  assert.ok(corners[0].s>=180)
  assert.ok(corners[1].k<0 && corners[2].k>0)
  const arc=corners[3]
  assert.ok(Math.abs(arc.k*arc.distance-Math.PI)<1e-6)
  for(const part of [.25,.5,.75]){
    const s=arc.s+part*arc.distance
    assert.equal(track.glowSide(s),1)
    assert.equal(track.glowSide(s-track.length),1)
    const f=track.sample(s)
    assert.ok(Math.abs(f.tx-Math.cos(part*Math.PI))<1e-6)
    assert.ok(Math.abs(f.tz-Math.sin(part*Math.PI))<1e-6)
  }
  assert.ok(track.segments.some(seg=>!seg.k && seg.s>arc.s && seg.distance>300))
})

test('every training start can bank and fire a double before crossing the finish',()=>{
  const track=createTrainingCourse()
  const d=createDrive(track,'deep',62)
  for(const s of [0,340,750,1170]){
    d.practiceGrid(s,180)
    const input={throttle:true,brake:false,nitro:false,drift:true,steer:1,spray:false}
    // A half-second already reaches a full double on a straight.
    for(let i=0;i<30;i++)d.step(input)
    assert.ok(d.driftReady && d.doubleReady,'cannot earn a double at '+s)
    for(let i=0;i<12;i++)d.step({...input,drift:false,steer:0,spray:i===0||i===9})
    assert.equal(d.miniCount,2)
    assert.ok(d.doubleActive)
    assert.equal(d.lap,1)
  }
})

test('Snow Owl can chain two complete practice laps with earned exit doubles',()=>{
  const track=createTrainingCourse()
  const d=createDrive(track,'deep',62)
  for(let lap=1;lap<=2;lap++){
    const keys=createLapDriver(track)
    let doubles=0
    for(let i=0;i<5400 && d.lap===lap;i++){
      const count=d.miniCount
      d.step(keys(d))
      if(d.miniCount>count && d.doubleActive)doubles++
      assert.ok(Math.abs(d.offset)<track.halfWidth)
    }
    assert.equal(d.lap,lap+1)
    assert.ok(doubles>=5)
  }
})
