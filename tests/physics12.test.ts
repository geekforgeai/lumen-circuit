import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,createLegacyDrive,type Track,type DriveInput} from '../src/drive.ts'
import {getCourse} from '../src/courses.ts'
import {vehicles} from '../src/catalog.ts'

const road=getCourse('skyway')
const ramp=road.launch!
const gas={throttle:true,brake:false,nitro:false,spray:false,steer:0,drift:false}
const tap={...gas,sprayTap:true}
type Drive=ReturnType<typeof createDrive>
function run(d:Drive,ticks:number,keys:DriveInput=gas) {
  for(let i=0;i<ticks;i++)d.step(keys)
}
function launch(){
  const d=createDrive(road,'deep',81)
  for(let i=0;i<480 && !d.airborne;i++)d.step(gas)
  assert.ok(d.airReady && d.airborne)
  return d
}
function touchdown(d:Drive,keys:DriveInput=gas){
  for(let i=0;i<100 && d.airborne;i++)d.step(keys)
  assert.ok(!d.airborne && d.s>=ramp.end)
}

test('every car clears the Skyway jump, with speed-dependent height and landing distance',()=>{
  for(const car of vehicles){
    const runs=[false,true].map(nitro=>{
      const d=createDrive(road,'deep',car.id)
      let peak=0,up=0,down=0,ticks=0,pre=0,y=0
      for(let i=0;i<600;i++){
        d.step({...gas,nitro:nitro && d.s>100})
        if(d.s>ramp.start && d.s<ramp.end)assert.ok(d.airborne)
        if(!d.airborne){
          if(ticks)break
          continue
        }
        ticks++
        peak=Math.max(peak,d.airHeight)
        up=Math.max(up,d.airPitch)
        down=Math.min(down,d.airPitch)
        // Vertical acceleration uses fixed time, independent of speed or the deck's slope.
        const height=road.height(d.s)+d.airHeight
        if(ticks>2)assert.ok(Math.abs((height-2*y+pre)*3600+52)<.001)
        pre=y
        y=height
      }
      assert.ok(ticks>62 && ticks<90 && peak>8 && up>.1 && down<-.1)
      assert.ok(d.s>ramp.end+2 && d.s<road.segments[0].distance)
      assert.equal(d.miniCount,0)
      assert.equal(d.landWindow,1)
      return {peak,landing:d.s}
    })
    assert.ok(runs[1].peak>runs[0].peak+.5 && runs[1].landing>runs[0].landing+20)
  }
})

test('manual air and landing sprays are separate presses with no new tire charge',()=>{
  const d=launch(),before=d.gas
  const held={...gas,spray:true}
  d.step(held)
  assert.equal(d.airFlash,1)
  assert.ok(!d.airReady && d.airBoost>0)
  run(d,15,{...held,steer:1,drift:true})
  assert.ok(d.offset>0 && !d.sliding && d.gas===before)
  touchdown(d,held)
  assert.equal(d.miniCount,1)
  run(d,25,held)
  assert.ok(d.landReady && d.landWindow>0 && d.landWindow<.1)
  d.step(gas)
  d.step(tap)
  assert.equal(d.landFlash,1)
  assert.ok(!d.landReady && d.airBoost>0)
  run(d,40,tap)
  assert.equal(d.miniCount,2)
  const missed=launch()
  touchdown(missed)
  run(missed,27)
  assert.equal(missed.landWindow,0)
  missed.step(tap)
  assert.equal(missed.miniCount,0)
})

test('a press just before takeoff or touchdown is consumed once at the surface boundary',()=>{
  const d=createDrive(road,'sport')
  for(let i=0;i<450 && d.s<ramp.start-4;i++)d.step(gas)
  d.step(tap)
  assert.equal(d.miniCount,0)
  run(d,8)
  assert.ok(d.airborne && d.airFlash>0)
  for(let i=0;i<120 && (d.airPitch>=0 || d.airHeight>3);i++)d.step(gas)
  assert.ok(d.airborne)
  d.step(tap)
  touchdown(d)
  assert.equal(d.landFlash,1)
  assert.equal(d.miniCount,2)
})

