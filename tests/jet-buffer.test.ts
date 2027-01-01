import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,createLegacyDrive,type DriveInput,type Handling,type Track} from '../src/drive.ts'

// Isolate the controls from walls and the course curvature.
const line:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const turn=(steer:number)=>({...gas,drift:true,steer})
function run(d:ReturnType<typeof createDrive>,ticks:number,input:DriveInput){
  for(let i=0;i<ticks;i++)d.step(input)
}
function slide(side:number,ticks=64,profile:Handling='deep'){
  const d=createDrive(line,profile,62)
  d.speed=50
  run(d,ticks,turn(side))
  assert.ok(d.driftReady)
  return d
}

test('deep countersteer tolerates a short key gap at cruising speed without counting it as steering',()=>{
  for(const side of [-1,1])for(const gap of [1,2,3]){
    const d=slide(side),reverse=turn(-side)
    assert.ok(d.speed<54)
    run(d,6,reverse)
    run(d,gap,turn(0))
    run(d,5,reverse)
    assert.equal(d.switchCount,0)
    d.step(reverse)
    assert.equal(d.switchCount,1)
    assert.ok(d.drift*side<0)
  }
})

test('two early throttle edges survive the pull but cannot upgrade a single on their own',()=>{
  for(const pull of [2,3]){
    const d=slide(1,20)
    assert.ok(!d.doubleReady)
    // A pair of presses in one render frame is delivered on successive physics ticks.
    run(d,2,{...turn(-1),sprayTap:true})
    assert.equal(d.miniCount,0)
    if(pull===3)d.step(turn(-1))
    run(d,12,gas)
    assert.equal(d.bankCount,1)
    assert.equal(d.miniCount,pull===3?2:1)
    assert.equal(d.shots,0)
  }
})

test('a manual double straddles a deep reversal without earning an extra Link boost',()=>{
  // Tick 12 starts the next drift. The first press has six more ticks to land.
  for(const side of [-1,1])for(const first of [11,12,13,18])for(const gap of [2,12,13]){
    const d=slide(side),reverse=turn(-side)
    const why='side '+side+', first '+first+', interval '+gap
    for(let tick=1;tick<=first+14;tick++){
      d.step({...reverse,sprayTap:tick===first || tick===first+gap})
      const second=gap<=12 && tick>=first+Math.max(7,gap)
      assert.equal(d.miniCount,Number(tick>=first)+Number(second),why)
      assert.ok(!d.linkJet,why)
    }
    assert.equal(d.switchCount,1,why)
    assert.equal(d.bankCount,1,why)
  }
})

for(const legacy of [true,false])test(`${legacy?'R4':'R5'}: a queued second pulse never spends the next corner’s earned single`,()=>{
  for(const boost of [false,true])for(const hold of [30,64])for(let release=21;release<=26;release++){
    const d=legacy?createLegacyDrive(line,'deep',62,'R4'):createDrive(line,'deep',62)
    d.speed=boost?280/3.6:50
    if(boost)d.nitro=2
    run(d,hold,turn(1))
    // Only a rear-first R4 entry must cross 90° before the next charge starts.
    const rearFirst=legacy && hold===64
    assert.equal(d.slipAngle>Math.PI/2,rearFirst)
    const earned=release>=(rearFirst ? (boost?24:26) : (boost?22:23))
    for(let i=1;i<=26;i++){
      d.step({...i<release?turn(-1):gas,sprayTap:i===18 || i===20})
      if(i>=20 && i<25)assert.ok(d.secondQueued)
      assert.equal(d.miniCount,i<18?0:i<25?1:2)
    }
    assert.ok(d.doubleActive)
    assert.equal(d.shots,earned?1:0)
    run(d,5,gas)
    d.step({...gas,sprayTap:true})
    assert.equal(d.miniCount,earned?3:2)
    assert.equal(d.shots,0)
  }
})

test('the handoff expires and one held key cannot spend two jets',()=>{
  for(const first of [13,18,19]){
    const d=slide(1)
    run(d,first-1,turn(-1))
    run(d,20,{...turn(-1),spray:true})
    assert.equal(d.miniCount,first<=18?1:0)
  }
  const classic=slide(1,64,'sport')
  run(classic,12,turn(-1))
  classic.step({...turn(-1),sprayTap:true})
  run(classic,7,turn(-1))
  classic.step({...turn(-1),sprayTap:true})
  assert.equal(classic.miniCount,1)
})

test('entering another deep drift preserves the second press deadline from the first spray',()=>{
  for(const gap of [12,13]){
    const d=slide(1)
    d.step({...gas,sprayTap:true})
    run(d,gap-1,turn(1))
    d.step({...turn(1),sprayTap:true})
    assert.equal(d.miniCount,gap===12?2:1)
    assert.ok(!d.linkJet)
  }
})

test('braking or respawning cancels a queued second jet during the next drift',()=>{
  for(const stop of ['brake','respawn']){
    const d=slide(1)
    run(d,12,turn(-1))
    run(d,2,{...turn(-1),sprayTap:true})
    assert.ok(d.secondQueued)
    if(stop==='brake')d.step({...gas,brake:true})
    else d.respawn()
    run(d,15,gas)
    assert.equal(d.miniCount,1)
    assert.ok(!d.secondQueued && !d.canLinkSpray)
  }
})
