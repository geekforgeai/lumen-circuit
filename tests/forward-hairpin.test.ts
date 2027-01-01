import assert from 'node:assert/strict'
import test from 'node:test'
import {createDrive,createLegacyDrive,type Track} from '../src/drive.ts'

const plane:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas={throttle:true,brake:false,nitro:false,spray:false,steer:0,drift:false}
const degrees=(angle:number)=>angle*180/Math.PI

// Measure the path from consecutive positions, independently of the displayed slip.
function hairpin(side:number,kph:number,model:'R4'|'preview'|'R12'='preview'){
  const d=model==='R4'?createLegacyDrive(plane,'deep',62,model):createDrive(plane,'deep',62,model==='preview'?'preview':false)
  d.speed=kph/3.6
  let path=0,apex=0,peakLead=0,minSpeed=kph,ticks=0,rate=0
  for(;ticks<360 && path<177;ticks++){
    const x=d.raceDistance,z=d.offset,before=d.heading
    d.step({...gas,drift:true,steer:side})
    const dx=d.raceDistance-x,dz=side*(d.offset-z)
    const next=degrees(Math.atan2(dz,dx)),nose=side*degrees(d.heading)
    if(model==='preview' && kph===180){
      assert.ok(next>=path-.01 && next-path<1.2,'the velocity vector must turn progressively')
      if(ticks>=36 && path<165)assert.ok(next-path>1,'the middle of the arc must keep flowing')
      assert.ok(Math.abs(degrees(d.heading-before))<9,'the nose must not snap into line')
      assert.ok(nose<=220 && Math.abs(nose-next)<90,'the car must keep sliding forwards')
    }
    if(model==='R12'){
      const delta=next-path
      assert.ok(delta>=-.01 && delta<3.1 && Math.abs(delta-rate)<.6,'the moving arc must tighten smoothly')
      assert.ok(Math.abs(degrees(d.heading-before))<5 && Math.abs(nose-next)<45)
      rate=delta
    }
    path=next
    apex=Math.max(apex,d.raceDistance)
    peakLead=Math.max(peakLead,nose-path)
    minSpeed=Math.min(minSpeed,d.speed*3.6)
  }
  assert.ok(path>=177 && Math.abs(side*degrees(d.travelYaw)-180)<4)
  return {ticks,apex,returnRun:apex-d.raceDistance,width:side*d.offset,peakLead,minSpeed,nose:side*degrees(d.heading)}
}

test('preview a three-second Snow Owl hairpin reverses the path and nose together without a full spin',()=>{
  for(const side of [-1,1]){
    const prior=hairpin(side,180,'R4'),now=hairpin(side,180)
    assert.ok(prior.nose>300 && Math.abs(now.nose-180)<30)
    // A three-second moving turn at this speed needs an open approach
    // and a return lane roughly 35 metres away.
    assert.ok(now.ticks>=165 && now.ticks<=171,JSON.stringify(now))
    assert.ok(now.apex>38 && now.apex<39 && now.returnRun>14 && now.width>35 && now.width<36,JSON.stringify(now))
    assert.ok(now.minSpeed>60 && now.peakLead>40 && now.peakLead<55)
    assert.ok(hairpin(side,240).width>hairpin(side,150).width)
  }
})

test('R12 full lock on open ground stays gradual and retains speed without a tight bend ahead',()=>{
  for(const side of [-1,1]){
    const regular=hairpin(side,180,'R12'),fast=hairpin(side,240,'R12')
    assert.ok(regular.ticks>=100 && regular.ticks<=105 && fast.ticks>=83 && fast.ticks<=90)
    assert.ok(regular.minSpeed>160 && fast.minSpeed>190)
    for(const arc of [regular,fast]){
      assert.ok(arc.apex>34 && arc.apex<36 && arc.returnRun>23 && arc.width>41 && arc.width<43)
      assert.ok(arc.peakLead>40 && arc.peakLead<45 && Math.abs(arc.nose-180)<4)
    }
  }
})

test('an early pull can interrupt the arc while a release carries momentum',()=>{
  for(const side of [-1,1]){
    const [coast,pull]=[0,-side].map(steer=>{
      const d=createDrive(plane,'deep',62)
      d.speed=180/3.6
      for(let i=0;i<30;i++)d.step({...gas,drift:true,steer:side})
      const slip=side*d.slipAngle,yaw=d.travelYaw
      for(let i=0;i<8;i++)d.step({...gas,steer})
      assert.equal(d.miniCount,0)
      return {retained:side*d.slipAngle/slip,turn:side*degrees(d.travelYaw-yaw)}
    })
    assert.ok(coast.retained>.65 && coast.turn>1)
    assert.ok(pull.turn<coast.turn && pull.retained>0 && pull.retained<coast.retained-.1)
  }
})

test('a small correction near the exit cannot kick the tail back out',()=>{
  for(const side of [-1,1]){
    const d=createDrive(plane,'deep',62)
    d.speed=180/3.6
    for(let i=0;i<300 && d.driftTurn<2.92;i++)
      d.step({...gas,drift:true,steer:side})
    assert.ok(d.driftTurn>=2.92 && Math.abs(d.driftTurn-side*d.travelYaw)<.001)
    const residual=side*d.slipAngle
    assert.ok(residual>0 && degrees(residual)<15)
    for(let i=0;i<5;i++){
      d.step({...gas,drift:true,steer:-side})
      assert.ok(side*d.slipAngle<=residual+.005)
    }
    assert.ok(side*d.slipAngle<residual && d.speed*3.6>55)
  }
})

test('a two-tick pull on release can catch the same arc without a second tail swing',()=>{
  for(const side of [-1,1]){
    const d=createDrive(plane,'deep',62)
    const hold={...gas,drift:true,steer:side}
    d.speed=180/3.6
    for(let i=0;i<300 && d.driftTurn<2.62;i++)d.step(hold)
    const arc=d.driftTurn,slip=side*d.slipAngle
    assert.ok(arc>=2.62 && degrees(slip)<24)
    for(let i=0;i<2;i++)d.step({...gas,steer:-side})
    for(let i=0;i<20;i++){
      d.step(hold)
      assert.ok(d.driftTurn>=arc && side*d.slipAngle<slip+.03)
    }
    assert.equal(d.switchCount,0)
    assert.equal(d.miniCount,0)
    assert.ok(d.driftTurn>arc+.12 && side*d.slipAngle<slip)
    d.step({...gas,brake:true,throttle:false})
    assert.equal(d.driftTurn,0)
  }
})

for(const model of ['preview','R12'] as const)test(model+' carries the same arc across wheel recovery on a longer pull',()=>{
  for(const side of [-1,1]){
    const final=[6,7,8].map(ticks=>{
      const d=createDrive(plane,'deep',62,model==='preview'?'preview':false)
      // At 200 km/h the R12 turn aligns with the 90° checkpoint to 0.1°.
      d.speed=(model==='preview'?180:200)/3.6
      const hold={...gas,drift:true,steer:side}
      // Compare the same physical point of the arc, independent of turn speed.
      for(let i=0;i<110 && d.driftTurn<Math.PI/2;i++)d.step(hold)
      assert.ok(degrees(d.driftTurn)>=90 && degrees(d.driftTurn)<92)
      for(let i=0;i<ticks;i++)d.step({...gas,steer:-side})
      assert.ok(side*d.slipAngle>.3)
      for(let i=0;i<20;i++)d.step(hold)
      assert.ok(degrees(d.driftTurn)>75)
      return degrees(side*d.slipAngle)
    })
    assert.ok(Math.max(...final)-Math.min(...final)<8,final.join(','))
  }
})
