import test from 'node:test'
import assert from 'node:assert/strict'
import {createNetRace,type NetPlayer} from '../src/net-race.ts'
import {roomVersion} from '../src/net-protocol.ts'
import {createDrive,wallLimit,type DriveInput} from '../src/drive.ts'
import {getCourse} from '../src/courses.ts'
import {createLapDriver} from './lapDriver.ts'
import {onShortcut} from '../src/tour.ts'

const course=getCourse('harbor')
const lineup:NetPlayer[]=[
  {id:0,name:'房主',profile:'sport',car:7},
  {id:3,name:'朋友',profile:'sport',car:23,paint:0x42feff},
]
const idle=()=>({throttle:false,steer:0,drift:false,brake:false,nitro:false})
const gas=()=>({...idle(),throttle:true})
const ms=(frame:number)=>frame*1000/60
const wire=(value:unknown):unknown=>JSON.parse(JSON.stringify(value))
function bind(players=lineup,laps=1,track=course,relayIds=new Set<number>()){
  return players.map(p=>{
    const d=createDrive(track,p.profile,p.car)
    return {id:p.id,d,r:createNetRace(track,players,p.id,laps,d,relayIds)}
  })
}

test('a late guest checkpoint never spends future taps on repeated frames',()=>{
  const [host,guest]=bind()
  const stale=wire(host.r.snapshot(guest.id))
  let sampled=0
  const input=()=>{sampled++;return {...gas(),sprayTap:sampled===61}}
  for(let frame=3;frame<=60;frame+=3)guest.r.tick(ms(frame),input)
  assert.equal(sampled,60)
  assert.ok(guest.r.apply(stale))
  guest.r.tick(ms(60),input)
  assert.equal(sampled,60)
  guest.r.tick(ms(61),input)
  assert.equal(sampled,61)
  const words=guest.r.inputs().words
  assert.ok(words.at(-1)!&256)
  assert.ok(words.slice(0,-1).every(word=>!(word&256)))
})

for(const id of ['citrus','bazaar','frost','neon'] as const){
  test(id+' synchronizes four new cars across branches, lap gates and the finish',()=>{
    const track=getCourse(id)
    const players:NetPlayer[]=[16,46,62,99].map((car,i)=>({car,id:i,name:'车手'+i,profile:'assist'}))
    const pack=bind(players,1,track)
    const [host,...guests]=pack
    const branches=new Set<boolean>()
    function command({d}:typeof host){
      const c=track.shortcut!
      const inside=onShortcut(c,d.s,d.offset)
      if(d.s>c.start+40 && d.s<c.end-40)branches.add(inside)
      if(inside || (d.s>c.start-15 && d.s<c.start && c.side*d.offset>c.side*c.split))return gas()
      const turn=track.segments.find(s=>s.k && d.s>=s.s-5 && d.s<s.s+s.distance-10)
      return {...gas(),steer:Math.sign(turn?.k??0),drift:!!turn,nitro:!!d.mini&&!d.nitro}
    }
    for(let i=3;i<190*60 && !host.r.done;i+=3){
      for(const p of guests){
        p.r.tick(ms(i),()=>command(p))
        host.r.receive(p.id,wire(p.r.inputs()))
      }
      host.r.tick(ms(i),()=>command(host))
      if(i%9===0 || host.r.done){
        const snap=wire(host.r.snapshot())
        for(const p of guests)assert.ok(p.r.apply(snap))
      }
    }
    const result=({r}:typeof host)=>r.standings().map(p=>[p.car,p.finish])
    assert.ok(host.r.done)
    assert.ok(result(host).every(([,time])=>time>0))
    for(const p of guests)assert.deepEqual(result(p),result(host))
    if(id==='citrus'||id==='bazaar')assert.equal(branches.size,2)
  })
}

test('input-only race keeps the same 60Hz steering, drift, double spray and reset timing',()=>{
  const [host,peer]=bind()
  const direct=createDrive(course,'sport',23)
  direct.grid(0,peer.d.offset)
  const driver=createLapDriver(course)
  let previous:unknown
  for(let i=1;i<=1800;i++){
    const input=driver(direct)
    if(i===1524){peer.r.respawn();direct.respawn()}
    direct.step(input)
    peer.r.tick(ms(i),()=>input)
    if(i%3===0){
      const packet=wire(peer.r.inputs())
      // Deliver a duplicate and one late update, occasionally miss a packet.
      if(i%21!==0){
        assert.ok(host.r.receive(3,packet))
        host.r.receive(3,packet)
      }
      if(previous)host.r.receive(3,previous)
      previous=packet
    }
    host.r.tick(ms(i),idle)
    if(i%3===0)assert.ok(peer.r.apply(wire(host.r.snapshot())))
    assert.equal(peer.d.s,direct.s,'diverged at tick '+i)
    assert.equal(peer.d.heading,direct.heading)
    assert.equal(peer.d.miniCount,direct.miniCount)
  }
  assert.ok(peer.d.miniCount>0)
  assert.equal(host.r.standings().find(r=>r.id===3)!.distance,direct.raceDistance)
  assert.equal(peer.r.standings().find(r=>r.id===3)!.paint,0x42feff)
})

