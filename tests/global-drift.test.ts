import test from 'node:test'
import assert from 'node:assert/strict'
import {tracks} from '../src/catalog.ts'
import {createDrive,createLegacyDrive,type DriveInput} from '../src/drive.ts'
import {getCourse} from '../src/track-layout.ts'
import {angleGap,ChaseMotion} from '../src/chase-motion.ts'
import {createCompactTrack,PLANE_ORIGIN} from '../src/compact-track.ts'
import {redEntries} from '../src/compact-drill.ts'

const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const shift={...gas,drift:true}
const right={...shift,steer:1}
const deg=180/Math.PI

// Use real course geometry on the common start straights. A legal U-turn
// goes back down the track, but the car must always be moving nose first.
for(const {id} of tracks)test(`R10 ${id} accepts a full-throttle preloaded U-turn in either direction`,()=>{
  const track=getCourse(id)
  for(const side of [-1,1]){
    const d=createLegacyDrive(track,'deep',62,'R10')
    const eye=new ChaseMotion()
    d.practiceGrid(20,180,-2.1*side)
    function run(input:DriveInput,n:number){
      for(let i=0;i<n;i++){
        const s=d.s,x=d.offset,yaw=eye.yaw
        d.step(input)
        const p=track.sample(d.s,d.offset)
        const tangent=Math.atan2(-p.tx,-p.tz)
        eye.update(1/60,d,tangent,d.slipAngle,false)
        assert.equal(d.hit,0)
        assert.equal(d.brushing,false)
        assert.ok(d.s<track.segments[0].distance)
        assert.ok((d.s-s)*Math.cos(d.heading)+(d.offset-x)*Math.sin(d.heading)>.1)
        assert.ok(Math.abs(angleGap(tangent-d.heading,eye.yaw))*deg<36)
        assert.ok(Math.abs(angleGap(yaw,eye.yaw))*deg<18)
      }
    }
    run(shift,30)
    assert.equal(d.preload,1)
    assert.ok(d.speed*3.6>=180)
    assert.equal(d.travelYaw,0)
    const start=d.s
    run({...shift,steer:side},37)
    assert.ok(Math.abs(side*d.travelYaw*deg-180)<3)
    run({...gas,steer:-side},8)
    run(gas,40)
    assert.ok(start-d.s>10)
    assert.ok(side*d.offset>1.5 && side*d.offset<3.5)
    assert.ok(Math.abs(side*d.travelYaw*deg-180)<1)
  }
})

test('R10 builds lock gradually while driving straight and releases it on a Shift lift',()=>{
  const track=getCourse('frost')
  function entry(held:number,lift=false){
    const d=createLegacyDrive(track,'deep',62,'R10')
    d.practiceGrid(20,180,-2.1)
    // Same entry speed and position for every trial, including the control.
    for(let i=0;i<(lift?30:31)-held;i++)d.step(gas)
    for(let i=0;i<held;i++)d.step(shift)
    if(lift)d.step(gas)
    const load=d.preload
    for(let i=0;i<15;i++)d.step(right)
    assert.equal(d.pivotLoad,load)
    return {load,turn:d.travelYaw*deg,speed:d.speed}
  }
  const normal=entry(0)
  assert.ok(normal.turn<15)
  assert.deepEqual(entry(9),normal)
  assert.deepEqual(entry(30,true),normal)
  let prev=normal
  for(let held=10;held<=30;held++){
    const next=entry(held)
    assert.ok(next.load>prev.load && next.load-prev.load<.17)
    assert.ok(next.turn>=prev.turn && next.turn-prev.turn<25)
    assert.ok(next.speed<=prev.speed)
    prev=next
  }
  assert.equal(prev.load,1)
  assert.ok(prev.turn>85)
})

