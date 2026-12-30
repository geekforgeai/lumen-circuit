import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive,wallLimit,type DriveInput} from '../src/drive.ts'
import {createNetRace,type NetPlayer,type NetStanding} from '../src/net-race.ts'
import {getCourse} from '../src/courses.ts'

const players:NetPlayer[]=[{id:0,car:7,profile:'deep',name:'海风'},{id:1,car:23,profile:'deep',name:'雪原'}]
const idle=():DriveInput=>({throttle:false,steer:0,drift:false,brake:false,nitro:false})

// Keep a real guest checkpoint. Only vary the remote pose and its delivery
// time so packet spacing and visual frame rate can be tested independently.
function link(track=getCourse('harbor')){
  const host=createNetRace(track,players,0,1,createDrive(track,'deep',7))
  const mine=createDrive(track,'deep',23)
  const guest=createNetRace(track,players,1,1,mine)
  const remote=()=>guest.standings().find(row=>row.id===0)!
  function packet(frame:number,distance:number,pose:Partial<NetStanding['state']>={}){
    const data=structuredClone(host.snapshot(1))
    data.frame=frame
    const row=data.rows[0]
    row.frame=frame
    row.distance=distance
    Object.assign(row.state,{s:distance%track.length,offset:0,speed:60},pose)
    return data
  }
  const send=(...args:Parameters<typeof packet>)=>assert.ok(guest.apply(packet(...args)))
  const tick=(frame:number)=>guest.tick(frame*1000/60,idle)
  return {guest,remote,mine,tick,send,packet,track}
}

test('10 Hz turning updates continue between packets without adding a buffer or moving the local car',()=>{
  const {remote,mine,tick,send}=link()
  for(let now=1;now<=51;now++){
    const frame=now-3
    if(frame>0&&frame%6===0)send(frame,frame,{offset:frame*.08,heading:frame*.014})
    tick(now)
    if(now<30)continue
    const {state,distance}=remote()
    const target=now-2.5
    assert.ok(Math.abs(state.s-target)<1e-6)
    assert.ok(Math.abs(state.offset-target*.08)<.04)
    assert.ok(Math.abs(state.heading-target*.014)<.01)
    assert.equal(distance,Math.floor(frame/6)*6)
    assert.equal(mine.s,0)
  }
})

test('an isolated lost update recovers without a one-frame hop or a rewind from reordered packets',()=>{
  const {guest,remote,tick,send,packet}=link()
  send(6,6)
  send(12,12)
  const dropped=packet(18,18)
  tick(26)
  const before=remote().state.s
  send(24,24)
  tick(27)
  const resumed=remote()
  assert.equal(resumed.distance,24)
  assert.ok(resumed.state.s>before && resumed.state.s-before<=3)
  assert.equal(guest.apply(dropped),false)
  assert.deepEqual(remote(),resumed)
  tick(33)
  assert.equal(remote().state.s,30)
  tick(120)
  assert.equal(remote().state.s,30)
  send(120,120)
  assert.equal(remote().state.s,120,'rejoining after a long gap must cut to the new position')
})

test('a lost 10 Hz packet spreads visible catch-up across the next interval',()=>{
  const {tick,remote,send,mine}=link()
  send(6,6)
  send(12,12)
  tick(26)
  let prev=remote().state.s
  send(24,24)
  for(let i=27;i<=32;i++){
    tick(i)
    const shown=remote().state.s
    assert.ok(shown>=prev&&shown-prev<=2,'bounded catch-up per frame: '+(shown-prev))
    assert.equal(remote().distance,24,'authoritative distance is never smoothed')
    assert.equal(mine.s,0)
    prev=shown
  }
  assert.equal(prev,29.5)
})

test('a confirmed remote finish or withdrawal keeps its final pose on repeated snapshots',()=>{
  for(const dnf of [false,true]){
    const {guest,remote,tick,send,packet,track}=link()
    send(2994,track.length-5.6)
    tick(3006)
    const data=packet(3000,track.length+.4)
    if(dnf)data.rows[0].dnf=true
    else data.rows[0].times=[49.99]
    assert.ok(guest.apply(data))
    const final=remote()
    assert.deepEqual(final.state,data.rows[0].state)
    assert.equal(final.finish,dnf?0:49.99)
    assert.equal(final.dnf,dnf)
    data.serial++
    assert.ok(guest.apply(data))
    tick(3150)
    assert.deepEqual(remote(),final)
  }
})

