import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,wallLimit,type Track,type DriveInput} from '../src/drive.ts'
import {ChaseMotion,angleGap} from '../src/chase-motion.ts'
import {getCourse} from '../src/track-layout.ts'

const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const right={...gas,steer:1}, pull={...gas,steer:-1}
const lock={...right,drift:true}
const straight:Track={length:2000,halfWidth:200,sample:x=>({x,z:0,tx:1,tz:0})}
const deg=180/Math.PI
const trial=(track=straight)=>createDrive(track,'deep',62,true)
function run(d:ReturnType<typeof trial>,input:DriveInput,ticks:number){
  for(let i=0;i<ticks;i++){
    d.step(input)
    assert.equal(d.hit,0)
    assert.equal(d.brushing,false)
  }
}

// Circular bend between two tangent straights with no guide line or assist.
function bendTrack(side:number,angle:number,radius:number,halfWidth=10){
  const bend=178,radians=angle/deg,exit=bend+radius*radians
  const track:Track={length:1500,halfWidth,sample(s){
    const a=Math.max(0,Math.min(radians,(s-bend)/radius))
    const tx=Math.cos(a),tz=side*Math.sin(a)
    const straight=s<bend?s-bend:Math.max(0,s-exit)
    return {x:18+radius*Math.sin(a)+tx*straight,z:side*radius*(1-tx)+tz*straight,tx,tz}
  }}
  return {track,bend,exit}
}

test('Hold trial turns through a guarded hairpin in both directions with or without nitro',()=>{
  for(const kph of [180,210,240,260])for(const nitro of [false,true])for(const steer of [-1,1]){
    const {track}=bendTrack(steer,180,6,4),d=trial(track)
    d.practiceGrid(160,kph)
    let forward=0,across=0
    for(let i=0;i<165;i++){
      run(d,{...lock,steer,nitro:nitro&&i===0},1)
      assert.ok(wallLimit(track.halfWidth,d.heading)-Math.abs(d.offset)>.4)
      const p=track.sample(d.s)
      const x=p.x-p.tz*d.offset
      forward=Math.max(forward,x)
      if(x<=0){
        across=(p.z+p.tx*d.offset)*steer
        break
      }
    }
    assert.ok(Math.abs(across-12)<.3)
    assert.ok(Math.abs(forward-24)<1)
  }
})

test('A 240 km/h hold carries real speed through the apex and accelerates out',()=>{
  for(const steer of [-1,1])for(const nitro of [false,true]){
    const d=trial()
    d.practiceGrid(160,240)
    let low=240,front=0,apexSpeed=0,previous=240
    for(let tick=1;tick<=90;tick++){
      const s=d.s,x=d.offset
      run(d,{...lock,steer,nitro:nitro&&tick===1},1)
      const speed=d.speed*3.6
      // Verify the distance being covered, including when moving back
      // down the return straight. A higher HUD reading alone cannot pass.
      assert.ok(Math.abs(Math.hypot(d.s-s,d.offset-x)-d.speed/60)<1e-7)
      assert.ok(previous-speed<5)
      if(tick===18)assert.ok(speed>210)
      if(d.s-160>front){front=d.s-160;apexSpeed=speed}
      low=Math.min(low,speed)
      previous=speed
    }
    assert.ok(low>=170 && apexSpeed>185)
    assert.ok(d.speed*3.6>low+18)
    assert.ok(Math.abs(front-24)<.5 && Math.abs(steer*d.offset-12)<.2)
    assert.ok(steer*d.travelYaw*deg>179.5)
  }
})

test('A high-speed pull still interrupts the arc, and brakes can slow below apex speed',()=>{
  const d=trial()
  d.practiceGrid(160,240)
  run(d,lock,30)
  const yaw=d.travelYaw
  run(d,pull,10)
  assert.ok((d.travelYaw-yaw)*deg<16)
  assert.ok(!d.coastingDrift)
  const before=d.speed
  run(d,{...gas,brake:true,throttle:false},36)
  assert.ok((before-d.speed)*3.6>65)
  run(d,{...gas,brake:true,throttle:false},24)
  assert.ok(d.speed*3.6<95)
})

