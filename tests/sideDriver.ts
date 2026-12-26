import type {createCourse} from '../src/harbor.ts'
import type {createDrive,DriveInput} from '../src/drive.ts'
import {createLapDriver} from './lapDriver.ts'

/** Exercise an early feint on opposite bends, then tap both jets before lifting. */
export function createSideDriver(track:ReturnType<typeof createCourse>){
  const drive=createLapDriver(track)
  const bends=track.segments.filter(seg=>seg.k)
  const targets=[bends[3],bends[5]]
  let index=0, tick=0, tapped=0, exit=0
  return (d:ReturnType<typeof createDrive>):DriveInput=>{
    const keys=drive(d),bend=targets[index]
    // Use the two buffered taps instead of the usual cut and later presses.
    if(exit){
      exit--
      return {...keys,drift:false,spray:false}
    }
    if(!bend || d.s<bend.s-18)return keys
    const direction=Math.sign(bend.k), remaining=bend.s+bend.distance-d.s
    if(remaining<=7){
      index++
      tick=tapped=0
      exit=25
      return keys
    }
    const phase=tick++
    if(phase<16)return {...keys,drift:true,steer:phase>=5&&phase<9?-direction:direction}
    if(remaining<=7+d.speed*.095 && d.doubleReady){
      const edge=tapped++
      return {...keys,steer:direction,spray:edge===0||edge===3}
    }
    return keys
  }
}
