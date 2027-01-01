import * as T from 'three'
import { buildCourse } from './courses'
import {courseVisibility} from './course-visibility'
import { createCompactTrack } from './compact-track'
import { buildCompactScene } from './compact-scene'
import { createTrainingCourse, trainingScenery, type TrialPad } from './training-course'
import { createTraces } from './training-traces'
import type { TrainingFrame } from './training-replay'
import type { CourseId } from './catalog'
import {kitId,stock,type Kit} from './custom'
import {fitKit} from './fit-kit'
import {contactLight} from './contact-light'
import { createRaceCar } from './car'
import { createDrive } from './drive'
import { createEffects } from './effects'
import { createTraffic, type Traffic } from './traffic'
import { createBridgeRain } from './bridge-rain'
import { MobileFrames } from './render-budget'
import { angleGap,ChaseMotion,cornerLift } from './chase-motion'
import type { FinishFrame } from './finish-take'
import { gridCamera,finishCamera } from './race-film'
import skyURL from './assets/sky.webp'

// Give the shared download one head start, even if several rounds load
// while it is pending. Keep the image on the CPU, never a scene or texture.
let panorama:HTMLImageElement|undefined
let loadingSky:Promise<void>|undefined
let failedSky=false
export function warmSky(){
  if(loadingSky&&!failedSky)return
  failedSky=false
  loadingSky=new Promise<void>(resolve=>{
    const timer=setTimeout(resolve,1500)
    const finish=(image?:HTMLImageElement)=>{
      clearTimeout(timer)
      if(image)panorama=image
      else failedSky=true
      resolve()
    }
    new T.ImageLoader().load(skyURL,finish,undefined,()=>finish())
  })
}

// The sunset and night shaders use the red channel as a cloud mask.
// Fade to a pale horizon and leave the upper sky clear for stars.
function clearSky(){
  const canvas=document.createElement('canvas')
  canvas.width=2;canvas.height=64
  const ctx=canvas.getContext('2d')!
  const gradient=ctx.createLinearGradient(0,0,0,64)
  gradient.addColorStop(0,'#145ad8')
  gradient.addColorStop(.72,'#39afff')
  gradient.addColorStop(1,'#c1eaff')
  ctx.fillStyle=gradient;ctx.fillRect(0,0,2,64)
  return canvas
}
function skyTexture(){
  const texture=new T.Texture(panorama??clearSky())
  texture.colorSpace=T.SRGBColorSpace
  texture.wrapS=T.MirroredRepeatWrapping
  texture.needsUpdate=true
  return texture
}