test('Hold trial bends the path continuously, with less lock on slow entries',()=>{
  for(const speed of [60,90,180,240]){
    const d=trial()
    d.practiceGrid(160,speed)
    let last=0,peak=0,falling=false
    for(let i=0;i<120;i++){
      const theta=d.travelYaw
      run(d,lock,1)
      const rate=(d.travelYaw-theta)*deg
      // The faster apex needs more yaw per tick to cover the same
      // radius. Keep the entry gentle, and check for a single peak.
      const limit=i<15 || speed<180 ? .5 : speed===240 ? 1.3 : .8
      assert.ok(rate>=-1e-7 && Math.abs(rate-last)<limit)
      if(rate<last-.05)falling=true
      if(falling)assert.ok(rate<=last+.05)
      assert.ok(Math.abs(d.slipAngle)*deg<60)
      last=rate
      peak=Math.max(peak,d.travelYaw*deg)
    }
    if(speed<100)assert.ok(peak<120)
    else assert.ok(peak>179.5 && peak<=180.001)
  }
})

test('Steering builds from the first metres without a second camera kick at 30 or 60 Hz',()=>{
  for(const steer of [-1,1])for(const ticks of [1,2]){
    const d=trial(),eye=new ChaseMotion()
    d.practiceGrid(160,240)
    const update=()=>eye.update(ticks/60,d,0,d.slipAngle,false,true,true)
    update()
    let previous=0
    for(let frame=ticks;frame<=36;frame+=ticks){
      const path=d.travelYaw,view=eye.yaw
      run(d,{...lock,steer},ticks)
      update()
      const yaw=steer*(d.travelYaw-path)*deg/ticks
      const rate=steer*angleGap(eye.yaw,view)*deg/ticks
      assert.ok(rate>0 && Math.abs(d.slipAngle)*deg<42)
      // Compare rates per physics tick. The old camera caught up in a
      // burst as the body passed 33 degrees of slip during turn-in.
      if(frame>=6)assert.ok(Math.abs(rate-previous)/ticks<(frame<=14 ? .5 : 1.25))
      if(frame===12){
        assert.ok(yaw>.65 && steer*d.travelYaw*deg>3.6)
        assert.ok(steer*angleGap(eye.yaw,0)*deg>13)
      }
      previous=rate
    }
  }
})

test('Lifting Shift holds a wide arc, lifting both coasts and countersteer unwinds it',()=>{
  function after(input:DriveInput){
    const d=trial()
    d.practiceGrid(160,240)
    run(d,lock,18)
    run(d,input,60)
    return d
  }
  const tight=after(lock),wide=after(right),coast=after(gas)
  assert.ok(tight.travelYaw>wide.travelYaw && wide.travelYaw>coast.travelYaw)
  assert.ok(wide.travelYaw*deg>55 && wide.travelYaw*deg<85)
  assert.ok(wide.coastingDrift && wide.slipAngle*deg>18)
  assert.ok(!coast.coastingDrift && coast.travelYaw*deg>10)
  const angle=wide.slipAngle,banks=wide.bankCount
  run(wide,pull,5)
  assert.ok(!wide.coastingDrift && wide.slipAngle>0 && wide.slipAngle<angle)
  run(wide,gas,24)
  assert.ok(Math.abs(wide.slipAngle)<.05)
  assert.equal(wide.bankCount,banks)
  assert.equal(wide.canCut,false)
})

test('A one-tick change in peak release time leaves a controllable exit angle',()=>{
  for(const steer of [-1,1])for(const speed of [180,240])for(const wheel of [0,steer]){
    let previous=0
    for(let ticks=18;ticks<=36;ticks++){
      const d=trial()
      d.practiceGrid(160,speed)
      run(d,{...lock,steer},ticks)
      const before=d.travelYaw*steer*deg
      run(d,{...gas,steer:wheel},20)
      const yaw=d.travelYaw*steer*deg
      if(ticks>18)assert.ok(yaw>=previous-.01 && yaw-previous<(speed===180 ? 11 : 14))
      if(before>40 && before<100)assert.ok(yaw-before>15)
      previous=yaw
    }
  }
})