test('deep drift can be replayed by a host using a different steering profile',()=>{
  const [host,peer]=bind([lineup[0],{...lineup[1],profile:'deep',car:62}])
  let peak=0,arc=0
  for(let i=1;i<=500;i++){
    // Short entry, a sustained coast and a light pull at Harbor's 90° bend.
    const steer=i<306?0:i<463?1:i<471?-1:0
    peer.r.tick(ms(i),()=>({...gas(),steer,drift:i>=306 && i<319,spray:false}))
    assert.ok(!peer.d.brushing && !peer.d.hit)
    if(i%3===0)assert.ok(host.r.receive(3,wire(peer.r.inputs())))
    host.r.tick(ms(i),idle)
    if(i%3===0){
      const snap=wire(host.r.snapshot())
      assert.ok(peer.r.apply(snap))
      assert.equal(host.r.standings().find(r=>r.id===3)?.distance,peer.d.raceDistance)
    }
    peak=Math.max(peak,peer.d.slipAngle)
    arc=Math.max(arc,peer.d.driftTurn)
  }
  // At cruising speed the trajectory turns further than the nose slips away from it.
  assert.ok(peak>27*Math.PI/180 && peak<30*Math.PI/180)
  assert.ok(arc>85*Math.PI/180 && arc<95*Math.PI/180)
  const bend=course.segments.find(segment=>segment.k)!
  assert.ok(peer.d.s>bend.s+bend.distance+20 && Math.abs(peer.d.travelYaw)<8*Math.PI/180)
})

test('host checkpoints preserve a late first and second spray across a deep reversal',()=>{
  const [host,peer]=bind([lineup[0],{...lineup[1],profile:'deep',car:62}])
  // Reverse after half a second, while still carrying speed into the second slide.
  // The reversal completes at tick 356, three frames before the first tap.
  for(let i=1;i<=368;i++){
    const input={...gas(),steer:i<315?0:i<345?1:-1,drift:i>=315,spray:i===359 || i===368}
    peer.r.tick(ms(i),()=>input)
    if(i%3===0)assert.ok(host.r.receive(3,wire(peer.r.inputs())))
    host.r.tick(ms(i),idle)
    if(i%3===0)assert.ok(peer.r.apply(wire(host.r.snapshot())))
    if(i===356)assert.ok(peer.d.canCarryDouble)
    if(i===359)assert.ok(peer.d.canLinkSpray && !peer.d.canCarryDouble)
  }
  assert.equal(peer.d.switchCount,1)
  assert.equal(peer.d.miniCount,2)
  assert.ok(peer.d.doubleActive)
})

test('only the host can advance official distance; late or forged packets cannot rewrite a turn',()=>{
  const [host,peer]=bind()
  let reads=0
  host.r.tick(-3000,()=>{reads++;return gas()})
  peer.r.tick(100,gas)
  const commands=peer.r.inputs()
  assert.equal(reads,0)
  for(const bad of [null,{},[],'',host.r.snapshot(),{s:8000,finish:1},{frame:1,words:[-1]},
    {frame:1,words:[4096]},{frame:1,words:[3]},{frame:2,words:[1.2]},
    {frame:99,words:[4]}, {frame:0,words:[4]}, {frame:1,words:Array(70).fill(4)}]){
    assert.equal(host.r.receive(3,bad),false)
  }
  assert.equal(host.r.receive(0,commands),false)
  assert.equal(host.r.receive(1,commands),false)
  assert.equal(peer.r.receive(0,commands),false)
  assert.equal(host.r.apply(host.r.snapshot()),false)
  assert.ok(host.r.receive(3,commands))
  host.r.receive(3,{frame:6,words:Array(6).fill(0)})
  host.r.tick(0,idle)
  assert.equal(host.r.standings()[1].distance,0)
  host.r.tick(100,idle)
  assert.equal(host.r.standings()[0].distance,peer.d.raceDistance)
  assert.equal(host.r.receive(3,commands),false)
  assert.equal(host.r.standings()[0].finish,0)
  const packet=host.r.snapshot()
  assert.ok(peer.r.apply(wire(packet)))
  assert.equal(peer.r.apply(packet),false)
  const bad=host.r.snapshot()
  bad.rows[1].saved!.values[1]=Infinity
  assert.equal(peer.r.apply(bad),false)
  assert.equal(peer.r.apply(wire(bad)),false)
  assert.equal(peer.r.apply({}),false)
  assert.equal(peer.r.apply({serial:20,frame:10,rows:[null,{}]}),false)
})

test('lifting every key together leaves both manual sprays for the next throttle presses',()=>{
  const [host,peer]=bind()
  const release={...idle(),spray:false,autoSpray:false}
  const step=(i:number,input:DriveInput)=>{
    peer.r.tick(ms(i),()=>input)
    host.r.receive(3,wire(peer.r.inputs()))
    host.r.tick(ms(i),idle)
  }
  for(let i=1;i<=180;i++)step(i,{...release,throttle:true})
  for(let i=181;i<=215;i++)step(i,{...release,steer:-1,drift:true})
  step(216,release)
  assert.ok(peer.r.apply(wire(host.r.snapshot())))
  assert.equal(peer.d.miniCount,0)
  assert.equal(peer.d.shots,2)
  for(let i=217;i<=229;i++)step(i,{...release,throttle:true,sprayTap:i===217||i===229})
  assert.ok(peer.r.apply(wire(host.r.snapshot())))
  assert.equal(peer.d.miniCount,2)
  assert.equal(peer.d.shots,0)
})

