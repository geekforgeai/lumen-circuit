import test from 'node:test'
import assert from 'node:assert/strict'
import {readKit,loadBuilds,kitId,stock} from '../src/custom.ts'
import {player} from '../src/net-protocol.ts'
import {createNetRace,type NetPlayer} from '../src/net-race.ts'
import {getCourse} from '../src/courses.ts'
import {createDrive} from '../src/drive.ts'
import {createRecorder,sampleGhost,saveGhost} from '../src/ghost.ts'
import {createLapDriver} from './lapDriver.ts'

const kit={rim:2,decal:4,wing:3,flame:1}
test('per-car kits preserve black paint, isolate drafts and reject invalid network choices',()=>{
  const raw={81:{paint:0,kit},35:{paint:1,kit:stock},700:{paint:12,kit},28:{kit:{...kit,flame:6}}}
  const builds=loadBuilds(raw)
  assert.deepEqual(builds,{81:raw[81],35:raw[35]})
  builds[81].kit.wing=4
  assert.equal(kit.wing,3)
  const p={car:81,name:'星鳐',profile:'deep',kit}
  assert.deepEqual(player(p,1)?.kit,kit)
  for(const rim of [-1,3.4,'1',null,5,NaN]){
    const bad={...kit,rim}
    assert.equal(readKit(bad),undefined)
    assert.equal(player({...p,kit:bad},1),undefined)
  }
  const keys=new Set<number>()
  for(let i=0;i<625;i++)keys.add(kitId({decal:i%5,rim:Math.floor(i/5)%5,wing:Math.floor(i/25)%5,flame:Math.floor(i/125)}))
  assert.equal(keys.size,625)
})

const track=getCourse('skyway')
test('a jumping time-trial ghost interpolates the full flight and returns to the road',async()=>{
  const recorder=createRecorder(track,'deep'),d=createDrive(track,'deep',81)
  const control=createLapDriver(track)
  recorder.capture(d)
  let tick=0,peak=0,apex=0
  while(d.lap===1 && tick<18000){
    d.step(control(d))
    tick++
    if(d.airHeight>peak){peak=d.airHeight;apex=tick}
    recorder.capture(d)
  }
  const run=recorder.finish(d.lastLap)
  assert.ok(run && run.air && peak>8)
  assert.equal(sampleGhost(run,0)?.airHeight,0)
  assert.ok(Math.abs(sampleGhost(run,apex/60)!.airHeight!-peak)<1e-5)
  assert.ok(sampleGhost(run,(run.air[0]-.5)/60)!.airHeight!>0)
  assert.equal(sampleGhost(run,run.time)?.airHeight,0)
  for(const air of [[1,3,0,1,4,0],[1,Infinity,0],[-1,0,0],[3,0]]){
    assert.equal(await saveGhost({...run,air}),false)
  }
})

test('reset over the gap records an instantaneous return to the take-off approach',()=>{
  const d=createDrive(track,'deep',81),drive=createLapDriver(track)
  const recorder=createRecorder(track,'deep')
  recorder.capture(d)
  let reset=0,tick=0
  while(d.lap===1 && tick<18000){
    if(!reset && d.s>171){reset=tick;d.respawn()}
    d.step(drive(d))
    tick++
    recorder.capture(d)
  }
  const run=recorder.finish(d.lastLap)
  assert.ok(run && reset>0)
  assert.ok(sampleGhost(run,(reset+.5)/60)!.s>=171)
  assert.ok(Math.abs(sampleGhost(run,(reset+1.01)/60)!.s-137)<.1)
})

test('room snapshots carry jump pitch, height and manual spray through prediction',()=>{
  const lineup:NetPlayer[]=[81,35].map((car,id)=>({id,name:'车手'+id,profile:'deep',car,kit}))
  const [a,b]=lineup.map(p=>{
    const d=createDrive(track,p.profile,p.car)
    return {d,r:createNetRace(track,lineup,p.id,1,d)}
  })
  const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
  let seen=false
  for(let i=3;i<=471;i+=3){
    b.r.tick(i*1000/60,()=>({...gas,sprayTap:b.d.airReady||b.d.landReady}))
    a.r.receive(1,b.r.inputs())
    a.r.tick(i*1000/60,()=>gas)
    const packet=a.r.snapshot()
    if(packet.rows[1].state.airHeight>2){
      seen=true
      const bad=structuredClone(packet)
      bad.rows[1].state.airPitch=Infinity
      assert.ok(!b.r.apply(bad))
    }
    assert.ok(b.r.apply(JSON.parse(JSON.stringify(packet))))
  }
  assert.ok(seen)
  assert.equal(b.d.miniCount,2)
  assert.equal(b.d.airHeight,0)
  assert.deepEqual(b.r.standings().find(x=>!x.id)?.kit,kit)
})
