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

function boosted(dir=right){
  const d=createDrive(straight,'sport')
  d.speed=83
  d.nitro=2.25
  run(d,40,dir)
  return d
}

test('boosted slalom rotates through neutral without a pause or a step in the path',()=>{
  const deg=(a:number)=>a*180/Math.PI
  for(const first of [right,left]){
    const d=boosted(first)
    for(const next of [first===right?left:right,first]){
      const side=next.steer
      const before=d.travelYaw
      d.step({...next,steer:-side})
      const a=d.travelYaw,x=d.s,z=d.offset
      let rate=side*deg(a-before),last=side*deg(d.slipAngle)
      const count=d.switchCount
      for(let tick=1;tick<=20;tick++){
        const yaw=d.travelYaw
        d.step(next)
        const now=side*deg(d.travelYaw-yaw),angle=side*deg(d.slipAngle)
        assert.ok(now>rate && now-rate<.5,'yaw rate change '+(now-rate))
        assert.ok(angle>last+.65 && angle<last+7,'slip step '+(angle-last))
        assert.equal(d.switchCount,count+Number(tick>=12))
        if(tick===6)assert.ok(angle<0 && angle>-10)
        if(tick===11)assert.ok(!d.canLinkSpray && angle>4)
        rate=now
        last=angle
      }
      // Project real displacement onto the normal at the start of the pull.
      const inside=side*((d.offset-z)*Math.cos(a)-(d.s-x)*Math.sin(a))
      assert.ok(inside>.8 && inside<1.3,'new arc '+inside)
      assert.ok(last>20 && last<25)
      run(d,22,next)
      assert.ok(d.driftReady)
    }
    assert.deepEqual([d.switchCount,d.bankCount,d.miniCount],[2,2,0])
  }
})

test('short key gaps pause the pull without counting as steering, even after firing',()=>{
  for(const dir of [right,left])for(const gap of [1,2,3])for(const hold of [1,2,7,9,11]){
    for(const fire of ['never','before','during']){
      const d=boosted(dir),next={...dir,steer:-dir.steer}
      d.step({...next,sprayTap:fire==='before'})
      run(d,hold-1,next)
      d.step({...gas,drift:true,sprayTap:fire==='during'})
      run(d,gap-1,{...gas,drift:true})
      assert.equal(d.reversingTo,0)
      run(d,11-hold,next)
      assert.equal(d.switchCount,0)
      d.step(next)
      assert.deepEqual([d.switchCount,d.bankCount,d.miniCount],[1,1,Number(fire!=='never')])
      assert.ok(d.drift*next.steer>0)
    }
  }
  for(const sprayTap of [true,false]){
    const d=boosted()
    d.step({...left,sprayTap})
    run(d,10,left)
    run(d,4,{...gas,drift:true})
    run(d,20,left)
    assert.equal(d.switchCount,0)
  }
})

test('a manual first jet through the switch tick leaves 200 ms to aim the second',()=>{
  for(const first of [9,11,12])for(const gap of [1,5,7,10,12,13]){
    const d=boosted()
    for(let i=1;i<=27;i++){
      d.step({...left,sprayTap:i===first || i===first+gap})
      if(i===12)assert.ok(d.canLinkSpray && d.sprayWindow===1)
      if(i>=first+gap && i<first+7)assert.ok(d.secondQueued)
      const second=gap<=12 && i>=first+Math.max(7,gap)
      assert.equal(d.miniCount,Number(i>=first)+Number(second))
      assert.ok(!d.linkJet)
    }
    assert.equal(d.bankCount,1)
    assert.equal(d.switchCount,1)
    assert.ok(!d.secondQueued && !d.canLinkSpray)
  }
  for(const end of ['held','brake','reset']){
    const d=boosted()
    run(d,11,left)
    d.step({...left,spray:true})
    if(end!=='held')d.step({...left,sprayTap:true})
    if(end==='brake')d.step({...gas,brake:true})
    if(end==='reset')d.respawn()
    run(d,20,{...left,spray:true})
    assert.equal(d.miniCount,1)
    assert.ok(!d.secondQueued)
  }
})

test('finishing a double on the last valid tick preserves a simultaneous new exit',()=>{
  const d=boosted()
  run(d,11,left)
  d.step({...left,sprayTap:true})
  run(d,11,left)
  assert.ok(d.driftReady && d.canLinkSpray)
  d.step({...gas,sprayTap:true})
  assert.ok(d.doubleActive && !d.canLinkSpray)
  assert.deepEqual([d.miniCount,d.bankCount,d.shotIndex,d.shots],[2,2,0,1])
  run(d,8)
  d.step({...gas,sprayTap:true})
  assert.deepEqual([d.miniCount,d.shotIndex,d.shots],[3,1,0])
})

test('steering between jets changes the exit line without adding another spray',()=>{
  for(const dir of [right,left]){
    const corners=[0,1].map(turn=>{
      const d=boosted(dir)
      const next={...dir,steer:-dir.steer}
      run(d,11,next)
      d.step({...next,sprayTap:true})
      const a=d.travelYaw,x=d.s,z=d.offset
      run(d,10,{...next,steer:turn*next.steer})
      d.step({...next,sprayTap:true})
      run(d,10,next)
      assert.deepEqual([d.switchCount,d.bankCount,d.miniCount,d.shotIndex],[1,1,2,2])
      return next.steer*((d.offset-z)*Math.cos(a)-(d.s-x)*Math.sin(a))
    })
    assert.ok(corners[1]>corners[0]+1)
  }
})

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
