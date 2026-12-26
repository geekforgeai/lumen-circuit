import test from 'node:test'
import assert from 'node:assert/strict'
import { selection, tracks, vehicles } from '../src/catalog.ts'
import { getCourse } from '../src/courses.ts'
import { createDrive } from '../src/drive.ts'
import { createRace } from '../src/race.ts'

const gas={throttle:true,brake:false,steer:0,drift:false,nitro:false}

test('every car and track have unique records, paint is cosmetic and old options use 07',()=>{
  const original=selection({})
  assert.equal(original.scope,'')
  assert.equal(original.label,'海风 07')
  assert.deepEqual(selection({course:'missing',car:999,paint:Infinity}),original)
  const scopes=new Set<string>()
  for(const {id:car} of vehicles)for(const {id:course} of tracks){
    const pick=selection({car,course})
    assert.equal(selection({car,course,paint:0}).scope,pick.scope)
    scopes.add(pick.scope)
  }
  assert.equal(scopes.size,vehicles.length*tracks.length)
})

test('reset keeps car tune and sport controls, including the original 56 m/s cruise',()=>{
  const track={length:2000,halfWidth:10,sample:(s:number)=>({x:0,z:-s,tx:0,tz:-1})}
  const speeds=vehicles.map(({id})=>{
    const d=createDrive(track,'sport',id)
    d.step({...gas,steer:1})
    d.reset()
    assert.equal(d.carId,id)
    assert.equal(d.profile,'sport')
    for(let i=0;i<480;i++)d.step(gas)
    return d.speed
  })
  assert.equal(speeds[0],56)
  assert.ok(speeds[2]<speeds[0] && speeds[0]<speeds[5])
})

test('a side impact cannot shove a car through the port divider in either direction',()=>{
  const track=getCourse('port')
  const fork=track.divider!
  for(const mode of ['sport','assist'] as const)for(const side of [-1,1]){
    const d=createDrive(track,mode)
    d.commitStep(fork.start+30)
    d.offset=side*6
    const ds=d.prepareStep(gas)
    d.offset*=-1
    d.commitStep(ds)
    assert.ok(side<0?d.offset<fork.left-0.9:d.offset>fork.right+0.9)
    d.respawn()
    assert.equal(d.offset,-3)
  }
})

test('neon shortcut contacts measure car lengths on the actual road',()=>{
  const track=getCourse('neon'),c=track.shortcut!
  for(const gap of [4.7,5.6,6.4]){
    const d=createDrive(track)
    const race=createRace(track,d,'normal',42)
    const lead=race.racers[1].d
    for(const car of [d,lead]){
      car.grid(0,0)
      car.commitStep(c.start+100+(car===lead?gap:0))
      car.offset=c.center
    }
    d.speed=5
    race.step({...gas,throttle:false})
    const hit=gap*c.ratio<4.58
    assert.equal(d.contact>0,hit)
    assert.equal(d.speed<1,hit)
  }
})

test('AI can pass a parked car on both sides of the port divider',()=>{
  for(const offset of [-3,6.5]){
    const track=getCourse('port')
    const d=createDrive(track)
    const race=createRace(track,d,'normal',42)
    d.commitStep(176)
    d.offset=offset
    for(let i=0;i<30*60;i++)race.step({...gas,throttle:false})
    for(const {d:rival} of race.racers.slice(1)){
      assert.ok(rival.s>track.divider!.end,'stuck at '+rival.s+' behind '+offset)
    }
  }
})

for(const id of ['cape','port','bridge','sakura','citrus','bazaar','frost','neon'] as const){
  test(id+' completes three laps with six distinct cars and no missing opponents',()=>{
    const track=getCourse(id)
    const d=createDrive(track,'assist',12)
    const race=createRace(track,d,'normal',42)
    assert.equal(new Set(race.racers.map(r=>r.d.carId)).size,6)
    for(let i=0;i<360*60 && !race.racers[0].finish;i++){
      const arc=track.segments.find(c=>c.k && d.s>=c.s-5 && d.s<c.s+c.distance-10)
      race.step({...gas,steer:Math.sign(arc?.k??0),drift:!!arc,nitro:!!d.mini&&!d.nitro})
    }
    for(const r of race.settle()){
      assert.equal(r.times.length,3,r.name+' at '+r.d.s)
      assert.ok(r.finish>0 && r.finish<360)
    }
  })
}