test('Reapplying Shift in a sustained turn does not flatten the path',()=>{
  for(const gap of [2,15,50]){
    const d=trial()
    d.practiceGrid(160,240)
    run(d,lock,25)
    run(d,right,gap)
    const before=d.travelYaw
    run(d,right,1)
    const current=d.travelYaw-before
    for(let i=0;i<6;i++){
      const yaw=d.travelYaw
      run(d,lock,1)
      assert.ok(d.travelYaw-yaw>current*.8)
    }
  }
})

test('Hold trial clears both mountain opening bends on a short press, coast and pull',()=>{
  for(const [id,start,press,hold,counter,end] of [
    ['frost',297,18,60,1,41],['neon',289,19,59,5,36]
  ] as const){
    const track=getCourse(id),d=trial(track),bend=track.segments.find(seg=>seg.k)!
    run(d,gas,start)
    run(d,lock,press)
    run(d,right,hold)
    assert.ok(d.coastingDrift)
    run(d,pull,counter)
    run(d,gas,end)
    assert.ok(d.s>bend.s+bend.distance+24)
    assert.ok(Math.abs(d.travelYaw)*deg<2 && Math.abs(d.offset)<1)
  }
})

test('Lifting Shift can hold shallow bends, square corners and hairpins in both directions',()=>{
  // Angle, radius in metres, lead in metres, Shift and steering-only ticks.
  // The last case uses a second press partway through the same bend.
  const corners=[
    [30,68,6,14,25], [45,35,10,18,18], [60,14,14,20,10], [90,14,14,21,24],
    [120,68,2,15,150], [135,14,12,24,38], [150,68,6,13,200], [180,35,14,18,53,12,84]
  ]
  for(const side of [-1,1])for(const [angle,radius,lead,press,roll,again=0,carry=0] of corners){
    const {track,bend,exit}=bendTrack(side,angle,radius)
    const d=trial(track)
    d.practiceGrid(bend-lead,240)
    const wheel={...gas,steer:side}
    for(const [down,up] of [[press,roll],[again,carry]]){
      run(d,{...wheel,drift:true},down)
      run(d,wheel,up)
    }
    run(d,{...gas,steer:-side},4)
    for(let i=0;i<100 && d.s<exit+25;i++)run(d,gas,1)
    assert.ok(d.s>=exit+25 && !d.wrongWay,'Expected to clear '+angle+'° turn')
    assert.ok(Math.abs(d.travelYaw)*deg<4 && Math.abs(d.offset)<6)
  }
})

test('Consecutive turns tolerate a small Shift release error with steering time fixed',()=>{
  // Replay from the grid, without resetting speed, heading or drift state.
  for(const id of ['neon','frost'] as const){
    const track=getCourse(id),bends=track.segments.filter(s=>s.k)
    const turns=id==='neon'
      ? [[286,18,84,10],[36,17,176,13],[22,19,178,4],[23,19,165,4]]
      : [[293,16,85,8],[51,15,158,6],[61,16,84,13],[45,14,78,5]]
    // Keep steering duration fixed. On the second run, trim the third
    // bend once with a short re-press (early) or a light counter tap (late).
    for(const delta of [-2,-1,0,1,2])for(const trim of delta?[false,true]:[false]){
      const d=trial(track)
      const count=delta===0 || trim ? 4 : 3
      for(let i=0;i<count;i++){
        const [approach,hold,duration,counter]=turns[i]
        const steer=i%2===0?1:-1
        const press=hold+(i===2?delta:0)
        run(d,gas,approach)
        run(d,{...lock,steer},press)
        const wheel={...gas,steer}
        if(trim && i===2){
          const corrections=id==='neon' ? [[10,4],[13,3],[0,0],[3,1],[1,2]]
            : [[24,5],[29,4],[0,0],[30,1],[9,2]]
          const [delay,tap]=corrections[delta+2]
          run(d,wheel,delay)
          run(d,delta<0?{...lock,steer}:{...gas,steer:-steer},tap)
          run(d,wheel,duration-press-delay-tap)
        }else run(d,wheel,duration-press)
        run(d,{...gas,steer:-steer},counter)
      }
      const end=bends[count-1].s+bends[count-1].distance+18
      for(let i=0;i<60 && d.s<end;i++)run(d,gas,1)
      assert.ok(d.s>=end && Math.abs(d.travelYaw)*deg<6)
      if(count===4)assert.ok(Math.abs(d.offset)<1 && d.speed*3.6>180)
    }
  }
})

