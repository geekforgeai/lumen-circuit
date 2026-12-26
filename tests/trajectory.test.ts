import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,type Track} from '../src/drive.ts'

const straight:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const degrees=(a:number)=>a*180/Math.PI
const gas={throttle:true,brake:false,nitro:false,spray:false,steer:0,drift:false}
const speeds=[120,200,280,299]
type Car=ReturnType<typeof createDrive>

function enter(speed:number,side:number,track=straight){
  const car=createDrive(track,'sport')
  car.speed=speed/3.6
  if(speed===299)car.nitro=2.25
  for(let i=0;i<40;i++)car.step({...gas,steer:side,drift:true})
  return car
}

// Displacement normal to the velocity at release, measured from positions.
// The nose angle alone cannot tell whether the car actually follows an arc.
function path(car:Car,side:number,steer:number,drift=false){
  const x=car.s,z=car.offset,a=car.travelYaw
  const yaw:number[]=[]
  const pull=side*steer<0
  for(let i=0;i<24;i++){
    car.step({...gas,steer:pull && i>=6?0:steer,drift})
    if(pull && i===5)assert.ok(Math.abs(degrees(car.slipAngle))<10)
    yaw.push(side*degrees(car.travelYaw-a))
  }
  const inside=side*((car.offset-z)*Math.cos(a)-(car.s-x)*Math.sin(a))
  return {inside,yaw}
}

test('unwinding, coasting, steering and holding a drift follow four distinct lines',()=>{
  for(const speed of speeds)for(const side of [-1,1]){
    const coast=path(enter(speed,side),side,0)
    const steer=path(enter(speed,side),side,side)
    const hold=path(enter(speed,side),side,side,true)
    const pull=path(enter(speed,side),side,-side)
    assert.ok(Math.abs(pull.inside)<coast.inside*.25)
    assert.ok(coast.inside>.85 && coast.inside<3.8)
    assert.ok(steer.inside>coast.inside+.25 && hold.inside>steer.inside+.15)
    const turns=coast.yaw.map((a,i)=>a-(coast.yaw[i-1]??0))
    assert.ok(turns.every((v,i)=>v>0 && (!i || v<turns[i-1])))
    assert.ok(coast.yaw[23]-coast.yaw[11]>.65,'still curving after 200 ms')
    assert.ok(coast.yaw[5]>2 && coast.yaw[23]<9)
  }
})

test('boosted exits leave room on the inside while retaining a tail and a steerable arc',()=>{
  for(const side of [-1,1]){
    const free=enter(299,side),held=enter(299,side)
    const coast=path(free,side,0),steer=path(held,side,side)
    assert.ok(coast.inside>2.7 && coast.inside<3.2)
    assert.ok(steer.inside>5.8 && steer.inside<6.55)
    assert.ok(degrees(free.slipAngle)*side>16)
    assert.ok(coast.yaw[23]-coast.yaw[11]>.65)
    const yaw=held.travelYaw
    for(let i=0;i<6;i++){
      held.step({...gas,steer:-side})
      assert.ok(side*degrees(held.travelYaw-yaw)<.6,'too much inward yaw during the pull')
    }
    assert.ok(Math.abs(degrees(held.slipAngle))<3)
  }
})

test('a changing road tangent cannot pull the coasting car off its world trajectory',()=>{
  for(const radius of [-240,240]){
    const curve:Track={...straight,sample:s=>{
      const tx=Math.cos(s/radius),tz=Math.sin(s/radius)
      return {x:radius*tz,z:radius*(1-tx),tx,tz}
    }}
    const a=enter(200,1),b=enter(200,1,curve)
    for(let i=0;i<50;i++){
      a.step(gas)
      b.step(gas)
      const p=curve.sample(b.s)
      assert.ok(Math.hypot(p.x-p.tz*b.offset-a.s,p.z+p.tx*b.offset-a.offset)<.01)
      assert.ok(Math.abs(b.travelYaw+Math.atan2(p.tz,p.tx)-a.travelYaw)<1e-7)
    }
  }
})

test('a short pull stays predictable on both sides of the cut deadline',()=>{
  for(const speed of speeds)for(const side of [-1,1]){
    const corrections=[20,21,22,23,24].map(delay=>{
      const car=enter(speed,side)
      for(let i=0;i<delay;i++)car.step(gas)
      const before=car.travelYaw
      for(let i=0;i<6;i++)car.step({...gas,steer:-side})
      for(let i=0;i<8;i++)car.step(gas)
      assert.equal(car.slipAngle,0)
      assert.deepEqual([car.cutExit,car.switchCount,car.shots],[false,0,2])
      return side*degrees(car.travelYaw-before)
    })
    assert.ok(Math.max(...corrections)-Math.min(...corrections)<.5)
    assert.ok(corrections.every(c=>Math.abs(c)<1.7))
  }
})

test('same-side re-entry catches the tail without a second kick or an extra spray',()=>{
  for(const speed of speeds)for(const side of [-1,1])for(const direction of [-1,0,1]){
    for(const gap of [1,4,6,7,8,12,21,22]){
      const car=enter(speed,side)
      for(let i=0;i<gap;i++)car.step({...gas,steer:direction*side})
      let previous=side*degrees(car.slipAngle)
      for(let i=0;i<24;i++){
        car.step({...gas,steer:side,drift:true,sprayTap:i===0})
        const angle=side*degrees(car.slipAngle)
        assert.ok(angle>=-2 && angle-previous<4 && previous-angle<5)
        if(direction>=0 && i===0)assert.ok(angle>=previous-.25)
        previous=angle
      }
      assert.ok(previous>33 && car.driftReady)
      assert.deepEqual([car.bankCount,car.miniCount,car.driftChain],[1,1,gap<=21?2:1])
    }
  }
})

test('an uncharged tap can resume smoothly without granting a chain or a free spray',()=>{
  for(const side of [-1,1])for(const duration of [6,12]){
    const car=createDrive(straight,'sport')
    car.speed=200/3.6
    for(let i=0;i<duration;i++)car.step({...gas,steer:side,drift:true})
    for(let i=0;i<3;i++)car.step(gas)
    assert.ok(car.coastingDrift && car.shots===0)
    for(let i=0;i<8;i++){
      const before=side*degrees(car.slipAngle)
      car.step({...gas,steer:side,drift:true,sprayTap:i===0})
      const change=side*degrees(car.slipAngle)-before
      assert.ok(change>0 && change<4)
    }
    assert.deepEqual([car.bankCount,car.miniCount,car.driftChain],[0,0,0])
  }
})

test('a cut pays immediately but straightens the chassis over several ticks',()=>{
  for(const side of [-1,1]){
    const car=enter(200,side)
    car.step(gas)
    const velocity=car.travelYaw
    let previous=side*degrees(car.slipAngle)
    for(let i=0;i<6;i++){
      car.step(i===0?{...gas,steer:-side,drift:true,sprayTap:true}:gas)
      assert.ok(car.cutExit && car.miniCount===1 && car.shots===1)
      assert.equal(car.travelYaw,velocity)
      const angle=side*degrees(car.slipAngle)
      assert.ok(angle>=0 && angle<=previous && previous-angle<12)
      previous=angle
    }
    assert.equal(car.slipAngle,0)
  }
})
