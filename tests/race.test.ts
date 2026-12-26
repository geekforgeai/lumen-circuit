import test from 'node:test'
import assert from 'node:assert/strict'
import { createCourse } from '../src/harbor.ts'
import { createDrive, type DriveInput } from '../src/drive.ts'
import { createRace, type Difficulty } from '../src/race.ts'

const course=createCourse()
const idle:DriveInput={throttle:false,brake:false,drift:false,nitro:false,steer:0}
function setup(level:Difficulty,seed=0) {
  const player=createDrive(course)
  const race=createRace(course,player,level,seed)
  return {player,...race}
}

test('six starters, ordered by signed travel behind the line, not wrapped map coordinates',()=>{
  const {player,racers,step,standings,settle}=setup('normal')
  assert.equal(racers.length,6)
  assert.equal(racers[0].d,player)
  assert.deepEqual(standings().map(r=>r.id),[5,4,3,2,1,0])
  assert.ok(player.s>course.length-30)
  assert.ok(player.raceDistance<0)
  assert.equal(racers[5].d.raceDistance,0)
  for(let i=0;i<2*60;i++)step({...idle,brake:true})
  assert.equal(standings()[5].id,0)
  assert.equal(player.progress,0)
  assert.ok(racers.every(r=>!r.times.length&&!r.finish))
  assert.equal(settle()[5].id,0)
  assert.equal(racers[5].d.lap,1)
})

test('nose-to-tail contact reduces speed, side squeeze stays in bounds, reset finds space',()=>{
  const {player,racers,respawn,step}=setup('easy')
  const leader=racers[3].d
  player.grid(-14,0)
  player.speed=61
  step({...idle,throttle:true})
  assert.ok(player.contact>0 && leader.contact>0)
  assert.ok(leader.raceDistance-player.raceDistance>=4.5)
  assert.ok(player.speed<10)
  player.grid(-9,1.98)
  step(idle)
  assert.ok(Math.abs(player.offset-leader.offset)>2)
  assert.ok(Math.abs(player.offset)<course.halfWidth-1)
  const {elapsed,raceDistance}=player
  respawn()
  assert.equal(player.elapsed,elapsed)
  assert.equal(player.raceDistance,raceDistance)
  assert.ok(Math.abs(player.offset-leader.offset)>=3)
})

test('AI clears a stationary player on successive laps, stays on course and earns boost',()=>{
  const {player,racers,standings,step}=setup('hard')
  const seenNitro=new Set<number>()
  let worstStop=0,stopped=0
  for(let tick=0;tick<60*130 && racers.some(r=>r.id&&!r.finish);tick++){
    step(idle)
    let blocked=false
    for(const r of racers) {
      if(!r.id || r.finish)continue
      if(r.d.nitro>0)seenNitro.add(r.id)
      assert.ok(r.d.speed<=83)
      assert.ok(Math.abs(r.d.offset)<=course.halfWidth-1)
      if(tick>180 && r.d.speed<3)blocked=true
      for(let i=0;i<r.id;i++){
        if(racers[i].finish)continue
        const other=racers[i].d
        const gap=Math.abs(other.s-r.d.s)
        assert.ok(Math.min(gap,course.length-gap)>4 || Math.abs(other.offset-r.d.offset)>1.94)
      }
    }
    stopped=blocked?stopped+1:0
    worstStop=Math.max(worstStop,stopped)
  }
  assert.ok(worstStop<120)
  assert.equal(seenNitro.size,5)
  assert.ok(racers.slice(1).every(r=>r.times.length===3&&r.finish>0&&r.d.miniCount>0))
  assert.equal(player.lap,1)
  assert.equal(standings()[5].id,0)
})

test('simulated race finish times agree across ranking, settlement and fixed-step replay',()=>{
  const race=setup('normal',13)
  const {player,step,standings,settle,racers}=race
  const seenRanks=new Set<number>()
  for(let tick=0;tick<60*140&&!racers[0].finish;tick++){
    const curve=course.segments.find(c=>c.k && player.s>=c.s-5 && player.s<c.s+c.distance-10)
    const steer=Math.sign(curve?.k??0)
    step({throttle:true,brake:false,steer,drift:!!steer,nitro:!!player.mini&&!player.nitro})
    seenRanks.add(standings().findIndex(r=>r.id===0))
    assert.ok(player.lap===racers[0].times.length+1)
  }
  assert.ok(seenRanks.size>=4)
  assert.equal(standings()[0].id,0)
  assert.equal(player.lap,4)
  assert.ok(racers.some(r=>!r.finish))
  const playerFinish=racers[0].finish
  const result=settle()
  assert.equal(result[0].finish,playerFinish)
  assert.ok(playerFinish>70)
  for(const [i,r] of result.entries()){
    assert.equal(r.times.length,3)
    assert.equal(r.finish,r.times.reduce((a,b)=>a+b,0))
    assert.equal(r.finish,r.total)
    if(i)assert.ok(r.finish>=result[i-1].finish)
  }
  const before=result.map(r=>r.finish)
  step(idle)
  assert.deepEqual(settle().map(r=>r.finish),before)
})

test('three difficulties differ through inputs while the same course and speed limit apply',()=>{
  const winners:number[]=[]
  for(const level of ['easy','normal','hard'] as const){
    const race=setup(level)
    for(let i=0;i<60*195 && !race.racers[0].finish;i++)race.step({...idle,throttle:true})
    const result=race.settle()
    assert.ok(result.every(r=>r.finish && r.d.topSpeed<=83))
    winners.push(result[0].finish)
  }
  assert.ok(winners[0]>winners[1]+15 && winners[1]>winners[2]+5)
})

test('finishes within the same tick are sorted by interpolated crossing, replays are stable',()=>{
  const {racers,step,standings}=setup('easy')
  const distance=course.length
  for(const r of racers.slice(0,2)){
    r.d.grid(0,r.id===0?-6:6)
    for(let i=0;i<8;i++) r.d.commitStep(distance/3)
    r.d.commitStep(distance/3-(r.id?.12:.62))
    r.times=[36,35]
    r.total=71
    r.d.speed=55
  }
  step({...idle,throttle:true})
  const [first,second]=standings()
  assert.equal(first.id,1)
  assert.equal(second.id,0)
  assert.ok(first.finish<second.finish && first.finish>71)
  assert.ok(second.finish-first.finish<1/60)
})
