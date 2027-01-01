import assert from 'node:assert/strict'
import test from 'node:test'
import {createDrive,createLegacyDrive, wallLimit} from '../src/drive.ts'
import {getCourse} from '../src/track-layout.ts'

// One-based corner numbers. Lead and trim are metres before entry and exit.
// R2 re-presses Shift in each bend. R3–R10 hold Shift from entry through the
// reversal and release only the direction key between the two bends. preview uses shorter
// Shift presses through the wide arcs, then holds Shift across the switch.
const pairs=[
  {id:'frost',corner:10,lead:0,
    R2:{trim:28,neutralTicks:116,regripTick:105},R3:{trim:20,neutralTicks:91},R4:{lead:0,trim:24,neutralTicks:97},R5:{lead:0,trim:29,neutralTicks:107},
    R6:{lead:-6,trim:29,neutralTicks:109},R7:{lead:-10,trim:28,neutralTicks:110},R10:{lead:-7,trim:28,neutralTicks:110},
    preview:{lead:-2,trim:16,neutralTicks:80,press:16}},
  {id:'neon',corner:12,lead:4,
    R2:{trim:26,neutralTicks:68,regripTick:133},R3:{trim:16,neutralTicks:37},R4:{lead:2,trim:20,neutralTicks:45},R5:{lead:1,trim:25,neutralTicks:54},
    R6:{lead:-1,trim:24,neutralTicks:55},R7:{lead:0,trim:24,neutralTicks:56},R10:{lead:0,trim:24,neutralTicks:56},
    preview:{lead:3,trim:24,neutralTicks:56,press:18}},
  {id:'neon',corner:18,lead:6,
    R2:{trim:16,neutralTicks:36,regripTick:105},R3:{trim:5,neutralTicks:7},R4:{lead:2,trim:7,neutralTicks:11},R5:{lead:2,trim:11,neutralTicks:21},
    R6:{lead:-2,trim:11,neutralTicks:22},R7:{lead:0,trim:14,neutralTicks:31},R10:{lead:0,trim:14,neutralTicks:31},
    preview:{lead:3,trim:16,neutralTicks:31,press:18}}
] as const
const holdShift=(tick:number,lift:number)=>tick<lift || tick>=lift+4

for(const pair of pairs)for(const version of ['R2','R3','R4','R5','R6','R7','R10','preview'] as const){
  const {id,corner}=pair
  const lead=version!=='R2'&&version!=='R3'?pair[version].lead:pair.lead
  const {trim,neutralTicks}=pair[version]
  const legacy=version==='R2'
  const current=version==='preview'
  const press=pair.preview.press
  const feather=(tick:number)=>tick%(press+10)<press
  const technique=current?'preview feathered Shift':legacy?'R2 regrip':version+' held Shift'
  test(`Snow Owl links two opposing drifts through ${id} corners ${corner} and ${corner+1} (${technique})`,()=>{
    const track=getCourse(id)
    const [first,second]=track.segments.filter(b=>b.k).slice(corner-1,corner+1)
    const side=Math.sign(first.k)
    assert.equal(Math.sign(second.k),-side)
    const end=second.s+second.distance
    const offsets=version!=='R2'&&version!=='R3'?[-5,-4,-3,-2,-1,0,1,2,3,4,5]:legacy?[-2,0,2]:[-2,-1,0,1,2]
    for(const delta of offsets){
      const d=current?createDrive(track,'deep',62,version):createLegacyDrive(track,'deep',62,version)
      d.practiceGrid(first.s-lead,180)
      let neutral=0,reverse=0,peakIn=0,peakOut=0,arcIn=0,arcOut=0,maxOffset=0
      for(let tick=0;tick<650 && d.s<end;tick++){
        let steer=0,drift=true
        if(d.s<first.s+first.distance-trim){
          steer=side
          if(legacy)drift=holdShift(tick,65)
          if(current)drift=feather(tick)
        }else if(neutral<neutralTicks+delta)neutral++
        else if(d.s<end-15){
          steer=-side
          if(legacy)drift=holdShift(reverse++,pair.R2.regripTick)
          if(current)drift=feather(reverse++)
        }else drift=false
        d.step({throttle:true,brake:false,steer,drift,nitro:false,spray:false})
        assert.equal(d.hit,0,`contact at ${d.s} m, timing offset ${delta}`)
        if(current){
          assert.ok(!d.brushing)
          assert.ok(d.speed*3.6>160,`speed fell to ${d.speed*3.6} km/h`)
        }
        maxOffset=Math.max(maxOffset,Math.abs(d.offset))
        if(d.s<first.s+first.distance){
          peakIn=Math.max(peakIn,side*d.slipAngle)
          arcIn=Math.max(arcIn,d.driftTurn)
        }
        if(d.s>=second.s){
          peakOut=Math.max(peakOut,-side*d.slipAngle)
          if(d.switchCount)arcOut=Math.max(arcOut,d.driftTurn)
        }
      }
      assert.ok(d.s>=end)
      assert.equal(d.switchCount,1)
      // Both turns must rotate the travel vector by over 100° even though
      // the body remains within 60° of the direction of travel.
      if(version==='R7'||version==='R10'||current)assert.ok(Math.min(arcIn,arcOut)>100*Math.PI/180)
      for(const peak of [peakIn,peakOut]){
        if(version==='R7'||version==='R10'||current)assert.ok(peak>.9 && peak<Math.PI/3,`peak ${peak} rad`)
        else if(version==='R6')assert.ok(peak>1.2 && peak<1.4,`peak ${peak} rad`)
        else if(version==='R5')assert.ok(peak>1.38 && peak<Math.PI/2,`peak ${peak} rad`)
        else assert.ok(Math.abs(peak-Math.PI)<1e-6,`peak ${peak} rad`)
      }
      // Broadside is the widest the car can be, even between sample points.
      assert.ok(maxOffset<wallLimit(track.halfWidth,Math.PI/2),`offset ${maxOffset} m`)
    }
  })
}
