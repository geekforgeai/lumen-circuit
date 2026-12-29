import type {PerspectiveCamera} from 'three'
import type {Track} from './drive'
import type {FinishFrame} from './finish-take'
import type {Pose} from './traffic'
import {medalTicks,medalTime} from './medal.ts'

// Spend only the opening part of the existing three seconds on the grid.
// No new animation clock or delayed start, even when a frame is dropped.
export function gridProgress(count:number){
  return count>1.6&&count<=3?(3-count)/1.4:undefined
}

function aim(camera:PerspectiveCamera,track:Track,q:Pose,side:number,lead:number,
  height:number,target:number,fov:number,shift:number,focus=.81){
  const p=track.sample(q.s,q.offset)
  const lane=Math.min(track.halfWidth-1,Math.max(1-track.halfWidth,q.offset+side))
  const cp=track.sample(q.s+lead,lane)
  camera.position.set(cp.x-cp.tz*lane,(cp.y??0)+height,cp.z+cp.tx*lane)
  // Slightly widen on squarer screens. Only turn the lens, never move the
  // camera through a barrier to make room for the personal best caption.
  camera.fov=fov/Math.min(1,Math.max(.63,camera.aspect/1.78))
  camera.updateProjectionMatrix()
  camera.lookAt(p.x-p.tz*q.offset+p.tx*target,
    (p.y??0)+(q.airHeight??0)+focus,p.z+p.tx*q.offset+p.tz*target)
  if(shift)camera.rotateY(-Math.atan(shift*Math.tan(camera.fov*Math.PI/360)*camera.aspect))
}

export function gridCamera(camera:PerspectiveCamera,track:Track,q:Pose,progress:number){
  const t=progress*progress*(3-2*progress)
  aim(camera,track,q,4.05-1.18*t,3.76+1.28*t,.45+.27*t,.8-.42*t,32.5+2*t,.13)
}

export function finishCamera(camera:PerspectiveCamera,track:Track,frame:FinishFrame,record:boolean){
  const {player:q,t,side}=frame
  if(!record){
    aim(camera,track,q,side*5.85,6.6-t*4.55,1.34+.52*(1-t),.55,36-3*t,0)
    return
  }
  // Retain the open side chosen for this take throughout the tracking pan.
  // The wider record shot leaves room for text on the right at the stripe.
  aim(camera,track,q,side*6.15,6.2-2.2*t,1.68-.27*t,.05,35.6+1.2*t,.27,1.08)
}

export function recordCaption(time?:number,previous?:number){
  if(!time||time<=0||!Number.isFinite(time))return
  const prior=previous&&previous>0&&Number.isFinite(previous)?previous:0
  const ticks=medalTicks(prior)-medalTicks(time)
  if(prior&&ticks<=0)return
  return {
    title:prior?'刷新个人纪录':'首次完赛',
    time:medalTime(time),
    delta:ticks>0?'快了 '+(ticks/100).toFixed(2)+' 秒':''
  }
}

export function createRaceFilm(app:HTMLElement,shot:HTMLElement){
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  const grid=document.createElement('div')
  grid.id='gridShot'
  grid.hidden=true
  grid.innerHTML=`<div aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    <button type="button" id="skipGrid" aria-label="跳过起跑特写">跳过 <svg><use href="#chevrons"/></svg></button>`
  // The skip target belongs outside the driving surface and its touch hit test.
  app.append(grid)
  function skip(){
    if(grid.hidden)return
    grid.hidden=true
    app.classList.remove('gridPan')
  }
  grid.querySelector('button')!.onclick=skip
  const record=document.createElement('div')
  record.id='shotRecord'
  record.hidden=true
  record.innerHTML=`<div><svg aria-hidden="true"><use href="#trackIcon"/></svg><span></span></div><b></b><strong></strong>`
  shot.prepend(record)
  return {
    begin(){
      if(reduce.matches||document.hidden)return
      grid.hidden=false
      app.classList.add('gridPan')
    },
    active:()=>!grid.hidden,
    skip,
    progress(count:number){
      if(grid.hidden)return
      const progress=reduce.matches?undefined:gridProgress(count)
      if(progress===undefined)skip()
      return progress
    },
    showRecord(time?:number,previous?:number){
      const caption=recordCaption(time,previous)
      record.hidden=!caption
      shot.classList.toggle('newBest',!!caption)
      if(!caption)return
      record.querySelector('span')!.textContent=caption.title
      record.querySelector('b')!.textContent=caption.time
      record.querySelector('strong')!.textContent=caption.delta
    },
    hasRecord:()=>!record.hidden
  }
}
