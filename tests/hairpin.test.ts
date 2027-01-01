import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,createLegacyDrive,type Track} from '../src/drive.ts'
import {getCourse} from '../src/courses.ts'
import {createLapDriver} from './lapDriver.ts'

const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const line:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
const degrees=(angle:number)=>angle*180/Math.PI

for(const model of ['R4','R5','R6'] as const)test(`${model} deep steering preserves a tap, builds real curvature, coasts and gives priority to the pull`,()=>{
  const legacy=model==='R4'
  for(const side of [-1,1])for(const kph of [120,180,280]){
    const cars=(['deep','sport'] as const).map(profile=>
      createLegacyDrive(line,profile,7,model))
    const [deep,classic]=cars
    for(const d of cars){
      d.speed=kph/3.6
      if(kph===280)d.nitro=2
    }
    const steer={...gas,steer:side,drift:true}
    for(let i=1;i<=60;i++){
      const before=deep.slipAngle
      for(const d of cars)d.step(steer)
      assert.ok(Math.abs(degrees(deep.slipAngle-before))<4)
      if(i<=8){ // the opening flick is preserved, then the paths diverge
        assert.ok(Math.abs(deep.travelYaw-classic.travelYaw)<1e-10)
        assert.ok(Math.abs(deep.slipAngle-classic.slipAngle)<1e-10)
      }
    }
    const peak=degrees(deep.slipAngle)*side
    const difference=peak-degrees(classic.slipAngle)*side
    if(legacy)assert.ok(peak>130 && peak<150 && difference>80)
    else if(model==='R6')assert.ok(peak>59 && peak<80 && difference>12)
    else assert.ok(peak>80 && peak<90 && difference>30)
    const radii=cars.map(d=>{
      const before=d.travelYaw
      d.step(steer)
      return d.speed/60/(side*(d.travelYaw-before))
    })
    assert.ok(radii[0]<radii[1]-2)
    for(let i=0;i<6;i++)deep.step(gas)
    assert.ok(deep.coastingDrift && side*degrees(deep.slipAngle)>peak*.85)
    for(let i=0;i<10;i++)deep.step({...gas,steer:-side})
    const afterPull=degrees(deep.slipAngle)*side
    if(model==='R6')assert.ok(afterPull>peak-38 && afterPull<peak-24)
    else assert.ok(legacy ? afterPull>90 && afterPull<106 : afterPull>35 && afterPull<55)
    for(let i=0;i<12;i++)deep.step({...gas,steer:-side})
    const remaining=degrees(deep.slipAngle)*side
    assert.ok(legacy ? remaining>42 && remaining<56 : Math.abs(remaining)<5)
    for(let i=0;i<17;i++)deep.step({...gas,steer:-side})
    assert.ok(Math.abs(degrees(deep.slipAngle))<4)
    assert.equal(deep.shots,2)
  }
})

for(const model of ['R4','R5','R6'] as const)test(`${model} Snow Owl can trim a deep drift, catch the angle again and carry body inertia through a switch`,()=>{
  const legacy=model==='R4'
  for(const side of [-1,1])for(const kph of [180,280]){
    const d=createLegacyDrive(line,'deep',62,model)
    d.speed=kph/3.6
    if(kph===280)d.nitro=2
    const steer=(turn:number,n:number)=>{
      for(let i=0;i<n;i++)d.step({...gas,steer:turn,drift:true})
      return side*degrees(d.slipAngle)
    }
    // Trim while the chassis is still opening, before the forward arc unwinds it.
    const peak=steer(side,legacy?64:44)
    const trimmed=steer(0,4)
    if(model==='R6')assert.ok(trimmed<peak-3 && trimmed>peak-6)
    else assert.ok(trimmed<peak-5 && trimmed>peak-10)
    assert.ok(steer(side,15)>peak-(model==='R6'?5:3))
    const correction=steer(-side,8)
    assert.ok(correction>(legacy?120:model==='R6'?37:45) && correction<peak-5)
    assert.equal(d.switchCount,0)
    assert.ok(steer(-side,4)>20) // the wheel switches before the chassis
    assert.equal(d.switchCount,1)
    assert.ok(steer(-side,legacy?24:5)>0)
    assert.ok(steer(-side,10)<0)
    assert.equal(d.switchCount,1)
  }
})

test('early recovery after a wall hit requires steering away and cannot farm charge',()=>{
  for(const side of [-1,1])for(const direction of [-1,1]){
    const d=createDrive({...line,halfWidth:10},'deep',62)
    // Begin close enough that even a full-lock turn strikes the wall.
    d.offset=side*5.5
    d.speed=54
    for(let i=0;i<150 && !d.hit;i++)d.step({...gas,steer:side,drift:true})
    assert.ok(d.hit && d.speed<30)
    const tank=d.gas
    for(let i=1;i<=28;i++){
      d.step({...gas,steer:direction,drift:true})
      assert.ok(d.hit>0)
      assert.equal(d.sliding,i>=19 && side!==direction)
      assert.equal(d.gas,tank)
      assert.equal(d.shots,0)
    }
  }
})

