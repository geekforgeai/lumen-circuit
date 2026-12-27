import type { Scene } from 'three'
import type { CourseId } from './catalog.ts'
import { createCourse, createHarbor, roadway } from './harbor.ts'
import { sea } from './course-water.ts'
import { capeScene } from './course-cape.ts'
import { portScene } from './course-port.ts'
import { bridgeScene } from './course-bridge.ts'
import { sakuraScene } from './course-sakura.ts'
import {tour, touring, elevation, makeShortcut, onShortcut} from './tour.ts'
import {citrusScene} from './course-citrus.ts'
import {bazaarScene} from './course-bazaar.ts'
import {frostScene} from './course-frost.ts'
import {neonScene} from './course-neon.ts'
import {skywayScene} from './course-skyway.ts'
import {hanamiScene} from './course-hanami.ts'
import {auroraScene} from './course-aurora.ts'
import {spineScene} from './course-spine.ts'
import {calderaScene} from './course-caldera.ts'

// Control points are intersections of consecutive tangent lines with their
// fillet radii in metres. The start and the final approach both face north.
const routes = {
  cape: [
    [0,-318,68],[-242,-10,71],[-320,-385,80],[-620,-385,95],[-620,-200,75],
    [-484,-112,76],[-624,28,75],[-563,188,88],[-170,156,80],[0,176,76],
  ],
  port: [
    [0,-260,90],[342,-260,80],[342,-515,80],[668,-515,84],
    [668,-72,77],[482,-72,72],[482,150,75],[0,150,94],
  ],
  bridge: [
    [0,-210,134],[145,-365,132],[145,-852,118],[467,-852,124],[467,-607,149],
    [343,-344,176],[462,-124,160],[433,102,96],[0,228,118],
  ],
  sakura: [
    [0,-229,69],[195,-229,68],[74,-624,70],[439,-271,69],[393,-799,71],
    [607,-482,69],[813,-596,69],[828,-160,69],[603,-285,69],[450,137,70],
    [294,-155,68],[177,74,64],[0,132,69],
  ],
}

export type Divider={start:number,end:number,left:number,right:number}
const cloudJump={start:155,end:207,height:8.5}
export function getCourse(id:CourseId) {
  const path = createCourse(id==='harbor'?undefined:touring(id)?tour[id].points:routes[id])
  // Only the displayed road climbs. Distance along its horizontal projection
  // stays the shared coordinate for steering physics, opponents and ghosts.
  function height(s:number){
    if(id==='skyway'){
      // The pitched last 29 m lift the take-off lip. Continue a smooth
      // reference grade across the gap for vehicle attitude and replays.
      const u=((s%path.length)+path.length)%path.length
      const k=(u-cloudJump.start+29)/78
      const lip=k>0 && k<1 ? 2.2*Math.sin(Math.PI*k)**2 : 0
      return elevation(id,u*2*Math.PI/path.length)+lip
    }
    if(touring(id))return elevation(id,s*2*Math.PI/path.length)
    if(id==='sakura'){
      const t=s*2*Math.PI/path.length
      return 18.5*Math.sin(t-1.2)+5.8*Math.sin(2*t+.8)-4*Math.sin(4*t-.4)
    }
    if(id!=='cape')return 0
    const t=(s+180)*2*Math.PI/path.length
    return 16*Math.sin(t-.32)+7.5*Math.sin(2*t-.5)+4.7*Math.sin(4*t-.9)
  }
  const shortcut=touring(id)?makeShortcut(id,path,height):undefined
  const divider:Divider|undefined = id==='port'?{start:130,end:267,left:1.55,right:3.15}:shortcut
  function sample(s:number,offset=0){
    if(shortcut && onShortcut(shortcut,s,offset)){
      const p=shortcut.sample((s-shortcut.start)*shortcut.ratio)
      return {...p,x:p.x-shortcut.center}
    }
    if(!shortcut && id!=='sakura' && id!=='cape')return path.sample(s)
    return {...path.sample(s),y:height(s),grade:(height(s+1)-height(s-1))/2}
  }
  const launch=id==='skyway'?{launch:cloudJump}:undefined
  return {...path,sample,height,divider,shortcut,...launch}
}

export type Circuit=ReturnType<typeof getCourse>

const scenery={
  cape:capeScene,port:portScene,bridge:bridgeScene,sakura:sakuraScene,
  citrus:citrusScene,bazaar:bazaarScene,frost:frostScene,neon:neonScene,
  hanami:hanamiScene,aurora:auroraScene,skyway:skywayScene,caldera:calderaScene,spine:spineScene
}

export function buildCourse(scene:Scene,id:CourseId) {
  const route=getCourse(id)
  if(id==='harbor')return {...route,...createHarbor(scene,route)}
  roadway(scene,route,id)
  const water=id==='skyway'||id==='caldera'||id==='spine'?undefined:sea(scene,id==='sakura'?'cape':id)
  const animate=scenery[id](scene,route)
  return {...route,update:(seconds:number)=>{water?.(seconds);animate?.(seconds)}}
}