test('R10 all three preloaded red-line starts tolerate steering up to two ticks before Shift',()=>{
  for(const [index,entry] of redEntries.entries())for(const lead of [0,1,2]){
    const d=createLegacyDrive(createCompactTrack(true),'deep',62,'R10')
    d.practiceGrid(PLANE_ORIGIN+entry.f,entry.speed,entry.x,true)
    const run=(input:DriveInput,n:number)=>{
      for(let i=0;i<n&&!d.compact!.finished;i++)d.step(input)
    }
    run(gas,[0,41,34][index])
    run({...gas,steer:1},lead)
    assert.equal(d.preload,1)
    run(right,37)
    run({...gas,steer:-1},8)
    run(gas,200)
    assert.ok(d.compact!.finished && d.compact!.clean,`${entry.speed} km/h, ${lead} ticks early`)
    assert.equal(d.compact!.hits,0)
    assert.ok(Math.abs(d.travelYaw*deg-180)<1)
  }
})

const plane={length:5000,halfWidth:500,sample:(x:number)=>({x,z:0,tx:1,tz:0})}

for(const {id} of tracks)test(`preview ${id}: a single chord enters progressively on the grid straight`,()=>{
  const track=getCourse(id)
  for(const side of [-1,1]){
    const d=createDrive(track,'deep',62,'preview')
    const eye=new ChaseMotion()
    // A full three-second sweep takes ~45 m across. Check the first
    // 0.8 s on every real straight, and the whole arc on the open pad.
    d.practiceGrid(36,180,-6*side)
    let prev=0,rate=0
    for(let i=1;i<=48;i++){
      const x=d.offset,s=d.s,body=d.heading,yaw=eye.yaw
      d.step({...right,steer:side})
      const p=track.sample(d.s,d.offset)
      const tangent=Math.atan2(-p.tx,-p.tz)
      eye.update(1/60,d,tangent,d.slipAngle,false)
      assert.ok(!d.hit && !d.brushing && d.s<track.segments[0].distance)
      assert.ok((d.s-s)*Math.cos(d.heading)+(d.offset-x)*Math.sin(d.heading)>.1)
      assert.ok(Math.abs(angleGap(tangent-d.heading,eye.yaw))*deg<36)
      assert.ok(Math.abs(angleGap(yaw,eye.yaw))*deg<14)
      assert.ok(Math.abs(d.heading-body)*deg<9 && Math.abs(d.slipAngle)*deg<55)
      const arc=side*d.travelYaw*deg
      const step=arc-prev
      assert.ok(step>=-1e-6 && step<1.13 && Math.abs(step-rate)<.2)
      assert.ok(Math.abs(arc-d.driftTurn*deg)<.01 && arc<=180.0001)
      if(i===15)assert.ok(arc>4 && arc<14)
      if(i===30)assert.ok(arc>22 && arc<26 && d.speed*3.6>150)
      if(i===36)assert.ok(arc>29 && arc<32 && d.speed*3.6>140)
      if(i===48)assert.ok(arc>42 && arc<45 && d.speed*3.6>110)
      rate=step;prev=arc
    }
    assert.ok(d.s>63)
  }
})

// Reproduce a real approach. The steering input starts only after the
// car has reached the curve. Measure the moving car, independently of
// both the road-relative heading and the HUD's accumulated sweep.
for(const id of ['frost','neon'] as const)test('preview '+id+' builds steering progressively on a full-throttle approach',()=>{
  const track=getCourse(id)
  const bend=track.segments.find(segment=>segment.k)!
  const d=createDrive(track,'deep',62,'preview')
  for(let i=0;i<360 && d.s<bend.s;i++)d.step(gas)
  assert.ok(d.s>=bend.s && d.s<bend.s+1 && d.speed*3.6>185)
  const position=()=>{
    const p=track.sample(d.s,d.offset)
    return {x:p.x-p.tz*d.offset,z:p.z+p.tx*d.offset}
  }
  const axis=track.sample(bend.s)
  let prev=position(),angle=0
  for(let i=1;i<=42;i++){
    d.step(right)
    assert.ok(!d.hit && !d.brushing)
    const p=position(),dx=p.x-prev.x,dz=p.z-prev.z
    const swept=Math.atan2(axis.tx*dz-axis.tz*dx,axis.tx*dx+axis.tz*dz)*deg
    assert.ok(swept>=angle && swept-angle<1.3)
    assert.ok(Math.abs(swept-d.driftTurn*deg)<3.3)
    if(i===24)assert.ok(swept>15 && swept<21 && d.speed*3.6>165)
    prev=p
    angle=swept
  }
  assert.ok(angle>35 && angle<39 && d.speed*3.6>125)
  for(let i=0;i<108;i++){
    d.step(gas)
    assert.ok(!d.hit && !d.brushing && !d.wrongWay)
  }
  assert.ok(d.s>bend.s+bend.distance+12 && d.speed*3.6>180)
})

