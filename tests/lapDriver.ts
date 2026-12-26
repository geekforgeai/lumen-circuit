import type { createCourse } from '../src/harbor.ts'
import type { createDrive, DriveInput } from '../src/drive.ts'

/** One lap of keyboard inputs. The caller owns the 60 Hz clock and the car. */
export function createLapDriver(track:ReturnType<typeof createCourse>) {
  const bends=track.segments.filter(c=>c.k)
  let tick=0, steer=0, exit=-1, side=0, nitroAt=-1, corner=0
  return (d:ReturnType<typeof createDrive>):DriveInput=>{
    const bend=bends[corner]
    const remaining=bend ? bend.s+bend.distance-d.s : Infinity
    const approaching=bend && d.s>=bend.s-6
    if(tick%5===0){
      const a=track.sample(d.s), b=track.sample(d.s+14)
      const curve=Math.atan2(a.tx*b.tz-a.tz*b.tx,a.tx*b.tx+a.tz*b.tz)
      const line=approaching ? Math.sign(bend.k)*2.5 : 0
      const aim=curve*.72-d.travelYaw+(line-d.offset)*.041
      steer=Math.abs(aim)>.024 ? Math.sign(aim) : 0
    }
    if(remaining<=7){
      side=Math.sign(bend.k)
      exit=tick
      // Alternate tank-first and first-spray-first on the longer straights.
      nitroAt=corner===0||corner===6 ? 18 : corner===3 ? 9 : -1
      corner++
    }
    const t=exit<0 ? Infinity : tick-exit
    tick++
    // Pull the nose back, lift Shift, then tap it once more.
    const drift=t<4 || (t>=8 && t<12) || (t>30 && !!approaching)
    return {
      throttle:true,brake:false,steer:t<4 ? -side : t<12 ? 0 : steer,drift,
      autoSpray:false,spray:t===12||t===24,nitro:t===nitroAt
    }
  }
}
