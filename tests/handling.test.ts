import {test} from 'node:test'
import assert from 'node:assert/strict'
import { createDrive, type DriveInput } from '../src/drive.ts'
import { createCourse } from '../src/harbor.ts'
import { createRace } from '../src/race.ts'

const track=createCourse()
const full:DriveInput={throttle:true,brake:false,steer:0,drift:false,nitro:false}
const turn={...full,steer:1,drift:true}
const pull={...turn,steer:-1}
type Drive=ReturnType<typeof createDrive>
function go(d:Drive,frames:number,input=full){
  for(let i=0;i<frames;i++)d.step(input)
}
function yaw(d:Drive){
  const p=track.sample(d.s)
  return Math.atan2(p.tx,-p.tz)+d.travelYaw
}

test('unsteered vehicle keeps heading and world position on the tangent into a bend',()=>{
  const d=createDrive(track,'sport')
  for(let i=0;i<500&&!d.hit;i++){
    d.step(full)
    if(d.hit)break
    const p=track.sample(d.s)
    assert.ok(Math.abs(yaw(d))<1e-7)
    assert.ok(Math.abs(p.x-p.tz*d.offset)<.001)
  }
  assert.ok(d.hit>0&&d.s>193&&d.s<198&&d.offset< -8)
})

test('turning in earlier selects a distinct line without a hidden apex target',()=>{
  const positions=[154,159,164].map(at=>{
    const d=createDrive(track,'sport')
    while(d.s<at)d.step(full)
    while(d.s<247){d.step(turn);assert.equal(d.hit,0)}
    return d.offset
  })
  assert.ok(positions[0]-positions[1]>3)
  assert.ok(positions[1]-positions[2]>3)
})

test('release on the straight preserves the chosen direction after steering settles',()=>{
  const d=createDrive(track,'sport')
  go(d,170)
  go(d,10,{...full,steer:1})
  go(d,26)
  const a=yaw(d)
  assert.ok(a>.05)
  go(d,28)
  assert.ok(Math.abs(a-yaw(d))<1e-5)
  assert.ok(d.offset>1.8)
})

test('countersteer ends slip without entering a second slide while Shift is held',()=>{
  const d=createDrive(track,'sport')
  go(d,306);go(d,150,turn)
  assert.ok(d.heading>.5&&d.driftReady)
  go(d,7,pull)
  assert.ok(Math.abs(d.heading)<.1)
  assert.equal(d.drift,0)
  go(d,5)
  assert.ok(d.mini>0 && d.miniCount===1)
  go(d,75)
  assert.equal(d.hit,0)
  assert.ok(d.s>350)
  d.respawn();assert.equal(d.travelYaw,0)
  d.reset();assert.equal(d.profile,'sport')
})

test('a small boost after nitro cannot decelerate faster than ordinary coasting',()=>{
  const base=createDrive(track,'sport'),combo=createDrive(track,'sport')
  base.speed=combo.speed=83
  combo.mini=.78
  go(base,30);go(combo,30)
  assert.ok(combo.speed>=base.speed&&combo.s>=base.s)
})

test('switching direction on the entry tick initiates a slide in the new direction',()=>{
  for(const side of [-1,1]){
    const d=createDrive(track,'sport')
    go(d,200)
    go(d,4,{...full,steer:-side})
    go(d,29,{...turn,steer:side})
    assert.equal(d.hit,0)
    assert.equal(d.drift,side)
    assert.ok(d.driftReady && d.gas>1)
  }
  const d=createDrive(track,'sport')
  go(d,200)
  go(d,4,{...full,steer:1})
  go(d,5,{...full,drift:true})
  assert.equal(d.drift,0)
})

test('crossing the gold stripe after the car is straight cannot earn a drift bonus',()=>{
  const d=createDrive(track,'sport')
  go(d,264);go(d,25,turn);go(d,7,pull)
  assert.equal(d.drift,0)
  go(d,37,{...full,drift:true})
  assert.ok(track.glowSide(d.s)*d.offset>=track.halfWidth-3.5)
  const gas=d.gas
  d.step(full)
  assert.equal(d.glow,0)
  assert.equal(d.gas,gas)
  assert.ok(d.mini>0)
  d.reset()
  while(d.s<154)d.step(full)
  while(d.s<276)d.step(turn)
  go(d,7,pull)
  assert.equal(d.drift,0)
  d.step(full)
  assert.equal(d.glow,1,'a clean earlier slide across the stripe keeps its bonus')
})

test('digital steering permits a complete clean sport lap and a three lap race',()=>{
  for(const pack of [false,true]){
    const d=createDrive(track,'sport')
    const race=pack?createRace(track,d,'normal',19):null
    const bends=track.segments.filter(seg=>seg.k)
    let steer=0
    for(let i=0;i<60*205&&d.lap<=(pack?3:1);i++){
      // On/off key inputs, sampled every 5 frames, never changing the car pose.
      if(i%5===0){
        const bend=bends.find(c=>d.s>=c.s-6&&d.s<c.s+c.distance-6)
        const a=track.sample(d.s),b=track.sample(d.s+14)
        const curve=Math.atan2(a.tx*b.tz-a.tz*b.tx,a.tx*b.tx+a.tz*b.tz)
        const aim=curve*.72-d.travelYaw+(Math.sign(bend?.k||0)*2.5-d.offset)*.041
        steer=Math.abs(aim)>.024?Math.sign(aim):0
      }
      const drift=bends.some(c=>d.s>c.s-4&&d.s<c.s+c.distance-7)
      const keys={...full,steer,drift}
      if(race)race.step(keys)
      else {d.step(keys);assert.equal(d.hit,0)}
    }
    assert.equal(d.lap,pack?4:2)
    assert.equal(d.profile,'sport')
    if(race)assert.ok(race.settle().every(r=>r.times.length===3&&r.finish>0))
    else assert.equal(d.miniCount,8)
  }
})