for(const id of ['frost','neon'] as const){
  test('preview '+id+' preserves the boost through a controlled first bend',()=>{
    const track=getCourse(id)
    const bend=track.segments.find(segment=>segment.k)!
    // Identical presses must work with normal throttle, firing on entry,
    // or carrying a running jet from the last 50 metres of the straight.
    for(const boost of ['none','entry','early'])for(const frames of [41,42,43]){
      const d=createDrive(track,'deep',62,'preview')
      const nitroAt=boost==='early'?bend.s-50:Infinity
      for(let i=0;i<360 && d.s<bend.s;i++)d.step({...gas,nitro:d.s>=nitroAt})
      assert.ok(d.s>=bend.s && d.s<bend.s+1.5)
      if(boost==='early')assert.ok(d.speed*3.6>260 && d.nitro>0)
      let worstLoss=0
      for(let i=0;i<frames;i++){
        const initial=d.speed
        d.step({...right,nitro:boost==='entry' && i===0})
        assert.ok(!d.hit && !d.brushing && !d.wrongWay)
        worstLoss=Math.max(worstLoss,(initial-d.speed)*3.6)
      }
      assert.ok(worstLoss<(boost==='none'?4:7))
      assert.ok(d.speed*3.6>(boost==='early'?215:boost==='entry'?175:125))
      assert.ok(d.driftTurn*deg>33 && d.driftTurn*deg<50)
      const reserve=d.nitro
      assert.equal(reserve>0,boost!=='none')
      const exit=bend.s+bend.distance+44
      for(let i=0;i<180 && d.s<exit;i++){
        d.step(gas)
        assert.ok(!d.hit && !d.brushing && !d.wrongWay)
      }
      assert.ok(d.s>=exit && Math.abs(d.travelYaw)*deg<14)
      assert.ok(Math.round(d.speed*3.6)>=(boost==='none'?180:290))
      if(boost!=='none')assert.ok(d.nitro<reserve)
    }
  })
}

test('preview Snow Owl at 180 km/h sweeps 180 degrees in three seconds with an even middle',()=>{
  for(const side of [-1,1]){
    const d=createDrive(plane,'deep',62,'preview')
    const eye=new ChaseMotion()
    d.practiceGrid(2000,180)
    for(let i=1;i<=215;i++){
      const before=d.travelYaw,body=d.heading,yaw=eye.yaw
      d.step({...right,steer:side})
      eye.update(1/60,d,0,d.slipAngle,false)
      const angle=side*d.travelYaw*deg,step=side*(d.travelYaw-before)*deg
      assert.ok(step>=-1e-8 && step<1.21)
      if(i>=36 && i<=150)assert.ok(step>1.07 && step<1.21)
      assert.ok(Math.abs(angleGap(-d.heading,eye.yaw))*deg<36)
      assert.ok(Math.abs(angleGap(yaw,eye.yaw))*deg<14)
      assert.ok(Math.abs(d.heading-body)*deg<9 && Math.abs(d.slipAngle)*deg<55)
      assert.ok(Math.abs(angle-d.driftTurn*deg)<.001 && angle<=180.0001)
      if(i===60)assert.ok(angle>55 && angle<59)
      if(i===90)assert.ok(angle>91 && angle<95)
      if(i===120)assert.ok(angle>126 && angle<130)
      if(i===150)assert.ok(angle>160 && angle<164)
      if(i===165)assert.ok(angle>175 && angle<178)
      if(i>=180)assert.ok(angle>179.9)
    }
  }
})