test('a reset over a jump or near a divider cuts to the confirmed side',()=>{
  const jump=link(getCourse('skyway'))
  const ramp=jump.track.launch!
  jump.send(90,ramp.start+8,{airHeight:1.5})
  jump.tick(96)
  jump.send(96,ramp.start-18,{speed:0})
  assert.equal(jump.remote().state.s,ramp.start-18)
  const road=link(getCourse('frost'))
  const lane=road.track.shortcut!
  const start=lane.start+12
  road.send(90,start,{offset:lane.split-1.6})
  road.tick(96)
  road.send(96,start+1,{offset:lane.split+1.6,speed:0})
  assert.equal(road.remote().state.offset,lane.split+1.6)
})

test('stale steering cannot extrapolate a new reversal, a wall crossing or a new shortcut',()=>{
  const bend=link()
  bend.send(6,6,{offset:0,heading:0})
  bend.send(12,12,{offset:.6,heading:.21})
  bend.send(18,18,{offset:.4,heading:.18})
  bend.tick(26)
  assert.equal(bend.remote().state.offset,.4)
  assert.equal(bend.remote().state.heading,.18)
  const wall=link(),edge=wallLimit(wall.track.halfWidth,0)
  for(let i=1;i<=3;i++)wall.send(i*6,i*6,{offset:edge-1.6+i*.5})
  wall.tick(26)
  assert.ok(wall.remote().state.offset<=edge)
  const fork=link(getCourse('frost')),lane=fork.track.shortcut!
  for(let i=1;i<=3;i++)fork.send(i*6,lane.start-19+i*6,{offset:lane.left-2.7+i*.5})
  fork.tick(26)
  assert.ok(fork.remote().state.s>lane.start)
  assert.ok(fork.remote().state.offset<=lane.left+wallLimit(0,0))
})

test('on-time samples use the confirmed lane at both ends of the divider',()=>{
  for(const dir of [1,-1])for(const entering of [true,false])for(const right of [true,false]){
    const {send,tick,remote,track}=link(getCourse('port'))
    const divider=track.divider!
    const edge=(dir>0)===entering?divider.start:divider.end
    for(const frame of [6,12,18,24]){
      const inside=(frame===24)===entering
      send(frame,edge+dir*(frame-21),{speed:dir*60,offset:inside?(right?5:0):2.35,heading:.1})
    }
    tick(24)
    const {state,distance}=remote()
    const width=-wallLimit(0,state.heading)
    assert.ok(Math.abs(state.s-edge-dir*.5)<1e-6)
    assert.ok(right?state.offset>=divider.right+width:state.offset<=divider.left-width)
    assert.equal(distance,edge+dir*3)
  }
})

test('prediction waits at a divider until a confirmed pose clears the whole car',()=>{
  for(const dir of [1,-1])for(const [offset,heading] of [[2.35,0],[1,0],[0,1]]){
    const {send,tick,remote,track}=link(getCourse('port'))
    const divider=track.divider!
    const edge=dir>0?divider.start:divider.end
    for(const frame of [6,12,18]){
      send(frame,edge-dir*(21-frame),{speed:dir*60,offset,heading})
    }
    tick(26)
    const blocked=remote()
    assert.ok((edge-blocked.state.s)*dir>=2.2)
    assert.equal(blocked.state.offset,offset)
    assert.equal(blocked.distance,edge-dir*3)
    send(24,edge+dir*3,{speed:dir*60,offset:0,heading:0})
    tick(27)
    assert.ok((remote().state.s-edge)*dir>0)
    assert.equal(remote().state.offset,0)
  }
})

test('delayed 10 Hz snapshots stay evenly paced at the visual prediction limit',()=>{
  for(const delay of [6,10,13]){
    const {remote,tick,send,track}=link()
    let prev=0
    for(let now=1;now<=96;now++){
      const sent=now-delay
      if(sent>0&&sent%6===0)send(sent,track.length-60+sent,{offset:sent*.05,heading:sent*.01})
      tick(now)
      if(now<40)continue
      const {state,distance}=remote()
      assert.equal(distance,track.length-60+Math.floor(sent/6)*6)
      const shown=(state.s+60)%track.length
      if(prev)assert.ok(Math.abs(shown-prev-1)<1e-6,'one metre per tick, got '+(shown-prev))
      assert.ok(Math.abs(state.offset-shown*.05)<1e-6)
      assert.ok(Math.abs(state.heading-shown*.01)<1e-6)
      prev=shown
    }
    tick(200)
    const {state,distance}=remote()
    assert.ok(Math.abs(state.s-(distance+6)%track.length)<1e-6)
  }
})