function lightScene(scene:T.Scene, texture:T.Texture,course:CourseId) {
  const sunset=course==='port'||course==='bazaar'||course==='hanami'||course==='caldera'
  const night=course==='bridge'||course==='neon'||course==='aurora'
  const skyGeo = new T.SphereGeometry(1050,96,48)
  const pos=skyGeo.getAttribute('position'), uv=skyGeo.getAttribute('uv')
  for(let i=0;i<pos.count;i++) {
    const elevation=Math.asin(T.MathUtils.clamp(pos.getY(i)/1050,-1,1))
    uv.setXY(i,uv.getX(i)*2+.11,(elevation+.058)/.81)
  }
  const sky=new T.Mesh(skyGeo,new T.MeshBasicMaterial({map:texture,side:T.BackSide,fog:false,depthWrite:false}))
  // Reuse the painted cloud silhouettes. Evaluate the lighting on the sphere
  // so that the setting sun stays fixed over the water as the camera turns.
  if(sunset || night){
    sky.material.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 skyDir;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n skyDir=position;')
      shader.fragmentShader='varying vec3 skyDir;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        vec3 ray=normalize(skyDir);
        vec3 paint=texture2D(map,vMapUv).rgb;
        float cloud=smoothstep(.15,.92,paint.r);
        float h=max(0.,ray.y);
        ${sunset?`
          vec3 sun=normalize(vec3(-.36,.105,-1.));
          float dist=length(sun-ray);
          vec3 atmosphere=mix(vec3(1.,.49,.18),vec3(.83,.18,.25),smoothstep(0.,.22,h));
          atmosphere=mix(atmosphere,vec3(.15,.058,.40),smoothstep(.14,.48,h));
          vec3 clouds=mix(vec3(.55,.095,.13),vec3(1.,.61,.25),smoothstep(.3,1.,paint.r));
          vec3 color=mix(atmosphere,clouds,cloud*.95)+vec3(1.,.53,.12)*exp(-dist*6.)*.9;
          color+=vec3(1.,.94,.58)*(1.-smoothstep(.032,.034,dist));
        `:`
          vec3 color=mix(vec3(.76,.16,.34),vec3(.08,.037,.31),smoothstep(.0,.12,h));
          color=mix(color,vec3(.003,.013,.102),smoothstep(.08,.36,h));
          color+=cloud*vec3(.125,.044,.14)*exp(-h*6.);
          vec3 cell=floor(ray*560.);
          float star=fract(sin(dot(cell,vec3(37.113,7.127,17.89)))*2237.3);
          color+=step(.998,star)*smoothstep(.11,.42,h)*vec3(.33,.47,.86);
          ${course==='aurora'?`
          color*=vec3(.12,.52,.73);
          float wave=ray.x*6.+ray.z*3.4;
          float band=h-.19-.07*sin(wave*1.82)-.048*cos(3.*wave+.28);
          float linen=.78+.13*sin(wave*37.+h*9.)+.09*sin(131.*wave);
          color+=linen*vec3(.015,1.,.53)*exp(-abs(band)*23.);
          color+=linen*vec3(.05,.39,.68)*exp(-abs(band-.09)*9.);
          `:''}
        `}
        ${course==='hanami'?`
          color=mix(color,vec3(.45,.54,1.),smoothstep(.14,.43,h)*.64);
          color=mix(color,vec3(1.,.7,.8),cloud*.36);`:''}
        ${course==='caldera'?'color*=vec3(1.16,.62,.51);':''}
        diffuseColor.rgb=color;
      `)
    }
  }else{
    // Broad daylight and the small solar disc live in the existing sky
    // draw. Use a world-space direction, never a screen-space lens flare.
    sky.material.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 skyRay;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n skyRay=position;')
      shader.fragmentShader='varying vec3 skyRay;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec3 ray=normalize(skyRay);
        vec3 sun=normalize(vec3(-.41,.19,-1.));
        vec3 delta=ray-sun;
        float halo=1./(1.+dot(delta,delta)*650.);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.56,.82,1.),.17*(1.-smoothstep(.0,.18,ray.y)));
        diffuseColor.rgb+=vec3(1.,.71,.37)*halo*(.56+2.6*halo*halo*halo);
      `)
    }
  }
  sky.renderOrder=-100
  scene.add(sky)
  scene.fog=new T.Fog(0xabe1ff,190,860)
  scene.background=new T.Color(0x8dd4ff)
  const sun=new T.DirectionalLight(0xfff2d6,2.1)
  const fill=new T.HemisphereLight(0xe0f4ff,0xb8a0a0,1.95)
  sun.position.set(-100,150,70)
  if(course==='sakura'){
    scene.fog=new T.Fog(0xffe6ed,140,775)
    sun.color.setHex(0xffe6c6)
    fill.color.setHex(0xf1eaff)
    fill.groundColor.setHex(0xd69aa8)
  }else if(sunset){
    scene.fog=new T.Fog(0xffb486,135,740)
    sun.color.setHex(0xffb170);sun.intensity=3.4
    sun.position.set(-36,24,-100)
    fill.color.setHex(0xffddf2);fill.groundColor.setHex(0xc37a91)
  }else if(night){
    scene.fog=new T.Fog(0x775693,330,1190)
    sun.color.setHex(0x83caff);sun.intensity=1.76
    fill.color.setHex(0x9db3ff);fill.groundColor.setHex(0xa26bf5);fill.intensity=1.52
    const rim=new T.DirectionalLight(0xff67e2,1.55)
    rim.position.set(60,32,-60)
    scene.add(rim)
  }
  if(course==='hanami')scene.fog=new T.Fog(0xffd4d2,160,790)
  if(course==='caldera')scene.fog=new T.Fog(0xde7e68,220,1130)
  if(course==='aurora')scene.fog=new T.Fog(0x235588,320,1090)
  if(course==='spine'){
    scene.fog=new T.Fog(0xa5cecd,305,1090)
    sun.color.setHex(0xffd89c);sun.intensity=2.78
  }
  scene.add(sun,fill)
  const canvas=document.createElement('canvas')
  canvas.width=512;canvas.height=256
  const ctx=canvas.getContext('2d')!
  const grad=ctx.createLinearGradient(0,0,0,256)
  const colors=night?['#14275a','#3884fb','#d885ff','#1d2352','#426395']:
    sunset?['#634fb9','#ffaf82','#fff6b8','#653853','#ad748b']:['#307eff','#d3f3ff','#fff','#37415e','#8291ab']
  ;[0,.42,.49,.51,1].forEach((k,i)=>grad.addColorStop(k,colors[i]))
  ctx.fillStyle=grad;ctx.fillRect(0,0,512,256)
  ctx.fillStyle='#fff';ctx.fillRect(35,59,159,14);ctx.fillRect(274,32,93,14)
  const env=new T.CanvasTexture(canvas)
  env.mapping=T.EquirectangularReflectionMapping
  env.colorSpace=T.SRGBColorSpace
  scene.environment=env
  scene.environmentIntensity=.45
  return sky
}

