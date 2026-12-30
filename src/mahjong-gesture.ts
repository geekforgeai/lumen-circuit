// Measure from the first contact, not from the raised tile or the moving fingertip.
// Locking the threshold to the tile size keeps portrait and landscape comparable.
export function swipeIntent(dx:number,rise:number,height:number){
  if(Math.hypot(dx,rise)<7)return 'tap'
  if(rise<7||Math.abs(dx)>rise*1.2)return 'cancel'
  return rise>=Math.max(28,Math.min(74,height*.65))?'discard':'select'
}

function lift(box:HTMLDialogElement,card:HTMLButtonElement){
  card.classList.add('mj-lifted')
  const {width:w,height:h,left,top}=card.getBoundingClientRect()
  const side=left+w/2<box.clientWidth/2?1:-1
  const layer=document.createElement('div')
  layer.className='mj-drag'
  layer.setAttribute('aria-hidden','true')
  layer.innerHTML=`<svg width="100%" height="100%">
    <defs><marker id="mjArrow" markerWidth="10" markerHeight="10" orient="auto" refX="9" refY="5">
      <path d="M0 0L10 5 0 10 2 5Z" fill="currentColor"/></marker></defs>
    <path class="mj-arc" fill="none" stroke="currentColor" marker-end="url(#mjArrow)"/>
  </svg>`
  const arc=layer.querySelector<SVGPathElement>('.mj-arc')!
  arc.style.strokeWidth=String(Math.max(1.3,w*.026))
  const ghost=document.createElement('div')
  ghost.className='mj-ghost'
  ghost.style.width=w+'px'
  ghost.style.height=h+'px'
  ghost.append(card.querySelector('.mj-tile')!.cloneNode(true))
  layer.append(ghost)
  box.append(layer)
  // The table replaces the status text node on each new decision, so a late
  // cleanup can only restore our own preview, never the next player's prompt.
  const status=box.querySelector('.mj-status')?.lastChild
  const previous=status?.textContent
  const right=box.clientWidth-w-4
  function move(dx:number,rise:number,armed:boolean,withdraw:boolean){
    const hint=armed?'松手出牌 · 滑回取消':withdraw?'松手取消':'继续上滑出牌'
    if(status instanceof Text&&status.data!==hint)status.data=hint
    const k=Math.max(0,Math.min(1,rise/h))
    const x=Math.max(4,Math.min(right,left+dx+side*w*.48*k))
    const y=Math.max(4,Math.min(top,top-rise-h*.5*k))
    ghost.style.translate=x+'px '+y+'px'
    ghost.style.rotate=(-7*k*side)+'deg'
    layer.classList.toggle('mj-armed',armed)
    const start=left+w*(.5-side*.27)
    const end=x+w*(.5-side*.56)
    const tip=y+h*.96
    arc.setAttribute('d',`M${start} ${top+h*.1} Q${start} ${(top+tip)/2} ${end} ${tip}`)
  }
  return {ghost,move,remove(){
    if(status instanceof Text)status.data=previous??''
    layer.remove()
    card.classList.remove('mj-lifted')
  }}
}

type Press={
  card:HTMLButtonElement,index:number,previous?:number,rev?:string,
  id:number,x:number,y:number,height:number,wasArmed:boolean,
  drag?:ReturnType<typeof lift>
}

