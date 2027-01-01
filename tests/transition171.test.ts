import assert from 'node:assert/strict'
import {test} from 'node:test'
import {vehicles} from '../src/catalog.ts'
import {createDrive,createLegacyDrive,type Track} from '../src/drive.ts'

// Use a wide, straight test lane to isolate body rotation from the road.
const lane:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const steer=(direction:number,drift=true)=>({
  throttle:true,brake:false,steer:direction,drift,nitro:false,spray:false
})
const deg=180/Math.PI

const models=['R5','R6','R7'] as const
function pull(id:number,speed:number,side:number,ticks:number,model:typeof models[number]){
  const car=model==='R7'?createDrive(lane,'deep',id):createLegacyDrive(lane,'deep',id,model)
  car.speed=speed
  if(speed>60)car.nitro=3
  // Reach a common forward slide before the tightest tires unwind at speed.
  const target={R5:80,R6:speed>60?60:70,R7:speed>60?46:53}[model]
  for(let i=0;i<45 && car.slipAngle*side*deg<target;i++)car.step(steer(side))
  assert.ok(car.slipAngle*side*deg>=target && car.slipAngle*side*deg<target+4)
  assert.ok(car.doubleReady)
  // Trim before the reversal to isolate small over-centre slip. Full lock
  // now takes longer to cross centre than the 12-tick steering switch.
  // R6 and R7 unwind a small remaining angle more gradually.
  for(let i=0;i<(model==='R5'?36:64);i++)car.step(steer(0))
  assert.ok(car.slipAngle*side*deg>7 && car.slipAngle*side*deg<18)
  for(let i=0;i<ticks;i++)car.step(steer(-side))
  assert.ok(car.slipAngle*side<0)
  return car
}

for(const model of models)test(`${model} holds the tail across centre during a 50 ms key gap without advancing the switch`,()=>{
  for(const {id} of vehicles)for(const speed of [50,83])for(const side of [-1,1])for(const ticks of [9,10,11]){
    const car=pull(id,speed,side,ticks,model)
    for(let i=0;i<3;i++){
      const before=car.slipAngle
      car.step(steer(0))
      assert.ok((car.slipAngle-before)*side<1e-8)
    }
    for(let i=ticks;i<11;i++)car.step(steer(-side))
    assert.equal(car.switchCount,0)
    car.step(steer(-side))
    assert.equal(car.switchCount,1)
    assert.equal(car.miniCount,0)
  }
})

for(const model of models)test(`${model} aborts a late reversal progressively and banks only one double`,()=>{
  for(const {id} of vehicles)for(const speed of [50,83])for(const side of [-1,1])for(const ticks of [9,10,11]){
    for(const direction of [0,-side]){
      const car=pull(id,speed,side,ticks,model)
      for(let i=0;i<12;i++){
        const before=car.slipAngle
        car.step(steer(direction,false))
        assert.ok((car.slipAngle-before)*side*deg<1.3)
      }
      assert.ok(Math.abs(car.slipAngle-direction*.03)<1e-8)
      assert.deepEqual([car.switchCount,car.bankCount,car.shots,car.miniCount],[0,1,2,0])
    }
  }
})

for(const model of models)test(`${model} boosted transfer keeps rotating into the new drift on both sides of the switch tick`,()=>{
  for(const {id} of vehicles)for(const side of [-1,1]){
    const car=pull(id,83,side,10,model)
    for(let i=11;i<=13;i++){
      const before=car.slipAngle
      car.step(steer(-side))
      const step=(before-car.slipAngle)*side*deg
      assert.ok(step>.9 && step<2)
      assert.equal(car.switchCount,Number(i>=12))
    }
  }
})
