export const touchKeys = ['ArrowLeft', 'ArrowRight', 'KeyS', 'ShiftLeft', 'spray', 'KeyE'] as const
export type TouchKey = typeof touchKeys[number]
export type Hand = 'left' | 'right'
type Point = { x:number, y:number }
type Placement = Point & { scale:number }
type Button = Placement & { size:number }
export type TouchLayout = Partial<Record<TouchKey, Placement>> & {transparency?:number}
export type TouchGeometry = Record<TouchKey, Button>
export type TouchViewport = {
  width:number, height:number, left?:number, right?:number, top?:number, bottom?:number
}

const clamp = (n:number, min:number, max:number) => Math.max(min, Math.min(max, n))
const minScale = 0.8, maxScale = 1.4

export function touchViewport(surface?:HTMLElement):TouchViewport {
  const root = document.documentElement
  const css = getComputedStyle(root)
  const inset = (edge:string) => parseFloat(css.getPropertyValue('--safe-'+edge)) || 0
  // During rotation innerWidth can still be the portrait width after the HUD
  // has gone landscape. Measure both axes from the buttons' containing block.
  // The race is hidden while editing, when the editor fills the root instead.
  const race = surface??document.getElementById?.('race')
  const {clientWidth,clientHeight} = race?.clientWidth && race.clientHeight ? race : root
  const measured = clientWidth>0 && clientHeight>0
  return {
    width:measured?clientWidth:window.innerWidth, height:measured?clientHeight:window.innerHeight,
    left:inset('left'), right:inset('right'), top:inset('top'), bottom:inset('bottom'),
  }
}

// Store only edited buttons. Untouched buttons keep their edge anchors when
// the browser bars appear, the screen rotates, or the safe area changes.
export function parseLayout(raw:unknown):TouchLayout {
  const layout:TouchLayout = {}
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) return layout
  const alpha=(raw as TouchLayout).transparency
  if (Object.hasOwn(raw,'transparency') && typeof alpha==='number' && alpha>0 && alpha<=65 && alpha%5===0)
    layout.transparency=alpha
  for (const key of touchKeys) {
    if (!Object.hasOwn(raw,key)) continue
    const entry = (raw as TouchLayout)[key]
    if (!entry) continue
    const {x,y,scale} = entry
    if ([x,y,scale].every(Number.isFinite) && x>=0 && x<=1 && y>=0 && y<=1 &&
        scale>=minScale && scale<=maxScale) layout[key]={x,y,scale}
  }
  return layout
}

// The HUD preview is for guidance only. Never move a player's saved keys
// to make room for the instruments, even on a smaller screen.
export type HudZone={name:string,x:number,y:number,width:number,height:number}

export function hudZones({width:w,height:h,right=0,top=0,bottom=0}:TouchViewport,rem:number):HudZone[]{
  const base=h-Math.max(h*.03,bottom)
  // Match the touch HUD's anchors and transforms in style.css. These
  // envelopes include the corners of the skewed speed and nitro readouts.
  return [
    {name:'时速表',x:w*.75-12.42*rem,y:base-5.1*rem,width:13.5*rem,height:5.1*rem},
    {name:'氮气条',x:w*.43-14*rem,y:base-2.6*rem,width:28*rem,height:2.3*rem},
    {name:'小地图',x:w-Math.max(w*.026,right)-14*rem,y:Math.max(h*.032,top)+4.44*rem,
      width:14*rem,height:8.4*rem},
  ]
}

export function overlapsHud(button:Button,zone:HudZone){
  const {x,y,width,height}=zone
  const dx=button.x-clamp(button.x,x,x+width)
  const dy=button.y-clamp(button.y,y,y+height)
  return dx*dx+dy*dy<(button.size/2)**2
}

// Coordinates are relative to the usable play area in the left-hand layout.
// Mirror the steering pair as a group so the arrows keep their reading order.
function slot(key:TouchKey, hand:Hand):TouchKey {
  if (hand==='right') {
    if (key==='ArrowLeft') return 'ArrowRight'
    if (key==='ArrowRight') return 'ArrowLeft'
  }
  return key
}

function frame({width,height,left=0,right=0,top=0,bottom=0}:TouchViewport) {
  const toolbar = clamp(height*.2,64,88)
  const hud = Math.min(width*.15,height*.28)
  const x0=left+5, x1=width-right-5, y0=top+Math.max(toolbar,hud), y1=height-bottom-5
  const gap=clamp(height*.025,8,11), rowGap=16
  const limit=Math.max(1,Math.min((x1-x0-gap*3)/4,(y1-y0-rowGap)/2))
  const large=Math.min(limit,clamp(height*.175,56,72))
  const small=Math.min(limit,clamp(height*.155,54,64))
  const outer=Math.max(width*.03,5)
  const first=Math.max(x0,outer)+large/2, last=Math.min(x1,width-outer)-large/2
  const low=Math.min(y1,height*.94)-large/2
  const high=low-(large+small)/2-rowGap
  const step=large+gap
  const defaults:Record<TouchKey,Point> = {
    ArrowLeft:{x:first,y:low}, ArrowRight:{x:first+step,y:low},
    KeyS:{x:last-step,y:low}, ShiftLeft:{x:last,y:low},
    spray:{x:last-step,y:high}, KeyE:{x:last,y:high},
  }
  const size = (key:TouchKey,scale:number) =>
    Math.min(limit,Math.max(48,(key==='KeyE'||key==='spray'?small:large)*scale))
  return {x0,x1,y0,y1,defaults,size}
}

