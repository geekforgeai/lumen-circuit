import assert from 'node:assert/strict'
import test from 'node:test'
import {createDrive, wallLimit} from '../src/drive.ts'
import {getCourse} from '../src/track-layout.ts'

// One-based corner numbers. Lead and trim are metres before entry and exit.
// Keep Shift down through neutral, then reverse steering and regrip again.
const pairs=[
  {id:'frost',corner:10,lead:0,trim:28,neutralTicks:116,regripTick:105},
  {id:'neon',corner:12,lead:4,trim:26,neutralTicks:68,regripTick:133},
  {id:'neon',corner:18,lead:6,trim:16,neutralTicks:36,regripTick:105}
] as const
const holdShift=(tick:number,lift:number)=>tick<lift || tick>=lift+4

for(const {id,corner,lead,trim,neutralTicks,regripTick} of pairs){
  test(`Snow Owl links two 180° slides through ${id} corners ${corner} and ${corner+1}`,()=>{
    const track=getCourse(id)
    const [first,second]=track.segments.filter(b=>b.k).slice(corner-1,corner+1)
    const side=Math.sign(first.k)
    assert.equal(Math.sign(second.k),-side)
    const end=second.s+second.distance
    for(const delta of [-2,0,2]){
      const d=createDrive(track,'deep',62)
      d.practiceGrid(first.s-lead,180)
      let neutral=0,reverse=0,peakIn=0,peakOut=0,maxOffset=0
      for(let tick=0;tick<650 && d.s<end;tick++){
        let steer=0,drift=true
        if(d.s<first.s+first.distance-trim){
          steer=side
          drift=holdShift(tick,65)
        }else if(neutral<neutralTicks+delta)neutral++
        else if(d.s<end-15){
          steer=-side
          drift=holdShift(reverse++,regripTick)
        }else drift=false
        d.step({throttle:true,brake:false,steer,drift,nitro:false,spray:false})
        assert.equal(d.hit,0,`contact at ${d.s} m, timing offset ${delta}`)
        maxOffset=Math.max(maxOffset,Math.abs(d.offset))
        if(d.s<first.s+first.distance)peakIn=Math.max(peakIn,side*d.slipAngle)
        if(d.s>=second.s)peakOut=Math.max(peakOut,-side*d.slipAngle)
      }
      assert.ok(d.s>=end)
      assert.equal(d.switchCount,1)
      for(const peak of [peakIn,peakOut])assert.ok(Math.abs(peak-Math.PI)<1e-6,`peak ${peak} rad`)
      // Broadside is the widest the car can be, even between sample points.
      assert.ok(maxOffset<wallLimit(track.halfWidth,Math.PI/2),`offset ${maxOffset} m`)
    }
  })
}
