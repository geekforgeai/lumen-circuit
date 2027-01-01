import { COMPACT } from './compact-road.ts'
import { PLANE_ORIGIN } from './compact-track.ts'
import type { TrainingFrame } from './training-replay.ts'

// The rolling starts only set position and speed. From frame one, the same
// steering, braking and countersteer as on the open approach are required.
export const COMPACT_DRILL=4
export const RED_DRILL=5
export const entries=[
  {name:'内线',speed:160,x:8.8,f:-16.2},
  {name:'外线',speed:140,x:14.5,f:-3.9},
  {name:'自由',speed:180,x:COMPACT.startX,f:COMPACT.startF}
]
export const redEntries=[
  {name:'弯前',speed:160,x:-2.1,f:1},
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
// Each pair of curves follows a measured Snow Owl run from the marker
// through the apex to the straight. The two curves meet horizontally.
type Cubic=readonly [number,number,number,number,number,number]
type GuideBend={start:typeof entries[number],into:Cubic,out:Cubic}
export const compactBends:readonly GuideBend[]=[
  {
    start:entries[0],
    into:[8.8,6.46,7.88,-6.96,2.11,-6.96],
    out:[-2.38,-6.96,-2.1,.89,-2.1,3.95]
  },{
    start:entries[1],
    into:[14.5,-14.53,9.37,-27.84,-2.4,-27.84],
    out:[-10.11,-27.84,-13.33,-21.37,-13.33,-14.88]
  }
]

export function guidePath({start,into,out}:GuideBend,approach=34,finish=34,
  project=(x:number,y:number)=>[x,y]){
  const p=(x:number,y:number)=>project(x,y).join(' ')
  const curve=([a,b,c,d,e,f]:Cubic)=>`C${p(a,b)} ${p(c,d)} ${p(e,f)}`
  return `M${p(start.x,approach)}L${p(start.x,-start.f)}${curve(into)}${curve(out)}L${p(out[4],finish)}`
}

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
    <path d="${guidePath(compactBends[1])}" stroke="#48eeff" stroke-width="1.15"/>
    <path d="${guidePath(compactBends[0])}" stroke="#ffb34b" stroke-width="1" stroke-dasharray="1.8 1.3"/>
    <path d="M-15.33 26l2 3 2-3M12.5 15l2-3 2 3" stroke="#48eeff" stroke-width="1.15"/>
    <path d="M-3.7 27l1.6 2.5 1.6-2.5M7 8l1.5-2.5L10 8" stroke="#ffb34b" stroke-width="1"/>
    </g>
    <g id="redPaths">
      <path d="M1.6 4H3.5V24H1.6Z" fill="#ff526d" opacity=".32"/>
      <path d="M${startX} 35V${redBend.entry[1]}C${redBend.into.join(' ')}C${redBend.out.join(' ')}V35" stroke="#ff546a" stroke-width="1.08"/>
      <path d="M-3.23 10l1.13-1.7 1.13 1.7M1.42 18l1.13 1.7 1.13-1.7M-.5-9.16 1-8.15-.5-7.14" stroke-width=".83" stroke="#fff"/>
    </g>
    <text y="-15" text-anchor="middle" font-size="3.6" font-weight="900" fill="white">180°</text>
    <circle id="padStart" r="1.65" fill="#ffe34c" stroke="#062549" stroke-width=".65"/>
  </svg>`
