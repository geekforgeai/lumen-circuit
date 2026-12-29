import * as T from 'three'
import {createRaceCar} from './car'
import {raceReflections} from './car-reflections'
import {fitKit} from './fit-kit'
import type {Kit} from './custom'
import {vehicles} from './catalog'

// Sky, garage floor and rectangular strip lights reflected in the car's clear coat.
function studio(){
  const data=new Uint16Array(512*256*4)
  const half=T.DataUtils.toHalfFloat
  const rgba=(c:T.Color)=>[half(c.r),half(c.g),half(c.b),half(1)]
  const lamp=rgba(new T.Color(8,8.6,10))
  const skylight=rgba(new T.Color(6.8,5.2,3.4))
  const pillar=rgba(new T.Color(0x102844))
  const sky=new T.Color(0x325492),horizon=new T.Color(0xc3e6ff)
  const wall=new T.Color(0x06142f),floor=new T.Color(0x8da5cf)
  for(let y=0;y<256;y++){
    const row=rgba(y<128?sky.clone().lerp(horizon,(y/128)**2):wall.clone().lerp(floor,(y-128)/128))
    for(let x=0;x<512;x++){
      const u=x%128
      const strip=(u>15 && u<119 && ((y>42 && y<48)||(y>66 && y<69)||(y>115 && y<118)))||
        (u>16 && u<22 && y>82 && y<121)
      const post=u<11 && y>64 && y<136
      // Warm slatted sunlight near the seaward bay. As the model turns,
      // the canopy ribs sweep over glass and paint without another pass.
      const roof=x>267 && x<408 && y>74 && y<116 && (x+y*.33)%19<6
      data.set(roof?skylight:strip?lamp:post?pillar:row,((255-y)*512+x)*4)
    }
  }
  const light=new T.DataTexture(data,512,256,T.RGBAFormat,T.HalfFloatType)
  light.mapping=T.EquirectangularReflectionMapping
  light.needsUpdate=true
  return light
}

function release(model:T.Group){
  model.removeFromParent()
  const materials=new Set<T.Material>()
  const meshes=new Set<T.BufferGeometry>()
  model.traverse(obj=>{
    if(obj instanceof T.Mesh)meshes.add(obj.geometry)
    if(obj instanceof T.Mesh||obj instanceof T.Sprite){
      const mat=obj.material
      for(const m of Array.isArray(mat)?mat:[mat])materials.add(m)
    }
  })
  for(const g of meshes)g.dispose()
  const textures=new Set<T.Texture>()
  for(const m of materials){
    if('map' in m && m.map instanceof T.Texture)textures.add(m.map)
    m.dispose()
  }
  for(const t of textures)t.dispose()
}

