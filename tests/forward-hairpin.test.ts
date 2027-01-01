import assert from 'node:assert/strict'
import test from 'node:test'
import {createDrive,createLegacyDrive,type Track} from '../src/drive.ts'

const plane:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas={throttle:true,brake:false,nitro:false,spray:false,steer:0,drift:false}
const degrees=(angle:number)=>angle*180/Math.PI

// Measure the path from consecutive positions, independently of the displayed slip.
function hairpin(side:number,kph:number,legacy=false){
  const d=legacy?createLegacyDrive(plane,'deep',62,'R4'):createDrive(plane,'deep',62)
  d.speed=kph/3.6
  let path=0,apex=0,peakLead=0,minSpeed=kph
  for(let tick=0;tick<360 && path<177;tick++){
    const x=d.raceDistance,z=d.offset,before=d.heading
    d.step({...gas,drift:true,steer:side})
    const dx=d.raceDistance-x,dz=side*(d.offset-z)
    const next=degrees(Math.atan2(dz,dx)),nose=side*degrees(d.heading)
    if(!legacy && kph===180){
      assert.ok(next>=path-.01 && next-path<8,'the velocity vector must turn progressively')
      assert.ok(Math.abs(degrees(d.heading-before))<9,'the nose must not snap into line')
      assert.ok(nose<=220 && Math.abs(nose-next)<90,'the car must keep sliding forwards')
    }
    path=next
    apex=Math.max(apex,d.raceDistance)
    peakLead=Math.max(peakLead,nose-path)
    minSpeed=Math.min(minSpeed,d.speed*3.6)
  }
  assert.ok(path>=177 && Math.abs(side*degrees(d.travelYaw)-180)<4)
  return {apex,returnRun:apex-d.raceDistance,width:side*d.offset,peakLead,minSpeed,nose:side*degrees(d.heading)}
}

test('a held Snow Owl hairpin reverses the path and nose together without a full spin',()=>{
  for(const side of [-1,1]){
    const prior=hairpin(side,180,true),now=hairpin(side,180)
    assert.ok(prior.nose>300 && Math.abs(now.nose-180)<30)
    assert.ok(now.apex>20 && now.returnRun>5 && now.width>7 && now.width<9)
    assert.ok(now.minSpeed>55 && now.peakLead>20)
    assert.ok(hairpin(side,240).width>hairpin(side,120).width)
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

test('the chassis carries the same arc across wheel recovery on a longer pull',()=>{
  for(const side of [-1,1]){
    const final=[6,7,8].map(ticks=>{
      const d=createDrive(plane,'deep',62)
      d.speed=180/3.6
      const hold={...gas,drift:true,steer:side}
      for(let i=0;i<33;i++)d.step(hold)
      for(let i=0;i<ticks;i++)d.step({...gas,steer:-side})
      assert.ok(side*d.slipAngle>.3)
      for(let i=0;i<20;i++)d.step(hold)
      assert.ok(degrees(d.driftTurn)>75)
      return degrees(side*d.slipAngle)
    })
    assert.ok(Math.max(...final)-Math.min(...final)<8,final.join(','))
  }
})