test('Countersteer arrests a short flick without snapping the tail straight',()=>{
  for(const speed of [180,240,280])for(const steer of [-1,1]){
    const d=trial()
    d.practiceGrid(160,speed)
    run(d,{...lock,steer},5)
    const initial=d.slipAngle*steer
    let peak=initial
    for(let tick=1;tick<=16;tick++){
      run(d,{...gas,steer:-steer},1)
      if(tick===1)assert.ok(d.slipAngle*steer>0)
      peak=Math.max(peak,d.slipAngle*steer)
    }
    assert.ok((peak-initial)*deg<2.2)
    assert.ok(Math.abs(d.slipAngle)*deg<3)
  }
})

test('A light trim can catch a live coast without creating a new jet or cut',()=>{
  for(const steer of [-1,1])for(const ticks of [1,2])for(const gap of [0,1,2]){
    const d=trial()
    d.practiceGrid(160,240)
    run(d,{...lock,steer},18)
    run(d,{...gas,steer},25)
    const bank=d.bankCount
    run(d,{...gas,steer:-steer},ticks)
    assert.ok(!d.coastingDrift)
    run(d,gas,gap)
    const yaw=d.travelYaw
    run(d,{...gas,steer},14)
    assert.ok(d.coastingDrift && d.slipAngle*steer*deg>17)
    assert.ok((d.travelYaw-yaw)*steer*deg>7)
    assert.equal(d.bankCount,bank)
    assert.equal(d.canCut,false)
    run(d,{...gas,steer:-steer},20)
    run(d,{...gas,steer},8)
    assert.ok(!d.coastingDrift)
  }
})

test('Shift can resume a trimmed arc, while a held reversal transfers once without a rebound',()=>{
  for(const steer of [-1,1]){
    const d=trial()
    d.practiceGrid(160,240)
    run(d,{...lock,steer},18)
    const yaw=d.travelYaw
    run(d,{...gas,steer:-steer},1)
    run(d,{...lock,steer},8)
    assert.ok(d.slipAngle*steer*deg>30 && (d.travelYaw-yaw)*steer*deg>15)
    for(const speed of [180,240,280]){
      const rev=trial()
      rev.practiceGrid(160,speed)
      run(rev,{...lock,steer},39)
      for(let tick=1;tick<=15;tick++){
        const body=rev.heading
        run(rev,{...lock,steer:-steer},1)
        if(tick>=12)assert.ok(angleGap(body,rev.heading)*steer<=0)
      }
      assert.equal(rev.switchCount,1)
    }
  }
})

test('The nose leads the actual path, then grip closes the gap through the apex',()=>{
  for(const steer of [-1,1]){
    const d=trial()
    d.practiceGrid(160,240)
    const hold={...lock,steer}
    run(d,hold,18)
    assert.ok(d.travelYaw*steer*deg>15 && d.heading*steer*deg>50)
    const lead=d.slipAngle*steer
    assert.ok(lead*deg>25 && lead*deg<46)
    run(d,hold,12)
    assert.ok(d.travelYaw*steer*deg>110 && d.slipAngle*steer<lead)
    run(d,hold,15)
    assert.ok(d.travelYaw*steer*deg>179.5 && Math.abs(d.slipAngle)*deg<4)
  }
})