// A faint reflection in the polished floor. Share the body and wheel buffers
// with the car, and fade into the floor before the edge of the canvas. This
// is only used on the hero, on demand, never on thumbnails or while racing.
function floorReflection(model:T.Group){
  const mirrored=new T.Group()
  mirrored.scale.y=-1
  const finish=new T.MeshBasicMaterial({vertexColors:true,transparent:true})
  finish.onBeforeCompile=shader=>{
    shader.vertexShader='varying float rise;\n'+shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nrise=-(modelMatrix*vec4(transformed,1.)).y;')
    shader.fragmentShader='varying float rise;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      float wave=sin(gl_FragCoord.y*.83)*.025;
      diffuseColor.a=.22*(1.-smoothstep(.02,.51,rise+wave))*smoothstep(0.,95.,gl_FragCoord.y);
      #include <opaque_fragment>
    `)
  }
  for(const part of [...model.getObjectByName('chassis')!.children,...model.children]){
    if(!(part instanceof T.Mesh)||!['paint','trim','wheel'].includes(part.name))continue
    const echo=new T.Mesh(part.geometry,finish)
    echo.position.copy(part.position)
    echo.scale.copy(part.scale)
    echo.rotation.copy(part.rotation)
    echo.renderOrder=-1
    mirrored.add(echo)
  }
  model.add(mirrored)
}

const previewAngle=2.44
function createStudio(){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'})
  renderer.setClearColor(0,0)
  renderer.toneMapping=T.NeutralToneMapping
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(20,1,.1,30)
  const key=new T.DirectionalLight(0xfff6ea,2.35)
  key.position.set(-4,6,4)
  const rim=new T.DirectionalLight(0xd2efff,2.05)
  rim.position.set(5,3,-3)
  scene.add(key,rim,new T.HemisphereLight(0xe3f7ff,0xb3bbdb,1.6))
  scene.environment=studio()
  scene.environmentIntensity=.64
  const canvas=renderer.domElement
  // Prevent a native fling swallowing the next tap on a paint or confirm button.
  canvas.addEventListener('touchstart',e=>e.preventDefault(),{passive:false})
  let model:T.Group|undefined
  let angle=previewAngle,small=false,hero=false,light=''

  function resize(width:number,height:number,thumbnail=false){
    small=thumbnail
    const limit=matchMedia('(pointer:coarse)').matches?1250000:2200000
    const scale=Math.min(2,Math.max(1.5,devicePixelRatio),Math.sqrt(limit/(width*height)))
    const w=Math.round(width*scale),h=Math.round(height*scale)
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false)
    camera.aspect=width/height
  }
  function render(){
    if(!model)return
    const span=small?2.54:hero?Math.max(2.68,5.36/camera.aspect):Math.max(3.18,5.67/camera.aspect)
    camera.position.set(0,hero?2.11:2.66,13.5)
    camera.lookAt(0,small?.71:hero?.63:.56,0)
    camera.fov=T.MathUtils.radToDeg(2*Math.atan(span/27))
    camera.updateProjectionMatrix()
    model.rotation.y=angle
    // Keep the visible silhouette centered as the nearest corner moves towards the lens.
    model.position.x=-.14*Math.sin(2*angle)
    renderer.render(scene,camera)
  }
  function illuminate(view:string){
    light=view
    const sunset=view==='studio'
    hero=sunset||view==='lobby'
    key.color.setHex(sunset?0xffded3:0xfff6ea)
    key.intensity=hero?1.65:2.35
    rim.color.setHex(sunset?0xffc589:0xd2efff)
    rim.intensity=sunset?3.72:2.05
    scene.environmentIntensity=hero?.47:.64
  }
  function display(id:number,color?:number,reset=true,compact=false,kit?:Kit,view=''){
    const old=model
    const car=createRaceCar(id,color,compact,false,'showroom')
    model=car.root
    if(kit)fitKit(model,kit,compact)
    illuminate(view)
    if(hero){
      floorReflection(model)
      const surface=(name:string)=>(car.root.getObjectByName(name) as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>).material
      const paint=surface('paint'),glass=surface('glass')
      paint.metalness=.27
      paint.roughness=.183
      glass.roughness=.095
      const wheel=surface('wheel')
      wheel.color.setScalar(1.63)
      wheel.roughness=.29
      wheel.metalness=.44
      surface('lamps').color.setScalar(1.48)
      raceReflections(paint,glass,true).setEnvironment(view==='studio'?'port':'harbor')
    }
    if(view==='flame'){
      car.update(0,20,0,.44,0)
      const jet=model.getObjectByName('jets')
      if(jet)jet.scale.z=.85
    }
    old?.removeFromParent()
    scene.add(model)
    if(reset)angle=view==='flame'||view==='wing'?.66:view==='decal'?2.8:previewAngle
    render()
    if(old)release(old)
  }
  function rotate(radians:number){
    angle=(angle+radians)%(2*Math.PI)
    render()
  }
  function snapshot(target:HTMLCanvasElement){
    target.width=canvas.width
    target.height=canvas.height
    target.getContext('2d')!.drawImage(canvas,0,0)
  }
  function clear(){
    if(model)release(model)
    model=undefined
    renderer.renderLists.dispose()
    // Keep one small reusable WebGL context even when opening the garage repeatedly.
    renderer.setSize(1,1,false)
  }
  // Room updates and the vehicle strip may both request thumbnails while a
  // player is inspecting a car. Borrow the renderer without losing their pose.
  function previews(width:number,draw:()=>void){
    const saved={model,angle,light,small,aspect:camera.aspect,width:canvas.width,height:canvas.height}
    model?.removeFromParent()
    model=undefined
    try{
      resize(width,Math.round(width*120/236),true)
      draw()
    }finally{
      if(saved.model){
        if(model)release(model)
        model=saved.model
        scene.add(model)
        angle=saved.angle
        small=saved.small
        camera.aspect=saved.aspect
        illuminate(saved.light)
        renderer.setSize(saved.width,saved.height,false)
        render()
      }else clear()
    }
  }
  canvas.addEventListener('webglcontextrestored',render)
  return {canvas,display,rotate,resize,render,snapshot,clear,previews}
}

let shared:ReturnType<typeof createStudio>|undefined
function getStudio(){
  if(!shared)shared=createStudio()
  return shared
}

// The lobby and static thumbnails share the same off-screen renderer.
export function lobbyStage(){return getStudio()}

const thumbnails=new Map<number,HTMLCanvasElement>()
function prepareThumbnails(requested=vehicles){
  const missing=requested.filter(v=>!thumbnails.has(v.id))
  if(!missing.length)return
  const stage=getStudio()
  stage.previews(236,()=>{
    for(const {id} of missing){
      const thumb=document.createElement('canvas')
      stage.display(id,undefined,true,true)
      stage.snapshot(thumb)
      thumbnails.set(id,thumb)
    }
  })
}

// Several friends can pick the same car. Never move a live garage tile into the roster.
export function carThumbnail(id:number,paint?:number,kit?:Kit,width=236){
  if(paint!==undefined||kit||width>236){
    const stage=getStudio()
    const canvas=document.createElement('canvas')
    stage.previews(width,()=>{
      stage.display(id,paint,true,width<=236,kit)
      stage.snapshot(canvas)
    })
    return canvas
  }
  // Opening a room needs just its members, not a render of the whole grid.
  const vehicle=vehicles.find(v=>v.id===id)??vehicles[0]
  prepareThumbnails([vehicle])
  const thumb=thumbnails.get(vehicle.id)!
  const copy=document.createElement('canvas')
  copy.width=thumb.width
  copy.height=thumb.height
  copy.getContext('2d')!.drawImage(thumb,0,0)
  return copy
}

export function mountCar(host:HTMLElement,tiles:HTMLButtonElement[]){
  const stage=getStudio()
  let strip:IntersectionObserver|undefined
  const canvas=stage.canvas
  canvas.id='showCar'
  canvas.tabIndex=0
  canvas.setAttribute('aria-label','拖动或用左右方向键旋转赛车')
  host.append(canvas)
  let width=0,height=0
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w || !h || (w===width && h===height))return
    width=w
    height=h
    stage.resize(w,h)
    stage.render()
  }
  resize()
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  let drag:{id:number,x:number}|undefined
  let frame=0,delta=0
  function spin(){
    frame=0
    stage.rotate(delta)
    delta=0
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0||drag)return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX}
  }
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId||!canvas.clientWidth)return
    delta+=(e.clientX-drag.x)*Math.PI*2/canvas.clientWidth
    drag.x=e.clientX
    if(!frame)frame=requestAnimationFrame(spin)
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(drag?.id===e.pointerId)drag=undefined
  }
  canvas.onkeydown=e=>{
    if(e.key!=='ArrowRight' && e.key!=='ArrowLeft')return
    e.stopPropagation()
    e.preventDefault()
    stage.rotate(e.key==='ArrowRight'?.28:-.28)
  }
  return {
    display(...args:Parameters<typeof stage.display>){
      if(frame && args[2]!==false){
        cancelAnimationFrame(frame)
        frame=delta=0
      }
      stage.display(...args)
    },
    resize,
    thumbnails(){
      if(strip)return
      // Render just the visible strip and its immediate neighbours, in a
      // single batch. A quick visit to the showroom need not build 15 cars.
      strip=new IntersectionObserver(entries=>{
        if(!canvas.isConnected)return
        const visible=entries.filter(e=>e.isIntersecting).map(e=>tiles.indexOf(e.target as HTMLButtonElement))
        prepareThumbnails(visible.map(i=>vehicles[i]))
        for(const i of visible){
          tiles[i].replaceChildren(thumbnails.get(vehicles[i].id)!)
          strip?.unobserve(tiles[i])
        }
      },{root:tiles[0].parentElement,rootMargin:'0px 12%'})
      for(const tile of tiles)strip.observe(tile)
    },
    close(){
      cancelAnimationFrame(frame)
      strip?.disconnect()
      observer.disconnect()
      canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=null
      canvas.onkeydown=null
      canvas.remove()
      stage.clear()
    }
  }
}
