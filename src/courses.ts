import type { Scene } from 'three'
import type { CourseId } from './catalog.ts'
import { createHarbor, roadway } from './harbor.ts'
import { getCourse } from './track-layout.ts'
import { sea } from './course-water.ts'
import { capeScene } from './course-cape.ts'
import { portScene } from './course-port.ts'
import { bridgeScene } from './course-bridge.ts'
import { sakuraScene } from './course-sakura.ts'
import {citrusScene} from './course-citrus.ts'
import {bazaarScene} from './course-bazaar.ts'
import {frostScene} from './course-frost.ts'
import {neonScene} from './course-neon.ts'
import {skywayScene} from './course-skyway.ts'
import {hanamiScene} from './course-hanami.ts'
import {auroraScene} from './course-aurora.ts'
import {spineScene} from './course-spine.ts'
import {calderaScene} from './course-caldera.ts'

export {getCourse,type Circuit,type Divider} from './track-layout.ts'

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