test('suspended clients cannot fast-forward with one input and can rejoin from a fresh checkpoint',()=>{
  const [host,peer]=bind()
  let reads=0
  peer.r.tick(6500,()=>{reads++;return gas()})
  assert.equal(reads,15)
  assert.ok(peer.d.raceDistance<1)
  host.r.tick(6500,gas)
  assert.ok(host.r.receive(3,wire(peer.r.inputs())))
  host.r.tick(6500,idle)
  assert.equal(host.r.standings().find(r=>r.id===3)!.distance,peer.d.raceDistance)
  // With no fresh controls, the referee advances neutral ticks, not gas.
  host.r.tick(9000,idle)
  const fresh=bind()[1]
  const auth=host.r.standings().find(r=>r.id===3)!
  assert.ok(fresh.r.apply(wire(host.r.snapshot())))
  assert.equal(fresh.d.raceDistance,auth.distance)
  assert.ok(fresh.d.raceDistance<8)
  const before=fresh.d.raceDistance
  fresh.r.tick(9050,gas)
  host.r.receive(3,wire(fresh.r.inputs()))
  host.r.tick(9050,idle)
  assert.ok(host.r.standings().find(r=>r.id===3)!.distance>before)
})

test('interpolated opponents continue moving between 20Hz snapshots without steering the local car',()=>{
  const [host,peer]=bind()
  for(let i=3;i<=90;i+=3){
    host.r.tick(ms(i),gas)
    peer.r.tick(ms(i),idle)
    assert.ok(peer.r.apply(wire(host.r.snapshot())))
  }
  const x=()=>peer.r.standings().find(r=>r.id===0)!.state.s
  const before=x()
  peer.r.tick(ms(91),idle)
  const after=x()
  assert.ok(after>before && after<host.d.s)
  peer.r.tick(ms(104),idle)
  const extrapolated=x()
  assert.ok(extrapolated>host.d.s && extrapolated-host.d.s<=host.d.speed*.125+.01)
  peer.r.tick(ms(150),idle)
  assert.equal(x(),extrapolated)
  assert.equal(peer.d.s,0)
})

test('predicts through 200ms round trip, reconciles expired inputs, and resumes after lost packets',()=>{
  const [host,peer]=bind()
  const toHost=new Map<number,unknown>(),toPeer=new Map<number,unknown>()
  const direct=createDrive(course,'sport',23)
  direct.grid(0,peer.d.offset)
  const driver=createLapDriver(course)
  for(let i=1;i<=660;i++){
    const input=driver(direct)
    direct.step(input)
    if(toPeer.has(i))assert.ok(peer.r.apply(toPeer.get(i)))
    if(toHost.has(i))host.r.receive(3,toHost.get(i))
    peer.r.tick(ms(i),()=>input)
    host.r.tick(ms(i),idle)
    if(i%3===0){
      if(i<380 || i>430)toHost.set(i+6,wire(peer.r.inputs()))
      toPeer.set(i+6,wire(host.r.snapshot()))
    }
    if(i<380){
      assert.equal(peer.d.s,direct.s)
      assert.equal(peer.d.heading,direct.heading)
    }
  }
  assert.notEqual(peer.d.raceDistance,direct.raceDistance)
  assert.ok(host.r.receive(3,wire(peer.r.inputs())))
  host.r.tick(ms(660),idle)
  const remote=host.r.standings().find(row=>row.id===3)!
  assert.equal(peer.d.raceDistance,remote.distance)
  assert.ok(peer.r.apply(wire(host.r.snapshot())))
  assert.equal(peer.d.raceDistance,remote.distance)
})

test('six actual input streams can finish two laps and agree on times and places',()=>{
  const track=getCourse('bridge')
  const people:NetPlayer[]=[0,5,3,1,4,2].map((id,i)=>({
    id,name:'driver'+i,profile:'assist',car:[7,12,23,56,81,53][i]
  }))
  const cars=bind(people,2,track)
  const [host,...guests]=cars
  const run=(d:typeof host.d):DriveInput=>{
    const corner=track.segments.find(seg=>seg.k && d.s>=seg.s-5 && d.s<seg.s+seg.distance-10)
    return {...gas(),steer:Math.sign(corner?.k??0),drift:!!corner,nitro:!!d.mini&&!d.nitro}
  }
  const offsets=cars.map(c=>c.d.offset)
  assert.equal(new Set(offsets).size,6)
  assert.ok(offsets.every(offset=>Math.abs(offset)<wallLimit(track.halfWidth,0)))
  for(let i=3;i<=220*60 && !host.r.done;i+=3){
    for(const {r,d,id} of guests){
      r.tick(ms(i),()=>run(d))
      host.r.receive(id,wire(r.inputs()))
    }
    host.r.tick(ms(i),()=>run(host.d))
    for(const {r,id} of guests)assert.ok(r.apply(wire(host.r.snapshot(id))),'failed to apply frame '+i)
  }
  const result=(r:typeof host.r)=>r.standings().map(({id,times,finish,dnf})=>({id,times,finish,dnf}))
  const order=result(host.r)
  assert.ok(host.r.done)
  assert.ok(order.every(r=>!r.dnf && r.finish>0 && r.times.length===2))
  for(const {r} of guests){
    assert.ok(r.done)
    assert.deepEqual(result(r),order)
  }
})

