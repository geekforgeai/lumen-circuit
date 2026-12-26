import type { createCourse } from '../src/harbor.ts'
import type { createDrive, DriveInput } from '../src/drive.ts'
import { createLapDriver } from './lapDriver.ts'

/** Exercise the two long harbour bends with an extra same-side drift.
 * The ordinary lap driver still steers and times each corner exit. */
export function createRhythmDriver(track:ReturnType<typeof createCourse>) {
  const drive=createLapDriver(track)
  const longTurns=track.segments.filter(b=>b.k && b.distance>130)
  const gap=12 // 200 ms from lifting Shift to re-engaging it at 60 Hz
  let index=0, side=0, phase=-1
  return (d:ReturnType<typeof createDrive>):DriveInput=>{
    const keys=drive(d)
    const bend=longTurns[index]
    if(bend && d.s>=bend.s+.3*bend.distance){
      if(d.s>=bend.s+.6*bend.distance)index++
      else if(keys.drift && d.driftReady && d.drift*bend.k>0){
        side=Math.sign(bend.k)
        phase=0
        index++
      }
    }
    if(phase<0)return keys
    // Release, tap the first spray, then resume the same turn without a cut.
    const t=phase++
    if(t===gap)phase=-1
    return {...keys,steer:side,drift:t===gap,spray:t===2}
  }
}
