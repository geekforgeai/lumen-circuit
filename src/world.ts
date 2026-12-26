import * as T from 'three'
import { createHarbor } from './harbor'
import { createCar } from './car'
import { createDrive } from './drive'
import { createEffects } from './effects'
import { createTraffic, type Traffic } from './traffic'
import skyURL from './assets/sky.png'

// The road tangent and the two local angles may each wrap at ±π.
function angleGap(from:number,to:number) {
  return Math.atan2(Math.sin(to-from),Math.cos(to-from))
}

function daytime(scene:T.Scene, texture:T.Texture) {
  const skyGeo = new T.SphereGeometry(1050,96,48)
  const pos=skyGeo.getAttribute('position'), uv=skyGeo.getAttribute('uv')
  for(let i=0;i<pos.count;i++) {
    const elevation=Math.asin(T.MathUtils.clamp(pos.getY(i)/1050,-1,1))
    uv.setXY(i,uv.getX(i)*2+.11,(elevation+.058)/.81)
  }
  texture.colorSpace=T.SRGBColorSpace
  texture.wrapS=T.MirroredRepeatWrapping
  const sky=new T.Mesh(skyGeo,new T.MeshBasicMaterial({map:texture,side:T.BackSide,fog:false,depthWrite:false}))
  sky.renderOrder=-100
  scene.add(sky)
  scene.fog=new T.Fog(0xabe1ff,190,860)
  scene.background=new T.Color(0x8dd4ff)
  const sun=new T.DirectionalLight(0xfff2d6,2.1)
  sun.position.set(-100,150,70)
  scene.add(sun,new T.HemisphereLight(0xe0f4ff,0xb8a0a0,1.95))
  const canvas=document.createElement('canvas')
  canvas.width=512;canvas.height=256
  const ctx=canvas.getContext('2d')!
  const grad=ctx.createLinearGradient(0,0,0,256)
  for(const [k,c] of [[0,'#307eff'],[.42,'#d3f3ff'],[.49,'#fff'],[.51,'#37415e'],[1,'#8291ab']] as const) grad.addColorStop(k,c)
  ctx.fillStyle=grad;ctx.fillRect(0,0,512,256)
  ctx.fillStyle='#fff';ctx.fillRect(35,59,159,14);ctx.fillRect(274,32,93,14)
  const env=new T.CanvasTexture(canvas)
  env.mapping=T.EquirectangularReflectionMapping
  env.colorSpace=T.SRGBColorSpace
  scene.environment=env
  scene.environmentIntensity=.45
  return sky
}

export async function createWorld(canvas:HTMLCanvasElement) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',alpha:false})
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(48,1,.12,1350)
  const sky=daytime(scene,await new T.TextureLoader().loadAsync(skyURL))
  const track=createHarbor(scene)
  const d=createDrive(track)
  const car=createCar()
  scene.add(car.root)
  const fx=createEffects(scene,car.root)
  const renderTraffic=createTraffic(scene,track,camera)
  let others:Traffic[]=[]
  const traffic=(value:Traffic[])=>{others=value}
  let visualTime=0, fov=48, turn=0, scale=1
  let chaseYaw:number|undefined
  function resize() {
    const w=canvas.clientWidth||innerWidth, h=canvas.clientHeight||innerHeight
    const ratio=Math.min(devicePixelRatio,1.65,Math.sqrt(2150000/(w*h))) * scale
    renderer.setPixelRatio(ratio)
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
  }
  function render(dt:number) {
    visualTime+=dt
    const {s,offset,speed,heading,steer,drift,boost,hit,burstKind,burstFlash}=d
    const p=track.sample(s)
    const yaw=Math.atan2(-p.tx,-p.tz)
    const x=p.x-p.tz*offset,z=p.z+p.tx*offset
    car.root.position.set(x,0,z)
    car.root.rotation.y=yaw-heading
    car.update(dt,speed,steer,boost,drift)
    fx.update(dt,d)
    track.update(visualTime)
    // Keep the chase heading stable. A short FOV pulse still reads over sustained nitro.
    const surge=burstFlash*(burstKind==='combo'?2.4:burstKind==='double'?1.9:1.35)
    const target=48+Math.min(5,Math.abs(speed)*.085)+boost*5.2+surge
    const t=1-Math.exp(-dt*9)
    fov+=(target-fov)*t
    let a:number
    if(d.profile==='sport'){
      // Smooth in world space. The changing track tangent cancels out of
      // travelYaw when the car follows a straight line through a bend.
      const targetYaw=yaw-d.travelYaw-.19*angleGap(d.travelYaw,heading)
      if(chaseYaw===undefined)chaseYaw=targetYaw
      chaseYaw+=angleGap(chaseYaw,targetYaw)*(1-Math.exp(-dt*13))
      a=chaseYaw
    }else{
      turn+=(heading*.23-turn)*t
      a=yaw-turn
    }
    camera.fov=fov/Math.min(1,Math.max(.76,camera.aspect/1.55))
    camera.updateProjectionMatrix()
    const back=6.58+Math.abs(speed)*.002+boost*.1
    const kick=Math.sin(visualTime*110)*.042*hit
    camera.position.set(x+Math.sin(a)*back,2.18+kick+boost*.04,z+Math.cos(a)*back)
    camera.rotation.set(-.163+boost*.014,a,-drift*.018+kick*.14,'YXZ')
    sky.position.copy(camera.position)
    camera.updateMatrixWorld()
    renderTraffic(others,d,dt)
    renderer.render(scene,camera)
  }
  function reset(respawn? :()=>void) {
    if(respawn) respawn()
    else d.reset()
    fov=48;turn=0;chaseYaw=undefined
    fx.reset()
    render(0)
  }
  function setScale(n:number){ if(n!==scale){ scale=n;resize() } }
  resize()
  reset()
  return {drive:d,track,render,resize,setScale,reset,traffic}
}