test('a sixth driver can resume mid-jump and retire independently of the remaining racers',()=>{
  const track=getCourse('skyway')
  const people:NetPlayer[]=[7,62,35,28,53,81].map((car,id)=>({
    id,car,name:'车手'+id,profile:'deep',kit:{decal:2,rim:4,wing:3,flame:1}
  }))
  const [host,...guests]=bind(people,1,track)
  const last=guests[4]
  for(let i=3;i<=480;i+=3){
    for(const {r,id} of guests){
      r.tick(ms(i),gas)
      host.r.receive(id,wire(r.inputs()))
    }
    host.r.tick(ms(i),gas)
    if(last.d.airHeight>5)break
  }
  assert.ok(last.d.airHeight>5)
  const snapshot=host.r.snapshot(5)
  assert.deepEqual(snapshot.rows.filter(r=>r.saved).map(r=>r.id),[5])
  const payload=JSON.stringify({t:'state',round:1,data:snapshot,elapsed:ms(snapshot.frame)})
  assert.ok(payload.length<8192,'peer state must fit comfortably within 16 KiB')
  assert.ok(!guests[0].r.apply(wire(snapshot)),'a peer must reject a checkpoint addressed to another driver')
  const full=host.r.snapshot()
  assert.ok(JSON.stringify(full).length<16384)
  const fresh=createDrive(track,'deep',81)
  const restored=createNetRace(track,people,5,1,fresh)
  assert.ok(restored.apply(wire(snapshot)))
  assert.equal(fresh.airHeight,last.d.airHeight)
  assert.equal(fresh.airReady,last.d.airReady)
  assert.equal(fresh.raceDistance,last.d.raceDistance)
  host.r.retire(5)
  assert.ok(!host.r.done)
  assert.ok(!host.r.receive(5,last.r.inputs()))
  assert.ok(restored.apply(wire(host.r.snapshot(5))))
  assert.deepEqual(restored.standings().filter(r=>r.dnf).map(r=>r.id),[5])
  for(let id=0;id<5;id++)host.r.retire(id)
  const final=wire(host.r.snapshot())
  assert.ok([restored,...guests.map(g=>g.r)].every(r=>r.apply(final)&&r.done))
  assert.throws(()=>bind([...people,{...people[5],id:6}]),/Invalid race grid/)
  assert.throws(()=>bind([people[0],{...people[5],id:6}]),/Invalid race grid/)
})

test('the referee can retire, keep serving, and finalize the hard timeout',()=>{
  const [host,peer]=bind()
  host.r.retire(0)
  peer.r.retire(3)
  host.r.tick(ms(3),()=>assert.fail('retired host received input'))
  assert.ok(peer.r.apply(wire(host.r.snapshot())))
  assert.ok(peer.r.standings().find(r=>r.id===0)!.dnf)
  assert.ok(!host.r.done)
  host.r.tick(610000,idle)
  assert.ok(host.r.done)
  assert.ok(peer.r.apply(wire(host.r.snapshot())))
  assert.ok(peer.r.done)
  assert.ok(peer.r.standings().every(r=>r.dnf&&!r.finish))
  peer.r.tick(620000,()=>assert.fail('retired guest received input'))
})

test('the host can drift after the line while the official pose and time stay locked for ten seconds',()=>{
  const [leader,peer]=bind()
  const driver=createLapDriver(course)
  let frame=0
  while(frame<7000 && !Number.isFinite(leader.r.left)){
    leader.r.tick(ms(++frame),()=>driver(leader.d))
  }
  assert.ok(leader.r.left>9.98 && leader.r.left<=10)
  const row=leader.r.standings()[0]
  const crossing=wire(leader.r.snapshot().rows[0])
  let reads=0
  for(let f=frame+1;f<=frame+24;f++){
    leader.r.tick(ms(f),()=>{reads++;return {...gas(),steer:1,drift:true}})
    leader.r.tick(ms(f),()=>assert.fail('duplicate tick sampled a key'))
    assert.ok(peer.r.apply(wire(leader.r.snapshot())))
    assert.deepEqual(peer.r.standings()[0],row)
  }
  assert.equal(reads,24)
  assert.ok(leader.d.raceDistance>row.distance)
  assert.ok(leader.d.drift>0)
  assert.deepEqual(wire(leader.r.snapshot().rows[0]),crossing)
  leader.r.retire(leader.id)
  leader.r.tick(ms(frame+599),idle)
  assert.ok(!leader.r.done)
  leader.r.tick(ms(frame+600),idle)
  assert.equal(leader.r.left,0)
  const expired=leader.d.raceDistance
  assert.ok(!leader.r.done,'allow missing pre-cutoff inputs their normal jitter window')
  leader.r.tick(ms(frame+615),()=>assert.fail('no driving after cutoff'))
  assert.equal(leader.d.raceDistance,expired)
  assert.ok(leader.r.done)
  assert.deepEqual(leader.r.standings()[0],row)
  assert.ok(leader.r.standings()[1].dnf)
  leader.r.tick(ms(frame+616),()=>assert.fail('results must stop the drive'))
})