test('A clean hairpin rewards two manual exit jets without spending them automatically',()=>{
  for(const steer of [-1,1]){
    const {track}=bendTrack(steer,180,6,4)
    const speeds=[]
    for(const shots of [0,1,2]){
      const d=trial(track)
      d.practiceGrid(160,240)
      run(d,{...lock,steer},52)
      run(d,{...gas,steer:-steer},5)
      assert.equal(d.miniCount,0)
      assert.ok(Math.abs(d.slipAngle)*deg<4)
      for(let i=0;i<15;i++)run(d,{...gas,sprayTap:(shots>0 && i===0)||(shots===2 && i===7)},1)
      assert.equal(d.miniCount,shots)
      speeds.push(d.speed*3.6)
    }
    assert.ok(speeds[0]<205 && speeds[1]>220 && speeds[2]>240)
    assert.ok(speeds[2]>speeds[1]+10)
  }
})

test('A late lift finishes the hairpin without a second nose swing',()=>{
  for(const steer of [-1,1]){
    const d=trial()
    d.practiceGrid(160,240)
    run(d,{...lock,steer},36)
    let peak=d.heading*steer*deg
    const bank=d.bankCount
    for(let tick=0;tick<14;tick++){
      run(d,{...gas,steer},1)
      peak=Math.max(peak,d.heading*steer*deg)
    }
    assert.ok(peak<185 && d.travelYaw*steer*deg>179.5)
    assert.ok(Math.abs(d.slipAngle*deg)<4)
    assert.equal(d.bankCount,bank+1)
  }
})

test('Returning to a live slide after a trim carries progressively less slip',()=>{
  for(const steer of [-1,1])for(const speed of [180,200,240]){
    let prior=Infinity
    for(const ticks of [2,3,4,5,6]){
      const d=trial()
      const wheel={...gas,steer}
      d.practiceGrid(160,speed)
      run(d,{...wheel,drift:true},18)
      run(d,wheel,40)
      const bank=d.bankCount
      run(d,{...gas,steer:-steer},ticks)
      run(d,wheel,60-ticks)
      const slip=d.slipAngle*steer*deg
      assert.ok(slip<=prior+.01)
      if(ticks===2)assert.ok(slip>17)
      else assert.ok(prior-slip<11)
      if(ticks>=5)assert.ok(slip<3)
      assert.equal(d.bankCount,bank)
      assert.equal(d.miniCount,0)
      prior=slip
    }
  }
})

test('Fresh steering cannot resurrect a cancelled slide across a key gap',()=>{
  for(const steer of [-1,1])for(const ticks of [3,4]){
    const d=trial()
    d.practiceGrid(160,280)
    run(d,{...lock,steer},12)
    run(d,{...gas,steer},2)
    run(d,{...gas,steer:-steer},ticks)
    run(d,gas,2)
    run(d,{...gas,steer},58-ticks)
    assert.ok(!d.coastingDrift && Math.abs(d.slipAngle*deg)<3)
    assert.equal(d.miniCount,0)
  }
})

test('A committed exit eases the last few degrees without rebounding',()=>{
  for(const steer of [-1,1])for(const hold of [55,145]){
    const d=trial()
    d.practiceGrid(160,200)
    run(d,{...lock,steer},17)
    run(d,{...gas,steer},hold)
    run(d,{...gas,steer:-steer},6)
    let previous=d.slipAngle*steer*deg,rate=0
    for(let i=0;i<18;i++){
      run(d,gas,1)
      const slip=d.slipAngle*steer*deg
      assert.ok(slip>=-1e-6 && slip<=previous+1e-6)
      const next=previous-slip
      if(i>0)assert.ok(Math.abs(next-rate)<1.1)
      rate=next
      previous=slip
    }
    assert.ok(previous<.01)
  }
})

