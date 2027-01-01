import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,wallLimit} from '../src/drive.ts'
import {createTrainingCourse} from '../src/training-course.ts'

const lock={throttle:true,brake:false,steer:1,drift:true,nitro:false,spray:false}

test('The narrow pad has parallel 12 m approaches and a continuous 6 m radius turn',()=>{
  const track=createTrainingCourse('hairpin')
  const turns=track.segments.filter(part=>part.k)
  assert.equal(track.halfWidth,4)
  assert.equal(turns.length,2)
  const bend=turns[0]
  assert.equal(bend.s,178)
  assert.equal(bend.k,1/6)
  assert.equal(bend.distance,6*Math.PI)
  const start=track.sample(160)
  const apex=track.sample(bend.s+bend.distance/2)
  const end=track.sample(bend.s+bend.distance+18)
  assert.ok(Math.abs(apex.x-6)<1e-6 && Math.abs(apex.z-start.z+24)<1e-6)
  assert.ok(Math.abs(end.x-start.x-12)<1e-6 && Math.abs(start.z-end.z)<1e-6)
  assert.ok(start.tz*end.tz<-.999)
})

test('Snow Owl clears the guarded pad at speed with the production handling',()=>{
  const track=createTrainingCourse('hairpin')
  for(const kph of [180,200,240]){
    const d=createDrive(track,'deep',62)
    d.practiceGrid(160,kph)
    for(let frame=0;frame<100;frame++){
      d.step(lock)
      assert.equal(d.hit,0)
      assert.equal(d.brushing,false)
      assert.ok(wallLimit(track.halfWidth,d.heading)-Math.abs(d.offset)>.4)
    }
    assert.ok(d.s>215 && Math.abs(d.travelYaw)<.02)
  }
})

test('The open pad leaves room for an ordinary 200 km/h half-second drift',()=>{
  const track=createTrainingCourse(true)
  assert.equal(track.halfWidth,84)
  const d=createDrive(track,'deep',62)
  d.practiceGrid(160,200)
  for(let i=0;i<30;i++)d.step(lock)
  assert.ok(d.travelYaw*180/Math.PI>30 && d.travelYaw*180/Math.PI<38)
  assert.ok(d.offset>0 && d.offset<6)
})
