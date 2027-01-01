import type { Circuit } from './courses.ts'
import { COMPACT } from './compact-road.ts'

// Keep s positive for the existing replay interpolator. Both directions
// share this Cartesian frame, even alongside the 1 m median.
export const PLANE_ORIGIN=200
export function createCompactTrack(redLine=false):Circuit & {compact:true,redLine:boolean,laneWidth:number} {
  return {
    compact:true,redLine,length:400,halfWidth:COMPACT.halfWidth,segments:[],
    laneWidth:redLine ? -COMPACT.gateX-COMPACT.gateRadius-COMPACT.dividerRadius : 2*COMPACT.halfWidth,
    sample:(s:number)=>({x:s-PLANE_ORIGIN,z:0,tx:1,tz:0,y:0,grade:0}),
    glowSide:()=>0,height:()=>0,divider:undefined,shortcut:undefined
  }
}
