import test from 'node:test'
import assert from 'node:assert/strict'
import { createDrive,createLegacyDrive,type Track } from '../src/drive.ts'
import { createCompactTrack, PLANE_ORIGIN } from '../src/compact-track.ts'
import { compactBends, compactEntry, entries, entryS, redEntries, redRunSummary } from '../src/compact-drill.ts'
import { compactContact } from '../src/compact-road.ts'
import { TrainingReplay } from '../src/training-replay.ts'

const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const left={...gas,steer:-1,drift:true}
const right={...gas,steer:1}
const steerLeft={...gas,steer:-1}
const driftOnly={...gas,drift:true}
const brake={...gas,brake:true,throttle:false}
const deg=180/Math.PI
const plane:Track={length:5000,halfWidth:500,sample:s=>({x:s,z:0,tx:1,tz:0})}

test('red corner start is the default, with both runs through the entry gate available',()=>{
  assert.deepEqual(redEntries.map(e=>[e.speed,e.f]),[[160,1],[150,-30],[180,-30]])
  assert.equal(compactEntry(0,true),redEntries[0])
  for(const entry of redEntries){
    assert.equal(entryS(entry.speed,true),PLANE_ORIGIN+entry.f)
    assert.equal(compactEntry(entry.speed,true),entry)
  }
  assert.equal(compactEntry(180),entries[2])
})

test('red results interpolate travel through the apex, skip spawn input and report any braking',()=>{
  const start={time:0,sliding:false,speed:160/3.6,travelYaw:0,input:{...gas,throttle:false},hit:0}
  const approach={...start,time:1/60,sliding:true,speed:90/3.6,travelYaw:80/deg,input:gas}
  const leaving={...approach,time:2/60,speed:70/3.6,travelYaw:100/deg}
  const pass=[start,approach,leaving]
  assert.deepEqual(redRunSummary(pass),{entry:160,apex:80,pedals:'全油门 · 零刹车'})
  assert.equal(redRunSummary([...pass,{...leaving,input:brake}]).pedals,'有刹车')
  assert.equal(redRunSummary([...pass,{...leaving,input:start.input}]).pedals,'松过油门 · 零刹车')
  assert.equal(redRunSummary([start,approach,{...leaving,hit:1}]).apex,undefined)
  assert.equal(redRunSummary([approach,leaving]).pedals,'记录不全')
})

test('R7 180 km/h transfers the entry to travel sooner with less body lead than R6',()=>{
  for(const steer of [-1,1]){
    const prev=createLegacyDrive(plane,'deep',62,'R6')
    const next=createLegacyDrive(plane,'deep',62,'R7')
    for(const d of [prev,next])d.practiceGrid(2000,180)
    for(let i=1;i<=60;i++){
      prev.step({...left,steer})
      const before=next.travelYaw
      next.step({...left,steer})
      assert.ok(Math.abs(next.travelYaw-before)*deg<1.15)
      if(i===30 || i===60){
        assert.ok(steer*(next.travelYaw-prev.travelYaw)>0)
        assert.ok(steer*(prev.heading-next.heading)*deg>10)
        assert.ok(steer*(next.offset-prev.offset)>0)
      }
    }
    const yaw=next.travelYaw,slip=next.slipAngle
    for(let i=0;i<6;i++)next.step({...gas,steer})
    assert.ok(steer*(next.travelYaw-yaw)>0 && steer*next.slipAngle>steer*slip*.8)
  }
})

