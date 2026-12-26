import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,wallLimit,type DriveInput,type Track} from '../src/drive.ts'

const straight:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas:DriveInput={throttle:true,nitro:false,brake:false,steer:0,drift:false,spray:false}
const speeds=[120,200,280]
const deg=(angle:number)=>angle*180/Math.PI
type Car=ReturnType<typeof createDrive>
function run(car:Car,ticks:number,input=gas){
  for(let i=0;i<ticks;i++)car.step(input)
}
function tap(kph:number,side:number,ticks=6){
  const car=createDrive(straight,'sport')
  car.speed=kph/3.6
  run(car,ticks,{...gas,steer:side,drift:true})
  return car
}

test('deep drift opens the body progressively and leaves clearance for both shoulders',()=>{
  for(const speed of speeds)for(const side of [-1,1]){
    const d=tap(speed,side)
    const initial=deg(d.slipAngle)*side
    run(d,26,{...gas,steer:side,drift:true})
    const peak=deg(d.slipAngle)*side
    assert.ok(peak>42 && peak<51 && peak-initial>20)
    const margin=wallLimit(10,d.slipAngle)
    assert.ok(margin<wallLimit(10,0) && margin>wallLimit(10,Math.PI/2))
    assert.equal(margin,wallLimit(10,-d.slipAngle))
    run(d,6)
    assert.ok(deg(d.slipAngle)*side>peak*.85)
    run(d,18)
    assert.ok(deg(d.slipAngle)*side>10 && d.coastingDrift)
    run(d,24)
    assert.equal(d.slipAngle,0)
  }
})

test('a 100 ms tap leaves a visible, finite tail with or without the steering key',()=>{
  for(const speed of speeds)for(const side of [-1,1])for(const steer of [0,side]){
    const car=tap(speed,side)
    const reason=speed+' km/h, side '+side+', steering '+steer
    const peak=deg(car.slipAngle)*side
    assert.ok(peak>13 && peak>deg(tap(speed,side,3).slipAngle)*side+4,reason)
    const stock=car.gas,yaw=car.travelYaw
    assert.ok(stock>1 && stock<1.04,reason)
    const lift={...gas,steer}
    run(car,6,lift)
    const residual=deg(car.slipAngle)*side
    assert.ok(residual>5 && residual<peak,reason)
    assert.ok((car.travelYaw-yaw)*side>0,reason)
    run(car,6,lift)
    assert.ok(car.drift*side>0 && deg(car.slipAngle)*side<residual,reason)
    // A tap settles before a deep slide, even with the wheel held in.
    run(car,24,lift)
    assert.equal(car.drift,0,reason)
    assert.equal(car.gas,stock,reason)
    assert.deepEqual([car.bankCount,car.shots,car.miniCount],[0,0,0],reason)
  }
})

test('countersteering pulls a tap straight sooner without starting the opposite slide',()=>{
  for(const speed of speeds)for(const side of [-1,1]){
    const car=tap(speed,side),coast=tap(speed,side)
    const stock=car.gas
    run(car,7,{...gas,steer:-side})
    run(coast,7)
    assert.ok(coast.drift*side>.15)
    assert.equal(car.drift,0)
    assert.ok(Math.abs(deg(car.slipAngle))<2)
    assert.ok((coast.travelYaw-car.travelYaw)*side>0)
    assert.equal(car.gas,stock)
    assert.deepEqual([car.switchCount,car.bankCount,car.shots],[0,0,0])
  }
})

test('a quick opposite Shift press can cut a short charged slide and spray on the same tick',()=>{
  for(const speed of speeds)for(const side of [-1,1])for(const ticks of [14,16]){
    const car=tap(speed,side,ticks)
    assert.ok(car.driftReady && !car.doubleReady)
    car.step(gas)
    assert.equal(car.shots,1)
    assert.ok(car.drift*side>0)
    const stock=car.gas,yaw=car.travelYaw
    car.step({...gas,steer:-side,drift:true,sprayTap:true})
    assert.ok(car.cutExit)
    assert.ok(car.slipAngle*side>0)
    assert.equal(car.travelYaw,yaw)
    assert.deepEqual([car.miniCount,car.shots],[1,1])
    run(car,5)
    assert.equal(car.slipAngle,0)
    assert.equal(car.travelYaw,yaw)
    run(car,3)
    car.step({...gas,sprayTap:true})
    assert.equal(car.burstKind,'double')
    run(car,8)
    car.step({...gas,sprayTap:true})
    assert.deepEqual([car.bankCount,car.miniCount,car.shots],[1,2,0])
    assert.equal(car.gas,stock)
  }
})

test('empty Shift presses and early spray taps cannot turn residual slip into new charge',()=>{
  for(const side of [-1,1]){
    const car=tap(200,side)
    const stock=car.gas
    for(let i=0;i<30;i++)car.step({...gas,drift:i%2===1,sprayTap:i%2===0})
    assert.equal(car.gas,stock)
    const fresh=createDrive(straight,'sport')
    fresh.speed=200/3.6
    run(fresh,30,{...gas,drift:true})
    fresh.step({...gas,sprayTap:true})
    assert.equal(fresh.gas,1)
    for(const d of [car,fresh])assert.deepEqual([d.bankCount,d.miniCount,d.shots],[0,0,0])
  }
})