export function mountMahjongGestures(box:HTMLDialogElement,
  preview:(index:number|undefined)=>void,commit:(index:number,ghost:HTMLElement)=>void){
  const hand=box.querySelector<HTMLElement>('.mj-hand')!
  const listeners=new AbortController()
  const capture={signal:listeners.signal,capture:true}
  let press:Press|undefined
  let blockClick=false
  function playable(){
    return box.open&&box.dataset.phase==='play'&&box.dataset.turn===box.dataset.me&&
      !hand.inert&&!box.querySelector('dialog[open]')
  }
  function current(p:Press){
    return playable()&&box.dataset.rev===p.rev&&hand.contains(p.card)&&!p.card.disabled
  }
  function cancel(){
    const p=press
    if(!p)return
    press=undefined
    blockClick=true
    p.drag?.remove()
    if(p.card.hasPointerCapture(p.id))p.card.releasePointerCapture(p.id)
    if(p.drag&&current(p))preview(p.previous)
  }
  function clearMatches(){
    for(const node of box.querySelectorAll('.mj-match'))node.classList.remove('mj-match')
  }
  function sync(){
    if(press&&!current(press))cancel()
    clearMatches()
    if(!playable())return
    const picked=hand.querySelector<HTMLElement>('.mj-card:enabled[aria-pressed=true]')
    if(!picked?.dataset.tile)return
    for(const tile of box.querySelectorAll<HTMLElement>('.mj-river .mj-flat,.mj-rack .mj-flat,.mj-hand [data-tile]')){
      if(tile!==picked&&tile.dataset.tile===picked.dataset.tile)tile.classList.add('mj-match')
    }
  }
  box.addEventListener('pointerdown',e=>{
    if(press){cancel();return}
    if(!e.isPrimary||e.button!==0)return
    blockClick=false
    const card=(e.target as Element).closest<HTMLButtonElement>('.mj-hand .mj-card:enabled')
    if(!card||!playable())return
    const cards=[...hand.querySelectorAll<HTMLButtonElement>('.mj-card')]
    const selected=cards.findIndex(c=>c.getAttribute('aria-pressed')==='true')
    press={card,index:cards.indexOf(card),previous:selected<0?undefined:selected,rev:box.dataset.rev,
      id:e.pointerId,x:e.clientX,y:e.clientY,height:card.offsetHeight,wasArmed:false}
    card.setPointerCapture(e.pointerId)
  },capture)
  // The hand owns these touches, including taps. Cancel the native fling at
  // its source so Chrome won't consume the next unrelated button as a stop.
  hand.addEventListener('touchstart',e=>{
    if(press&&e.cancelable)e.preventDefault()
  },{...capture,passive:false})
  function track(e:PointerEvent){
    const p=press
    if(!p||p.id!==e.pointerId)return
    if(!current(p)){cancel();return}
    const dx=e.clientX-p.x,rise=p.y-e.clientY
    const intent=swipeIntent(dx,rise,p.height)
    const armed=intent==='discard'
    const withdraw=!armed&&(p.wasArmed||intent!=='select')
    if(intent!=='tap')blockClick=true
    if(!p.drag&&!withdraw){
      preview(p.index)
      if(press!==p)return
      p.drag=lift(box,p.card)
    }
    if(p.drag){
      if(armed&&!p.wasArmed&&e.pointerType==='touch'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        navigator.vibrate?.(12)
      }
      p.wasArmed ||= armed
      p.drag.move(dx,rise,armed,withdraw)
    }
    if(e.type!=='pointerup')return
    if(p.drag&&withdraw){cancel();return}
    press=undefined
    // Mobile browsers sometimes drop the next click after a swipe. Invoke the
    // existing tap handler once on release and swallow the compatibility click.
    if(e.pointerType==='touch'&&!blockClick){
      blockClick=true
      p.card.click()
    }
    try{
      if(p.drag&&armed)commit(p.index,p.drag.ghost)
    }finally{p.drag?.remove()}
  }
  box.addEventListener('pointermove',track,capture)
  box.addEventListener('pointerup',track,capture)
  for(const event of ['pointercancel','lostpointercapture'] as const){
    box.addEventListener(event,e=>{if(press?.id===e.pointerId)cancel()},capture)
  }
  box.addEventListener('click',e=>{
    if(blockClick&&e.detail){e.preventDefault();e.stopImmediatePropagation()}
  },capture)
  box.addEventListener('keydown',e=>{
    if(!press)return
    cancel()
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation()}
  },capture)
  // Do not capture focus changes between cards as a window losing focus.
  window.addEventListener('blur',cancel,{signal:listeners.signal})
  window.addEventListener('resize',cancel,capture)
  document.addEventListener('visibilitychange',cancel,capture)
  return {sync,dispose(){
    listeners.abort()
    press?.drag?.remove()
    press=undefined
    clearMatches()
  }}
}