function drive(index:number,hold:number,approach:[typeof gas,number][]=[]){
  const e=entries[index]
  const track=createCompactTrack()
  const d=createDrive(track,'deep',62)
  d.practiceGrid(entryS(e.speed),e.speed,e.x)
  const replay=new TrainingReplay(track.length)
  replay.record(d,gas)
  let apex=-Infinity,narrow=0
  function press(key:typeof gas,ticks:number){
    for(let i=0;i<ticks&&!d.compact!.finished;i++){
      d.step(key)
      replay.record(d,key)
      const f=d.s-PLANE_ORIGIN
      apex=Math.max(apex,f)
      assert.equal(compactContact(d.offset,f,d.heading),null)
      if(d.compact!.state==='narrow')narrow++
    }
  }
  for(const [key,ticks] of approach)press(key,ticks)
  press(left,hold)
  press(right,8)
  press(gas,135)
  return {d,run:d.compact!,apex,narrow,replay}
}

test('inner line crosses the full channel with an adjustable steering window',()=>{
  for(let hold=78;hold<=82;hold++){
    const {run,d,narrow,apex}=drive(0,hold)
    assert.equal(run.route,'inner')
    assert.ok(run.finished && run.clean && narrow>=30)
    assert.ok(apex>6 && apex<8)
    assert.ok(Math.abs(apex+compactBends[0].into[5])<.3)
    assert.ok(Math.abs(deg*d.travelYaw+180)<1.5)
    assert.equal(d.lap,1)
    assert.equal(d.wrongWay,false)
  }
  assert.ok(drive(0,65).run.hits>0)
  assert.ok(drive(0,93).run.clean,'holding into the 180° limit must not spin across the exit')
})

test('outer line turns around the island and the recording returns along the other straight',()=>{
  const {run,d,narrow,apex,replay}=drive(1,124)
  assert.equal(run.route,'outer')
  assert.ok(run.clean && run.finished && narrow===0)
  assert.ok(apex>27 && apex<29)
  assert.ok(Math.abs(apex+compactBends[1].into[5])<.3)
  assert.ok(Math.abs(deg*d.travelYaw+180)<1.5)
  assert.ok(replay.frames[0].offset>14 && replay.frames.at(-1)!.offset<-10)
  assert.ok(replay.restart())
  assert.ok(replay.baseline.length>120)
})

test('the rolling grids never reverse the nose before the apex and can exit at the release cue',()=>{
  for(const [index,hold] of [[0,74],[1,117]]){
    const {run,replay}=drive(index,hold)
    assert.ok(run.finished && run.clean)
    const frames=replay.frames
    for(let i=1;i<=hold;i++)assert.ok(frames[i].heading<=frames[i-1].heading+1e-7)
  }
})

test('both rolling grids allow a two-tick lead on the direction key',()=>{
  for(const [index,hold] of [[0,81],[1,124]]){
    for(const lead of [1,2]){
      const {run,d}=drive(index,hold,[[steerLeft,lead]])
      assert.ok(run.finished && run.clean)
      assert.equal(run.route,index===0?'inner':'outer')
      assert.ok(Math.abs(deg*d.travelYaw+180)<1.5)
    }
  }
})

test('free approach can reach either finish at full throttle from the same grid',()=>{
  const inner=drive(2,81,[[steerLeft,11],[gas,34],[right,11],[gas,26]])
  // Loosen the radius across the island by holding drift without steering.
  const outer=drive(2,80,[[right,11],[gas,34],[steerLeft,11],[gas,48],[left,35],[driftOnly,34]])
  for(const {run} of [inner,outer])assert.ok(run.clean&&run.finished)
  assert.equal(inner.run.route,'inner')
  assert.equal(outer.run.route,'outer')
})

test('drifting again inside the channel cannot wedge the body through either wall',()=>{
  const d=createDrive(createCompactTrack(),'deep',62)
  const {speed,x}=entries[0]
  d.practiceGrid(entryS(speed),speed,x)
  for(const [key,n] of [[left,97],[gas,29],[{...right,drift:true},15],[gas,75]] as const){
    for(let i=0;i<n;i++){
      d.step(key)
      assert.equal(compactContact(d.offset,d.s-PLANE_ORIGIN,d.heading),null)
    }
  }
  assert.ok(d.compact!.hits>0)
})
