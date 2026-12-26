import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,type DriveInput,type Track} from '../src/drive.ts'
import {createCourse} from '../src/harbor.ts'
import {sideProbe} from './sideProbe.ts'
import {createSideDriver} from './sideDriver.ts'

const straight:Track={length:10000,halfWidth:5000,sample:s=>({x:s,z:0,tx:1,tz:0})}
const gas:DriveInput={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const turn=(steer:number)=>({...gas,drift:true,steer})
const right=turn(1),left=turn(-1)
type Car=ReturnType<typeof createDrive>
function run(car:Car,n:number,keys=gas){for(let i=0;i<n;i++)car.step(keys)}
function start(ticks=40,side=1,speed=83){
  const d=createDrive(straight,'sport')
  d.speed=speed
  if(speed===83)d.nitro=2.25
  run(d,ticks,turn(side))
  return d
}

test('a brief feint delays turn-in and still clears both tight harbor bends',()=>{
  const rows=sideProbe()
  assert.equal(rows.length,4)
  for(const {corner,startTicks,normal,corrected} of rows){
    const why='bend '+corner+', tap after '+startTicks+' ticks'
    assert.ok(corrected.recovered && !corrected.hit,why)
    assert.ok(corrected.insideAt24<normal.insideAt24-2,why)
    assert.ok(corrected.angleAt24>15 && corrected.speedAt24===83,why)
  }
})

test('the feint window starts on the opposite edge and needs a same-side return',()=>{
  for(const side of [-1,1])for(const duration of [1,4,5,6,7,12]){
    const d=start(5,side)
    run(d,duration,turn(-side))
    assert.equal(d.sideCount,0)
    run(d,2,turn(side))
    assert.equal(d.sideCount,duration<=6?1:0)
    assert.deepEqual([d.switchCount,d.bankCount,d.miniCount],[0,0,0])
    if(duration<=6){
      run(d,24,turn(side))
      assert.ok(d.driftReady && d.drift*side>.9)
    }
  }
})

test('a brake, a reset, a Shift lift or an ordinary low-speed turn cannot complete a feint',()=>{
  for(const mode of ['brake','respawn','release','slow','assist']){
    const d=mode==='assist'?createDrive(straight,'assist'):start(5,1,mode==='slow'?42:83)
    if(mode==='assist'){d.speed=83;run(d,5,right)}
    run(d,3,left)
    if(mode==='brake')d.step({...gas,brake:true})
    if(mode==='release')d.step(gas)
    if(mode==='respawn'){d.respawn();d.speed=83}
    run(d,16,right)
    assert.equal(d.sideCount,0,mode)
  }
})

test('a high-speed trim restores the drift progressively without changing sides or awarding a spray',()=>{
  for(const side of [-1,1]){
    const d=start(40,side)
    run(d,6,turn(0))
    const before=d.drift*side
    assert.ok(before>.62 && before<.8)
    let maxStep=0
    for(let tick=0;tick<12;tick++){
      const previous=d.drift
      d.step(turn(side))
      maxStep=Math.max(maxStep,Math.abs(d.drift-previous))
    }
    assert.ok(maxStep<.08 && d.drift*side>.98)
    assert.deepEqual([d.miniCount,d.switchCount,d.bankCount],[0,0,0])
  }
})

test('two distinct early edges spend exactly two earned jets at the legal interval',()=>{
  for(const end of [gas,left]){
    const d=start()
    d.step({...right,spray:true})
    run(d,2,right)
    d.step({...right,spray:true})
    run(d,2,right)
    assert.equal(d.miniCount,0)
    d.step(end)
    assert.ok(d.secondQueued)
    assert.equal(d.miniCount,1)
    run(d,6)
    assert.equal(d.miniCount,1)
    d.step(gas)
    assert.ok(!d.secondQueued)
    assert.equal(d.miniCount,2)
    assert.equal(d.burstKind,'combo')
    d.step({...gas,spray:true})
    assert.equal(d.miniCount,2)
  }
})

test('a third early tap keeps the two newest timestamps without creating another charge',()=>{
  for(const taps of [[0,5,7],[0,4,7],[5,7,10]]){
    const d=start()
    for(let i=0;i<12;i++)d.step({...right,spray:taps.includes(i)})
    run(d,14)
    assert.equal(d.miniCount,taps.filter(t=>12-t<8).slice(-2).length)
  }
})

test('held, unearned, stale and cancelled presses cannot manufacture a double',()=>{
  for(const mode of ['held','short','expired','brake','respawn']){
    const d=start(mode==='short'?20:40)
    d.step({...right,spray:true})
    run(d,mode==='expired'?6:2,{...right,spray:mode==='held'})
    d.step({...right,spray:true})
    run(d,2,right)
    if(mode==='brake')d.step({...gas,brake:true})
    if(mode==='respawn')d.respawn()
    run(d,15)
    assert.equal(d.miniCount,mode==='brake'||mode==='respawn'?0:1,mode)
    assert.ok(!d.secondQueued)
  }
})

test('two early side drifts link two doubles without changing the six remaining cut doubles',()=>{
  const track=createCourse(),d=createDrive(track,'sport'),driver=createSideDriver(track)
  let cuts=0,pairs=0,queued=0
  for(let i=0;i<3600 && d.lap===1;i++){
    const before=d.miniCount
    d.step(driver(d))
    if(d.cutFlash===1)cuts++
    if(d.miniCount>before){
      if(d.shotIndex===2)pairs++
      if(d.secondQueued)queued++
    }
    assert.equal(d.hit,0,'wall at '+d.s.toFixed(1))
  }
  assert.deepEqual([d.lap,d.sideCount,queued,cuts,pairs,d.miniCount],[2,2,2,6,8,16])
})