// Approach the smaller radius from the outside. The wider bend has room
// for a later apex. Both lines must also hold under a fresh nitro boost.
for(const [r,lead,offset] of [[18,25,-3],[20,22,0],[24,16,5]]){
  test('preview a sustained drift follows a 20 m wide R'+r+' hairpin through the return straight',()=>{
    const entry=155,end=entry+Math.PI*r
    for(const side of [1,-1])for(const boost of [false,true]){
      const track={length:1000,halfWidth:10,sample(s:number){
        const u=s-entry
        if(u<0)return {x:u,z:0,tx:1,tz:0}
        if(s>=end)return {x:end-s,z:2*r*side,tx:-1,tz:0}
        const a=u/r
        return {x:Math.sin(a)*r,z:(1-Math.cos(a))*r*side,tx:Math.cos(a),tz:side*Math.sin(a)}
      }}
      const d=createDrive(track,'deep',62,'preview')
      d.practiceGrid(entry-lead,180,offset*side)
      for(let tick=0;tick<300;tick++){
        const prev=d.driftTurn
        d.step({...right,steer:side,nitro:boost && tick===0})
        assert.ok(!d.hit && !d.brushing && d.speed*3.6>60,`turn ${side}, boost ${boost} contact at ${tick}`)
        assert.ok(d.driftTurn>=prev && Math.abs(d.slipAngle)*deg<55)
        if(tick===179)assert.ok(d.driftTurn*deg>179.9)
      }
      assert.ok(d.s>end+20 && Math.abs(d.travelYaw)*deg<1)
    }
  })
}

test('preview high speed entries retain short-drift speed and tighten the full arc under boost',()=>{
  for(const side of [-1,1])for(const nitro of [false,true]){
    const d=createDrive(plane,'deep',62,'preview')
    d.practiceGrid(2000,240)
    const start=d.raceDistance
    let width=0,depth=0
    for(let tick=1;tick<=180;tick++){
      d.step({...right,steer:side,nitro:nitro && tick===1})
      width=Math.max(width,side*d.offset)
      depth=Math.max(depth,d.raceDistance-start)
      if(tick===36){
        assert.ok(d.speed*3.6>(nitro?230:170))
        assert.ok(d.driftTurn*deg>32 && d.driftTurn*deg<40)
      }
      assert.ok(d.speed*3.6>60)
    }
    assert.ok(d.driftTurn*deg>179.9)
    assert.ok(width>(nitro?44:37) && width<(nitro?46:39))
    assert.ok(depth>(nitro?52:44) && depth<(nitro?54:46))
  }
})

test('preview identical input and entry speed give the same sweep before and within either bend',()=>{
  for(const id of ['frost','neon'] as const){
    const track=getCourse(id)
    for(const bend of track.segments.filter(segment=>segment.k).slice(0,2)){
      const input={...right,steer:Math.sign(bend.k)}
      const control=createDrive(plane,'deep',62,'preview')
      control.practiceGrid(2000,180)
      const cars=[15,13,12,11,10,0,-5].map(lead=>{
        const d=createDrive(track,'deep',62,'preview')
        d.practiceGrid(bend.s-lead,180,-6.5*input.steer)
        return d
      })
      for(let i=0;i<48;i++){
        control.step(input)
        for(const car of cars){
          car.step(input)
          assert.ok(!car.hit && !car.brushing)
          assert.ok(Math.abs(car.driftTurn-control.driftTurn)<1e-6)
          assert.ok(Math.abs(car.speed-control.speed)<1e-6)
        }
      }
    }
  }
})

