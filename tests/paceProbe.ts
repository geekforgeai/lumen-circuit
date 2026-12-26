import { createCourse } from '../src/harbor.ts'
import { createDrive, type DriveInput, type Track } from '../src/drive.ts'

// Accept a previous build of the physics without depending on Drive's private fields.
type Driver = (track:Track, mode:'sport') => Pick<ReturnType<typeof createDrive>,
  'speed'|'s'|'offset'|'travelYaw'|'hit'|'step'>

/** Isolated harbor bends at the tail of a boost. Timing errors are in 60 Hz ticks. */
export function paceProbe(make:Driver=createDrive){
  const course=createCourse(), rows=[]
  const bends=course.segments.filter(b=>b.k)
  for(const [index,bend] of bends.entries())for(const speed of [68,82]){
    // Start 24 ticks before turn-in. Integrate the normal 13 m/s² coast-down
    // above top speed once, never overwrite position, orientation or speed mid-run.
    const approach=24, startSpeed=speed+13*approach/60
    const entry=(startSpeed+speed-13/60)*.5*approach/60
    const exit=entry+bend.distance, side=Math.sign(bend.k)
    const track={length:course.length,halfWidth:course.halfWidth,
      sample:(s:number)=>course.sample(bend.s-entry+s)}
    for(const error of [-9,-6,-3,0,3,6,9]){
      const d=make(track,'sport')
      d.speed=startSpeed
      // Press six ticks ahead of the tangent, plus the specified early/late error.
      const press=approach-6+error
      let steer=0, counter=-1, wide=0, inside=0, hit=false, entrySpeed=0
      for(let tick=0;d.s<exit+18;tick++){
        if(tick>360)throw new Error('Bend '+(index+1)+' did not finish')
        if(counter<0 && d.s>=exit-5)counter=tick
        if(counter>=0)steer=tick-counter<6?-side:0
        else if(tick===press)steer=side
        else if(tick>=approach+12 && tick%6===0){
          // Every 100 ms hold or release the direction key while keeping Shift.
          // Aim four metres inside the centre line, looking forty metres ahead.
          steer=side*(d.offset+40*d.travelYaw)<4 ? side : 0
        }
        const keys:DriveInput={throttle:true,brake:false,nitro:false,spray:false,
          steer,drift:tick>=press && (counter<0 || tick-counter<6)}
        d.step(keys)
        if(!entrySpeed && d.s>=entry)entrySpeed=d.speed
        wide=Math.max(wide,-side*d.offset)
        inside=Math.max(inside,side*d.offset)
        hit ||= d.hit>0
      }
      rows.push({corner:index+1,speed,error,entrySpeed,hit,wide,inside,
        exitOffset:Math.abs(d.offset),exitYaw:Math.abs(d.travelYaw)*180/Math.PI})
    }
  }
  return rows
}
