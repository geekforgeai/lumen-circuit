import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createDrive, type DriveInput, type Handling, type Track} from '../src/drive.ts'
import {steeringAxis} from '../src/bindings.ts'
import {createCourse} from '../src/harbor.ts'
import {createSwitchDriver} from './switchDriver.ts'

const straight:Track={length:10000,halfWidth:5000,sample:s=>({x:s,z:0,tx:1,tz:0})}
const gas:DriveInput={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const right={...gas,drift:true,steer:1},left={...right,steer:-1}
type Car=ReturnType<typeof createDrive>
function run(d:Car,n:number,input=gas){for(let i=0;i<n;i++)d.step(input)}
function start(dir=right,speed=48,profile:Handling='sport'){
  const d=createDrive(straight,profile)
  d.speed=speed
  run(d,40,dir)
  assert.ok(d.driftReady)
  return d
}

test('overlapping direction keys prefer the newer edge and restore the held key on release',()=>{
  for(const side of [-1,1]){
    assert.equal(steeringAxis(true,true,side),side)
    assert.equal(steeringAxis(side>0,side<0,side),-side)
    assert.equal(steeringAxis(false,false,side,true),side)
    assert.equal(steeringAxis(false,false,side),0)
  }
})

test('one extra countersteer frame around grip recovery has a limited effect on exit yaw',()=>{
  for(const speed of [20,48,83]){
    const yaw=[6,7].map(ticks=>{
      const d=start(right,speed),before=d.travelYaw
      run(d,ticks,left)
      run(d,14)
      assert.equal(d.switchCount,0)
      assert.ok(Math.abs(d.slipAngle)<.001)
      return (d.travelYaw-before)*180/Math.PI
    })
    assert.ok(Math.abs(yaw[0]-yaw[1])<(speed>60?.8:.6),String(yaw))
  }
})

test('holding Shift through repeated reversals passes through neutral and earns new sprays on each side',()=>{
  for(const speed of [20,48,83])for(const first of [right,left]){
    const d=start(first,speed)
    let n=0
    for(const next of [first===right?left:right,first]){
      run(d,11,next)
      assert.equal(d.drift,0)
      assert.equal(d.switchCount,n)
      assert.equal(d.reversingTo,next.steer)
      d.step(next)
      n++
      assert.ok(d.drift*next.steer>0 && !d.driftReady)
      assert.equal(d.switchCount,n)
      assert.equal(d.bankCount,n)
      assert.ok(d.canLinkSpray && !d.cutFlash)
      assert.equal(d.reversingTo,0)
      assert.equal(d.sprayWindow,1)
      run(d,2,next)
      assert.ok(d.sprayWindow>0 && d.sprayWindow<1)
      run(d,24,{...next,spray:true})
      assert.equal(d.miniCount,n)
      assert.ok(d.driftReady && !d.canLinkSpray)
      assert.equal(d.driftChain,n+1)
    }
    d.step({...gas,sprayTap:true})
    assert.equal(d.miniCount,3)
  }
})

test('an early spray tap just before countersteer fires once and still allows the held switch',()=>{
  const d=start()
  d.step({...right,sprayTap:true})
  assert.equal(d.miniCount,0)
  d.step(left)
  assert.equal(d.miniCount,1)
  run(d,11,left)
  assert.equal(d.switchCount,1)
  assert.equal(d.miniCount,1)
  assert.ok(d.canLinkSpray)
  d.step({...left,sprayTap:true,nitroTap:true})
  assert.equal(d.miniCount,2)
  assert.equal(d.burstKind,'combo')
  const expired=start()
  expired.step({...right,spray:true})
  run(expired,8,right)
  run(expired,15,left)
  assert.equal(expired.miniCount,0)
})

test('an incomplete drift cannot earn a switch spray, and a quick correction clears the cue',()=>{
  const d=createDrive(straight,'sport')
  d.speed=48
  run(d,7,right)
  run(d,15,{...left,spray:true})
  assert.equal(d.reversingTo,0)
  assert.equal(d.switchCount,0)
  assert.equal(d.miniCount,0)
  const held=start()
  run(held,6,left)
  assert.equal(held.reversingTo,-1)
  held.step({...gas,drift:true})
  assert.equal(held.reversingTo,0)
  assert.equal(held.switchCount,0)
})

test('switch sprays allow six late ticks and respect the original remaining shot lifetime',()=>{
  for(const lag of [0,6,7]){
    const d=start()
    run(d,11+lag,left)
    d.step({...left,spray:true})
    assert.equal(d.miniCount,lag<=6?1:0)
    assert.equal(d.switchCount,1)
  }
  for(const delay of [25,53,54,55]){
    const d=start()
    run(d,delay)
    d.step({...left,spray:true})
    assert.equal(d.miniCount,delay<54?1:0)
    run(d,22,left)
    assert.equal(d.driftChain,1)
  }
  const last=start()
  run(last,53)
  last.step(left)
  assert.ok(last.canLinkSpray)
  last.step({...left,spray:true})
  assert.equal(last.miniCount,0)
})

test('lifting and pressing Shift again still cuts, even during a reversal',()=>{
  const d=start()
  run(d,9,left)
  d.step({...left,drift:false})
  d.step({...left,spray:true})
  assert.equal(d.cutFlash,1)
  run(d,25,left)
  assert.equal(d.drift,0)
  assert.equal(d.switchCount,0)
  assert.equal(d.miniCount,1)
})

test('braking, respawning, a completed correction and assisted steering cannot carry a held switch',()=>{
  for(const stop of ['brake','reset','correct','assist']){
    const d=start(right,48,stop==='assist'?'assist':'sport')
    run(d,10,left)
    if(stop==='brake')d.step({...left,brake:true})
    if(stop==='reset'){d.respawn();d.speed=48}
    if(stop==='correct')run(d,10,{...gas,drift:true})
    run(d,26,left)
    assert.equal(d.switchCount,0,stop)
    assert.equal(d.switchFlash,0,stop)
  }
})

test('automatic spray fires once on a held reversal',()=>{
  const d=start()
  run(d,18,{...left,autoSpray:true})
  assert.equal(d.switchCount,1)
  assert.equal(d.miniCount,1)
})

test('harbor slalom links a manual spray before all eight cut doubles',()=>{
  const track=createCourse(),d=createDrive(track,'sport'),driver=createSwitchDriver(track)
  let cuts=0,swappedSprays=0
  for(let i=0;i<3600 && d.lap===1;i++){
    const before=d.miniCount
    d.step(driver(d))
    if(d.cutFlash===1)cuts++
    if(d.switchFlash && d.miniCount>before)swappedSprays++
    assert.equal(d.hit,0,'wall at '+d.s.toFixed(1)+' m')
  }
  assert.deepEqual([d.lap,d.switchCount,swappedSprays,cuts,d.miniCount],[2,1,1,8,17])
})
