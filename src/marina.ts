import {lobbyStage} from './showroom-model'
import {el} from './hud'
import {kitId,type Kit} from './custom'

// The showroom, paddock and home screen share one renderer. Keep the last
// image on a 2D surface so an idle home screen does not draw WebGL frames.
export function marina(){
  const surface=el('lobbyCar') as HTMLCanvasElement
  const context=surface.getContext('2d')!
  let choice:{id:number,paint?:number,kit:Kit}|undefined
  let previous='',angle=0,job=0
  let drag:{id:number,x:number}|undefined
  let live=false,base=0
  function release(){
    if(!live)return
    live=false
    const stage=lobbyStage()
    if(!stage.canvas.isConnected)stage.clear()
  }
  function render(){
    job=0
    if(!choice||document.hidden)return
    const w=surface.clientWidth,h=surface.clientHeight
    if(!w||!h)return
    // A room or showroom can detach synchronously before its queued close
    // event. Listen on the actual dialog even if it leaves the document.
    const modal=document.querySelector('dialog[open]')
    if(modal){
      modal.addEventListener('close',request,{once:true})
      return
    }
    const {id,paint,kit}=choice
    const key=[w,h,devicePixelRatio,id,paint,kitId(kit),angle].join('/')
    if(previous===key)return
    try{
      const stage=lobbyStage()
      if(stage.canvas.isConnected)return
      if(!live){
        stage.resize(w,h)
        stage.display(id,paint,true,false,kit,'lobby')
        live=true
        base=0
      }
      if(base!==angle)stage.rotate(angle-base)
      base=angle
      const source=stage.canvas
      if(surface.width!==source.width||surface.height!==source.height){
        surface.width=source.width
        surface.height=source.height
      }else context.clearRect(0,0,surface.width,surface.height)
      context.drawImage(source,0,0)
      previous=key
      el('turntable').classList.add('displayed')
    }catch{
      // Retain the menus if hardware acceleration is unavailable.
      el('turntable').classList.remove('displayed')
      drag=undefined
    }finally{
      if(!drag)release()
    }
  }
  function request(){
    if(!job)job=requestAnimationFrame(render)
  }
  function stop(){
    drag=undefined
    release()
  }
  surface.onpointerdown=e=>{
    if(drag||e.button!==0)return
    e.preventDefault()
    surface.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX}
  }
  surface.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    angle=(angle+2*Math.PI*(e.clientX-drag.x)/surface.clientWidth)%(Math.PI*2)
    drag.x=e.clientX
    request()
  }
  surface.onpointerup=surface.onlostpointercapture=surface.onpointercancel=e=>{
    if(drag?.id===e.pointerId)stop()
  }
  surface.onkeydown=e=>{
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
    e.preventDefault()
    angle+=e.key==='ArrowLeft'?-.26:.26
    request()
  }
  window.addEventListener('blur',stop)
  document.addEventListener('visibilitychange',()=>document.hidden?stop():request())
  new ResizeObserver(()=>{stop();request()}).observe(surface)
  return {
    stop,
    show(id:number,paint:number|undefined,kit:Kit){
      stop()
      choice={id,paint,kit}
      angle=0
      request()
    }
  }
}

export function homeMenus(stop:()=>void){
  for(const [button,sheet] of [['events','eventsMenu'],['preferences','settingsMenu']]){
    const dialog=el(sheet) as HTMLDialogElement
    el(button).onclick=()=>{
      stop()
      dialog.showModal()
    }
    // Close before the destination opens, so Escape and focus return to
    // the correct launcher even when the destination is another dialog.
    dialog.addEventListener('click',e=>{
      const action=(e.target as Element).closest('button')
      if(action&&!action.closest('#handling')&&action.id!=='fullscreen')dialog.close()
      if(e.target!==dialog)return
      const rect=dialog.getBoundingClientRect()
      if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)dialog.close()
    },true)
  }
}