// Sweep 0–100 ms of delay. Use a budget across the whole set since a single
// steering tick can change both the racing line and the branch taken.
for(const id of ['frost','neon'] as const){
  test('Snow Owl sustains exit doubles across delayed keyboard laps on '+id,()=>{
    const track=getCourse(id)
    let hits=0,doubles=0
    for(let lag=0;lag<=6;lag++){
      const d=createDrive(track,'deep',62)
      const next=createLapDriver(track)
      const queue:ReturnType<typeof next>[]=Array.from({length:lag},()=>gas)
      for(let i=0;i<9000 && d.lap===1;i++){
        const hit=d.hit,mini=d.miniCount
        queue.push(next(d))
        d.step(queue.shift()!)
        if(d.hit>hit)hits++
        if(d.miniCount>mini && d.doubleActive)doubles++
      }
      assert.equal(d.lap,2)
    }
    assert.ok(hits<=(id==='frost'?39:56),hits+' wall hits in 7 laps')
    assert.ok(doubles>=(id==='frost'?100:112),doubles+' doubles in 7 laps')
  })
}

for(const model of ['R11','R12'] as const)test(model+' harbor turn prompt leaves time to initiate and pull back in deep mode',()=>{
  const t=getCourse('harbor')
  const d=model==='R11'?createLegacyDrive(t,'deep',7,model):createDrive(t,'deep')
  const entry=t.segments.find(seg=>seg.k)!.s+8
  let counter=0,hold=0
  for(let i=0;i<700 && d.s<390;i++){
    if(d.s<entry)d.step(gas)
    else if(d.s<269){
      const drift=model==='R11'?hold%24<15:hold<16
      d.step({...gas,drift,steer:1})
      hold++
    }
    else if(counter++<(model==='R11'?6:7))d.step({...gas,drift:true,steer:-1})
    else d.step(gas)
    assert.equal(d.hit,0)
  }
  assert.ok(d.s>=390)
})

