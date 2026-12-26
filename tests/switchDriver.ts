import type { createCourse } from '../src/harbor.ts'
import type { createDrive, DriveInput } from '../src/drive.ts'
import { createLapDriver } from './lapDriver.ts'

/** Short right-to-left slalom on the starting straight, then the usual lap. */
export function createSwitchDriver(track:ReturnType<typeof createCourse>) {
  const drive=createLapDriver(track)
  const right=22, left=30
  let tick=0
  return (d:ReturnType<typeof createDrive>):DriveInput=>{
    const keys=drive(d)
    if(d.s<18 || tick>=right+left)return keys
    // Keep Shift down across the change. Tap the stored jet on left tick 14.
    const t=tick++-right
    return {...keys,drift:true,steer:t<0?1:-1,spray:t===13}
  }
}
