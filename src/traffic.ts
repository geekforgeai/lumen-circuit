import * as T from 'three'
import { createRaceCar } from './car'
import type {Kit} from './custom'
import {fitKit,placeShadow} from './fit-kit'
import { gridCar } from './catalog'
import { capacity } from './net-protocol'
import type { Track } from './drive'

const paint=[
  [0x1deafa,0xffffff,0x47dcff],
  [0xff4f54,0x671d40,0xffede5],
  [0xffbe09,0x242445,0xff7923],
  [0x9d66ff,0x2a125d,0xffabe8],
  [0x20d893,0x074870,0xc9fb35],
  [0xff74bc,0xffecfa,0x912078]
] as const
export const teamColors=paint.map(c=>'#'+c[0].toString(16).padStart(6,'0'))
export type Pose={s:number,offset:number,heading:number,speed:number,steer:number,drift:number,boost:number,airHeight?:number,airPitch?:number}
export type Traffic={id:number,name:string,state:Pose,place?:number,car?:number,paint?:number,kit?:Kit,official?:boolean}

// id 0 is used for the translucent non-contact rival in time trial mode only.
export function createTraffic(scene:T.Scene,track:Track,camera:T.Camera,model:number,paintColor?:number) {
  const fleet=new Map<number,ReturnType<typeof createRaceCar>>()
  const labelRoot=document.getElementById('names')!
  labelRoot.replaceChildren()
  // Reset the offline palette after leaving a full online grid. Online
  // roster IDs 0..5 are mapped to 1..6 before the minimap is constructed.
  teamColors.length=paint.length
  for(let i=1;i<teamColors.length;i++)teamColors[i]='#'+gridCar(model,i).color.toString(16).padStart(6,'0')
  const labels=Array.from({length:Math.max(paint.length,capacity+1)},()=>{
    const label=document.createElement('div')
    label.hidden=true
    labelRoot.append(label)
    return label
  })
  const tag=new T.Vector3()
  const xs=new Float32Array(labels.length),ys=new Float32Array(labels.length)
  let shown=0
  function render(others:Traffic[],player:Pose,dt:number,photo=false,focus?:number){
    for(const model of fleet.values())model.root.visible=false
    let visible=0,count=0
    for(const {id,name,state:q,place,car:remote,paint:colour,kit,official} of others) {
      const dist=T.MathUtils.euclideanModulo(q.s-player.s+track.length/2,track.length)-track.length/2
      if(dist < (photo?-45:-6) || dist > (photo?10:250)) continue
      // Hide overlapping cars in non-contact events, including friend races.
      const reach=Math.hypot(dist,q.offset-player.offset)
      if(id!==focus&&((!photo&&dist< -1.8 && Math.abs(q.offset-player.offset)<2.45) || (!id && dist< -1) ||
         ((!id||remote!==undefined)&&reach<1.8)))continue
      if(!fleet.has(id)){
        const vehicle=createRaceCar(remote??gridCar(model,id).id,remote?colour:id?undefined:paintColor,true,official?'official':!id)
        if(id && kit)fitKit(vehicle.root,kit,true)
        fleet.set(id,vehicle);scene.add(vehicle.root)
      }
      const car=fleet.get(id)!
      const p=track.sample(q.s,q.offset)
      const x=p.x-p.tz*q.offset,z=p.z+p.tx*q.offset
      car.root.visible=true
      const y=(p.y??0)+(q.airHeight??0)
      const pitch=Math.atan(p.grade??0)+(q.airPitch??0)
      placeShadow(car.root,q.airHeight??0)
      car.root.position.set(x,y,z)
      car.root.rotation.set(pitch,Math.atan2(-p.tx,-p.tz),0,'YXZ')
      car.root.rotateY(-q.heading)
      car.update(dt,q.speed,q.steer,q.boost,q.drift)
      if(photo||dist<2 || dist>83)continue
      tag.set(x,y+1.91,z).project(camera)
      const u=50+50*tag.x,v=50-50*tag.y
      if(tag.z>1||tag.z<0||u<4||u>96||v<24||v>58)continue
      let blocked=false
      for(let i=0;i<count;i++)if(Math.abs(xs[i]-u)<6.5&&Math.abs(ys[i]-v)<4.5){blocked=true;break}
      if(blocked)continue
      xs[count]=u;ys[count++]=v
      const label=labels[id]
      if(label.style.getPropertyValue('--car')!==teamColors[id])label.style.setProperty('--car',teamColors[id])
      const caption=place?place+'  '+name:name
      if(label.textContent!==caption)label.textContent=caption
      label.style.left=u+'%';label.style.top=v+'%'
      label.style.opacity=String(Math.min(1,(83-dist)/32))
      visible|=1<<id
    }
    // Keep already visible nameplates mounted. The six-car pack used to
    // toggle the hidden attribute twice on each racing frame.
    const changed=visible^shown
    if(changed)for(let i=0;i<labels.length;i++){
      if(changed&(1<<i))labels[i].hidden=!(visible&(1<<i))
    }
    shown=visible
  }
  return render
}