test('a guest predicts past the line, confirms once and keeps steering between authoritative snapshots',()=>{
  const [host,guest]=bind()
  const driver=createLapDriver(course)
  let frame=0
  while(frame<7000 && guest.d.lap===1){
    guest.r.tick(ms(++frame),()=>driver(guest.d))
    assert.ok(host.r.receive(guest.id,wire(guest.r.inputs())))
    host.r.tick(ms(frame),idle)
    if(guest.d.lap===1&&frame%6===0)assert.ok(guest.r.apply(wire(host.r.snapshot())))
  }
  const locked=host.r.standings()[0]
  assert.equal(locked.id,guest.id)
  assert.ok(locked.finish>0)
  const first=wire(host.r.snapshot())
  assert.equal(guest.r.left,Infinity,'local prediction cannot start the official countdown')
  const steer=()=>({...gas(),steer:-1,drift:true})
  // Delay confirmation beyond the 45-frame direct-link replay buffer.
  for(let i=0;i<50;i++)guest.r.tick(ms(++frame),gas)
  for(let i=0;i<9;i++)guest.r.tick(ms(++frame),steer)
  const predicted=guest.d.raceDistance
  assert.ok(predicted>locked.distance)
  assert.ok(guest.r.apply(first))
  assert.equal(guest.d.raceDistance,predicted)
  assert.ok(guest.r.left>9&&guest.r.left<9.1)
  assert.deepEqual(guest.r.standings()[0],locked)
  const resume=bind()[1]
  for(let i=0;i<18;i++){
    guest.r.tick(ms(++frame),steer)
    host.r.tick(ms(frame),gas)
    assert.deepEqual(guest.r.inputs().words,[])
    assert.ok(guest.r.apply(wire(host.r.snapshot(guest.id))))
    assert.deepEqual(guest.r.standings()[0],locked)
  }
  assert.ok(guest.d.raceDistance>predicted)
  assert.ok(guest.d.drift<0)
  assert.ok(host.d.raceDistance>0)
  assert.ok(resume.r.apply(wire(host.r.snapshot(guest.id))))
  assert.equal(resume.r.left,host.r.left,'a returning guest inherits the remaining time')
  resume.r.tick(ms(frame+1),gas)
  assert.ok(resume.d.raceDistance>locked.distance)
  assert.deepEqual(resume.r.standings()[0],locked)
  host.r.retire(host.id)
  assert.ok(host.r.done&&host.r.left>0,'the room closes early when nobody is still racing')
  assert.ok(guest.r.apply(wire(host.r.snapshot())))
  assert.ok(guest.r.done)
  assert.deepEqual(guest.r.standings()[0],locked)
})

test('the last eligible finish uses the interpolated crossing, including the cutoff tick',()=>{
  const run=(delay:number)=>{
    const [host,guest]=bind(),a=createLapDriver(course),b=createLapDriver(course)
    for(let frame=1;frame<=7000&&!host.r.done;frame++){
      guest.r.tick(ms(frame),()=>b(guest.d))
      host.r.receive(guest.id,guest.r.inputs())
      host.r.tick(ms(frame),frame<=delay?idle:()=>a(host.d))
    }
    assert.ok(host.r.done)
    const standings=host.r.standings()
    return {a:host.d.lastLap,b:standings.find(r=>r.id===guest.id)!.finish,
      scored:standings.find(r=>r.id===host.id)!}
  }
  const base=run(0)
  const last=Math.floor((base.b+10-base.a)*60)
  const early=run(last),late=run(last+1)
  assert.ok(early.a<=early.b+10&&early.scored.finish===early.a&&!early.scored.dnf)
  assert.ok(late.a>late.b+10&&late.a<=late.b+10+1/60)
  assert.ok(late.scored.dnf&&!late.scored.finish)
})

test('relay latency cannot cost a finish just before the deadline or grant extra driving time',()=>{
  function run(delay:number,start:number){
    const [host,guest]=bind(lineup,1,course,new Set([3]))
    const a=createLapDriver(course),b=createLapDriver(course)
    const queue:ReturnType<typeof guest.r.inputs>[]=[]
    let end=Infinity
    for(let f=1;f<=7000&&!host.r.done;f++){
      guest.r.tick(ms(f),f<=start?idle:()=>b(guest.d))
      queue.push(guest.r.inputs())
      if(queue.length>delay)host.r.receive(guest.id,queue.shift()!)
      host.r.tick(ms(f),()=>{assert.ok(f<=end);return a(host.d)})
      if(end===Infinity&&Number.isFinite(host.r.left))end=f+600
      if(f>=end){
        assert.equal(host.r.left,0)
        assert.ok(host.r.snapshot().rows.every(row=>row.frame<=end))
        assert.ok(f<=end+72)
      }
    }
    assert.ok(host.r.done)
    return host.r.standings()
  }
  // On this grid 591 idle ticks put the guest about 13 ms inside the window.
  const onTime=run(0,591)
  assert.ok(onTime[1].finish>onTime[0].finish+9.98&&!onTime[1].dnf)
  assert.deepEqual(run(25,591),onTime)
  assert.ok(run(25,592)[1].dnf)
})