test('Gradual lock leaves time to trim ordinary bends before a sustained U-turn',()=>{
  for(const steer of [-1,1])for(const speed of [60,90,180,200,240]){
    const d=createDrive(straight,'deep',62,'gradual')
    d.practiceGrid(160,speed)
    const yaw=[0]
    for(let i=1;i<=120;i++){
      run(d,{...lock,steer},1)
      yaw.push(steer*d.travelYaw*deg)
      const step=yaw[i]-yaw[i-1]
      assert.ok(step>=-1e-6 && step<3.5)
      if(i>1)assert.ok(Math.abs(step-(yaw[i-1]-yaw[i-2]))<.85)
      assert.ok(d.speed*3.6>speed*.78)
    }
    if(speed<100){
      assert.ok(yaw[120]<120)
      continue
    }
    // Check the direction of travel at 0.5 and 0.6 s, before any lift.
    assert.ok(yaw[30]>25 && yaw[30]<50 && yaw[36]<65)
    if(speed===200){
      assert.ok(yaw[18]>6 && yaw[18]<12 && yaw[36]>40 && yaw[36]<52)
      assert.ok(yaw[60]>90 && yaw[60]<110)
    }
    const reached=(angle:number)=>yaw.findIndex(value=>value>=angle)
    assert.ok(reached(90)-reached(45)>=16)
    assert.ok(reached(179.5)>=90 && yaw[120]<=180.001)
  }
})

test('A boosted approach still leaves room to trim before a square corner',()=>{
  for(const steer of [-1,1]){
    const d=createDrive(straight,'deep',62,'gradual')
    d.practiceGrid(160,240)
    run(d,{...lock,steer,nitro:true},1)
    run(d,{...lock,steer},35)
    assert.ok(d.nitro>0 && d.speed*3.6>220)
    const angle=steer*d.travelYaw*deg
    assert.ok(angle>50 && angle<75)
    run(d,{...gas,steer:-steer},8)
    assert.ok(steer*d.travelYaw*deg<angle+8)
  }
})

test('Gradual lock still separates a Shift lift, free coast and a brief pull',()=>{
  for(const steer of [-1,1])for(const speed of [180,200,240]){
    const held={...lock,steer}
    function extra(input:DriveInput,ticks=20){
      const d=createDrive(straight,'deep',62,'gradual')
      d.practiceGrid(160,speed)
      run(d,held,36)
      const before=d.travelYaw
      run(d,input,ticks)
      run(d,gas,20-ticks)
      return steer*(d.travelYaw-before)*deg
    }
    const lift=extra({...gas,steer}),coast=extra(gas),trim=extra({...gas,steer:-steer},8)
    assert.ok(extra(held)>lift+10 && lift>coast+8 && coast>trim+3)
    assert.ok(trim>=0 && trim<6)
  }
})

test('Adaptive lock preserves gradual steering on ordinary bends and against the bend',()=>{
  for(const [angle,radius,steer] of [[54,69,1],[90,6,1],[155,65,1],[180,22,1],[180,6,-1]]){
    // Compare a free approach without rail contact truncating either run.
    const {track}=bendTrack(1,angle,radius,80)
    const base=createDrive(track,'deep',62,'gradual')
    const d=createDrive(track,'deep',62,'adaptive')
    for(const car of [base,d])car.practiceGrid(160,200)
    for(const input of [{...lock,steer},{...gas,steer},{...gas,steer:-steer}]){
      for(let i=0;i<(input.drift?36:6);i++){
        run(base,input,1)
        run(d,input,1)
        assert.equal(d.travelYaw,base.travelYaw)
        assert.equal(d.slipAngle,base.slipAngle)
        assert.equal(d.speed,base.speed)
      }
    }
  }
})

test('Sustained adaptive lock clears the original 12 m U in one smooth sweep',()=>{
  for(const steer of [-1,1])for(const kph of [180,200,240,260])for(const nitro of [false,true]){
    const {track,exit}=bendTrack(steer,180,6,4)
    const d=createDrive(track,'deep',62,'adaptive')
    d.practiceGrid(160,kph)
    let angle=0,rate=0,peak=0,falling=false
    for(let i=0;i<100 && d.s<exit+18;i++){
      run(d,{...lock,steer,nitro:nitro && !i},1)
      assert.ok(wallLimit(track.halfWidth,d.heading)-Math.abs(d.offset)>.45)
      assert.ok(d.speed*3.6>kph*.75 && Math.abs(d.slipAngle)*deg<45)
      // Recover world travel from the moving road frame, independently
      // of chassis slip, steering input and the camera.
      const p=track.sample(d.s)
      const next=steer*(d.travelYaw+Math.atan2(p.tz,p.tx))*deg
      const step=next-angle
      assert.ok(step>=-1e-6 && Math.abs(step-rate)<1.55)
      if(step<rate-.05)falling=true
      if(falling)assert.ok(step<=rate+.05)
      peak=Math.max(peak,step)
      angle=next
      rate=step
    }
    assert.ok(d.s>=exit+18 && angle>179.5 && angle<=180.001 && Math.abs(d.offset)<1.1)
    if(kph===200 && !nitro)assert.ok(peak<9.6)
  }
})

