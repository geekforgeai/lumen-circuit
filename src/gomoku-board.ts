import type {Board} from './gomoku'

type Ink=CanvasRenderingContext2D
const files='ABCDEFGHIJKLMNO'
const x=(cell:number)=>cell%15+1
const y=(cell:number)=>Math.floor(cell/15)+1
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v))
const name=(cell:number)=>files[x(cell)-1]+y(cell)
function layer(side:number){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=side
  return canvas.getContext('2d')!
}
function tint(g:CanvasGradient,...colors:string[]){
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color))
  return g
}
function oval(c:Ink,u:number,v:number,w:number,h:number,fill:string|CanvasGradient,angle=0){
  c.fillStyle=fill
  c.beginPath();c.ellipse(u,v,w,h,angle,0,2*Math.PI);c.fill()
}

// Paint the wood, inlaid grid and stone sprites only when the canvas changes
// resolution. Coordinates are measured in grid pitches, with a one-pitch rim.
function timber(pitch:number,side:number){
  const c=layer(pitch*16)
  c.scale(pitch,pitch)
  c.fillStyle=tint(c.createLinearGradient(0,0,2,16),'#fff0b9','#f5ac55','#be7638','#853d1c')
  c.fillRect(0,0,16,16)
  c.beginPath();c.roundRect(.13,.11,15.74,15.67,.24)
  c.fillStyle=tint(c.createRadialGradient(6,4,1,7.5,7,12),'#ffdf97','#f8c678','#dda05b','#c47742')
  c.fill()
  c.save();c.clip()
  // A repeatable cut of fine grain with slight changes in direction.
  let seed=375
  function noise(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  for(let i=0;i<820;i++){
    const v=noise()*16,offset=noise()*.14
    c.strokeStyle=i%3?'#8a3d0e17':'#fff6bf4d'
    c.lineWidth=.004+noise()**4*.045
    c.beginPath()
    for(let j=0;j<=42;j++){
      const u=j*.4
      const grain=Math.sin(u*.58+v*.96)*.12+Math.sin(u*1.5+v*4.6)*offset*.28
      c.lineTo(u,v+grain+noise()*.015)
    }
    c.stroke()
  }
  c.restore()
  c.strokeStyle='#8343216b'
  c.lineWidth=.025
  c.beginPath();c.roundRect(.13,.11,15.74,15.67,.24);c.stroke()

  c.strokeStyle='#633419df'
  const width=Math.max(1,Math.round(pitch*.032))
  c.lineWidth=width/pitch
  const d=width%2*.5/pitch
  c.beginPath()
  for(let i=1;i<=15;i++){
    c.moveTo(1,i+d);c.lineTo(15,i+d)
    c.moveTo(i+d,1);c.lineTo(i+d,15)
  }
  c.stroke()
  c.lineWidth=width/pitch+.025;c.strokeRect(1,1,14,14)
  for(const [u,v] of [[4,4],[4,12],[8,8],[12,4],[12,12]])oval(c,u,v,.103,.103,'#502814')
  c.resetTransform()
  c.textAlign='center';c.textBaseline='middle'
  c.font='bold '+Math.round(pitch*clamp(116/side,.35,.445))+'px Arial,sans-serif'
  c.fillStyle='#5d311fbd'
  for(let i=1;i<=15;i++){
    c.fillText(files[i-1],i*pitch,pitch*.5)
    c.fillText(String(i),.53*pitch,i*pitch)
  }
  return c.canvas
}

function stone(pitch:number,white:boolean){
  const c=layer(Math.ceil(pitch*1.4)),size=c.canvas.width
  c.translate(size/2,size/2);c.scale(size*.32,size*.32)
  const shadow=tint(c.createRadialGradient(.1,.23,.5,.08,.19,1.27),'#3f1f14dd','#54231595','#6f280e00')
  oval(c,.08,.18,1.33,1.3,shadow)
  oval(c,0,.06,1,1,white?'#927170':'#090516')
  const glaze=c.createRadialGradient(-.25,-.38,.03,0,0,1)
  if(white)tint(glaze,'#fff','#fffcfb','#faefe7','#ecdde1','#c1b7cf','#ede8ff')
  else tint(glaze,'#53658a','#273753','#121a31','#0d1221','#040819','#364c88')
  oval(c,0,0,1,1,glaze)
  // Cool reflected light above, and a warm reflection from the wood below.
  c.lineCap='round'
  function shine(from:number,to:number,line:number,color:string){
    c.strokeStyle=color;c.lineWidth=line
    c.beginPath();c.arc(0,0,.925,from,to);c.stroke()
  }
  shine(3.65,5.22,.053,white?'#fff':'#78dbffbd')
  shine(5.5,5.99,.069,white?'#f5faff':'#9667faad')
  shine(.57,2.31,.05,white?'#f8d3b5a8':'#d78b5366')
  oval(c,-.37,-.53,.34,.149,white?'#fff':'#f1fbffec',-.5)
  oval(c,.68,-.4,.145,.055,white?'#ffffffd2':'#98bafccc',.93)
  return c.canvas
}

// A small loupe above the finger keeps the actual intersection visible on
// phones. Once the point reaches the top rows, move it beneath the finger.
function loupe(c:Ink,u:number,v:number,valid:boolean){
  const a=clamp(u,1.65,14.35),b=v<5?v+3.25:v-3.25
  const pitch=c.canvas.width/16
  c.save()
  c.beginPath();c.arc(a,b,1.45,0,2*Math.PI)
  c.strokeStyle='#121934';c.lineWidth=.29;c.stroke()
  c.strokeStyle=valid?'#60eeff':'#ff7353';c.lineWidth=.13;c.stroke()
  c.clip()
  c.drawImage(c.canvas,(u-.9)*pitch,(v-.9)*pitch,1.8*pitch,1.8*pitch,a-1.45,b-1.45,2.9,2.9)
  c.restore()
}

function mark(c:Ink,last:number,line?:number[]){
  c.lineCap='round'
  for(const [stroke,width] of [['#5e3119',.142],['#ffe547',.086]] as const){
    c.strokeStyle=stroke;c.lineWidth=width
    if(line){
      c.beginPath()
      for(const p of line)c.lineTo(x(p),y(p))
      c.stroke()
    }
    c.beginPath();c.arc(x(last),y(last),.151,0,2*Math.PI);c.stroke()
  }
}

export function mountBoard(parent:HTMLElement,onMove:(cell:number)=>void){
  const c=layer(1),canvas=c.canvas
  canvas.id='gomokuBoard'
  canvas.tabIndex=-1
  canvas.setAttribute('role','application')
  canvas.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight ArrowDown ArrowUp Space Enter')
  parent.append(canvas)
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  let wood:HTMLCanvasElement|undefined,stones:HTMLCanvasElement[]=[]
  let board:Board|undefined,enabled=false,current=-1,pointer=-1,touch=false
  let keyboard=112,drop=-Infinity,frame=0
  function describe(){
    const last=board?.moves.at(-1)
    let label='十五路五子棋'
    if(last!==undefined)label+='，上一手 '+name(last)
    if(enabled)label+='，方向键选择，空格或回车落子'
    if(current>=0){
      const i=board?.moves.indexOf(current)??-1
      label+='，'+name(current)+(i<0?' 空位':i%2?' 白棋':' 黑棋')
    }
    canvas.setAttribute('aria-label',label)
  }
  function redraw(){
    if(!frame&&wood&&board)frame=requestAnimationFrame(paint)
  }
  function paint(time:number){
    frame=0
    if(!wood||!board)return
    const moves=board.moves,last=moves.length-1
    const progress=clamp((time-drop)/165,0,1)
    c.drawImage(wood,0,0,16,16)
    function piece(p:number,i:number,size=1.4){
      c.drawImage(stones[i%2],x(p)-size/2,y(p)-size/2,size,size)
    }
    moves.forEach((p,i)=>{
      if(i!==last||progress===1)piece(p,i)
      else{
        const bump=1-.42*(1-progress)**3+.055*Math.sin(Math.PI*progress)
        piece(p,i,1.4*bump)
      }
    })
    if(last>=0)mark(c,moves[last],board.line)
    if(progress<1)redraw()
    if(enabled&&current>=0){
      const u=x(current),v=y(current),valid=!moves.includes(current)
      if(valid){
        c.globalAlpha=touch ? .85 : .59
        piece(current,moves.length)
        c.globalAlpha=1
      }
      c.beginPath();c.arc(u,v,.525,0,Math.PI*2)
      c.strokeStyle='#12204c';c.lineWidth=.105;c.stroke()
      c.strokeStyle=valid?'#5bf8ff':'#ff5f48';c.lineWidth=.065;c.stroke()
      if(touch&&pointer>=0&&canvas.clientWidth<560)loupe(c,u,v,valid)
    }
  }
  function preview(cell:number){
    if(cell===current)return
    current=cell
    describe()
    redraw()
  }
  function cancel(){
    if(pointer>=0&&canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer)
    pointer=-1;touch=false
    preview(-1)
  }
  function resize(){
    const side=canvas.clientWidth
    const pitch=clamp(Math.round(side*Math.max(side<400?2:1,devicePixelRatio)/16),16,96)
    if(!side){cancel();return}
    if(wood&&pitch*16===canvas.width)return
    cancel()
    canvas.width=canvas.height=pitch*16
    c.scale(pitch,pitch)
    wood=timber(pitch,side)
    stones=[stone(pitch,false),stone(pitch,true)]
    redraw()
  }
  function cellAt(e:PointerEvent){
    const r=canvas.getBoundingClientRect()
    const u=Math.round((e.clientX-r.left)*16/r.width)
    const v=Math.round((e.clientY-r.top)*16/r.height)
    return u>=1&&u<=15&&v>=1&&v<=15?(v-1)*15+u-1:-1
  }
  function choose(p:number){
    if(!enabled||p<0||board?.moves.includes(p))return
    keyboard=p
    onMove(p)
  }
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||pointer>=0){cancel();return}
    const p=cellAt(e)
    if(!enabled||e.button!==0||p<0)return
    e.preventDefault()
    pointer=e.pointerId
    canvas.setPointerCapture(pointer)
    touch=e.pointerType!=='mouse'
    preview(p)
  }
  canvas.onpointermove=e=>{
    if(enabled&&(e.pointerId===pointer||(pointer<0&&e.pointerType==='mouse'&&!e.buttons)))preview(cellAt(e))
  }
  canvas.onpointerup=e=>{
    if(pointer!==e.pointerId)return
    const p=cellAt(e)
    cancel()
    choose(p)
  }
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(e.pointerId===pointer)cancel()
  }
  canvas.onpointerleave=()=>{if(pointer<0)preview(-1)}
  canvas.oncontextmenu=e=>e.preventDefault()
  canvas.onfocus=()=>{if(enabled&&pointer<0&&canvas.matches(':focus-visible'))preview(keyboard)}
  canvas.onblur=cancel
  canvas.onkeydown=e=>{
    if(!enabled||pointer>=0||e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return
    const origin=current>=0?current:keyboard
    let u=x(origin),v=y(origin)
    switch(e.key){
      case 'ArrowUp':v--;break
      case 'ArrowDown':v++;break
      case 'ArrowLeft':u--;break
      case 'ArrowRight':u++;break
      case 'Enter':case ' ':
        e.preventDefault()
        if(!e.repeat){
          if(current<0)preview(keyboard)
          else choose(current)
        }
        return
      default:return
    }
    e.preventDefault()
    keyboard=(clamp(v,1,15)-1)*15+clamp(u,1,15)-1
    preview(keyboard)
  }
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  window.addEventListener('resize',resize)
  window.addEventListener('blur',cancel)
  resize()

  return {
    // A training hint also becomes the next keyboard target.
    aim(cell:number){
      if(enabled&&Number.isInteger(cell)&&cell>=0&&cell<225)keyboard=cell
    },
    update(next:Board,canMove:boolean){
      const allow=canMove&&next.status==='playing'
      const sameGame=board?.id===next.id
      if(sameGame&&board?.moves.length===next.moves.length&&board.status===next.status&&
        enabled===allow&&board.moves.every((p,i)=>p===next.moves[i]))return
      cancel()
      if(!sameGame)keyboard=112
      if(sameGame&&board&&next.moves.length===board.moves.length+1&&!motion.matches)drop=performance.now()
      else if(!sameGame)drop=-Infinity
      enabled=allow
      board=next
      canvas.tabIndex=allow?0:-1
      canvas.setAttribute('aria-disabled',String(!allow))
      if(enabled&&document.activeElement===canvas&&canvas.matches(':focus-visible'))current=keyboard
      describe()
      redraw()
    },
    destroy(){
      cancel()
      observer.disconnect()
      window.removeEventListener('resize',resize)
      window.removeEventListener('blur',cancel)
      cancelAnimationFrame(frame)
      canvas.remove()
      wood=undefined;stones=[]
    }
  }
}
