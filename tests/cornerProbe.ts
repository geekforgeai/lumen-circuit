import {createDrive, type DriveInput} from '../src/drive.ts'
import {createCourse} from '../src/harbor.ts'
import {createLapDriver} from './lapDriver.ts'

/** Delay the lap driver's keyboard inputs by up to 100 ms, leaving the throttle down.
 * Keep the same car across all eight bends so errors carry into the next turn. */
export function cornerProbe(make=createDrive){
  const track=createCourse(), bends=track.segments.filter(b=>b.k)
  const rows=[]
  for(let delay=0;delay<=6;delay++){
    const d=make(track,'sport'), drive=createLapDriver(track)
    const pending=Array<DriveInput>(delay).fill({
      throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false,
    })
    const hits:number[]=[], entries:number[]=[], exitYaw:number[]=[]
    let nearTicks=0
    for(let tick=0;d.lap===1;tick++){
      if(tick>=3600)throw new Error('Lap did not finish with '+delay+' ticks of input delay')
      const before=d.hit
      pending.push(drive(d))
      d.step(pending.shift()!)

      // Match the HUD's impact count. Also track time spent within 3 m of
      // either barrier, including light brushes that don't trigger a hit.
      if(d.hit>before)hits.push(Math.round(d.raceDistance))
      if(Math.abs(d.offset)>=track.halfWidth-3)nearTicks++
      const entry=bends[entries.length], exit=bends[exitYaw.length]
      if(entry && d.raceDistance>=entry.s)entries.push(d.speed*3.6)
      // Sample travel direction (degrees) on the straight 20 m after each
      // tangent, separately from the car body's remaining slip angle.
      if(exit && d.raceDistance>=exit.s+exit.distance+20)
        exitYaw.push(Math.abs(d.travelYaw)*180/Math.PI)
    }
    rows.push({delay,hits,nearTicks,entries,exitYaw,sprays:d.miniCount,time:d.lastLap})
  }
  return rows
}