// A dragged button may slide around a neighbour, but must never move it.
// Check the requested point first. On collision, sample the boundary of
// each exclusion circle to find a nearby open position, including at edges.
function fit(area:ReturnType<typeof frame>, target:Button, fixed:Button[]):Button|undefined {
  const r=target.size/2
  const x=clamp(target.x,area.x0+r,area.x1-r)
  const y=clamp(target.y,area.y0+r,area.y1-r)
  const spacing = (b:Button) => r+b.size/2+4
  const free = (u:number,v:number) => fixed.every(b=>Math.hypot(u-b.x,v-b.y)>=spacing(b)-1e-6)
  if (free(x,y)) return {...target,x,y}
  let best:Button|undefined, distance=Infinity
  for (const b of fixed) {
    const start=Math.atan2(y-b.y,x-b.x)
    for (let i=0;i<32;i++) {
      const angle=start+i*Math.PI/16
      const u=clamp(b.x+Math.cos(angle)*spacing(b),area.x0+r,area.x1-r)
      const v=clamp(b.y+Math.sin(angle)*spacing(b),area.y0+r,area.y1-r)
      const d=Math.hypot(u-x,v-y)
      if (d<distance && free(u,v)) {
        best={...target,x:u,y:v}
        distance=d
      }
    }
  }
  return best
}

export function resolveLayout(layout:TouchLayout, viewport:TouchViewport, hand:Hand):TouchGeometry {
  const area=frame(viewport)
  const {x0,x1,y0,y1}=area
  const geometry={} as TouchGeometry
  const fixed:Button[]=[]
  // Preserve default anchors first. A narrower screen can turn two saved
  // locations into a collision. Reflow for this viewport without saving it.
  for (const custom of [false,true]) {
    for (const key of touchKeys) {
      const id=slot(key,hand)
      const saved=layout[id]
      if (!!saved!==custom) continue
      const scale=saved?.scale??1
      const {x,y}=saved ? {x:x0+saved.x*(x1-x0), y:y0+saved.y*(y1-y0)} : area.defaults[id]
      const target={x:hand==='left'?x:x0+x1-x,y,scale,size:area.size(key,scale)}
      const button=fit(area,target,fixed)
      if (!button && custom) return resolveLayout({},viewport,hand)
      geometry[key]=button??target
      fixed.push(geometry[key])
    }
  }
  return geometry
}

export function moveButton(layout:TouchLayout, viewport:TouchViewport, hand:Hand, key:TouchKey,
                           x:number, y:number, scale?:number):TouchLayout {
  const area=frame(viewport)
  const geometry=resolveLayout(layout,viewport,hand)
  const previous=geometry[key]
  const next=clamp(scale??previous.scale,minScale,maxScale)
  if (![x,y,next].every(Number.isFinite)) return layout
  const fixed=touchKeys.filter(k=>k!==key).map(k=>geometry[k])
  const button=fit(area,{x,y,size:area.size(key,next),scale:next},fixed)
  if (!button) return layout
  // Growing a corner button could otherwise make it jump across a whole
  // neighbouring row. Signal insufficient space to the editor by identity.
  if (next>previous.scale && x===previous.x && y===previous.y &&
      Math.hypot(button.x-x,button.y-y)>previous.size/3) return layout
  const entry={
    x:(hand==='left'?button.x-area.x0:area.x1-button.x)/(area.x1-area.x0),
    y:(button.y-area.y0)/(area.y1-area.y0),
    scale:next,
  }
  return {...layout,[slot(key,hand)]:entry}
}

const reach=13
// Use the nearest visible edge when expanded targets overlap. During a hold
// only the direction finger may change buttons. Keep a small deadband at the
// seam so finger jitter cannot alternate steering on successive frames.
export function hitTest(geometry:TouchGeometry, x:number, y:number, current?:TouchKey):TouchKey|undefined {
  const distance = (b:Button) => Math.hypot(x-b.x,y-b.y)-b.size/2
  if (current) {
    if (current!=='ArrowLeft' && current!=='ArrowRight') return current
    const other=current==='ArrowLeft'?'ArrowRight':'ArrowLeft'
    const d=distance(geometry[other])
    return d<=reach && d+6<distance(geometry[current]) ? other : current
  }
  let nearest:TouchKey|undefined, best=Infinity
  for (const key of touchKeys) {
    const d=distance(geometry[key])
    if (d<=reach && d<best) { nearest=key; best=d }
  }
  return nearest
}