test('R12 checkpoints validate the entry speed and accumulated turn before resuming',()=>{
  assert.ok(roomVersion>=18) // R11 peers lack distance-based lock and trimmed coast.
  const lane={...course,length:5000,halfWidth:500,sample:(x:number)=>({x,z:0,tx:1,tz:0})}
  const players:NetPlayer[]=[lineup[0],{...lineup[1],profile:'deep',car:62}]
  const [host,peer]=bind(players,1,lane)
  const step=(tick:number)=>{
    peer.r.tick(ms(tick),()=>({...gas(),steer:tick>300?-1:0,drift:tick>300,spray:false}))
    assert.ok(host.r.receive(3,wire(peer.r.inputs())))
    host.r.tick(ms(tick),idle)
  }
  for(let i=1;i<=300;i++)step(i)
  const entry=peer.d.speed
  assert.ok(entry*3.6>190)
  // Capture inside the active turn, before the arc saturates or the car exits.
  let tick=300
  while(tick<450 && peer.d.driftTurn<1)step(++tick)
  assert.ok(peer.d.sliding && peer.d.driftTurn>=1 && peer.d.driftTurn<Math.PI/2)
  const packet=host.r.snapshot(3)
  const saved=packet.rows[1].saved!
  // On a left bend the positive arc is distinct from the negative world yaw.
  const arc=peer.d.driftTurn
  const values=saved.values,index=values.indexOf(arc)
  assert.ok(arc>0 && arc<4 && index>=0 && values.lastIndexOf(arc)===index)
  const speedIndex=values.indexOf(entry)
  assert.ok(speedIndex>=0 && values.lastIndexOf(entry)===speedIndex)
  for(const [slot,limit] of [[index,4],[speedIndex,100]]){
    saved.values=values.filter((_,i)=>i!==slot)
    assert.equal(peer.r.apply(wire(packet)),false)
    for(const invalid of [-.001,limit+.001,NaN,Infinity]){
      saved.values=values.slice()
      saved.values[slot]=invalid
      assert.equal(peer.r.apply(packet),false)
      assert.equal(peer.r.apply(wire(packet)),false)
    }
  }
  saved.values=values
  // A newly connected guest has no local entry speed or drift history.
  const [,fresh]=bind(players,1,lane)
  assert.ok(fresh.r.apply(wire(packet)))
  assert.deepEqual(fresh.r.snapshot(3).rows[1].saved,saved)
  for(let i=0;i<12;i++)step(++tick)
  const expected=host.r.snapshot(3).rows[1]
  assert.ok(expected.saved!.values[index]>arc)
  assert.ok(peer.r.apply(wire(packet)))
  assert.equal(peer.d.driftTurn,expected.saved!.values[index])
  assert.deepEqual(peer.r.snapshot(3).rows[1].saved,expected.saved)
  assert.equal(peer.d.raceDistance,expected.distance)
  assert.deepEqual(peer.r.standings().find(row=>row.id===3)!.state,expected.state)
})

test('R12 reconnects before and during the same hairpin with or without an early Shift press',()=>{
  const lane={...course,length:5000,halfWidth:500,sample:(x:number)=>({x,z:0,tx:1,tz:0})}
  const players:NetPlayer[]=[lineup[0],{...lineup[1],profile:'deep',car:62}]
  const reference:number[]=[]
  for(const lead of [0,30]){
    const [host,peer]=bind(players,1,lane)
    const [,fresh]=bind(players,1,lane)
    const [,turning]=bind(players,1,lane)
    for(let tick=1;tick<=525;tick++){
      const input=()=>({...gas(),steer:tick<=300?0:tick<=480?1:tick<=488?-1:0,
        drift:tick>300-lead && tick<=480,spray:false})
      peer.r.tick(ms(tick),input)
      assert.ok(host.r.receive(3,wire(peer.r.inputs())))
      host.r.tick(ms(tick),idle)
      if(tick<300)continue
      const packet=host.r.snapshot(3)
      if(tick===300){
        assert.ok(peer.d.speed*3.6>190)
        assert.ok(fresh.r.apply(wire(packet)))
      }else fresh.r.tick(ms(tick),input)
      if(!lead)reference[tick]=peer.d.travelYaw
      else assert.equal(peer.d.travelYaw,reference[tick])
      if(tick===360)assert.ok(peer.d.travelYaw>90*Math.PI/180 && peer.d.travelYaw<105*Math.PI/180)
      if(tick===480)assert.ok(peer.d.travelYaw>179*Math.PI/180 && peer.d.travelYaw<=Math.PI)
      if(tick===312){
        assert.ok(peer.d.sliding)
        // Distance under lock includes the fractional displacement each tick.
        const held=Reflect.get(peer.d,'carveTicks')
        assert.ok(Number.isFinite(held) && !Number.isInteger(held) && held>0)
        Reflect.set(peer.d,'carveTicks',-1)
        const changed=peer.r.snapshot(3).rows[1].saved!.values
        Reflect.set(peer.d,'carveTicks',held)
        const saved=packet.rows[1].saved!
        const slot=changed.findIndex((value,i)=>value!==saved.values[i])
        assert.equal(saved.values[slot],held)
        for(const invalid of [-1,181,NaN,Infinity]){
          saved.values[slot]=invalid
          assert.equal(turning.r.apply(wire(packet)),false)
        }
        saved.values[slot]=held
        assert.ok(turning.r.apply(wire(packet)))
      }else if(tick>312)turning.r.tick(ms(tick),input)
      if(tick>=312)assert.deepEqual(turning.r.snapshot(3).rows[1].saved,packet.rows[1].saved)
      assert.deepEqual(fresh.r.snapshot(3).rows[1].saved,packet.rows[1].saved)
    }
  }
})

