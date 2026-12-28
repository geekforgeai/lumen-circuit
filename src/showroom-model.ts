import * as T from 'three'
import {createRaceCar} from './car'
import {fitKit} from './fit-kit'
import type {Kit} from './custom'
import {vehicles} from './catalog'

// Sky, garage floor and rectangular strip lights reflected in the car's clear coat.
function studio(){
  const data=new Uint16Array(512*256*4)
  const half=T.DataUtils.toHalfFloat
  const rgba=(c:T.Color)=>[half(c.r),half(c.g),half(c.b),half(1)]
  const lamp=rgba(new T.Color(6,7,8))
  const skylight=rgba(new T.Color(4.8,3.8,2.4))
  const pillar=rgba(new T.Color(0x102844))
  const sky=new T.Color(0x325492),horizon=new T.Color(0xc3e6ff)
  const wall=new T.Color(0x06142f),floor=new T.Color(0x8da5cf)
  for(let y=0;y<256;y++){
    const row=rgba(y<128?sky.clone().lerp(horizon,(y/128)**2):wall.clone().lerp(floor,(y-128)/128))
    for(let x=0;x<512;x++){
      const u=x%128
      const strip=(u>15 && u<119 && ((y>42 && y<53)||(y>66 && y<71)))||
        (u>16 && u<26 && y>82 && y<121)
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
  let angle=previewAngle

  function resize(width:number,height:number,small=false){
    const scale=Math.min(2,Math.max(1.5,devicePixelRatio),Math.sqrt(1800000/(width*height)))
    renderer.setSize(Math.round(width*scale),Math.round(height*scale),false)
    camera.aspect=width/height
    const span=small?2.54:Math.max(3.18,5.67/camera.aspect)
    camera.position.set(0,2.66,13.5)
    camera.lookAt(0,small?.71:.56,0)
    camera.fov=T.MathUtils.radToDeg(2*Math.atan(span/27))
    camera.updateProjectionMatrix()
  }
  function render(){
    if(!model)return
    model.rotation.y=angle
    // Keep the visible silhouette centered as the nearest corner moves towards the lens.
    model.position.x=-.14*Math.sin(2*angle)
    renderer.render(scene,camera)
  }
  function display(id:number,color?:number,reset=true,compact=false,kit?:Kit,view=''){
    const old=model
    const car=createRaceCar(id,color,compact,false,'showroom')
    model=car.root
    if(kit)fitKit(model,kit,compact)
    if(view==='flame'){
      car.update(0,20,0,.44,0)
      const jet=model.getObjectByName('jets')
      if(jet)jet.scale.z=.85
    }
    old?.removeFromParent()
    scene.add(model)
    if(reset)angle=view==='flame'||view==='wing'||(!view&&id===53)?.66:view==='decal'?2.8:previewAngle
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
  canvas.addEventListener('webglcontextrestored',render)
  return {canvas,display,rotate,resize,render,snapshot,clear}
}

let shared:ReturnType<typeof createStudio>|undefined
function getStudio(){
  if(!shared)shared=createStudio()
  return shared
}

// The lobby needs only a still. Do not leave another active renderer or render loop there.
let lobbyResize:ResizeObserver|undefined
let redrawLobby:(()=>void)|undefined
export function drawGarageCar(target:HTMLCanvasElement,id:number,paint?:number,kit?:Kit){
  lobbyResize?.disconnect()
  redrawLobby=undefined
  let w=0,h=0
  function draw(){
    const width=target.clientWidth,height=target.clientHeight
    if(!width || !height || (w===width && h===height) || shared?.canvas.isConnected)return
    const stage=getStudio()
    stage.resize(width,height)
    stage.display(id,paint,true,false,kit)
    stage.snapshot(target)
    stage.clear()
    w=width
    h=height
  }
  try{
    draw()
    lobbyResize=new ResizeObserver(draw)
    lobbyResize.observe(target)
    redrawLobby=draw
    return true
  }catch(error){
    console.warn('车库预览暂时不可用',error)
    return false
  }
}

const thumbnails=new Map<number,HTMLCanvasElement>()
function prepareThumbnails(requested=vehicles){
  const missing=requested.filter(v=>!thumbnails.has(v.id))
  if(!missing.length)return
  const stage=getStudio()
  stage.resize(236,120,true)
  for(const {id} of missing){
    const thumb=document.createElement('canvas')
    stage.display(id,undefined,true,true)
    stage.snapshot(thumb)
    thumbnails.set(id,thumb)
  }
  stage.clear()
}

// Several friends can pick the same car. Never move a live garage tile into the roster.
export function carThumbnail(id:number,paint?:number,kit?:Kit,width=236){
  if((paint!==undefined||kit||width>236)&&!shared?.canvas.isConnected){
    const stage=getStudio()
    stage.resize(width,Math.round(width*120/236),true)
    stage.display(id,paint,true,width<=236,kit)
    const canvas=document.createElement('canvas')
    stage.snapshot(canvas)
    stage.clear()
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
  prepareThumbnails()
  vehicles.forEach(({id},i)=>tiles[i].replaceChildren(thumbnails.get(id)!))
  const canvas=stage.canvas
  canvas.id='showCar'
  canvas.tabIndex=0
  canvas.setAttribute('aria-label','拖动或用左右方向键旋转赛车')
  host.append(canvas)
  function resize(){
    if(!canvas.clientWidth || !canvas.clientHeight)return
    stage.resize(canvas.clientWidth,canvas.clientHeight)
    stage.render()
  }
  resize()
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  let drag:{id:number,x:number}|undefined
  canvas.onpointerdown=e=>{
    if(e.button!==0||drag)return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX}
  }
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    stage.rotate((e.clientX-drag.x)*Math.PI*2/canvas.clientWidth)
    drag.x=e.clientX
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
    display:stage.display,
    close(){
      observer.disconnect()
      canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=null
      canvas.onkeydown=null
      canvas.remove()
      stage.clear()
      redrawLobby?.()
    }
  }
}