// Analytic U-turn with two straight tangents. No bend information, turn assist
// or target line is available to the car. Measure world heading after the exit.
for(const side of [-1,1])for(const scenario of [
  {model:'R2',kph:0,r:68,lead:8.5,pull:2,trim:0,clearance:3},
  {model:'R2',kph:180,r:61,lead:12,pull:4,trim:0,clearance:3},
  {model:'R2',kph:280,r:61,lead:14,pull:6,trim:0,clearance:5},
  {model:'R4',kph:180,r:68,lead:3,pull:2,trim:8,clearance:3},
  {model:'R4',kph:180,r:61,lead:14,pull:-2,trim:0,clearance:6},
  {model:'R4',kph:280,r:61,lead:10,pull:1,trim:0,clearance:7.5},
  {model:'R5',kph:180,r:68,lead:2,pull:-1,trim:10,clearance:3},
  {model:'R5',kph:180,r:61,lead:11,pull:1,trim:0,clearance:6},
  {model:'R5',kph:280,r:61,lead:12,pull:1,trim:9,clearance:7.5},
  {model:'R6',kph:180,r:68,lead:0,pull:-1,trim:10,clearance:3},
  {model:'R6',kph:180,r:61,lead:9,pull:1,trim:0,clearance:6},
  {model:'R6',kph:280,r:61,lead:12,pull:1,trim:9,clearance:7.5},
  {model:'R7',kph:180,r:68,lead:0,pull:-1,trim:10,clearance:3.1},
  {model:'R7',kph:180,r:61,lead:9,pull:1,trim:0,clearance:6},
  {model:'R7',kph:280,r:61,lead:12,pull:1,trim:9,clearance:7.5},
  // Full lock now takes a much smaller radius. Releasing Shift for a few
  // ticks between presses keeps the car on the wider 180 degree turn.
  {model:'preview',kph:180,r:68,lead:3,pull:-5,trim:0,clearance:3.1,press:15,gap:5},
  {model:'preview',kph:180,r:61,lead:4,pull:-5,trim:0,clearance:6,press:19,gap:5},
  {model:'preview',kph:280,r:61,lead:12,pull:-1,trim:0,clearance:7.5,press:21,gap:6}
] as const){
  const {model,kph,r,lead,pull,trim,clearance}=scenario
  const regrip=model==='R2' && kph!==0
  const technique=model==='R2' ? (kph?'R2 second press at '+kph+' km/h':'R2 one held drift')
    : model+(model==='preview'?' feathered Shift at ':' one held Shift at ')+kph+' km/h on R'+r
  test(technique+' through a 180 degree '+(side===1?'right':'left')+' hairpin, then a cut and two sprays',()=>{
    const entry=55,end=entry+Math.PI*r
    const track:Track={length:1000,halfWidth:10,sample(s){
      const u=s-entry
      if(u<0)return {x:u,z:0,tx:1,tz:0}
      if(s>=end)return {x:end-s,z:2*r*side,tx:-1,tz:0}
      const a=u/r
      return {x:Math.sin(a)*r,z:(1-Math.cos(a))*r*side,tx:Math.cos(a),tz:side*Math.sin(a)}
    }}
    const d=model==='preview'?createDrive(track,'deep',62,model):createLegacyDrive(track,'deep',kph?62:7,model)
    const fast=kph===280
    d.speed=kph?kph/3.6:50
    if(fast)d.nitro=2.25
    let exit=0,peak=0,hold=0
    for(let i=0;i<600 && d.s<end+25;i++){
      if(d.s<entry-lead)d.step(gas)
      else if(d.s<end-pull && !exit){
        const drift=model==='preview' ? hold%(scenario.press+scenario.gap)<scenario.press
          : !regrip || hold<63 || hold>=66
        d.step({...gas,steer:hold>=190 && hold<190+trim ? 0 : side,drift})
        hold++
      }else{
        exit++
        d.step({...gas,steer:exit<=5?-side:0,drift:exit<=5||exit===7,spray:exit===9||exit===22})
      }
      peak=Math.max(peak,side*degrees(d.slipAngle))
      assert.equal(d.hit,0)
      if(model==='preview'){
        assert.ok(!d.brushing)
        assert.ok(d.speed*3.6>(fast?190:160),`speed fell to ${d.speed*3.6} km/h`)
      }
      assert.ok(Math.abs(d.offset)<clearance) // well clear of both walls
    }
    if(model==='R7'||model==='preview')assert.ok(fast ? peak>46 && peak<53 : peak>52 && peak<57)
    else if(model==='R6')assert.ok(fast ? peak>60 && peak<70 : peak>70 && peak<80)
    else if(model==='R5')assert.ok(peak>80 && peak<90)
    else assert.ok(kph ? Math.abs(peak-180)<.001 : peak>78 && peak<86)
    assert.ok(d.s>end+25)
    const p=track.sample(d.s)
    assert.ok(Math.abs(Math.abs(degrees(Math.atan2(p.tz,p.tx)+d.travelYaw))-180)<2)
    const presses=model==='preview' ? Math.ceil(hold/(scenario.press+scenario.gap)) : regrip?2:1
    assert.equal(d.bankCount,presses)
    assert.equal(d.miniCount,2)
    assert.equal(d.switchCount,0)
  })
}

test('R2: only an intentional same-side regrip after 70 degrees opens the second range',()=>{
  for(const side of [-1,1])for(const profile of ['deep','sport'] as const){
    for(const frames of [40,64]){
      const d=createLegacyDrive(line,profile,62,'R2')
      d.speed=50
      const hold={...gas,drift:true,steer:side}
      for(let i=0;i<frames;i++)d.step(hold)
      const first=side*degrees(d.slipAngle)
      const armed=profile==='deep' && frames===64
      assert.equal(first>=70,armed)
      for(let i=0;i<4;i++)d.step({...gas,steer:side})
      const before=d.speed
      let last=side*degrees(d.slipAngle)
      for(let i=1;i<=72;i++){
        d.step(hold)
        const angle=side*degrees(d.slipAngle)
        assert.ok(Math.abs(angle-last)<4 && angle<=180.0001)
        if(armed && i===28)assert.ok(angle>120 && angle<148)
        last=angle
      }
      if(!armed){assert.ok(last<86);continue}
      assert.ok(last>179.99 && d.speed<before-3)
      d.step(gas)
      assert.ok(d.coastingDrift && side*degrees(d.slipAngle)>176)
      for(let i=1;i<=45;i++){
        d.step({...gas,steer:-side})
        const angle=side*degrees(d.slipAngle)
        assert.ok(angle<=last+.01 && last-angle<5.6)
        if(i===6)assert.ok(angle>145 && angle<165)
        if(i===20)assert.ok(angle>63 && angle<96)
        last=angle
      }
      assert.ok(Math.abs(last)<2)
      assert.equal(d.switchCount,0)
      d.respawn()
      assert.equal(d.slipAngle,0)
      d.speed=50
      for(let i=0;i<150;i++)d.step(hold)
      assert.ok(side*degrees(d.slipAngle)<86)
    }
  }
})

