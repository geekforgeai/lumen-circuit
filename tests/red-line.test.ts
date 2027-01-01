import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,createLegacyDrive,type Track,type Handling} from '../src/drive.ts'
import {createCompactTrack,PLANE_ORIGIN} from '../src/compact-track.ts'
import {TrainingReplay} from '../src/training-replay.ts'
import {ChaseMotion,angleGap} from '../src/chase-motion.ts'
import {redEntries} from '../src/compact-drill.ts'

const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const pull={...gas,steer:-1}
const right={...gas,steer:1,drift:true}
const plane:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const deg=180/Math.PI

function arc(speed:number,steer=1,previous=false){
  const d=previous ? createLegacyDrive(plane,'deep',62,'R7') : createDrive(plane,'deep',62)
  d.practiceGrid(2000,speed)
  let peak=0,ticks=0,forward=0
  while(d.travelYaw*steer<Math.PI && ticks<200){
    const before=d.travelYaw
    d.step({...right,steer})
    peak=Math.max(peak,Math.abs(d.slipAngle)*deg)
    forward=Math.max(forward,d.s-2000)
    assert.ok(Math.abs(d.travelYaw-before)*deg<10)
    ticks++
  }
  assert.ok(d.travelYaw*steer>=Math.PI)
  return {width:d.offset*steer,peak,ticks,forward}
}

test('the 60 km/h pivot bends travel earlier on an empty plane with less body lead, in either direction',()=>{
  for(const dir of [-1,1]){
    const old=arc(60,dir,true),now=arc(60,dir)
    assert.ok(now.width>4 && now.width<4.6 && old.width>11)
    assert.ok(now.peak>24 && now.peak<30 && old.peak>50)
    assert.ok(now.forward>4 && now.ticks>45 && now.ticks<old.ticks*.55)
  }
})

test('the turn gradually opens with entry speed through the transition to normal grip',()=>{
  let width=arc(60).width
  for(let k=61;k<=90;k++){
    const next=arc(k).width
    assert.ok(next>=width-.015 && next-width<.55,'speed '+k+' width '+next+' vs '+width)
    width=next
  }
})

test('R8 leaves high-speed entries and the other handling profiles unchanged',()=>{
  for(const mode of ['assist','sport','deep'] as Handling[]){
    for(const speed of (mode==='deep'?[90,95,110,180,250]:[55,60,85])){
      const a=createLegacyDrive(plane,mode,62,'R8'),b=createLegacyDrive(plane,mode,62,'R7')
      for(const d of [a,b])d.practiceGrid(2000,speed)
      for(let tick=0;tick<110;tick++){
        const input=tick<50?right:tick<60?gas:pull
        a.step(input)
        b.step(input)
        assert.deepEqual([a.s,a.offset,a.travelYaw,a.heading,a.speed],[b.s,b.offset,b.travelYaw,b.heading,b.speed])
      }
    }
  }
})

test('lifting Shift retains momentum, neutral unwinds gently, countersteer trims it without snapping',()=>{
  const drive=(steer:number)=>{
    const d=createDrive(plane,'deep',62)
    d.practiceGrid(2000,60)
    for(let i=0;i<18;i++)d.step(right)
    assert.ok(d.travelYaw*deg>83 && d.travelYaw*deg<91)
    for(let i=0;i<8;i++){
      const angle=d.heading
      d.step({...gas,steer})
      assert.ok(Math.abs(d.heading-angle)*deg<9)
      if(!i)assert.ok(d.slipAngle*deg>15)
    }
    return d.travelYaw*deg
  }
  const neutral=drive(0),held=drive(1),counter=drive(-1)
  assert.ok(held>neutral && neutral>110 && counter>88 && counter<101)
})


function attempt(index:number,hold:number,correction=8,straight=[0,41,34][index]){
  const track=createCompactTrack(true)
  const d=createDrive(track,'deep',62)
  const entry=redEntries[index]
  d.practiceGrid(PLANE_ORIGIN+entry.f,entry.speed,entry.x,true)
  const replay=new TrainingReplay(track.length)
  replay.record(d,gas)
  let peak=0,atApex=0,turnAt400ms=0,minForward=1,maxChange=0
  function drive(input:typeof gas,n:number){
    for(let i=0;i<n&&!d.compact!.finished;i++){
      const a=d.heading,f=d.s,x=d.offset
      d.step(input)
      replay.record(d,input)
      if(!atApex && d.travelYaw>=Math.PI/2)atApex=d.speed*3.6
      if(input===right && i===23)turnAt400ms=d.travelYaw*deg
      maxChange=Math.max(maxChange,Math.abs(d.heading-a)*deg)
      peak=Math.max(peak,Math.abs(d.slipAngle)*deg)
      // Independent of travelYaw and the HUD, take the projection of
      // the actual displacement onto the car's forward axis.
      const step=(d.s-f)*Math.cos(d.heading)+(d.offset-x)*Math.sin(d.heading)
      minForward=Math.min(minForward,step)
    }
  }
  drive(gas,straight)
  const entryKph=d.speed*3.6
  drive(right,hold)
  drive(pull,correction)
  drive(gas,200)
  return {d,replay,peak,atApex,turnAt400ms,minForward,maxChange,entryKph}
}

