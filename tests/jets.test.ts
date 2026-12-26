import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive, type DriveInput, type Handling, type Track} from '../src/drive.ts'
import {createCourse} from '../src/harbor.ts'
import {createLapDriver} from './lapDriver.ts'

// A wide open stretch allows technique tests to run without an accidental wall hit.
const straight:Track={length:4000,halfWidth:1000,sample:s=>({x:s,z:0,tx:1,tz:0})}
const idle:DriveInput={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const right={...idle,drift:true,steer:1}
const counter={...right,steer:-1}
const shot={...idle,spray:true}
const tank={...idle,nitro:true}
type Driver=ReturnType<typeof createDrive>
function run(d:Driver,n:number,input=idle){for(let i=0;i<n;i++)d.step(input)}
function slide(n=40,profile:Handling='sport'){
  const d=createDrive(straight,profile)
  d.speed=49
  run(d,n,right)
  assert.ok(d.driftReady)
  return d
}

test('a short slide stores one manual spray, waiting or holding throttle never spends it',()=>{
  const d=slide(20)
  assert.ok(!d.doubleReady)
  run(d,24)
  assert.equal(d.shots,1)
  assert.equal(d.miniCount,0)
  d.step(shot)
  assert.equal(d.burstKind,'single')
  assert.equal(d.shots,0)
  run(d,13)
  d.step(shot)
  assert.equal(d.miniCount,1)
  const expired=slide()
  run(expired,55)
  expired.step(shot)
  assert.equal(expired.shots,0)
  assert.equal(expired.miniCount,0)
})

test('two separate presses are needed, even if the key was held before entering the bend',()=>{
  for(const profile of ['assist','sport'] as const){
    const d=slide(40,profile)
    run(d,15,{...right,spray:true})
    run(d,9,shot)
    assert.equal(d.miniCount,0)
    d.step(idle)
    run(d,12,shot)
    assert.equal(d.miniCount,1)
    assert.equal(d.shots,1)
    d.step(idle)
    d.step(shot)
    assert.equal(d.burstKind,'double')
    assert.equal(d.miniCount,2)
    assert.equal(d.shots,0)
    run(d,5)
    d.step(shot)
    assert.equal(d.miniCount,2)
    run(d,44)
    assert.equal(d.speed,76)
  }
})

test('a charged short drift earns a double by pulling back with Shift before releasing',()=>{
  for(const profile of ['assist','sport'] as const){
    for(const side of [-1,1]){
      const d=createDrive(straight,profile)
      d.speed=49
      run(d,21,{...right,steer:side})
      assert.ok(d.driftReady && !d.doubleReady)
      run(d,3,{...counter,steer:-side})
      assert.ok(d.doubleReady)
      run(d,2,{...idle,throttle:false})
      assert.equal(d.shots,2)
      d.step({...idle,sprayTap:true})
      run(d,8)
      assert.equal(d.miniCount,1)
      d.step({...idle,throttle:false,nitro:true})
      d.step({...idle,sprayTap:true})
      assert.equal(d.miniCount,2)
      assert.equal(d.burstKind,'combo')
      assert.equal(d.shots,0)
    }
  }
})

test('a throttle tap on the first countersteer tick waits for a deliberate pull or an early lift',()=>{
  for(const profile of ['assist','sport'] as const){
    for(const hold of [1,2,3,4]){
      const d=slide(21,profile)
      d.step({...counter,sprayTap:true})
      run(d,hold-1,counter)
      d.step(idle)
      assert.equal(d.miniCount,1)
      assert.equal(d.shots,hold>=3?1:0)
      run(d,11)
      d.step({...idle,sprayTap:true})
      assert.equal(d.miniCount,hold>=3?2:1)
    }
  }
})

test('a steering twitch, an uncharged slide or a correction after lifting cannot earn an extra jet',()=>{
  const twitch=slide(20)
  run(twitch,2,counter)
  twitch.step(idle)
  assert.equal(twitch.shots,1)
  const short=createDrive(straight,'sport')
  short.speed=49
  run(short,6,right)
  run(short,5,counter)
  short.step(idle)
  assert.equal(short.shots,0)
  const late=slide(20)
  run(late,5,{...counter,drift:false})
  assert.equal(late.shots,1)
  const corrected=slide(20)
  run(corrected,4,counter)
  corrected.step(right)
  corrected.step(idle)
  assert.equal(corrected.shots,1)
})

test('two physical presses just before releasing drift stay distinct in either handling mode',()=>{
  for(const profile of ['assist','sport'] as const){
    const d=slide(40,profile)
    for(let i=0;i<2;i++){
      d.step({...right,throttle:false})
      d.step({...right,sprayTap:true})
    }
    assert.equal(d.miniCount,0)
    d.step(idle)
    assert.equal(d.miniCount,1)
    assert.equal(d.secondQueued,true)
    run(d,7)
    assert.equal(d.miniCount,2)
    run(d,38)
    assert.equal(d.miniCount,2)
  }
})

test('an early tap is buffered near the exit and the next press has a finite window',()=>{
  const d=slide()
  d.step({...right,spray:true})
  run(d,4,right)
  d.step(idle)
  assert.equal(d.miniCount,1)
  d.step(shot)
  assert.equal(d.miniCount,1)
  run(d,6)
  assert.equal(d.miniCount,2)
  const late=slide()
  late.step(shot)
  run(late,39)
  late.step(shot)
  assert.equal(late.miniCount,1)
  assert.equal(late.shots,0)
})

test('a timed opposite Shift re-press cuts slip and preserves velocity in world space',()=>{
  for(const side of [1,-1]){
    const d=createDrive(straight,'sport')
    d.speed=50
    run(d,20,{...right,steer:side})
    d.step(idle)
    assert.equal(d.shots,1)
    const yaw=d.travelYaw
    const slip=d.slipAngle
    assert.ok(Math.abs(yaw)>.1 && Math.abs(d.drift)>.6)
    const gas=d.gas
    d.step({...right,steer:-side})
    assert.equal(d.cutFlash,1)
    assert.equal(d.drift,0)
    assert.ok(d.slipAngle*side>0 && d.slipAngle*side<slip*side)
    assert.equal(d.travelYaw,yaw)
    assert.equal(d.gas,gas)
    assert.equal(d.shots,2)
    run(d,5,{...right,steer:-side})
    assert.ok(Math.abs(d.slipAngle)<.035)
    run(d,17,{...right,steer:-side})
    assert.equal(d.drift,0,'holding after the cut must not enter another drift')
    d.step(shot)
    run(d,12)
    d.step(shot)
    assert.equal(d.miniCount,2)
  }
})

test('countersteer may lead the release, including a release and re-press within one tick',()=>{
  for (const wait of [0,2,20]){
    const d=slide(20)
    d.step(counter)
    run(d,wait)
    d.step({...idle,drift:true,driftTap:true})
    assert.equal(d.cutFlash,1)
    assert.equal(d.shots,2)
  }
  const late=slide(20)
  late.step(counter)
  run(late,24)
  late.step(counter)
  assert.equal(late.cutFlash,0)
  assert.equal(late.shots,0)
  const wrong=slide()
  wrong.step(idle)
  wrong.step(right)
  assert.equal(wrong.cutFlash,0)
  assert.equal(wrong.shots,0)
})

test('countersteer allows first spray while Shift remains held and a cut cannot create a third shot',()=>{
  const d=slide()
  d.step({...counter,spray:true})
  assert.equal(d.miniCount,1)
  d.step(idle)
  d.step(counter)
  assert.equal(d.cutFlash,1)
  run(d,12)
  d.step(shot)
  d.step(idle)
  d.step(counter)
  assert.equal(d.shots,0)
  assert.equal(d.miniCount,2)
})

test('holding countersteer past release retains the whole 350 ms cut window',()=>{
  const d=slide(20)
  d.step(counter)
  run(d,2,{...counter,drift:false})
  run(d,19)
  d.step({...idle,drift:true})
  assert.equal(d.cutFlash,1)
  assert.equal(d.shots,2)
})

function boostedExit(side:number,delay=21,speed=83){
  const d=createDrive(straight,'sport')
  d.speed=speed
  run(d,25,{...right,steer:side})
  run(d,delay)
  assert.equal(d.shots,1)
  return d
}

test('a paid nitro during a late pull leaves four ticks to cut and double spray',()=>{
  for(const side of [-1,1])for(const gap of [1,2,3,4]){
    const d=boostedExit(side)
    const pull={...idle,steer:-side}
    const gas=d.gas
    d.step({...pull,nitro:true})
    run(d,gap-1,pull)
    assert.ok(d.canCut)
    d.step({...pull,drift:true})
    assert.ok(d.cutExit && d.shots===2)
    d.step(shot)
    run(d,7)
    d.step(shot)
    run(d,12)
    d.step(shot)
    assert.deepEqual([d.burstKind,d.miniCount,d.bankCount,d.shots],['combo',2,1,0])
    assert.equal(d.gas,gas-1)
    assert.ok(d.doubleActive && d.speed>91)
  }
})

test('only an uninterrupted, paid high-speed nitro pull can bridge the cut deadline',()=>{
  for(const mode of ['miss','empty','late','slow','alreadyBoosted','lift','back','brake','reset','timeout']){
    const d=boostedExit(1,mode==='late'?22:21,mode==='slow'?48:83)
    const pull={...idle,steer:-1}
    if(mode==='empty')d.gas=0
    if(mode==='alreadyBoosted')d.nitro=1
    d.step({...pull,nitro:mode!=='miss' && mode!=='alreadyBoosted'})
    if(mode==='lift')d.step(idle)
    if(mode==='back')d.step({...idle,steer:1})
    if(mode==='brake')d.step({...pull,brake:true})
    if(mode==='reset'){d.respawn();d.speed=83}
    if(mode==='timeout')run(d,4,pull)
    d.step(counter)
    assert.ok(!d.cutExit && d.cutFlash===0,mode)
  }
})

test('a simultaneous cut and second tap after a single spray is buffered to the first legal tick',()=>{
  const d=slide(20)
  d.step(shot)
  d.step({...idle,steer:-1})
  d.step({...counter,spray:true})
  assert.equal(d.cutFlash,1)
  run(d,5)
  assert.equal(d.miniCount,2)
  assert.equal(d.shots,0)
})

test('entering and exiting another slide does not cancel thrust from an active double',()=>{
  const d=slide()
  d.step(shot)
  run(d,12)
  d.step(shot)
  run(d,20,right)
  const speed=d.speed
  run(d,10)
  assert.equal(d.shots,1)
  assert.ok(d.speed>=speed)
  assert.equal(d.speed,76)
})

test('countersteer on the release tick recovers slip as quickly as countersteer with Shift down',()=>{
  const released=slide(),held=slide()
  run(released,7,{...counter,drift:false})
  run(held,7,counter)
  assert.equal(released.drift,0)
  assert.equal(released.travelYaw,held.travelYaw)
})

test('nitro before, between and after the sprays links propulsion without duplicating tanks',()=>{
  for (const order of [[tank,shot,shot],[shot,tank,shot],[shot,shot,tank]]){
    const d=slide()
    const gas=d.gas
    for(const button of order){d.step(button);run(d,10)}
    assert.equal(d.burstKind,'combo')
    assert.equal(d.miniCount,2)
    assert.equal(d.gas,gas-1)
    run(d,32)
    assert.equal(d.topSpeed,92)
    assert.ok(d.speed>83)
    run(d,100)
    assert.equal(d.nitro,0)
  }
  const empty=slide()
  empty.gas=.9
  empty.step({...shot,nitro:true})
  assert.equal(empty.nitro,0)
  assert.equal(empty.burstKind,'single')
})

test('auto mode releases two earned shots while unconfigured AI uses its existing exit boost',()=>{
  const d=slide()
  run(d,40,{...idle,autoSpray:true})
  assert.equal(d.miniCount,2)
  const ai=slide()
  run(ai,40,{...idle,spray:undefined})
  assert.equal(ai.miniCount,1)
})

test('braking, respawning, wall impacts and restarting cancel remaining charges and input buffers',()=>{
  for(const action of ['brake','respawn','wall','restart']){
    const d=createDrive({...straight,halfWidth:12},'sport')
    d.speed=50
    run(d,34,right)
    d.step(shot)
    assert.equal(d.shots,1)
    if(action==='brake')d.step({...idle,brake:true})
    if(action==='respawn')d.respawn()
    if(action==='restart')d.reset()
    if(action==='wall'){d.offset=11;d.step(idle);assert.ok(d.hit)}
    assert.equal(d.shots,0)
    assert.equal(d.mini,0)
    assert.equal(d.burstFlash,0)
    assert.equal(d.canCut,false)
    const count=d.miniCount
    run(d,10)
    d.step(shot)
    assert.equal(d.miniCount,count)
  }
})

test('first harbour corner permits a clean cut into a full nitro double',()=>{
  const d=createDrive(createCourse(),'sport')
  run(d,306)
  run(d,150,right)
  run(d,6,counter)
  d.step(idle)
  d.step({...idle,drift:true})
  assert.equal(d.cutFlash,1)
  d.step(tank)
  run(d,4)
  d.step(shot)
  run(d,12)
  d.step(shot)
  assert.equal(d.burstKind,'combo')
  assert.equal(d.miniCount,2)
  for(let i=0;i<64;i++){d.step(idle);assert.equal(d.hit,0)}
  assert.equal(d.topSpeed,92)
})

test('Shift may lead the opposite direction by up to six ticks without losing the exit',()=>{
  for(const profile of ['sport','assist'] as const)for(const delay of [1,3,6]){
    const d=slide(35,profile)
    run(d,8)
    run(d,delay,{...idle,drift:true})
    d.step({...counter,spray:true})
    assert.equal(d.cutFlash,1)
    assert.ok(d.cutExit)
    run(d,12)
    d.step(shot)
    assert.equal(d.miniCount,2)
    assert.equal(d.burstKind,'double')
  }
})

test('a pending Shift chord expires on release, the cut deadline, a brake or a same-side turn',()=>{
  for(const reject of ['release','expiry','deadline','brake','same']){
    const d=slide(35)
    run(d,reject==='deadline'?21:4)
    d.step({...idle,drift:true})
    if(reject==='release')d.step({...idle,steer:-1})
    else if(reject==='expiry')run(d,6,{...idle,drift:true})
    else if(reject==='same')d.step(right)
    else if(reject==='brake')d.step({...idle,brake:true})
    if(reject!=='release')d.step(counter)
    assert.equal(d.cutFlash,0,reject)
  }
})

test('a correction can resume the same drift up to the point of grip recovery',()=>{
  const d=slide()
  run(d,2,counter)
  assert.ok(d.drift>0 && d.drift<1)
  run(d,12,right)
  assert.equal(d.drift,1)
  run(d,9,counter)
  run(d,12,right)
  assert.equal(d.drift,0)
})

test('one grazing contact keeps a jet, but riding the barrier is still a collision',()=>{
  const track={...straight,halfWidth:10}
  const d=createDrive(track,'sport')
  d.speed=48
  run(d,21,right)
  run(d,9,idle)
  assert.ok(d.shots>0)
  // Set up a shallow approach by steering back across the straight.
  for(let i=0;i<45 && d.travelYaw>.033;i++)d.step({...idle,steer:-1})
  assert.ok(d.travelYaw>0)
  d.offset=8.9
  const speed=d.speed
  d.step(idle)
  assert.equal(d.hit,0)
  assert.ok(d.travelYaw<0 && d.speed>speed*.95 && d.shots>0)
  for(let i=0;i<15 && d.travelYaw<0;i++)d.step({...idle,steer:1})
  assert.ok(d.travelYaw>=0 && d.travelYaw<.02)
  // Force another *shallow* contact before the cooldown expires. Without
  // the offset change the car would not reach the rail until a harder angle.
  d.offset=8.9
  d.step({...idle,steer:1})
  assert.ok(d.hit>0)
  assert.equal(d.shots,0)
})

test('firing a jet above its own limit carries nitro exit speed through the burst',()=>{
  const d=slide()
  d.speed=82
  d.step(shot)
  run(d,8)
  assert.equal(d.speed,82)
  run(d,3)
  assert.ok(d.speed<82)
  const tail=d.speed
  d.step(shot)
  assert.equal(d.speed,tail)
})

test('keyboard lap links eight cuts and doubles and clears the fast bends without contact',()=>{
  const track=createCourse(),d=createDrive(track,'sport'),next=createLapDriver(track)
  let cuts=0,linked=0,doubles=0
  for(let i=0;i<60*60&&d.lap===1;i++){
    const before=d.miniCount
    d.step(next(d))
    if(d.cutFlash===1)cuts++
    if(d.miniCount>before && d.shotIndex===2 && d.cutExit){
      doubles++
      if(d.burstKind==='combo')linked++
    }
    assert.equal(d.hit,0,'wall at '+d.s.toFixed(1)+' m')
    assert.ok(Math.abs(d.offset)<track.halfWidth-1.1)
  }
  assert.equal(d.lap,2)
  assert.deepEqual([cuts,doubles,linked,d.miniCount],[8,8,3,16])
})
