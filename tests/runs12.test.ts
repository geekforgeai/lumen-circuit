import test from 'node:test'
import assert from 'node:assert/strict'
import {tracks} from '../src/catalog.ts'
import {getCourse} from '../src/courses.ts'
import {createDrive} from '../src/drive.ts'
import {createRace} from '../src/race.ts'
import {createNetRace,type NetPlayer} from '../src/net-race.ts'
import {createLapDriver} from './lapDriver.ts'

const ids=['hanami','aurora','skyway','caldera','spine'] as const
const launch={throttle:true,brake:false,drift:false,nitro:false,steer:0}
const players:NetPlayer[]=[81,53,35,28].map((car,id)=>({
  car,id,name:'driver '+id,profile:id%2?'deep':'assist'
}))
const wire=(message:unknown):unknown=>JSON.parse(JSON.stringify(message))
test('new routes reward narrower shortcut entries and separate the four difficulty levels',()=>{
  let width=Infinity,saved=0
  for(const [i,id] of ids.entries()){
    const road=getCourse(id),cut=road.shortcut!
    const minRadius=1/Math.max(...road.segments.map(seg=>Math.abs(seg.k)))
    const stars=tracks.find(t=>t.id===id)!.stars
    assert.equal(stars,[3,4,5,5,6][i])
    const [low,high]=[[90,105],[75,90],[65,75],[60,65]][stars-3]
    assert.ok(minRadius>=low && minRadius<high)
    const gain=cut.end-cut.start-cut.length
    assert.ok(cut.width<width && gain>saved && cut.width>5)
    width=cut.width
    saved=gain
  }
})

test('Dragon Spine descends through nine successive hairpins with brief transfers',()=>{
  const road=getCourse('spine')
  const turns=road.segments.filter(seg=>Math.abs(seg.distance*seg.k)>150*Math.PI/180)
  assert.equal(turns.length,9)
  for(let i=1;i<turns.length;i++){
    const a=turns[i-1],b=turns[i]
    assert.ok(a.k*b.k<0)
    assert.ok(b.s-a.s-a.distance<64)
    assert.ok(road.height(b.s)<road.height(a.s))
  }
  assert.ok(road.height(turns[0].s)-road.height(turns[8].s)>120)
})

for(const id of ids){
  const road=getCourse(id)
  test(id+' supports a full lap with standard and high-angle keyboard drifting',()=>{
    for(const profile of ['sport','deep'] as const){
      const player=createDrive(road,profile,53)
      const drive=createLapDriver(road)
      for(let i=0;i<60*200 && player.lap===1;i++)player.step(drive(player))
      assert.equal(player.lap,2)
      assert.ok(player.lastLap>road.length/110 && player.lastLap<road.length/40)
      assert.ok(player.miniCount>=15)
    }
  })
  test(id+' completes a six-car lap on every AI tier and keeps the full grid over the jump',()=>{
    const averages=[]
    for(const level of ['easy','normal','hard'] as const){
      const player=createDrive(road,'assist',62)
      const race=createRace(road,player,level,17)
      const drive=createLapDriver(road)
      const jumps=new Set<number>()
      for(let i=0;i<60*250 && race.racers.some(r=>!r.times.length);i++){
        // Cars start behind the line, where s is on the final straight.
        race.step(player.raceDistance<0?launch:drive(player))
        if(road.launch)for(const {id,d} of race.racers){
          if(d.s>road.launch.start && d.s<road.launch.end){
            assert.ok(d.airborne)
            jumps.add(id)
          }
        }
      }
      assert.equal(jumps.size,road.launch?6:0)
      assert.ok(race.racers.every(r=>r.times[0]>0))
      averages.push(race.racers.slice(1).reduce((sum,r)=>sum+r.times[0],0)/5)
    }
    assert.ok(averages[0]>averages[1] && averages[1]>averages[2])
  })
  test(id+' synchronizes the four new cars through one lap and reports identical finish times',()=>{
    const pack=players.map(p=>{
      const car=createDrive(road,p.profile,p.car)
      const race=createNetRace(road,players,p.id,1,car)
      const drive=createLapDriver(road)
      return {id:p.id,race,keys:()=>drive(car)}
    })
    const [host,...guests]=pack
    const airborne=new Set<number>()
    for(let i=3;i<60*200 && !host.race.done;i+=3){
      const ms=i*1000/60
      for(const peer of guests){
        peer.race.tick(ms,peer.keys)
        host.race.receive(peer.id,wire(peer.race.inputs()))
      }
      host.race.tick(ms,host.keys)
      if(i%9===0 || host.race.done){
        const packet=wire(host.race.snapshot())
        for(const peer of guests)assert.ok(peer.race.apply(packet))
        if(road.launch)for(const row of guests[0].race.standings()){
          if(row.state.airHeight>3)airborne.add(row.car)
        }
      }
    }
    if(road.launch)assert.equal(airborne.size,4)
    const order=({race}:typeof host)=>race.standings().map(({id,car,times,finish,dnf})=>({id,car,times,finish,dnf}))
    const result=order(host)
    assert.ok(host.race.done && result.length===4)
    assert.ok(result.every(p=>p.car===players[p.id].car && !p.dnf && p.finish>0 && p.times.length===1))
    for(const peer of guests){
      assert.ok(peer.race.done)
      assert.deepEqual(order(peer),result)
    }
  })
}
