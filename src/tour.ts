import type {Frame,createCourse} from './harbor.ts'
import type {CourseId} from './catalog.ts'

export const tour = {
  citrus:{
    first:0,side:1,width:8,
    points:[[0,-171,128],[-52,-270,128],[-52,-367,122],[0,-466,122],
      [0,-645,132],[340,-645,132],[430,-400,110],[283,-222,113],
      [462,-55,116],[370,165,112],[0,165,112]]
  },
  bazaar:{
    first:0,side:-1,width:6.5,
    points:[[0,-159,88],[78,-250,83],[78,-344,82],[0,-435,85],
      [0,-613,86],[-197,-613,84],[-197,-814,85],[-507,-814,96],
      [-507,-483,83],[-317,-483,79],[-317,-286,84],[-541,-286,84],
      [-541,-101,82],[-285,-101,87],[-285,140,88],[0,140,93]]
  },
  frost:{
    first:3,side:1,width:6.3,
    points:[[0,-188,78],[148,-301,73],[0,-416,76],
      [0,-544,75],[-105,-644,73],[-105,-747,74],[0,-847,73],
      [0,-965,71],[-300,-965,76],[-256,-557,73],[-550,-716,72],
      [-512,-351,77],[-249,-458,73],[-313,-196,78],[-515,-62,71],
      [-310,155,78],[0,155,74]]
  },
  neon:{
    first:5,side:-1,width:5.8,
    points:[[0,-180,69],[157,-293,68],[-90,-415,68],[137,-537,68],[0,-636,69],
      [0,-730,64],[122,-820,62],[122,-922,61],[0,-1012,63],
      [0,-1125,64],[375,-1125,70],[208,-711,68],[649,-950,68],
      [306,-470,68],[657,-621,68],[649,-292,70],[335,-429,70],
      [496,-96,67],[202,-124,67],[438,161,70],[0,161,70]]
  }
} satisfies Partial<Record<CourseId,{first:number,side:1|-1,width:number,points:number[][]}>>
export type TourId=keyof typeof tour
export const touring=(id:CourseId):id is TourId=>Object.hasOwn(tour,id)
export function elevation(id:TourId,t:number){
  if(id==='frost')return 15*Math.cos(t-.1)+6*Math.sin(3*t+.9)+3*Math.cos(5*t)
  if(id==='neon')return 9*Math.cos(2*t-1.5)+7*Math.sin(4*t-.4)+3*Math.cos(7*t)
  return 0
}

// The outside road detours round a block in four tangent bends. The inside
// lane links the same two tangents directly. Both use one shared lap station
// for timing, but one metre of travel covers more stations on the short link.
export function makeShortcut(id:TourId,path:ReturnType<typeof createCourse>,height:(s:number)=>number){
  const {first,side,width}=tour[id]
  const start=path.segments[first*2+1].s
  const end=path.segments[(first+4)*2].s
  const a=path.sample(start),b=path.sample(end)
  const length=a.z-b.z,ratio=length/(end-start)
  const center=side*(10-width/2)
  const inner=side*(10-width),outer=inner-side*.72
  const split=(inner+outer)/2
  // A separate deck drops below the elevated outer road and meets it again.
  const level=(t:number)=>height(start+t/ratio)-(id==='neon'?10*Math.sin(Math.PI*t/length)**2:0)
  function sample(t:number):Frame{
    return {x:a.x+center,z:a.z-t,tx:0,tz:-1,y:level(t),grade:(level(t+1)-level(t-1))*.5}
  }
  return {start,end,ratio,length,width,center,side,sample,split,
    left:Math.min(inner,outer),right:Math.max(inner,outer)}
}
export type Shortcut=ReturnType<typeof makeShortcut>
export function onShortcut(c:Shortcut|undefined,s:number,offset:number){
  return !!c && s>=c.start && s<=c.end && (offset-c.split)*c.side>0
}
