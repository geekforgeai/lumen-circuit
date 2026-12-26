import { createDrive, type Track } from '../src/drive.ts'
import { createCourse } from '../src/harbor.ts'

type Factory = (track:Track, mode:'sport') => Pick<ReturnType<typeof createDrive>,
  'speed'|'s'|'offset'|'drift'|'slipAngle'|'switchCount'|'step'|'hit'>

/**
 * Compare identical early entries with and without a short opposite tap.
 * The two tight bends turn in opposite directions. Positive distance and
 * angle point into the bend. Units are metres, degrees and metres/second.
 */
export function sideProbe(factory:Factory=createDrive){
  const course=createCourse(), bends=course.segments.filter(b=>b.k)
  const lead=18, checkpoint=lead+24
  const rows=[]
  for(const corner of [4,6]){
    const bend=bends[corner-1], side=Math.sign(bend.k)
    const track:Track={
      length:course.length,halfWidth:course.halfWidth,
      sample:s=>course.sample(bend.s-lead+s),
      glowSide:s=>course.glowSide(bend.s-lead+s),
    }
    function run(startTicks:number,tapTicks:number){
      const d=factory(track,'sport')
      d.speed=83
      let maxOffset=0, hit=false
      let crossing
      for(let tick=0;d.s<lead+bend.distance;tick++){
        if(tick>=300)throw new Error('Corner '+corner+' did not finish')
        const previous=d.s, offset=d.offset
        const tap=tick>=startTicks && tick<startTicks+tapTicks
        d.step({throttle:true,brake:false,steer:tap?-side:side,drift:true,nitro:tick===0,spray:false})
        maxOffset=Math.max(maxOffset,Math.abs(d.offset))
        hit ||= d.hit>0
        if(previous<checkpoint && d.s>=checkpoint){
          // Interpolate the line at the same station, then sample the
          // chassis and speed on the first tick across it.
          const t=(checkpoint-previous)/(d.s-previous)
          crossing={
            insideAt24:side*(offset+t*(d.offset-offset)),
            angleAt24:side*d.slipAngle*180/Math.PI,
            speedAt24:d.speed,
            recovered:!hit && d.switchCount===0 && side*d.drift>.5,
          }
        }
      }
      if(!crossing)throw new Error('Missing 24 m gate in corner '+corner)
      return {...crossing,maxOffset,hit}
    }
    const normal=run(0,0)
    for(const startTicks of [3,5]){
      const tapTicks=4
      rows.push({corner,startTicks,tapTicks,normal,corrected:run(startTicks,tapTicks)})
    }
  }
  return rows
}
