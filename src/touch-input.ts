import {touchSettings} from './bindings'
import {hitTest, resolveLayout, touchKeys, touchViewport, type TouchKey} from './touch-layout'

const actions={
  ArrowLeft:'left',ArrowRight:'right',KeyS:'brake',ShiftLeft:'drift',spray:'spray',KeyE:'nitro',
} as const
type TouchAction=typeof actions[TouchKey]

export function createTouchInput(race:HTMLElement, enabled:()=>boolean, press:(action:TouchAction)=>void){
  const buttons=touchKeys.map(key=>({
    key, element:race.querySelector<HTMLButtonElement>('#touch [data-key="'+key+'"]')!,
  }))
  // Each finger owns its initial action. A near miss can slide onto steering,
  // but never consumes a spray or nitro on the way across the screen.
  const fingers=new Map<number,TouchKey|undefined>()
  function layout(){
    const {layout,hand}=touchSettings()
    const geometry=resolveLayout(layout,touchViewport(),hand)
    for(const {key,element} of buttons){
      const {x,y,size}=geometry[key]
      element.style.setProperty('--diameter',size+'px')
      element.style.left=x-size/2+'px'
      element.style.top=y-size/2+'px'
    }
    return geometry
  }
  let geometry=layout()
  function held(action:string){
    for(const key of fingers.values())if(key && actions[key]===action)return true
    return false
  }
  function highlight(){
    for(const {key,element} of buttons)element.classList.toggle('down',held(actions[key]))
  }
  function assign(id:number,key:TouchKey|undefined){
    if(key)press(actions[key])
    fingers.set(id,key)
    highlight()
  }
  // Listen on the race surface so a press outside the visible circle still
  // reaches hitTest. Keep the reset and pause buttons on their normal path.
  race.addEventListener('touchstart',e=>{
    // Prevent a fast slide from becoming a native fling, which can consume
    // the next tap on Pause. Driving input itself uses pointer events.
    if(enabled() && !(e.target as Element).closest('#centerControls'))e.preventDefault()
  },{passive:false})
  race.addEventListener('pointerdown',e=>{
    if(!enabled() || e.button!==0 || (e.target as Element).closest('#centerControls'))return
    if(e.pointerType!=='touch' && !(e.target as Element).closest('#touch'))return
    e.preventDefault()
    race.setPointerCapture(e.pointerId)
    assign(e.pointerId,hitTest(geometry,e.clientX,e.clientY))
  })
  race.addEventListener('pointermove',e=>{
    if(!fingers.has(e.pointerId))return
    const current=fingers.get(e.pointerId)
    const next=hitTest(geometry,e.clientX,e.clientY,current)
    if(next!==current && (next==='ArrowLeft'||next==='ArrowRight'))assign(e.pointerId,next)
  })
  function release(e:PointerEvent){
    if(fingers.delete(e.pointerId))highlight()
  }
  race.addEventListener('pointerup',release)
  race.addEventListener('pointercancel',release)
  race.addEventListener('lostpointercapture',e=>{if(e.target===race)release(e)})
  race.querySelector<HTMLElement>('#touch')!.oncontextmenu=e=>e.preventDefault()
  return {
    held, active:()=>fingers.size>0,
    clear(){fingers.clear();highlight()},
    resize(){geometry=layout()},
  }
}