test('preview holding Shift on its own never banks tighter steering or changes the next arc',()=>{
  for(const side of [-1,1])for(const kph of [95,160,180,240]){
    const a=createDrive(plane,'deep',62,'preview'),b=createDrive(plane,'deep',62,'preview')
    for(const d of [a,b])d.practiceGrid(2000,kph)
    for(let i=0;i<45;i++){a.step(gas);b.step(shift)}
    assert.equal(b.preload,0)
    assert.equal(b.pivotLoad,0)
    for(let i=0;i<95;i++){
      for(const d of [a,b])d.step({...right,steer:side})
      assert.deepEqual([a.travelYaw,a.slipAngle,a.speed,a.offset],[b.travelYaw,b.slipAngle,b.speed,b.offset])
    }
  }
})

test('preview turn duration controls the actual path, with distinct lift and countersteering lines',()=>{
  for(const side of [-1,1])for(const speed of [120,160,180,210,250]){
    let previous=0
    for(const frames of [12,18,23,27,31,35,40,47,61,90]){
      const [coast,pull]=[0,-side].map(steer=>{
        const d=createDrive(plane,'deep',62,'preview')
        d.practiceGrid(2000,speed)
        for(let i=0;i<frames;i++)d.step({...right,steer:side})
        const initial=side*d.travelYaw*deg, slip=side*d.slipAngle
        for(let i=0;i<8;i++){
          d.step({...gas,steer})
          if(i===0 && frames<36)assert.ok(side*d.slipAngle>slip*.75)
        }
        return {initial,turn:side*d.travelYaw*deg,slip:side*d.slipAngle}
      })
      assert.ok(coast.initial>previous && coast.initial<=180.001,`${speed} km/h, ${frames} frames`)
      if(frames>=18 && frames<=35){
        assert.ok(coast.turn>coast.initial+3 && coast.turn>pull.turn+2)
        assert.ok(coast.slip>pull.slip)
      }
      previous=coast.initial
    }
  }
})

test('preview two consecutive U-turns work equally in either direction after the first reversal',()=>{
  for(const first of [-1,1])for(const second of [-1,1]){
    const d=createDrive(plane,'deep',62,'preview')
    d.practiceGrid(2000,180)
    for(let i=0;i<210;i++)d.step({...right,steer:first})
    for(let i=0;i<220;i++)d.step(gas)
    const start=d.travelYaw
    for(let i=0;i<210;i++)d.step({...right,steer:second})
    assert.ok(Math.abs((d.travelYaw-start)*deg*second-180)<.1)
  }
})

test('preview the red line starts with no stored grip, even when a direction arrives two ticks early',()=>{
  for(const [index,entry] of redEntries.entries())for(const lead of [0,1,2]){
    const d=createDrive(createCompactTrack(true),'deep',62,'preview')
    d.practiceGrid(PLANE_ORIGIN+entry.f,entry.speed,entry.x)
    for(let i=0;i<[0,41,34][index];i++)d.step(gas)
    for(let i=0;i<lead;i++)d.step({...gas,steer:1})
    assert.equal(d.pivotLoad,0)
    for(let i=0;i<37;i++)d.step(right)
    for(let i=0;i<8;i++)d.step({...gas,steer:-1})
    for(let i=0;i<200&&!d.compact!.finished;i++)d.step(gas)
    assert.ok(d.compact!.finished && d.compact!.clean,`${entry.speed} km/h lead ${lead}`)
    assert.ok(Math.abs(d.travelYaw*deg-180)<1)
  }
})

