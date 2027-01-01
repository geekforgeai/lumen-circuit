import test from 'node:test'
import assert from 'node:assert/strict'
import { createDrive, createLegacyDrive, type Track } from '../src/drive.ts'
import { TrainingReplay } from '../src/training-replay.ts'

const gas={throttle:true,brake:false,drift:false,steer:0,nitro:false,spray:false}
const line:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,a+' differs from '+b)

for(const model of ['R6','R7'] as const)test(`${model} practice playback preserves manual key edges, drift and jet state without stepping the car`,()=>{
  const d=model==='R7'?createDrive(line,'deep',62):createLegacyDrive(line,'deep',62,model)
  const replay=new TrainingReplay(line.length)
  const keys=['ArrowUp','ShiftRight','ArrowLeft']
  const input={...gas,steer:-1,drift:true}
  d.speed=50
  for(let i=0;i<65;i++){
    d.step(input)
    replay.record(d,input,keys)
  }
  const peak=d.slipAngle
  assert.ok(d.doubleReady)
  if(model==='R7')assert.ok(peak > -1 && peak < -.9)
  else assert.ok(peak < -1)
  keys.splice(1)
  Object.assign(input,gas)
  for(let i=0;i<20;i++){
    const exit={...gas,sprayTap:i===0 || i===8}
    d.step(exit)
    replay.record(d,exit,keys)
  }
  const before=JSON.stringify(d)
  const drift=replay.at(64/60)!
  assert.deepEqual(drift.keys,['ArrowUp','ShiftRight','ArrowLeft'])
  assert.equal(drift.input.steer,-1)
  assert.ok(drift.sliding && drift.doubleReady && drift.free)
  assert.equal(drift.slipAngle,peak)
  assert.equal(replay.at(64.75/60)!.miniCount,0)
  const first=replay.at(65/60)!, second=replay.at(73/60)!
  assert.ok(first.input.sprayTap && first.miniCount===1 && !first.doubleActive)
  assert.ok(second.input.sprayTap && second.miniCount===2 && second.doubleActive)
  assert.equal(second.burstKind,'double')
  replay.play(.25)
  replay.update(1)
  replay.seek(73/60)
  assert.equal(replay.at(replay.time),second)
  assert.equal(JSON.stringify(d),before)
})

test('half-tick poses use the short rotation and wrap through zero in both directions',()=>{
  const d=createDrive({...line,length:100})
  const replay=new TrainingReplay(100)
  d.s=99
  d.heading=Math.PI-.1
  replay.record(d,gas)
  d.s=1
  d.heading=-Math.PI+.1
  d.offset=1
  replay.record(d,{...gas,steer:1})
  d.s=99
  replay.record(d,gas)
  const middle=replay.at(.5/60)!
  close(middle.s,0)
  close(middle.heading,Math.PI)
  close(middle.offset,.5)
  assert.equal(middle.input.steer,0)
  close(replay.at(1.25/60)!.s,.5)
  close(replay.at(1.75/60)!.s,99.5)
  assert.deepEqual(replay.frames.map(f=>f.distance),[99,101,99])
})

test('replay handles scrubbing, pause, rate changes, and replaying from the end',()=>{
  const replay=new TrainingReplay(line.length)
  const d=createDrive(line)
  replay.play()
  assert.equal(replay.at(0),undefined)
  assert.ok(!replay.ready && !replay.playing)
  for(let i=0;i<=120;i++)replay.record(d,gas)
  assert.equal(replay.duration,2)
  replay.play()
  assert.equal(replay.rate,.5)
  replay.update(1)
  replay.pause()
  replay.update(1)
  assert.equal(replay.time,.5)
  replay.seek(-2)
  replay.play(.25)
  replay.update(1)
  assert.equal(replay.time,.25)
  replay.setRate(1)
  replay.seek(1.75)
  replay.update(.3)
  assert.equal(replay.time,2)
  assert.equal(replay.playing,false)
  assert.equal(replay.at(99),replay.frames.at(-1))
  replay.play()
  assert.equal(replay.time,0)
  assert.equal(replay.rate,1)
})

test('comparison aligns previous forward arrivals by position, including pauses and reversing across a lap',()=>{
  const d=createDrive({...line,length:100})
  const replay=new TrainingReplay(100)
  for(const [i,s] of [95,97,99,99,98,0,2,4].entries()){
    d.s=s
    d.speed=i*2
    d.offset=i
    replay.record(d,gas)
  }
  assert.ok(replay.restart())
  assert.ok(!replay.ready && replay.duration===0)
  assert.equal(replay.compare(99)!.time,2/60)
  close(replay.compare(99.5)!.offset,4.75)
  close(replay.compare(1)!.speed,11)
  assert.equal(replay.compare(5),undefined)
  assert.equal(replay.compare(90),undefined)
  const previous=replay.baseline
  replay.record(d,gas)
  d.s=2
  replay.record(d,gas)
  assert.ok(!replay.restart())
  assert.equal(replay.baseline,previous)
  replay.clear()
  assert.equal(replay.compare(1),undefined)
  assert.equal(replay.baseline.length,0)
})

test('the rolling window keeps the latest three minutes and seeks relative to its first frame',()=>{
  const d=createDrive(line)
  const replay=new TrainingReplay(line.length)
  for(let i=0;i<=182*60;i++){
    d.s=i/10
    replay.record(d,gas)
  }
  assert.equal(replay.duration,180)
  assert.equal(replay.frames.length,180*60+1)
  assert.equal(replay.at(0)!.time,2)
  assert.equal(replay.at(180)!.time,182)
  assert.ok(replay.restart())
  assert.equal(replay.compare(1),undefined)
  close(replay.compare(18)!.time,3)
})
