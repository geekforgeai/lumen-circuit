import { COMPACT } from './compact-road.ts'
import { PLANE_ORIGIN } from './compact-track.ts'
import type { TrainingFrame } from './training-replay.ts'

// The rolling starts only set position and speed. From frame one, the same
// steering, braking and countersteer as on the open approach are required.
export const COMPACT_DRILL=4
export const RED_DRILL=5
export const entries=[
  {name:'内线',speed:95,x:12.1,f:-6},
  {name:'外线',speed:110,x:14.5,f:7},
  {name:'自由',speed:180,x:COMPACT.startX,f:COMPACT.startF}
]
export const redEntries=[
  {name:'弯前',speed:160,x:-2.1,f:1.45},
  {name:'全程',speed:150,x:-2.1,f:-30},
  {name:'挑战',speed:180,x:-2.1,f:-30}
]
export const compactEntry=(speed:number,red=false)=>
  red ? redEntries.find(e=>e.speed===speed)??redEntries[0] : entries.find(e=>e.speed===speed)??entries[2]
export const entryS=(speed:number,red=false)=>PLANE_ORIGIN+compactEntry(speed,red).f

// Frame zero seeds the rolling start before the first input. Measure the
// apex from velocity crossing 90°, independent of the nose and the camera.
type RedSample=Pick<TrainingFrame,'time'|'input'|'sliding'|'travelYaw'|'speed'|'hit'>
export function redRunSummary(frames:readonly RedSample[]){
  let entry:number|undefined,apex:number|undefined
  let brake=false,fullThrottle=true
  const km=(speed:number)=>Math.round(speed*3.6)
  for(let i=1;i<frames.length;i++){
    const a=frames[i-1],b=frames[i]
    brake ||= b.input.brake
    fullThrottle &&= b.input.throttle
    if(entry===undefined && b.sliding)entry=km(a.speed)
    if(entry!==undefined && apex===undefined && a.travelYaw<Math.PI/2 && b.travelYaw>=Math.PI/2 && !b.hit){
      const t=(Math.PI/2-a.travelYaw)/(b.travelYaw-a.travelYaw)
      apex=km(a.speed+(b.speed-a.speed)*t)
    }
  }
  // A long, stalled attempt may have rolled past the replay buffer.
  const pedals=brake?'有刹车':frames.length<2 || frames[0].time>0?'记录不全':
    fullThrottle?'全油门 · 零刹车':'松过油门 · 零刹车'
  return {entry,apex,pedals}
}

// Shared by the diagram and road paint only. The car is never steered
// towards the guide. Positive canvas Y points back along the exit.
const startX=redEntries[0].x
const exitX=(COMPACT.dividerRadius+COMPACT.halfCar+COMPACT.redMaxX)/2
export const redBend={
  entry:[startX,-4.4],
  into:[startX,-6.55,-1.23,-8.15,.3,-8.15],
  out:[1.87,-8.15,exitX,-6.7,exitX,-4.05]
} as const

// Plan view in metres, with -F down the page. Include the full 20 m channel.
export const padMap=`
  <svg id="padMap" viewBox="-26 -36 52 72" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-label="右侧入弯，橙色穿内线窄道，蓝色走外线">
    <path d="M-20.5 35V-13a20.5 20.5 0 0 1 41 0V35" fill="#255383" stroke="#9ed4ff" stroke-width=".55"/>
    <path d="M-4 -16.3H4" stroke="#041939" stroke-width="8.6"/>
    <path d="M0 0V35" stroke="#cde9ff" stroke-width="1"/>
    <path d="M-4.35 4V24" stroke="#ffb65c" stroke-width="1.3"/>
    <g id="classicPaths">
    <path d="M14.5 34V-11.2C14.5-21.2 8-27.82 0-27.82C-7.55-27.82-13.26-22.2-13.26-14.2V34" stroke="#48eeff" stroke-width="1.15"/>
    <path d="M12.1 34V2.2C12.1-3.55 9.05-6.98 5.09-6.98C.9-6.98-2.1-4-2.1 3V34" stroke="#ffb34b" stroke-width="1" stroke-dasharray="1.8 1.3"/>
    <path d="M-17 26l2 3 2-3M13 5l2-3 2 3" stroke="#48eeff" stroke-width="1.15"/>
    <path d="M-3.7 27l1.6 2.5 1.6-2.5M10 8l1.5-2.5L13 8" stroke="#ffb34b" stroke-width="1"/>
    </g>
    <g id="redPaths">
      <path d="M1.6 4H3.5V24H1.6Z" fill="#ff526d" opacity=".32"/>
      <path d="M${startX} 35V${redBend.entry[1]}C${redBend.into.join(' ')}C${redBend.out.join(' ')}V35" stroke="#ff546a" stroke-width="1.08"/>
      <path d="M-3.23 10l1.13-1.7 1.13 1.7M1.42 18l1.13 1.7 1.13-1.7M-.5-9.16 1-8.15-.5-7.14" stroke-width=".83" stroke="#fff"/>
    </g>
    <text y="-15" text-anchor="middle" font-size="3.6" font-weight="900" fill="white">180°</text>
    <circle id="padStart" r="1.65" fill="#ffe34c" stroke="#062549" stroke-width=".65"/>
  </svg>`
