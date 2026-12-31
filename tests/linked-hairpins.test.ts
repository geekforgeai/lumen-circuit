import assert from 'node:assert/strict'
import test from 'node:test'
import {createDrive, createLegacyDrive, wallLimit} from '../src/drive.ts'
import {getCourse} from '../src/track-layout.ts'

// One-based corner numbers. Lead and trim are metres before entry and exit.
// R2 re-presses Shift in each bend. R3 and R4 hold Shift from entry through the
// reversal and releases only the direction key between the two bends.
const pairs=[
  {id:'frost',corner:10,lead:0,
    R2:{trim:28,neutralTicks:116,regripTick:105},R3:{trim:20,neutralTicks:91},R4:{lead:0,trim:24,neutralTicks:97}},
  {id:'neon',corner:12,lead:4,
    R2:{trim:26,neutralTicks:68,regripTick:133},R3:{trim:16,neutralTicks:37},R4:{lead:2,trim:20,neutralTicks:45}},
  {id:'neon',corner:18,lead:6,
    R2:{trim:16,neutralTicks:36,regripTick:105},R3:{trim:5,neutralTicks:7},R4:{lead:2,trim:7,neutralTicks:11}}
] as const
const holdShift=(tick:number,lift:number)=>tick<lift || tick>=lift+4

for(const pair of pairs)for(const version of ['R2','R3','R4'] as const){
  const {id,corner}=pair
  const lead=version==='R4'?pair.R4.lead:pair.lead
  const {trim,neutralTicks}=pair[version]
  const legacy=version==='R2'
  test(`Snow Owl links two 180° slides through ${id} corners ${corner} and ${corner+1} (${legacy?'R2 regrip':version+' held Shift'})`,()=>{
    const track=getCourse(id)
    const [first,second]=track.segments.filter(b=>b.k).slice(corner-1,corner+1)
    const side=Math.sign(first.k)
    assert.equal(Math.sign(second.k),-side)
    const end=second.s+second.distance
    const offsets=version==='R4'?[-5,-4,-3,-2,-1,0,1,2,3,4,5]:legacy?[-2,0,2]:[-2,-1,0,1,2]
    for(const delta of offsets){
      const d=version==='R4'?createDrive(track,'deep',62):createLegacyDrive(track,'deep',62,version)
      d.practiceGrid(first.s-lead,180)
      let neutral=0,reverse=0,peakIn=0,peakOut=0,maxOffset=0
      for(let tick=0;tick<650 && d.s<end;tick++){
        let steer=0,drift=true
        if(d.s<first.s+first.distance-trim){
          steer=side
          if(legacy)drift=holdShift(tick,65)
        }else if(neutral<neutralTicks+delta)neutral++
        else if(d.s<end-15){
          steer=-side
          if(legacy)drift=holdShift(reverse++,pair.R2.regripTick)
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
