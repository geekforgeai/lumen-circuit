import test from 'node:test'
import assert from 'node:assert/strict'
import {getCourse} from '../src/track-layout.ts'
import {createDrive,createLegacyDrive,type Handling,type Track} from '../src/drive.ts'

const line:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
type Drive=ReturnType<typeof createDrive>
const pair=(profile:Handling='deep')=>[createLegacyDrive(line,profile,62,'R2'),createDrive(line,profile,62)]

test('Snow Owl keeps more speed across three light taps without banking a free jet',()=>{
  for(const side of [-1,1]){
    const [prior,current]=pair().map(d=>{
      let min=d.speed=204/3.6
      for(let i=0;i<3*14;i++){
        d.step(i%14<8?{...gas,steer:side,drift:true}:gas)
        min=Math.min(min,d.speed)
      }
      d.step({...gas,spray:true})
      assert.equal(d.bankCount,0)
      assert.equal(d.miniCount,0)
      assert.ok(side*d.travelYaw>0)
      return min
    })
    assert.ok(current>prior)
  }
})

function exitSpeed(d:Drive,cut:boolean,double=true){
  d.practiceGrid(getCourse('harbor').segments.find(seg=>seg.k)!.s+8,204)
  // Compare the exit boost on the same broad turn instead of a full U-turn.
  for(let i=0;i<60;i++)d.step({...gas,steer:1,drift:true})
  for(let i=0;i<4;i++)d.step({...gas,steer:-1})
  d.step({...gas,drift:cut})
  assert.equal(d.cutFlash>0,cut)
  d.step({...gas,spray:true})
  for(let i=0;i<9;i++)d.step(gas)
  d.step({...gas,spray:double})
  for(let i=0;i<8;i++)d.step(gas)
  assert.equal(d.doubleActive,double)
  const exit=d.speed
  for(let i=0;i<100;i++)d.step(gas)
  assert.equal(d.miniCount,double?2:1)
  return {exit,top:d.topSpeed}
}

test('a deliberate cut accelerates the double earlier without raising its ceiling or duplicating a tap',()=>{
  const road=getCourse('harbor')
  const [prior,cut]=[createLegacyDrive(road,'deep',62,'R2'),createDrive(road,'deep',62)].map(d=>exitSpeed(d,true))
  const normal=exitSpeed(createDrive(road,'deep',62),false)
  const single=exitSpeed(createDrive(road,'deep',62),true,false)
  assert.ok(cut.exit>normal.exit && cut.exit>prior.exit)
  assert.equal(cut.top,normal.top)
  assert.equal(cut.top,prior.top)
  assert.ok(single.top<cut.top)
})

test('precision handling preserves straight-line acceleration, top speed and the other handling modes',()=>{
  for(const profile of ['deep','sport','assist'] as const){
    const [prior,current]=pair(profile)
    for(let i=0;i<600;i++){
      const input={...gas,nitro:i===420}
      prior.step(input)
      current.step(input)
      assert.equal(current.speed,prior.speed)
    }
    assert.equal(current.topSpeed,prior.topSpeed)
    if(profile!=='deep'){
      const [oldExit,newExit]=pair(profile).map(d=>exitSpeed(d,true))
      assert.deepEqual(newExit,oldExit)
    }
  }
})