test('R12 restores the sampled bend load mid-hairpin and rejects out-of-range load',()=>{
  const lane={...course,length:5000,halfWidth:12,sample:(s:number)=>{
    const angle=Math.min(Math.PI,Math.max(0,(s-171)/6))
    const tx=Math.cos(angle),tz=Math.sin(angle),straight=s-171-angle*6
    return {x:171+6*tz+tx*straight,z:6*(1-tx)+tz*straight,tx,tz}
  }}
  const players:NetPlayer[]=[lineup[0],{...lineup[1],profile:'deep',car:62}]
  const [host,peer]=bind(players,1,lane)
  const [,fresh]=bind(players,1,lane)
  for(let tick=1;tick<=360;tick++){
    const input=()=>({...gas(),steer:tick>300?1:0,drift:tick>300,spray:false})
    peer.r.tick(ms(tick),input)
    assert.ok(host.r.receive(3,wire(peer.r.inputs())))
    host.r.tick(ms(tick),idle)
    if(tick<324)continue
    const packet=host.r.snapshot(3)
    if(tick===324){
      const load=Reflect.get(peer.d,'bendLoad')
      const values=packet.rows[1].saved!.values
      const slot=values.indexOf(load)
      assert.ok(load>.8 && slot>=0 && values.lastIndexOf(load)===slot)
      for(const invalid of [-.01,1.01]){
        values[slot]=invalid
        assert.equal(fresh.r.apply(wire(packet)),false)
      }
      values[slot]=load
      assert.ok(fresh.r.apply(wire(packet)))
    }else fresh.r.tick(ms(tick),input)
    assert.deepEqual(fresh.r.snapshot(3).rows[1].saved,packet.rows[1].saved)
  }
  assert.ok(fresh.d.driftTurn>Math.PI-.01)
})

test('R12 resumes a live coast after a one-tick countersteer',()=>{
  const lane={...course,length:5000,halfWidth:500,sample:(x:number)=>({x,z:0,tx:1,tz:0})}
  const players:NetPlayer[]=[lineup[0],{...lineup[1],profile:'deep',car:62}]
  const [host,peer]=bind(players,1,lane)
  const [,fresh]=bind(players,1,lane)
  for(let tick=1;tick<=375;tick++){
    const input=()=>({...gas(),steer:tick<=300?0:tick===344?-1:1,drift:tick>300 && tick<=318,spray:false})
    peer.r.tick(ms(tick),input)
    assert.ok(host.r.receive(3,wire(peer.r.inputs())))
    host.r.tick(ms(tick),idle)
    if(tick<345)continue
    const packet=host.r.snapshot(3)
    if(tick===345){
      assert.equal(packet.rows[1].saved!.coast[5],1)
      assert.ok(fresh.r.apply(wire(packet)))
    }else fresh.r.tick(ms(tick),input)
    assert.deepEqual(fresh.r.snapshot(3).rows[1].saved,packet.rows[1].saved)
  }
})

test('R12 keeps the shallow entry arc after reconnecting and accelerating through a held drift',()=>{
  const lane={...course,length:5000,halfWidth:500,sample:(x:number)=>({x,z:0,tx:1,tz:0})}
  const players:NetPlayer[]=[lineup[0],{...lineup[1],profile:'deep',car:62}]
  const [host,peer]=bind(players,1,lane)
  const [,fresh]=bind(players,1,lane)
  for(let tick=1;tick<=64+180;tick++){
    const steer=tick>64?-1:0
    const input=()=>({...gas(),steer,drift:!!steer,spray:false})
    peer.r.tick(ms(tick),input)
    assert.ok(host.r.receive(3,wire(peer.r.inputs())))
    host.r.tick(ms(tick),idle)
    if(tick===64)assert.ok(peer.d.speed*3.6>53 && peer.d.speed*3.6<60)
    if(tick===76){
      assert.ok(peer.d.sliding && peer.d.driftTurn>0)
      assert.ok(fresh.r.apply(wire(host.r.snapshot(3))))
    }
    if(tick<=76)continue
    const distance=fresh.d.raceDistance
    fresh.r.tick(ms(tick),input)
    assert.deepEqual(fresh.r.snapshot(3).rows[1].saved,host.r.snapshot(3).rows[1].saved)
    assert.ok(fresh.d.raceDistance>distance)
    assert.ok(fresh.d.travelYaw<0 && fresh.d.travelYaw>-Math.PI/4)
  }
  // Reaching full-turn speed during this drift cannot replace the entry speed.
  assert.ok(fresh.d.sliding && fresh.d.speed*3.6>135)
  assert.ok(fresh.d.travelYaw<-Math.PI/6)
  assert.equal(fresh.d.travelYaw,peer.d.travelYaw)
})