export async function createWorld(canvas:HTMLCanvasElement,course:CourseId|'practice'='harbor',model=7,paint?:number,kit:Kit=stock,rain=true,waitForSky=true,compact:boolean|'red'=false,bench:TrialPad=false) {
  // A multiplayer grid should never wait for a cosmetic download.
  if(!loadingSky)warmSky()
  if(waitForSky)await loadingSky
  const mobile=matchMedia('(pointer:coarse)').matches
  const frames=mobile?new MobileFrames():undefined
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:mobile?'default':'high-performance',alpha:false})
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(48,1,.12,1350)
  const sky=lightScene(scene,skyTexture(),course==='practice'?'harbor':course)
  const circuit=course==='practice'?undefined:buildCourse(scene,course)
  const track=circuit??{...(compact?createCompactTrack(compact==='red'):createTrainingCourse(bench)),update:()=>{}}
  if(compact)buildCompactScene(scene,compact==='red')
  else if(course==='practice')trainingScenery(scene,track,bench)
  const selectScenery=courseVisibility(scene)
  const traces=createTraces(scene,track)
  const d=createDrive(track,'assist',model)
  const car=createRaceCar(model,paint)
  fitKit(car.root,kit)
  const groundLight=contactLight(car.root,course,kit.flame,course==='bridge'&&rain)
  car.setEnvironment(course,sky.material.map)
  function drawScene(){
    // A late download can only update a world that is still rendering.
    if(panorama&&sky.material.map?.image!==panorama){
      sky.material.map?.dispose()
      sky.material.map=skyTexture()
      car.setEnvironment(course,sky.material.map)
    }
    renderer.render(scene,camera)
  }
  scene.add(car.root)
  const fx=createEffects(scene,car.root,kit.flame,mobile)
  const weather=course==='bridge'&&rain&&circuit?createBridgeRain(scene,camera,circuit,car.root):undefined
  fx.setWet(!!weather)
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  const renderTraffic=createTraffic(scene,track,camera,model,paint)
  let others:Traffic[]=[]
  let focus:Traffic|undefined
  function traffic(value:Traffic[],watch?:number){
    others=value
    const target=watch===undefined?undefined:value.find(p=>p.id===watch)
    if(target?.id!==focus?.id)resetView()
    focus=target
    car.root.visible=!focus
  }
  let visualTime=0,scale=1,apexLift:number|undefined
  const chase=new ChaseMotion()
  function resize() {
    frames?.reset()
    const w=canvas.clientWidth||innerWidth, h=canvas.clientHeight||innerHeight
    const ratio=Math.min(devicePixelRatio,1.65,Math.sqrt((mobile?1280000:2150000)/(w*h))) * scale
    // Allocate the drawing buffer once per change, even when both the
    // viewport and the desired pixel density changed during rotation.
    if(canvas.width!==Math.floor(w*ratio)||canvas.height!==Math.floor(h*ratio)||renderer.getPixelRatio()!==ratio)
      renderer.setDrawingBufferSize(w,h,ratio)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
  }
  function render(dt:number,frame?:TrainingFrame,overhead=false,grid?:number) {
    if(frames&&!frame){
      const delta=frames.draw(dt,d.elapsed)
      if(delta===undefined)return
      dt=delta
    }
    visualTime+=dt
    // Follow the actual opponent mesh. Remote snapshots omit private jet
    // timers and slip direction, so use the tangent-based chase camera.
    const state=focus?{...focus.state,airHeight:focus.state.airHeight??0,airPitch:focus.state.airPitch??0,
      travelYaw:0,free:false,hit:0,burstFlash:0,burstKind:'' as const}:frame??d
    const {s,offset,speed,heading,steer,drift,boost}=state
    const p=track.sample(s,offset)
    const yaw=Math.atan2(-p.tx,-p.tz)
    const x=p.x-p.tz*offset,z=p.z+p.tx*offset
    const ground=p.y??0
    const grade=Math.atan(p.grade??0)
    const altitude=state.airHeight
    car.root.position.set(x,ground+altitude,z)
    car.root.rotation.set(grade+state.airPitch,yaw,0,'YXZ')
    groundLight(altitude,boost)
    car.root.rotateY(-heading)
    // At exactly ±π a wrapped angle can alternate signs between frames.
    const slip=focus ? angleGap(0,heading) : (frame??d).slipAngle
    car.update(dt,speed,steer,boost,drift,slip)
    car.root.updateMatrix()
    if(!focus)fx.update(dt,frame??d)
    track.update(visualTime)
    // Replays only carry the free-driving flag, not the selected profile.
    const deep=state.free && d.profile==='deep'
    chase.update(dt,state,yaw,slip,reduce.matches,deep,!compact)
    const {load,fov,kick,roll}=chase
    const flight=Math.min(1,altitude*.3)
    // Derive deep-mode height, arm and pitch from the same tire load on
    // every course, including slow-motion playback of the training pad.
    let rise=deep ? cornerLift(slip,drift,(frame??d).pivotLoad,reduce.matches) : 0
    if(!reduce.matches&&speed>10&&course!=='practice'&&!overhead){
      const ahead=track.sample(s+Math.min(38,speed*.78),offset)
      const bend=Math.abs(angleGap(yaw,Math.atan2(-ahead.tx,-ahead.tz)))
      rise=Math.max(rise,T.MathUtils.smoothstep(bend,.24,1.2)*(.35+.92*Math.max(load,Math.abs(drift))))
    }
    if(apexLift===undefined)apexLift=rise
    else apexLift+=(rise-apexLift)*(1-Math.exp(-dt*(rise>apexLift?4.7:2.9)))
    const framing=deep?T.MathUtils.smoothstep(apexLift,0,1.8):0
    const back=chase.back+framing*(1+.32*apexLift)
    let a=chase.yaw
    camera.fov=(overhead?51:fov)/Math.min(1,Math.max(.76,camera.aspect/1.55))
    camera.updateProjectionMatrix()
    const c=track.shortcut
    const forkLift=c?.start ? .82*Math.exp(-(((s-c.start+16)/62)**2)) : 0
    // Look one switchback ahead during the long mountain descent.
    const lift=apexLift+forkLift+(course==='spine'?1.35*Math.exp(-(((s-1970)/1050)**2)):0)
    const height=2.18+chase.rise+flight*.95+lift+kick+(reduce.matches?0:chase.boost*.04+load*.28)
    camera.position.set(x+Math.sin(a)*back,ground+altitude+height-grade*back,z+Math.cos(a)*back)
    const fork=track.divider
    if(fork && s>=fork.start-3 && s<=fork.end+back){
      const side=(camera.position.z-z)*p.tx-(camera.position.x-x)*p.tz
      const lane=offset>(fork.left+fork.right)/2
      const centre=lane?fork.right+.45:fork.left-.45
      const safe=lane?Math.max(centre,Math.min(9.4,side+offset)):Math.min(centre,Math.max(-9.4,side+offset))
      // At extreme angles a full divider correction can put the camera
      // beside or in front of the hood. Preserve at least half the arm.
      const limit=deep?back*.5:Infinity
      const shift=T.MathUtils.clamp(safe-offset-side,-limit,limit)
      camera.position.x-=p.tz*shift;camera.position.z+=p.tx*shift
      a=Math.atan2(camera.position.x-x,camera.position.z-z)
    }
    const tilt=reduce.matches?0:chase.boost*.014-.023*load
    const pitch=T.MathUtils.lerp(.163+lift*.066,Math.atan2(height-kick,back+3.4),framing)
    camera.rotation.set(grade-pitch-flight*.09+tilt,a-chase.pan,roll+kick*.14,'YXZ')
    if(overhead && bench){
      // Keep the complete turn in view at a fixed scale during replay.
      const heightFor=(depth:number,width:number)=>Math.max(depth,width/camera.aspect)/(2*Math.tan(camera.fov*Math.PI/360))
      if(bench==='hairpin'){
        camera.position.set(6,heightFor(51,48),Math.max(-173,z-13))
        camera.rotation.set(-Math.PI/2,0,0,'YXZ')
      }else{
        const view=track.sample(s+T.MathUtils.clamp(171-s,-22,16))
        const lateral=offset-T.MathUtils.clamp(offset,-28,28)
        camera.position.set(view.x-view.tz*lateral,heightFor(78,108),view.z+view.tx*lateral)
        camera.rotation.set(-Math.PI/2,Math.atan2(-view.tx,-view.tz),0,'YXZ')
      }
    }else if(overhead){
      camera.position.set(x+Math.sin(yaw)*5,ground+altitude+32,z+Math.cos(yaw)*5)
      camera.rotation.set(-1.40,yaw,0,'YXZ')
    }
    if(grid!==undefined)gridCamera(camera,track,state,grid)
    sky.position.copy(camera.position)
    camera.updateMatrixWorld()
    weather?.update(dt,speed,scale)
    renderTraffic(frame?[]:others,state,dt,false,focus?.id)
    selectScenery(camera)
    drawScene()
  }
  // A short tracking pan from the open side of the finish straight. Sample
  // the real road grade and stay inside the barriers even near the rail.
  function photo(dt:number,frame:FinishFrame,record=false){
    car.root.visible=true
    const {player:q,others:pack}=frame
    const p=track.sample(q.s,q.offset),y=(p.y??0)+(q.airHeight??0)
    const x=p.x-p.tz*q.offset,z=p.z+p.tx*q.offset
    car.root.position.set(x,y,z)
    car.root.rotation.set(Math.atan(p.grade??0)+(q.airPitch??0),Math.atan2(-p.tx,-p.tz),0,'YXZ')
    car.root.rotateY(-q.heading)
    groundLight(q.airHeight??0,q.boost)
    car.update(dt,q.speed,q.steer,q.boost,q.drift)
    finishCamera(camera,track,frame,record)
    camera.updateMatrixWorld()
    sky.position.copy(camera.position)
    track.update(visualTime+=dt)
    weather?.update(dt,q.speed,scale)
    renderTraffic(pack,q,dt,true)
    selectScenery(camera,true)
    drawScene()
  }
  function resetView(){
    frames?.reset()
    apexLift=undefined;chase.reset()
    fx.reset()
    weather?.reset()
  }
  function reset(respawn? :()=>void) {
    if(respawn) respawn()
    else d.reset()
    resetView()
    traces.hide()
    render(0)
  }
  function setScale(n:number){
    fx.setQuality(n)
    car.setQuality(n)
    if(n!==scale){ scale=n;resize() }
  }
  // prepareWorld sets the chosen quality and handling, then calls reset().
  // Drawing here as well used to submit a redundant full-size startup frame.
  resize()
  function dispose(){
    weather?.dispose()
    const textures=new Set<T.Texture>()
    const materials=new Set<T.Material>()
    const geometries=new Set<T.BufferGeometry>()
    scene.traverse(obj=>{
      if(obj instanceof T.Sprite)materials.add(obj.material)
      if(obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Points){
        geometries.add(obj.geometry)
        for(const mat of Array.isArray(obj.material)?obj.material:[obj.material])materials.add(mat)
      }
    })
    for(const m of materials){
      for(const v of Object.values(m))if(v instanceof T.Texture)textures.add(v)
      m.dispose()
    }
    for(const g of geometries)g.dispose()
    for(const t of textures)t.dispose()
    scene.environment?.dispose()
    renderer.resetState()
    renderer.dispose()
  }
  return {drive:d,track,render,photo,resize,setScale,reset,resetView,traces,traffic,course,compact,model,paint,kit:kitId(kit),rain,dispose}
}