test('preview feathering across 90 degrees does not reverse the steering reference',()=>{
  for(const side of [-1,1]){
    const offsets=[90,91].map(frames=>{
      const d=createDrive(plane,'deep',62,'preview')
      d.practiceGrid(2000,180)
      for(let i=0;i<frames;i++)d.step({...right,steer:side})
      for(let i=0;i<10;i++)d.step(shift)
      for(let i=0;i<210;i++)d.step({...right,steer:side})
      assert.ok(Math.abs(d.travelYaw*side*deg-180)<.1)
      return d.offset
    })
    assert.ok(Math.abs(offsets[0]-offsets[1])<1.5)
  }
})

test('preview every entry speed has a continuous steering response and no backward nose kick',()=>{
  // Actual travel on an open straight, independent of the camera and HUD.
  // Adjacent speeds must not switch between two different turn shapes.
  let previous:number[]|undefined
  for(let kph=53;kph<=280;kph++){
    const d=createDrive(plane,'deep',62,'preview')
    d.practiceGrid(2000,kph)
    const arc:number[]=[]
    let heading=0,angle=0,rate=0
    for(let frame=0;frame<220;frame++){
      d.step(right)
      const next=d.travelYaw*deg,step=next-angle
      assert.ok(step>=-1e-8 && step<1.4)
      assert.ok(Math.abs(step-rate)<.42,'abrupt change in turn rate at '+kph+' km/h')
      assert.ok(d.heading>=heading-1e-8,'nose reversed at '+kph+' km/h')
      if(previous)assert.ok(Math.abs(next-previous[frame])<2.8)
      rate=step
      heading=d.heading
      angle=next
      arc.push(angle)
    }
    if(previous)for(const frame of [29,59,179])assert.ok(arc[frame]+1e-7>=previous[frame])
    if(kph===60)assert.ok(angle>35 && angle<45)
    if(kph===90)assert.ok(angle>90 && angle<105)
    if(kph===120)assert.ok(angle>160 && angle<170)
    if(kph>=135)assert.ok(angle>179.9 && angle<=180.0001)
    previous=arc
  }
})

test('preview a held input builds and eases continuously through boost, lift and regrip',()=>{
  // Compare changes in actual degrees per physics tick, including both
  // edges of a six-tick steering correction at and around peak yaw.
  for(const speed of [90,135,180,240,300])for(const boost of [-1,0,20,35]){
    for(const side of [-1,1]){
      const inward={...right,steer:side}
      const pull={...gas,steer:-side}
      for(const key of [inward,gas,shift,{...gas,steer:side},pull]){
        for(const gap of key===inward?[220]:[30,40,48,55,64,90,120,150,170]){
          const d=createDrive(plane,'deep',62,'preview')
          d.practiceGrid(2000,speed)
          let rate=0,accel=0
          for(let tick=0;tick<205;tick++){
            const before=d.travelYaw
            const input=tick>=gap && tick<gap+6?key:inward
            d.step({...input,nitro:tick===boost})
            const next=side*angleGap(d.travelYaw,before)*deg
            const change=next-rate
            if(tick<gap){
              assert.ok(Math.abs(change)<.42)
              if(tick>5)assert.ok(Math.abs(change-accel)<.09)
            }else{
              assert.ok(Math.abs(change)<(key===pull?.89:.64))
            }
            rate=next
            accel=change
          }
        }
      }
    }
  }
})

test('preview speed limits apply to the path on both sides, even if the driver keeps the throttle down',()=>{
  for(const speed of [60,90,120,180,240]){
    const end=[1,-1].map(steer=>{
      const d=createDrive(plane,'deep',62,'preview')
      d.practiceGrid(2000,speed)
      for(let i=0;i<215;i++)d.step({...right,steer})
      const x=d.raceDistance,z=d.offset
      for(let i=0;i<60;i++)d.step({...right,steer})
      // atan2 may return either sign of π at a clean half-turn.
      const angle=Math.atan2(steer*(d.offset-z),d.raceDistance-x)
      assert.ok(Math.abs(angleGap(angle,d.driftTurn))*deg<.1)
      return Math.abs(angle)*deg
    })
    assert.ok(Math.abs(end[0]-end[1])<.001)
  }
})