for(const model of ['R5','R6'] as const)test(model+' returning to the original direction catches the loaded tail after a correction',()=>{
  for(const side of [-1,1])for(const taps of [3,6,9]){
    const d=createLegacyDrive(line,'deep',62,model)
    d.speed=50
    const turn=(steer:number,ticks:number)=>{
      for(let i=0;i<ticks;i++)d.step({...gas,drift:true,steer})
      return degrees(d.slipAngle)*side
    }
    const start=turn(side,64),trimmed=turn(-side,taps)
    assert.ok(trimmed>(model==='R6'?46:50) && trimmed<start-1)
    let min=trimmed
    for(let i=0;i<48;i++)min=Math.min(min,turn(side,1))
    assert.ok(min>15 && side*degrees(d.slipAngle)>(model==='R6'?60:78))
    assert.deepEqual([d.switchCount,d.bankCount,d.miniCount],[0,0,0])
  }
})

test('R4 feathering countersteer while rear-first can catch the pivot without another drift press',()=>{
  for(const side of [-1,1])for(const taps of [1,4,9]){
    const d=createLegacyDrive(line,'deep',62,'R4')
    d.speed=50
    const run=(n:number,steer:number,drift=true)=>{
      for(let i=0;i<n;i++)d.step({...gas,drift,steer})
      return side*degrees(d.slipAngle)
    }
    assert.ok(run(150,side)>179)
    const after=run(taps,-side)
    assert.ok(after<180 && after>120)
    const min=Math.min(after,...Array.from({length:54},()=>run(1,side)))
    assert.ok(min>90 && min>=after-6)
    assert.ok(side*degrees(d.slipAngle)>179)
    assert.equal(d.bankCount,0)
    assert.equal(d.switchCount,0)
  }
})

test('R4 same-side reapplication catches rear-first inertia independently of the spray and cut clocks',()=>{
  for(const side of [-1,1])for(const autoSpray of [false,true]){
    for(const [frames,steer,held,neutral=0] of [
      [6,0,true],[12,0,true], // feather the direction with Shift down
      [21,0,false],[22,0,false],[29,0,false], // coast across the cut deadline
      [1,-1,false],[6,-1,false],[19,-1,false], // countersteer, then resume
      [7,-1,false],[7,-1,false,1],[7,-1,false,3] // fingers change at different times
    ] as const){
      const d=createLegacyDrive(line,'deep',62,'R4')
      d.speed=50
      const run=(ticks:number,turn:number,drift=true)=>{
        for(let i=0;i<ticks;i++)d.step({...gas,steer:side*turn,drift,autoSpray})
        return side*degrees(d.slipAngle)
      }
      assert.ok(run(150,1)>179)
      run(frames,steer,held)
      const before=run(neutral,0,false)
      assert.ok(before>90 && before<180)
      const bank=d.bankCount
      const first=run(1,1)
      // Angle recovery doesn't renew a chain whose timer expired.
      if(frames>=22)assert.equal(d.driftChain,0)
      const angles=[first,...Array.from({length:64},()=>run(1,1))]
      const low=Math.min(...angles)
      assert.ok((frames===1 ? first>before : low<before) && low>before-6, `${frames} ticks: ${before} → ${low}`)
      if(frames===7)assert.ok(angles[13]>before+2)
      assert.ok(angles.at(-1)!>179)
      assert.equal(d.bankCount,bank)
      assert.equal(d.switchCount,0)
      if(!autoSpray)assert.equal(d.miniCount,0)
    }
  }
})

test('R4 braking or committing a cut cancels a rear-first regrip even with angle left',()=>{
  for(const cut of [false,true])for(const tap of [0,2,15,21]){
    const d=createLegacyDrive(line,'deep',62,'R4')
    const turn={...gas,drift:true,steer:1}
    d.speed=50
    for(let i=0;i<150;i++)d.step(turn)
    assert.ok(degrees(d.slipAngle)>179)
    if(cut){
      d.step({...gas,steer:-1})
      d.step({...turn,steer:-1})
      assert.ok(d.cutFlash)
      d.step(gas)
    }else{
      d.step({...gas,brake:true,throttle:false})
      d.step({...gas,steer:-1}) // a steering tap must not rearm the old drift
    }
    assert.ok(degrees(d.slipAngle)>90)
    for(let i=0;i<30;i++){
      d.step(tap && i===tap ? gas : turn)
      if(i<=tap){
        assert.ok(!d.sliding && !d.coastingDrift)
        assert.ok(!d.driftReady && !d.doubleReady)
      }
    }
    assert.ok(Math.abs(degrees(d.slipAngle))<20)
    for(let i=0;i<50;i++)d.step(turn)
    assert.ok(degrees(d.slipAngle)>113 && degrees(d.slipAngle)<140)
  }
})
