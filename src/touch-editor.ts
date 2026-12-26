import {
  moveButton, resolveLayout, touchKeys, touchViewport,
  type Hand, type TouchKey, type TouchLayout
} from './touch-layout.ts'

const names:Record<TouchKey,string>={
  ArrowLeft:'左转', ArrowRight:'右转', KeyS:'刹车', ShiftLeft:'漂移', spray:'小喷', KeyE:'氮气'
}

type Drag={
  pointer:number, startX:number, startY:number,
  x:number, y:number, before:TouchLayout
}

export function editTouchLayout(hand:Hand,initial:TouchLayout,close:(updated?:TouchLayout)=>void){
  const dialog=document.createElement('dialog')
  dialog.id='touchEditor'
  dialog.setAttribute('aria-labelledby','touchHeading')
  dialog.innerHTML=`
    <img class="touch-scene" alt="" draggable="false">
    <header class="touch-tools">
      <div class="touch-heading">
        <h2 id="touchHeading">触屏布局</h2>
        <span id="touchHint">拖动按键调整位置</span>
      </div>
      <div class="touch-resize" role="group" aria-label="按键大小">
        <button id="touchSmaller" aria-label="缩小按键">−</button>
        <output>
          <span id="touchSelection"></span><strong id="touchSize"></strong>
          <span id="touchWarning" hidden>先移开邻键</span>
        </output>
        <button id="touchLarger" aria-label="放大按键">+</button>
      </div>
      <div class="touch-actions">
        <button class="big" id="touchDefault">恢复默认</button>
        <button class="big" id="touchCancel">取消</button>
        <button class="big yellow" id="touchSave">保存设置</button>
      </div>
    </header>
    <div class="touch-rotate">请横屏调整按键布局</div>`
  const get=(id:string)=>dialog.querySelector<HTMLButtonElement>('#'+id)!
  const smaller=get('touchSmaller'),larger=get('touchLarger')
  const size=dialog.querySelector<HTMLElement>('#touchSize')!
  const hint=dialog.querySelector<HTMLElement>('#touchHint')!
  const selection=dialog.querySelector<HTMLElement>('#touchSelection')!
  const warning=dialog.querySelector<HTMLElement>('#touchWarning')!
  dialog.querySelector('img')!.src=(document.getElementById('backdrop') as HTMLImageElement).src

  let draft=initial, viewport=touchViewport()
  let geometry=resolveLayout(draft,viewport,hand)
  let selected:TouchKey='ShiftLeft',drag:Drag|undefined
  const buttons=new Map<TouchKey,HTMLButtonElement>()
  function draw(){
    geometry=resolveLayout(draft,viewport,hand)
    for(const [key,button] of buttons){
      const {x,y,size}=geometry[key]
      button.style.setProperty('--diameter',size+'px')
      button.style.left=x-size/2+'px'
      button.style.top=y-size/2+'px'
      button.setAttribute('aria-pressed',String(key===selected))
    }
    const percent=Math.round(geometry[selected].scale*100)
    warning.hidden=true
    size.hidden=selection.hidden=false
    selection.textContent=names[selected]
    // On small screens the reachability floor can override the saved scale.
    const minimum=geometry[selected].size===48
    hint.textContent=minimum?'已达最小尺寸':'拖动按键调整位置'
    size.textContent=minimum?'48px':percent+'%'
    smaller.disabled=percent<=80
    larger.disabled=percent>=140
  }
  function resize(step:number){
    if(drag)return
    const {x,y,scale}=geometry[selected]
    const next=moveButton(draft,viewport,hand,selected,x,y,Math.round(scale*10+step)/10)
    if(next===draft){
      size.hidden=selection.hidden=true
      warning.hidden=false
      return
    }
    draft=next
    draw()
  }
  // Revert only the interrupted gesture. Earlier edits survive rotation and app switching.
  function cancelDrag(){
    if(!drag)return
    draft=drag.before
    drag=undefined
    draw()
  }
  function reflow(){
    cancelDrag()
    viewport=touchViewport()
    draw()
  }
  function finish(save=false){
    if(!dialog.open)return
    cancelDrag()
    window.removeEventListener('resize',reflow)
    window.removeEventListener('blur',cancelDrag)
    document.removeEventListener('visibilitychange',cancelDrag)
    dialog.close()
    dialog.remove()
    if(save)close(draft)
    else close()
  }

  for(const key of touchKeys){
    // Reuse the wheel arrows and labels without binding gameplay input to the preview.
    const source=document.querySelector<HTMLButtonElement>('#touch [data-key="'+key+'"]')!
    const button=source.cloneNode(true) as HTMLButtonElement
    button.removeAttribute('id')
    button.removeAttribute('style')
    button.className='drive-key'
    delete button.dataset.key
    button.dataset.editKey=key
    button.setAttribute('aria-label',names[key])
    // A fast drag can suppress the browser's next click as part of a fling.
    // The preview handles the whole gesture through pointer events instead.
    button.addEventListener('touchstart',e=>e.preventDefault(),{passive:false})
    button.onpointerdown=e=>{
      if(drag || e.button!==0)return
      e.preventDefault()
      button.setPointerCapture(e.pointerId)
      selected=key
      const {x,y}=geometry[key]
      drag={pointer:e.pointerId,startX:e.clientX,startY:e.clientY,x,y,before:draft}
      draw()
    }
    button.onpointermove=e=>{
      if(!drag || drag.pointer!==e.pointerId)return
      const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY
      draft=Math.hypot(dx,dy)<3 ? drag.before :
        moveButton(drag.before,viewport,hand,key,drag.x+dx,drag.y+dy)
      draw()
    }
    button.onpointerup=e=>{
      if(drag?.pointer!==e.pointerId)return
      if(innerWidth!==viewport.width || innerHeight!==viewport.height)reflow()
      else drag=undefined
    }
    button.onpointercancel=button.onlostpointercapture=e=>{
      if(drag?.pointer===e.pointerId)cancelDrag()
    }
    button.oncontextmenu=e=>e.preventDefault()
    button.onclick=()=>{if(!drag){selected=key;draw()}}
    button.onkeydown=e=>{
      if(drag || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return
      e.preventDefault()
      selected=key
      const {x,y}=geometry[key]
      const dx=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0
      const dy=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0
      draft=moveButton(draft,viewport,hand,key,x+dx*4,y+dy*4)
      draw()
    }
    buttons.set(key,button)
    dialog.append(button)
  }
  smaller.onclick=()=>resize(-1)
  larger.onclick=()=>resize(1)
  get('touchDefault').onclick=()=>{cancelDrag();draft={};draw()}
  get('touchCancel').onclick=()=>finish()
  get('touchSave').onclick=()=>finish(true)
  dialog.oncancel=e=>{e.preventDefault();finish()}
  document.body.append(dialog)
  draw()
  dialog.showModal()
  window.addEventListener('resize',reflow)
  window.addEventListener('blur',cancelDrag)
  document.addEventListener('visibilitychange',cancelDrag)
}
