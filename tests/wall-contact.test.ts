import assert from 'node:assert/strict'
import test from 'node:test'
import {createDrive,type Track} from '../src/drive.ts'
import {wallContact} from '../src/wall-contact.ts'

test('speed and rebound vary continuously across both contact thresholds',()=>{
  let last=wallContact(0,true)
  for(let i=1;i<=10000;i++){
    const impact=i/10000,now=wallContact(impact,true)
    assert.ok(now.retained<1 && now.retained>=.38)
    assert.ok(now.retained<=last.retained && last.retained-now.retained<.0005)
    assert.ok(now.rebound>=.035 && Math.abs(now.rebound-last.rebound)<.00022)
    assert.ok(now.slip>=0 && now.slip<=last.slip && last.slip-now.slip<.002)
    assert.equal(now.brush,impact<.04)
    last=now
  }
})

test('a first four-degree scrape eases the rebound without making rail riding faster',()=>{
  const angle=Math.sin(4*Math.PI/180)
  const first=wallContact(angle,true),repeat=wallContact(angle,false)
  assert.ok(!first.brush && first.retained>.95 && first.retained<.97)
  assert.ok(first.rebound<.08 && first.slip>.68)
  assert.ok(!repeat.brush && repeat.retained<.8 && repeat.slip===0)
  assert.equal(wallContact(.01,false).brush,false)
  for(const impact of [.14,.25,.5,.9,1]){
    assert.deepEqual(wallContact(impact,true),wallContact(impact,false))
    assert.equal(wallContact(impact,true).retained,Math.max(.38,.86-impact*.96))
  }
})

test('a shallow impact on either side softens recoil but still cuts nitro and starts recovery',()=>{
  const road:Track={length:5000,halfWidth:10,sample:x=>({x,z:0,tx:1,tz:0})}
  const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
  for(const mode of ['deep','sport'] as const)for(const side of [-1,1]){
    const drive=createDrive(road,mode,62)
    drive.speed=50
    // Match the shallow impact angle. Deep steering builds more gradually.
    const ticks=mode==='deep'?13:9
    for(let i=0;i<ticks;i++)drive.step({...gas,steer:side,drift:true})
    drive.offset=8.9*side
    drive.nitro=1
    const ds=drive.prepareStep(gas),speed=drive.speed
    drive.commitStep(ds)
    const ratio=drive.speed/speed
    assert.ok(ratio>.92 && ratio<.97)
    assert.ok(drive.travelYaw*side<0 && Math.abs(drive.travelYaw)<.08)
    assert.ok(drive.slipAngle*side>.2)
    assert.equal(drive.hit,1)
    assert.equal(drive.nitro,0)
  }
})
