import assert from 'node:assert/strict'
import test from 'node:test'
import {createDrive,createLegacyDrive, wallLimit} from '../src/drive.ts'
import {getCourse} from '../src/track-layout.ts'

// One-based corner numbers. No steering feedback: vary only the starting
// position and the time off the direction key for each technique.
function cleanEntries(id:'neon'|'frost',corner:number,trim:number,legacy=false,kph=274){
  const track=getCourse(id)
  const bend=track.segments.filter(b=>b.k)[corner-1]
  const end=bend.s+bend.distance
  const side=Math.sign(bend.k)
  let clean=0
  for(let lead=-4;lead<=4;lead++){
    const d=legacy?createLegacyDrive(track,'deep',62,'R2'):createDrive(track,'deep',62,'preview')
    d.practiceGrid(bend.s-lead,kph)
    let exit=0
    for(let tick=0;tick<300;tick++){
      if(d.s>=end-5 || exit)exit++
      const steer=exit ? (exit<=4 ? -side : 0) : tick>=60 && tick<60+trim ? 0 : side
      // Keep R2's original full lock. preview opens with a longer press, then
      // holds Shift for 16 ticks and releases for six between presses.
      const feather=legacy || tick<21 || (tick-21)%22>=6
      const drift=exit ? exit===5 : feather
      d.step({throttle:true,brake:false,nitro:false,steer,drift,spray:exit===6})
      if(d.hit || wallLimit(track.halfWidth,d.heading)-Math.abs(d.offset)<1e-4)break
      if(d.s>=end){
        assert.ok(Math.abs(d.travelYaw)<.1)
        clean++
        break
      }
    }
  }
  return clean
}

test('Snow Owl holds the high speed apex across early and late entries without correcting the line',()=>{
  const held=cleanEntries('neon',13,0)
  assert.equal(held,9)
  assert.ok(held>cleanEntries('neon',13,0,true))
  // Unloading earlier must not throw the car wide on a gentler entry.
  assert.equal(cleanEntries('neon',2,6,false,240),9)
  assert.equal(cleanEntries('neon',2,9),9)
  // A tighter hairpin still requires active trimming.
  assert.ok(cleanEntries('frost',10,0)<cleanEntries('frost',10,6))
  assert.ok(cleanEntries('frost',10,6)>=cleanEntries('frost',10,6,true))
  assert.equal(cleanEntries('frost',10,7),9)
})
