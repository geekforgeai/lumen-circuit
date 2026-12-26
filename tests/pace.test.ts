import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,type DriveInput,type Track} from '../src/drive.ts'
import {paceProbe} from './paceProbe.ts'

const track:Track={length:10000,halfWidth:5000,sample:s=>({x:s,z:0,tx:1,tz:0})}
const gas:DriveInput={throttle:true,steer:0,brake:false,nitro:false,drift:false,spray:false}
const hold={...gas,drift:true}
const turn=(side:number)=>({...hold,steer:side})
const deg=(a:number)=>Math.abs(a)*180/Math.PI
type Car=ReturnType<typeof createDrive>
function advance(d:Car,n:number,input=gas){for(let i=0;i<n;i++)d.step(input)}
function slide(side:number,ticks=40,speed=83){
  const d=createDrive(track,'sport')
  d.speed=speed
  if(speed===83)d.nitro=2.25
  advance(d,ticks,turn(side))
  return d
}

test('a short correction during initial breakaway can resume the original slide without another Shift press',()=>{
  for(const side of [-1,1]){
    const d=slide(side,2),normal=slide(side,30)
    advance(d,3,turn(-side))
    assert.equal(d.driftReady,false)
    assert.equal(d.drift,0)
    advance(d,25,turn(side))
    assert.ok(d.drift*side>.9 && d.driftReady)
    assert.ok(d.travelYaw*side>0 && (normal.travelYaw-d.travelYaw)*side>.02)
    assert.deepEqual([d.switchCount,d.bankCount,d.miniCount,d.driftChain],[0,0,0,1])
    const released=slide(side,2)
    advance(released,3,turn(-side))
    advance(released,20,{...gas,steer:side})
    assert.equal(released.drift,0)
    assert.equal(released.driftReady,false)
  }
})

test('an uncharged entry can follow a sustained correction without paying for a switch',()=>{
  for(const side of [-1,1])for(const early of [1,3,6,11]){
    const d=slide(side,early)
    assert.ok(!d.driftReady)
    const correction=turn(-side)
    advance(d,7,correction)
    assert.ok(d.drift*side>=0)
    const before=d.travelYaw
    d.step(correction)
    assert.ok(d.sliding && d.drift*side<0)
    assert.deepEqual([d.switchCount,d.bankCount,d.shots,d.sideCount],[0,0,0,0])
    advance(d,7,{...correction,spray:true})
    assert.equal(d.miniCount,0)
    assert.ok(!d.driftReady)
    advance(d,12,correction)
    assert.ok(d.driftReady && d.driftChain===1)
    assert.ok(-side*(d.travelYaw-before)>.26)
    d.step(gas)
    assert.deepEqual([d.bankCount,d.shots],[1,1])
  }
})

test('abandoning an uncharged correction can still resume the original line',()=>{
  for(const side of [-1,1]){
    const d=slide(side,8)
    advance(d,7,turn(-side))
    advance(d,20,turn(side))
    assert.ok(d.sliding && d.drift*side>.9)
    assert.deepEqual([d.switchCount,d.sideCount,d.bankCount,d.miniCount],[0,0,0,0])
  }
})

test('a direction lift trims a held drift while a full release carries its angle',()=>{
  for(const speed of [48,68,83])for(const side of [-1,1]){
    const d=slide(side,40,speed),exit=slide(side,40,speed)
    const peak=deg(d.slipAngle)
    let angle=peak
    for(let i=0;i<5;i++){
      d.step(hold)
      exit.step(gas)
      const current=deg(d.slipAngle)
      assert.ok(current<angle && angle-current<3.1)
      angle=current
    }
    assert.ok(angle<peak*.75 && deg(exit.slipAngle)>peak*.85)
    assert.ok(exit.coastingDrift && exit.bankCount===1)
    assert.ok(d.driftReady && d.bankCount===0)
    advance(d,12,turn(side))
    assert.ok(deg(d.slipAngle)>peak*.94)
    assert.equal(d.bankCount,0)
    assert.equal(d.switchCount,0)
  }
})

test('under sustained nitro the nose settles with limited yaw carry and no countersteer snap',()=>{
  for(const side of [-1,1]){
    const yaw=[0,6,7].map(n=>{
      const d=slide(side),start=d.travelYaw
      advance(d,n,turn(-side))
      advance(d,15)
      assert.ok(d.nitro>0)
      if(n===0)assert.ok(d.coastingDrift && deg(d.slipAngle)>25)
      else assert.ok(!d.coastingDrift && deg(d.slipAngle)<.01)
      assert.equal(d.switchCount,0)
      return (d.travelYaw-start)*side*180/Math.PI
    })
    assert.ok(yaw[0]>5 && yaw[0]<9,'coast '+yaw[0])
    assert.ok(Math.abs(yaw[1])<1.1 && Math.abs(yaw[2])<1)
    assert.ok(Math.abs(yaw[1]-yaw[2])<.5)
  }
})

test('harbor bend entries tolerate early and late inputs at boost exit speeds',()=>{
  const rows=paceProbe()
  assert.equal(rows.length,112)
  assert.ok(rows.every(r=>Math.abs(r.entrySpeed-r.speed)<.25))
  const hits=rows.filter(r=>r.hit)
  assert.equal(hits.filter(r=>r.error===0).length,0)
  assert.ok(hits.filter(r=>r.error>0).length<=4)
  assert.ok(hits.filter(r=>r.error<0).length<=5)
  const average=(key:'exitOffset'|'exitYaw')=>rows.reduce((sum,r)=>sum+r[key],0)/rows.length
  assert.ok(average('exitOffset')<2.8)
  assert.ok(average('exitYaw')<3.6)
})