test('Intermediate radii tighten progressively and a lift or pull can interrupt the sweep',()=>{
  let previous=0
  for(const radius of [21,18,15,12,10,8,6]){
    const {track}=bendTrack(1,180,radius,8)
    const d=createDrive(track,'deep',62,'adaptive')
    d.practiceGrid(160,200)
    run(d,lock,32)
    const angle=d.driftTurn*deg
    assert.ok(angle>previous)
    previous=angle
  }
  function extra(input:DriveInput){
    const {track}=bendTrack(1,180,6,8)
    const d=createDrive(track,'deep',62,'adaptive')
    d.practiceGrid(160,200)
    run(d,lock,32)
    const before=d.driftTurn
    run(d,input,8)
    const p=track.sample(d.s)
    return (d.travelYaw+Math.atan2(p.tz,p.tx)-before)*deg
  }
  const lift=extra(right),coast=extra(gas),trim=extra(pull)
  assert.ok(extra(lock)>lift && lift>coast && coast>trim && trim>0 && trim<20)
})

test('All hold profiles clear both mountain laps on manual no-brake inputs',()=>{
  // Ordinary 60 Hz inputs from the test pad. No resets between turns.
  const laps={
    frost: [
      'W293 E16 D69 A8 W51 Q15 A143',
      'D6 W61 E16 D68 A13 W45 Q14 A64 D5 W84 E15 D58 A7 W30 E17 D15 A1 D42 A8',
      'W84 Q15 A57 D6 W9 Q17 A120 D6 W20 W135 Q15',
      'A130 D6 W204 E15 D171 A6',
      'W71 Q16 A166 D7 W78 W53 Q14 A150 D5 W40',
      'E16 D72 A3 D110 A6 W92 E14 D58 A6 W132 Q16',
      'A131 D5 W188 Q14 A63 D7',
      'W208 Q15 A122 D5 W135'
    ],
    neon: [
      'W286 E18 D66 A10 W36 Q17 A159',
      'D13 W22 E19 D159 A4 W23 Q19 A146 D4 W29 E19 D60 A6 W12 D8 E19',
      'D55 A7 W28 W53 Q17 A61 D6 W17 W16 Q18 A60 D8 W53 W25 E17 D59 A6 W6 W5 E20',
      'D107 A5 W45 W160 E17 D145 A7 W58 A9',
      'W68 D9 W11 Q17 A164 A18 D6 W13 E19 D115 A2 D78 D10 A6 W40 Q17',
      'A175 A21 D6 W30 E18 D149 A6 W52 W72 E16',
      'D149 A6 W49 Q16 A190 D6 W60 W7 E18',
      'D154 A6 W5 Q19 A178 D5 W55 W10 E16',
      'D171 A6 W224 E16 D114 A5',
      'W150'
    ]
  }
  const inputs:Record<string,DriveInput>={W:gas,D:right,A:pull,E:lock,Q:{...lock,steer:-1}}
  for(const profile of [true,'gradual','adaptive'] as const)for(const id of ['frost','neon'] as const){
    const d=createDrive(getCourse(id),'deep',62,profile)
    let slowest=Infinity
    for(const segment of laps[id])for(const action of segment.split(' ')){
      const input=inputs[action[0]]
      assert.ok(input && !input.brake)
      for(let i=0;i<Number(action.slice(1)) && d.lap===1;i++){
        run(d,input,1)
        if(d.raceDistance>=140)slowest=Math.min(slowest,d.speed*3.6)
      }
    }
    assert.equal(d.lap,2)
    assert.ok(slowest>170)
  }
})
