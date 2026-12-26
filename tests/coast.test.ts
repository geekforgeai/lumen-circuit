import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive, type DriveInput, type Track} from '../src/drive.ts'

const straight:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas:DriveInput={throttle:true,nitro:false,brake:false,steer:0,drift:false,spray:false}
const degrees=(radians:number)=>radians*180/Math.PI

function deepDrift(side:number){
  const car=createDrive(straight,'sport')
  car.speed=200/3.6
  for(let i=0;i<40;i++)car.step({...gas,steer:side,drift:true})
  assert.ok(side*degrees(car.slipAngle)>40 && car.doubleReady)
  return car
}

test('lifting Shift carries deep slip smoothly with or without steering, without farming gas',()=>{
  for(const side of [-1,1])for(const steer of [0,side]){
    const car=deepDrift(side)
    const peak=side*degrees(car.slipAngle),tank=car.gas
    let previous=peak
    for(let tick=1;tick<=60;tick++){
      car.step({...gas,steer})
      const angle=side*degrees(car.slipAngle)
      const why=`side ${side}, steer ${steer}, tick ${tick}: ${previous}° to ${angle}°`
      assert.ok(angle>=0 && angle<=previous+.1 && previous-angle<5,why)
      if(tick===12){
        assert.ok(angle>=.6*peak && car.coastingDrift,why)
        assert.equal(car.shots,2)
      }
      previous=angle
    }
    // Steering alone can still leave a small front-wheel angle.
    assert.ok(previous<2)
    assert.equal(car.drift,0)
    assert.equal(car.coastingDrift,false)
    assert.equal(car.gas,tank)
    assert.deepEqual([car.bankCount,car.miniCount],[1,0])
  }
})

test('a delayed countersteer recovers the nose quickly without triggering a cut or a switch',()=>{
  for(const side of [-1,1])for(const steer of [0,side]){
    const car=deepDrift(side),coast=deepDrift(side)
    for(let i=0;i<12;i++){
      car.step({...gas,steer})
      coast.step({...gas,steer})
    }
    for(let i=0;i<9;i++){
      car.step({...gas,steer:-side})
      coast.step({...gas,steer})
    }
    assert.ok(side*degrees(coast.slipAngle)>5)
    assert.ok(Math.abs(degrees(car.slipAngle))<2)
    assert.equal(car.drift,0)
    assert.equal(car.cutExit,false)
    assert.deepEqual([car.switchCount,car.bankCount,car.shots],[0,1,2])
  }
})

test('staying on the original lock holds more angle, but a late tap still straightens after Link',()=>{
  for(const side of [-1,1]){
    const neutral=deepDrift(side),held=deepDrift(side)
    for(let i=0;i<24;i++){
      const input={...gas,sprayTap:i===10 || i===18}
      neutral.step(input)
      held.step({...input,steer:side})
    }
    assert.ok(held.linkJet && held.coastingDrift)
    assert.ok(side*degrees(held.slipAngle-neutral.slipAngle)>4)
    assert.ok(side*degrees(held.travelYaw-neutral.travelYaw)>5)
    const yaw=held.travelYaw
    held.step({...gas,steer:-side})
    assert.ok(!held.canCut && !held.coastingDrift)
    for(let i=0;i<8;i++)held.step(gas)
    assert.equal(held.slipAngle,0)
    assert.ok(Math.abs(degrees(held.travelYaw-yaw))<2)
    assert.deepEqual([held.miniCount,held.shots,held.cutExit],[2,0,false])
  }
})

test('braking cancels jets immediately without snapping the chassis back in a single frame',()=>{
  for(const side of [-1,1])for(const delay of [1,12]){
    const car=deepDrift(side)
    for(let i=0;i<delay;i++)car.step(gas)
    const before=side*degrees(car.slipAngle)
    car.step({...gas,brake:true,sprayTap:true})
    const after=side*degrees(car.slipAngle)
    assert.ok(before>after && before-after<7)
    assert.deepEqual([car.coastingDrift,car.shots,car.miniCount],[false,0,0])
    for(let i=0;i<15;i++)car.step(gas)
    assert.equal(car.slipAngle,0)
  }
})

test('respawning mid-coast removes residual angle, rotation and banked jets',()=>{
  const car=deepDrift(1)
  for(let i=0;i<12;i++)car.step(gas)
  assert.ok(car.coastingDrift)
  car.respawn()
  car.speed=200/3.6
  for(let i=0;i<30;i++){
    car.step(gas)
    assert.equal(car.coastingDrift,false)
    assert.deepEqual([car.drift,car.heading,car.travelYaw,car.offset,car.shots],[0,0,0,0,0])
  }
})