test('a lateral correction in open air cannot hit an invisible barrier or consume a spray',()=>{
  for(const steer of [-1,1]){
    const d=createDrive(road,'deep',81)
    for(let i=0;i<450 && d.s<198;i++)d.step({...gas,steer:d.s>=135?steer:0})
    assert.ok(d.airborne && d.airReady && Math.abs(d.offset)>8)
    assert.equal(d.hit,0)
    assert.equal(d.miniCount,0)
    d.step(tap)
    assert.equal(d.miniCount,1)
    assert.ok(d.airFlash)
  }
})

test('automatic launch jets work with nitro, and resetting over a gap never skips forward',()=>{
  for(const profile of ['assist','deep','sport'] as const){
    const d=createDrive(road,profile,28)
    for(let i=0;i<500 && !d.landFlash;i++)d.step({...gas,nitro:d.s>100,autoSpray:true})
    assert.ok(d.airBoost>0 && d.speed>90 && d.nitro>0)
    assert.equal(d.miniCount,2)
  }
  const d=launch()
  run(d,12,tap)
  const prior=d.raceDistance
  d.respawn()
  assert.ok(d.s<ramp.start && d.raceDistance<prior)
  assert.ok(!d.airborne && !d.airReady && !d.landReady)
  assert.equal(d.airHeight+d.airPitch+d.airBoost+d.airFlash+d.landFlash,0)
  run(d,110)
  assert.ok(d.airborne)
  touchdown(d)
  assert.ok(d.s>ramp.end && d.landReady)
})

test('a low-speed launch clears the lip even after a contact, and reversing stops at the deck',()=>{
  const d=createDrive(road,'deep')
  d.practiceGrid(ramp.start-.1,15)
  run(d,2)
  assert.ok(d.airborne)
  const brake={...gas,throttle:false,brake:true}
  for(let i=0;i<95 && d.s<ramp.end;i++)d.step(brake)
  assert.ok(d.airborne && d.s>=ramp.end)
  // A pack contact can cancel longitudinal speed before the rear tires clear.
  d.speed=0
  touchdown(d,brake)
  run(d,520,brake)
  assert.equal(d.miniCount,0)
  assert.equal(d.speed,0)
  assert.ok(!d.airborne && d.s>=ramp.end+2.3 && d.s<ramp.end+2.6)
})

for(const model of ['R5','R6','R7'] as const)test(`${model} tightens a loaded drift after a direction lift before the counter and double`,()=>{
  const line:Track={length:5000,halfWidth:500,sample:x=>({x,z:0,tx:1,tz:0})}
  for(const side of [-1,1]){
    const d=model==='R7'?createDrive(line,'deep',62):createLegacyDrive(line,'deep',62,model)
    d.speed=83
    d.nitro=3
    const turn={...gas,drift:true,steer:side}
    // Start close to the loaded angle at nearly 300 km/h for each model.
    const target={R5:78,R6:62,R7:46}[model]
    for(let i=0;i<40 && side*d.slipAngle<target*Math.PI/180;i++)d.step(turn)
    const peak=side*d.slipAngle
    assert.ok(peak>=target*Math.PI/180 && peak<(target+4)*Math.PI/180)
    run(d,8,{...turn,steer:0})
    const trimmed=side*d.slipAngle/peak
    assert.ok(model==='R5'?trimmed>.68 && trimmed<.8:trimmed>.8 && trimmed<.92)
    // Near the forward limit the rear reloads progressively.
    run(d,11,turn)
    const recovered=side*d.slipAngle/peak
    assert.ok(recovered>.91 && recovered<1 && recovered>trimmed)
    run(d,8,{...turn,steer:-side})
    const remaining=side*d.slipAngle/peak
    assert.ok(model==='R7'?remaining>.55 && remaining<.67:remaining>.68 && remaining<.8)
    d.step(gas)
    d.step(tap)
    run(d,10)
    d.step(tap)
    assert.ok(d.doubleActive && d.miniCount===2)
  }
})
