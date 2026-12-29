import {touchSettings} from './bindings.ts'
import {hitTest, resolveLayout, touchKeys, touchViewport, type TouchKey} from './touch-layout.ts'

const actions={
  ArrowLeft:'left',ArrowRight:'right',KeyS:'brake',ShiftLeft:'drift',spray:'spray',KeyE:'nitro',
} as const
type TouchAction=typeof actions[TouchKey]

export function createTouchInput(race:HTMLElement, enabled:()=>boolean, press:(action:TouchAction)=>void){
  const buttons=new Map(touchKeys.map(key=>[key,race.querySelector<HTMLButtonElement>('#touch [data-key="'+key+'"]')!]))
  // Each finger owns its initial action. A near miss can slide onto steering,
  // but never consumes a spray or nitro on the way across the screen.
  type Finger={key?:TouchKey,start:number,stamp:number}
  const fingers=new Map<number,Finger>()
  const heldCount=new Map<string,number>()
  function layout(){
    const {layout,hand}=touchSettings()
    const geometry=resolveLayout(layout,touchViewport(),hand)
    for(const [key,element] of buttons){
      const {x,y,size}=geometry[key]
      element.style.setProperty('--diameter',size+'px')
      element.style.left=x-size/2+'px'
      element.style.top=y-size/2+'px'
    }
    return geometry
  }
  let geometry=layout()
  // Update only the two affected buttons during a slide. Releasing one
  // thumb must not cancel a key still covered by a different finger.
  function assign(finger:Finger,key?:TouchKey){
    const old=finger.key
    if(old===key)return
    if(old){
      const action=actions[old],remaining=heldCount.get(action)!-1
      if(remaining)heldCount.set(action,remaining)
      else{
        heldCount.delete(action)
        buttons.get(old)!.classList.remove('down')
      }
    }
    finger.key=key
    if(key){
      const action=actions[key],count=heldCount.get(action)??0
      if(!count){
        press(action)
        buttons.get(key)!.classList.add('down')
      }
      heldCount.set(action,count+1)
    }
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
    // Some WebViews recycle a contact after suppressing the final up.
    // Relinquish only that contact's share of a possibly shared button.
    const prior=fingers.get(e.pointerId)
    if(prior)assign(prior)
    const finger={start:e.timeStamp,stamp:e.timeStamp}
    fingers.set(e.pointerId,finger)
    assign(finger,hitTest(geometry,e.clientX,e.clientY))
  })
  function move(e:PointerEvent){
    const finger=fingers.get(e.pointerId)
    if(!finger||e.timeStamp<finger.stamp)return
    const current=finger.key
    if(current&&current!=='ArrowLeft'&&current!=='ArrowRight')return
    finger.stamp=e.timeStamp
    const next=hitTest(geometry,e.clientX,e.clientY,current)
    if(next==='ArrowLeft'||next==='ArrowRight')assign(finger,next)
  }
  // Where supported, receive a steering reversal before the browser batches
  // pointermove at vsync. Keep pointermove for WebViews and insecure LAN URLs.
  if('onpointerrawupdate' in race)race.addEventListener('pointerrawupdate',e=>move(e as PointerEvent),{passive:true})
  race.addEventListener('pointermove',move,{passive:true})
  function release(e:PointerEvent){
    const finger=fingers.get(e.pointerId)
    if(!finger||(e.timeStamp>0&&e.timeStamp<finger.start))return
    // A short flick can end before the browser delivers any pointermove.
    if(e.type==='pointerup')move(e)
    assign(finger)
    fingers.delete(e.pointerId)
  }
  race.addEventListener('pointerup',release)
  race.addEventListener('pointercancel',release)
  race.addEventListener('lostpointercapture',e=>{if(e.target===race)release(e)})
  race.querySelector<HTMLElement>('#touch')!.oncontextmenu=e=>e.preventDefault()
  return {
    held:(action:string)=>heldCount.has(action), active:()=>fingers.size>0,
    clear(){
      for(const finger of fingers.values())assign(finger)
      fingers.clear()
    },
    resize(){geometry=layout()},
  }
}