test('Snow Owl carries a forward slide through the red hairpin from every rolling start at full throttle',()=>{
  for(const index of [0,1,2]){
    const {d,replay,peak,atApex,turnAt400ms,minForward,maxChange,entryKph}=attempt(index,37)
    assert.ok(d.compact!.finished && d.compact!.clean)
    assert.ok(entryKph>=159 && atApex>70 && atApex<100)
    assert.ok(peak>38 && peak<47 && minForward>.12)
    assert.ok(turnAt400ms>165 && turnAt400ms<180 && maxChange<17)
    assert.ok(Math.abs(d.travelYaw*deg-180)<.6)
    assert.ok(replay.frames.every(f=>f.input.throttle&&!f.input.brake))
    assert.ok(replay.restart())
    assert.ok(replay.baseline.length>120)
    assert.equal(replay.baseline.at(-1)!.offset,d.offset)
  }
})

test('red line allows a human release window without centring or completing the turn for the driver',()=>{
  for(const index of [0,1,2]){
    for(let hold=30;hold<=40;hold++){
      const {d}=attempt(index,hold)
      assert.ok(d.compact!.finished && d.compact!.clean,`start ${index} hold ${hold}`)
    }
  }
  assert.ok(attempt(0,31,0).d.compact!.clean)
  assert.ok(!attempt(0,40,0).d.compact!.clean)
  assert.equal(attempt(0,17).d.compact!.state,'wide')
  assert.ok(!attempt(0,51).d.compact!.clean)
})

test('at apex speed releasing drift preserves slip, a countersteer pulls it in progressively',()=>{
  const lift=(steer:number)=>{
    const d=createDrive(createCompactTrack(true),'deep',62)
    d.practiceGrid(PLANE_ORIGIN+1.45,160,-2.1,true)
    for(let i=0;i<13;i++)d.step(right)
    const yaw=d.travelYaw,slip=d.slipAngle
    for(let i=0;i<8;i++){
      d.step({...gas,steer})
      if(!i)assert.ok(d.slipAngle>slip*.8)
    }
    return {sweep:(d.travelYaw-yaw)*deg,left:d.slipAngle/slip}
  }
  const neutral=lift(0),held=lift(1),pull=lift(-1)
  assert.ok(held.sweep>neutral.sweep && neutral.sweep>35 && neutral.left>.72)
  assert.ok(pull.sweep>0 && pull.sweep<neutral.sweep*.5 && pull.left>.3 && pull.left<neutral.left-.15)
})

test('a square impact stops the car and late island contact never flips the chassis',()=>{
  const d=createDrive(createCompactTrack(true),'deep',62)
  d.practiceGrid(PLANE_ORIGIN+1.45,160,-2.1,true)
  for(let i=0;i<24;i++)d.step(gas)
  assert.equal(d.compact!.hits,1)
  assert.equal(d.speed,0)
  assert.equal(d.heading,0)
  assert.equal(d.travelYaw,0)
  const late=attempt(2,36,8,40)
  assert.ok(late.d.compact!.hits>=1)
  assert.ok(late.maxChange<17 && late.peak<64 && late.minForward>=-.0021)
})

test('deep mode cannot flip the nose or camera during a sustained oblique wall strike',()=>{
  const lane={...plane,halfWidth:10}
  for(const side of [-1,1]){
    const d=createDrive(lane,'deep',62)
    const eye=new ChaseMotion()
    d.practiceGrid(2000,180,5*side)
    let hits=0
    for(let i=0;i<45;i++){
      const before=d.heading,yaw=eye.yaw
      d.step({...right,steer:side})
      eye.update(1/60,d,0,d.slipAngle,false,true)
      if(d.hit)hits++
      assert.ok(Math.abs(d.heading-before)*deg<16)
      assert.ok(Math.abs(angleGap(yaw,eye.yaw))*deg<22)
      assert.ok(Math.cos(d.slipAngle)>.4)
      assert.ok(Math.cos(eye.yaw+d.heading)>.75)
    }
    assert.ok(hits>0)
  }
})
