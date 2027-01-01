import type { createCourse } from '../src/harbor.ts'
import type { createDrive, DriveInput } from '../src/drive.ts'
import { onShortcut, type Shortcut } from '../src/tour.ts'

/** One lap of keyboard inputs. The caller owns the 60 Hz clock and the car. */
export function createLapDriver(track:ReturnType<typeof createCourse> & {shortcut?:Shortcut}) {
  let bends=track.segments.filter(c=>c.k)
  const fork=track.shortcut
  let bypass=false
  let tick=0, steer=0, exit=-1, side=0, nitroAt=-1, corner=0
  let held=0, lastYaw=0
  return (d:ReturnType<typeof createDrive>):DriveInput=>{
    // Once on the straight shortcut, skip the main-road bends and their jets.
    const inside=fork && onShortcut(fork,d.s,d.offset)
    if(inside && !bypass){
      bends=bends.filter(b=>b.s<fork.start || b.s>=fork.end-1e-6)
      bypass=true
    }
    const bend=bends[corner]
    const remaining=bend ? bend.s+bend.distance-d.s : Infinity
    const deep=d.profile==='deep'
    const approaching=bend && d.s>=bend.s-(deep?9:6)
    if(deep || tick%5===0){
      const a=track.sample(d.s), b=track.sample(d.s+14)
      const curve=inside ? 0 : Math.atan2(a.tx*b.tz-a.tz*b.tx,a.tx*b.tx+a.tz*b.tz)
      const lane=fork && d.s>=fork.start && d.s<fork.end ? (inside?fork.center:-1.6*fork.side) : 0
      // The high-angle profile keeps rotating on a lift. Anticipate a
      // few ticks of residual yaw before sending another steering tap.
      const yaw=d.travelYaw+(deep ? 5*(d.travelYaw-lastYaw) : 0)
      lastYaw=d.travelYaw
      const line=lane+(!deep && approaching ? Math.sign(bend.k)*2.5 : 0)
      const aim=curve*.72-yaw+(line-d.offset)*(deep?.012:.041)
      steer=Math.abs(aim)>(deep?.05:.024) ? Math.sign(aim) : 0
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
    const sweeping=deep && t>30 && approaching
    let drift=t<4 || (t>=8 && t<12) || (t>30 && !!approaching)
    // A held direction and Shift now mean a tight U-turn. On sweeping
    // bends lift Shift briefly after about a third of a second. In
    // the last ~0.6 s ease the wheel instead, preserving the exit pull.
    let wheel=steer
    if(sweeping && held>=19){
      if(remaining>7+35*d.speed/60){
        drift=false
        if(held>=21)held=0
      }else wheel=0
    }
    held=sweeping ? (wheel ? held+1 : Math.max(0,held-3)) : 0
    return {
      throttle:true,brake:false,steer:t<4 ? -side : t<12 ? 0 : wheel,drift,
      autoSpray:false,spray:t===12||t===24,nitro:t===nitroAt
    }
  }
}