test('delayed checkpoints reproduce the host coast after a single held drift in either direction',()=>{
  const lane={...course,length:5000,halfWidth:500,sample:(x:number)=>({x,z:0,tx:1,tz:0})}
  for(const degrees of [30,-90,150,-180]){
    const [host,peer]=bind([lineup[0],{...lineup[1],profile:'deep',car:62}],1,lane,new Set([3]))
    let tick=0
    function step(steer=0){
      peer.r.tick(ms(++tick),()=>({...gas(),steer,drift:!!steer,spray:false}))
      assert.ok(host.r.receive(3,wire(peer.r.inputs())))
      host.r.tick(ms(tick),idle)
    }
    while(tick<300)step()
    const side=Math.sign(degrees), target=Math.abs(degrees)*Math.PI/180
    // On a straight, heading measures the turn from entry. The tires coast
    // from the remaining slip between that heading and the travel vector.
    while(tick<600 && side*peer.d.heading<target-1e-8)step(side)
    assert.ok(side*peer.d.heading>=target-1e-8)
    const release=peer.d.slipAngle
    // A fast opening can overshoot the target on the first crossing tick.
    assert.ok(side*release>0 && side*release<side*peer.d.heading)
    step()
    const delayed=host.r.snapshot(3)
    // Late in the arc, the tyres already unwind before the release tick.
    const angle=delayed.rows[1].saved!.coast[4]
    assert.ok(side*angle>0 && side*angle<=side*release)
    assert.equal(angle,Reflect.get(peer.d,'coast')?.angle)
    // Roll back six frames. The original angle differs from the current
    // heading, so deriving it from the snapshot pose changes the prediction.
    for(let i=0;i<6;i++)step()
    assert.ok(peer.r.apply(wire(delayed)))
    assert.ok(peer.d.coastingDrift)
    for(let i=0;i<60;i++){
      const expected=host.r.snapshot(3).rows[1]
      assert.equal(peer.d.raceDistance,expected.distance)
      assert.deepEqual(peer.r.standings().find(row=>row.id===3)!.state,expected.state)
      step()
    }
    assert.equal(peer.d.coastingDrift,false)
  }
})

test('coast checkpoints require a finite release angle and a trim bit',()=>{
  const [host,peer]=bind()
  for(const side of [-1,1]){
    const packet=host.r.snapshot(3)
    const saved=packet.rows[1].saved!
    const base=[1,40,side,1]
    for(const invalid of [base,[...base,0],[...base,NaN,0],[...base,Infinity,0],
      [...base,side*(Math.PI+.001),0],[...base,0,-1],[...base,0,.5],[...base,0,2]]){
      saved.coast=invalid
      assert.equal(peer.r.apply(packet),false)
      assert.equal(peer.r.apply(wire(packet)),false)
    }
    saved.coast=[...base,side*(Math.PI+1e-12),0]
    assert.ok(peer.r.apply(wire(packet)))
  }
})

for(const side of [-1,1])test('guest predictions survive a high-speed '+(side<0?'left':'right')+' half-turn and its exit',()=>{
  const lane={...course,length:5000,halfWidth:500,sample:(x:number)=>({x,z:0,tx:1,tz:0})}
  const [host,peer]=bind([lineup[0],{...lineup[1],profile:'deep',car:62}],1,lane,new Set([3]))
  const direct=createDrive(lane,'deep',62)
  direct.grid(0,peer.d.offset)
  let pending:unknown,exit=0
  for(let tick=1;tick<=700 && (!exit || tick<exit+70);tick++){
    if(tick===300)assert.ok(direct.speed*3.6>190)
    const input={...gas(),steer:tick<300?0:!exit?side:tick<exit+49?-side:0,
      drift:tick>=300 && !exit && (tick<364 || tick>=368),spray:false}
    direct.step(input)
    peer.r.tick(ms(tick),()=>input)
    if(tick%3===0)assert.ok(host.r.receive(3,wire(peer.r.inputs())))
    host.r.tick(ms(tick),idle)
    if(tick%6===0){
      if(pending)assert.ok(peer.r.apply(pending))
      pending=wire(host.r.snapshot(3))
    }
    if(!exit && side*direct.heading>=Math.PI-1e-8){
      // Pull back on the first tick after the nose points behind the start.
      exit=tick+1
      assert.ok(Math.abs(side*peer.d.heading-Math.PI)<Math.PI/180)
      assert.ok(side*peer.d.travelYaw>Math.PI/2 && side*peer.d.travelYaw<Math.PI)
    }
    assert.equal(peer.d.heading,direct.heading)
    assert.equal(peer.d.slipAngle,direct.slipAngle)
    assert.equal(peer.d.offset,direct.offset)
    assert.equal(peer.d.raceDistance,direct.raceDistance)
  }
  assert.ok(exit>0 && exit<=630)
  assert.ok(Math.abs(peer.d.slipAngle)<.01)
})
