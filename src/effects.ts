import * as THREE from 'three'
import {colors as flames} from './custom.ts'
import {createWake} from './wake.ts'
import type { createDrive } from './drive'

const burstColors={single:0x00deff,double:0xff8515,combo:0xc74cff}
type Burst=keyof typeof burstColors

/** Two short shock rings and swept flame edges share one static mesh.
 * The ordinary blue plumes underneath continue to show sustained engine boost. */
function exhaustPulse(car:THREE.Group,flame:number) {
  const vertices:number[]=[], colors:number[]=[], indices:number[]=[]
  function strip(x:number,y:number,z:number,dx:number,dy:number,alpha:number,start:boolean) {
    const i=vertices.length/3
    vertices.push(x-dx,y-dy,z, x,y,z, x+dx,y+dy,z)
    colors.push(1,1,1,0, 1,1,1,alpha, 1,1,1,0)
    if(!start) for(let j=i;j<i+2;j++) indices.push(j-3,j-2,j,j,j-2,j+1)
  }
  for(const side of [-1,1]){
    for(let i=0;i<=24;i++){
      const a=i*Math.PI/12, x=Math.cos(a), y=Math.sin(a)
      strip(side*.32+x*.148,y*.148,.16,x*.04,y*.04,.82,i===0)
    }
    for(let i=0;i<=16;i++){
      const a=i*Math.PI/8, x=Math.cos(a), y=Math.sin(a)
      strip(side*.4+x*.19,y*.19,.57,x*.051,y*.051,.32,i===0)
    }
    for(const edge of [-1,1]) for(let i=0;i<=12;i++){
      const t=i/12, width=.076*(1-t)+.018
      const rim=.076+.125*Math.sin(Math.PI*Math.sqrt(t))-.061*t
      strip(side*(.29+.2*t+edge*rim),-.065*t,t,width,.28*width*edge*side,.83*(1-t*t),i===0)
    }
    // A broad translucent sheath over the narrow permanent engine flame.
    for(let i=0;i<=16;i++){
      const t=i/16
      strip(side*(.29+.19*t),0,t,.13+.15*Math.sin(Math.PI*t),0,.68*(1-t*t),i===0)
    }
  }
  const geometry=new THREE.BufferGeometry()
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,4))
  geometry.setIndex(indices)
  const material=new THREE.MeshBasicMaterial({
    vertexColors:true, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    side:THREE.DoubleSide, forceSinglePass:true,
  })
  const pulse=new THREE.Mesh(geometry,material)
  pulse.name='jetPulse'
  pulse.visible=false
  const jets=car.getObjectByName('jets')
  if(jets)pulse.position.copy(jets.position)
  else pulse.position.set(0,.313,2.313)
  pulse.renderOrder=2
  const chassis=jets?.parent??car
  chassis.add(pulse)
  material.color.setHex(flames[flame]??flames[0])
  return (kind:Burst|'',flash:number)=>{
    pulse.visible=flash>.01 && kind!==''
    if(!pulse.visible||!kind) return
    const length=kind==='combo'?3.32:kind==='double'?2.96:2.28
    // A short pressure front travels away from the pipes as the burst fades.
    pulse.scale.z=length*(1-.38*flash)
    material.opacity=Math.sqrt(flash)*(kind==='single'?.68:1)
  }
}

/** A circular buffer of paired tyre prints. Separate quads let us break the strip
 * when the user straightens out, resets the car or starts a fresh drift. */
function skidMarks(scene: THREE.Scene) {
  const count=256
  const vertices=new THREE.BufferAttribute(new Float32Array(count*8*3),3).setUsage(THREE.DynamicDrawUsage)
  const colors=new THREE.BufferAttribute(new Float32Array(count*8*4),4).setUsage(THREE.DynamicDrawUsage)
  const strength=new Float32Array(count), life=new Float32Array(count)
  const geometry=new THREE.BufferGeometry()
  const indices:number[]=[]
  for(let k=0;k<count*8;k+=4) indices.push(k,k+2,k+1,k+2,k+3,k+1)
  geometry.setIndex(indices)
  geometry.setAttribute('position',vertices)
  geometry.setAttribute('color',colors)
  // A one-row tyre footprint adds soft edges and two shallow tread grooves.
  const rgba=new Uint8Array(32*4).fill(255)
  for(let i=0;i<32;i++){
    const edge=Math.min(i,31-i)
    rgba[4*i+3]=edge===8?158:Math.round(255*Math.min(1,edge/3))
  }
  const print=new THREE.DataTexture(rgba,32,1)
  print.minFilter=print.magFilter=THREE.LinearFilter
  print.needsUpdate=true
  const uv=new THREE.BufferAttribute(new Float32Array(count*8*2),2)
  for(let i=0;i<count*8;i++)uv.setXY(i,i%2,.5)
  geometry.setAttribute('uv',uv)
  const marks=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({
    map:print,
    vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  }))
  marks.frustumCulled=false
  marks.name='tyrePrints'
  marks.visible=false
  marks.renderOrder=-2
  scene.add(marks)
  // Only the fresh outer edge of each skid catches light. Reuse the rear
  // axle samples so the glow follows the rubber through a direction change.
  const hot=new THREE.BufferAttribute(new Float32Array(count*8*4),4).setUsage(THREE.DynamicDrawUsage)
  const ribbon=new THREE.Mesh(geometry.clone(),new THREE.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide,
    blending:THREE.AdditiveBlending,forceSinglePass:true,
  }))
  ribbon.geometry.setAttribute('position',vertices)
  ribbon.geometry.setAttribute('color',hot)
  ribbon.frustumCulled=ribbon.visible=false
  ribbon.renderOrder=-1
  scene.add(ribbon)
  const heat=new Float32Array(count)
  let x0=0,z0=0,s0=0,c0=0,y0=0,bank0=0,active=false,slot=0

  function update(dt:number,x:number,z:number,s:number,c:number,amount:number,y:number,bank:number,load:number) {
    const dist=(x-x0)**2+(z-z0)**2
    if(active && amount>.04 && dist>.001 && dist<100){
      for(let k=0;k<4;k++){
        const w=(k<2?-.862:.862)+(k%2===0?-.162:.162)
        const at=slot*8+Math.floor(k/2)*4+k%2
        vertices.setXYZ(at,x0+c0*w,y0+bank0*w+.018,z0-s0*w)
        vertices.setXYZ(at+2,x+c*w,y+bank*w+.018,z-s*w)
      }
      life[slot]=5.5
      strength[slot]=.72*amount
      heat[slot]=load
      slot=(slot+1)%count
      vertices.needsUpdate=true
    }
    x0=x; z0=z; s0=s; c0=c; y0=y;bank0=bank
    active=amount>.04
    let visible=false,lit=false
    for(let i=0;i<count;i++) {
      if(life[i]<=0) continue
      visible=true
      life[i]=Math.max(0,life[i]-dt)
      const alpha=strength[i]*Math.min(1,life[i]*.67)
      const energy=heat[i]*Math.max(0,1-(5.5-life[i])*4.5)**2
      if(energy>.005)lit=true
      for(let k=0;k<8;k++){
        colors.setXYZW(i*8+k,.011,.015,.023,alpha)
        hot.setXYZW(i*8+k,.48,.67,1,(k%2===+(k>=4))?energy*.17:0)
      }
    }
    ribbon.visible=lit
    if(lit)hot.needsUpdate=true
    marks.visible=visible
    if(visible) colors.needsUpdate=true
  }
  return {update, reset(){
    life.fill(0)
    colors.array.fill(0)
    colors.needsUpdate=true
    ribbon.visible=marks.visible=active=false
    hot.array.fill(0)
    slot=0
  }}
}

/** Each pool is a single instanced draw. The shader builds smoke in camera space
 * and stretches sparks along their projected velocity, even in a tight turn. */
function particles(scene:THREE.Scene,smoke:boolean) {
  const count=smoke?64:112
  const entries=Array.from({length:count},()=>({
    x:0,y:0,z:0,ground:0,vx:0,vy:0,vz:0,life:0,maxLife:0,size:0,tint:new THREE.Color(),
  }))
  const pos=new THREE.InstancedBufferAttribute(new Float32Array(count*3),3).setUsage(THREE.DynamicDrawUsage)
  const vel=new THREE.InstancedBufferAttribute(new Float32Array(count*3),3).setUsage(THREE.DynamicDrawUsage)
  const shape=new THREE.InstancedBufferAttribute(new Float32Array(count*2),2).setUsage(THREE.DynamicDrawUsage)
  const tint=smoke?null:new THREE.InstancedBufferAttribute(new Float32Array(count*3),3).setUsage(THREE.DynamicDrawUsage)
  const geom=new THREE.InstancedBufferGeometry()
  geom.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3))
  geom.setIndex([0,1,2,2,1,3])
  geom.setAttribute('centerPoint',pos)
  geom.setAttribute('velocity',vel)
  geom.setAttribute('shape',shape)
  if(tint) geom.setAttribute('tint',tint)
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:smoke?THREE.NormalBlending:THREE.AdditiveBlending,
    defines:{ SMOKE:smoke?1:0 },
    vertexShader:`
      attribute vec3 centerPoint;
      attribute vec3 velocity;
      attribute vec2 shape;
      varying vec2 loc;
      varying float life;
      #if !SMOKE
        attribute vec3 tint;
        varying vec3 sparkColor;
      #endif
      void main() {
        vec4 view=modelViewMatrix*vec4(centerPoint,1.);
        loc=position.xy;
        life=shape.y;
        #if SMOKE
          vec2 spread=vec2(1.24,.72)*shape.x*(.59+1.6*(1.-life));
          view.xy+=loc*spread;
          // Rotate the billows in opposite directions without another texture.
          float angle=velocity.x+velocity.z*.5+(1.-life)*velocity.y;
          vec2 axis=vec2(cos(angle),sin(angle));
          loc=mat2(axis,vec2(-axis.y,axis.x))*loc;
        #else
          sparkColor=tint;
          vec2 v=(modelViewMatrix*vec4(velocity,0.)).xy;
          vec2 line=normalize(v+vec2(.0001));
          view.xy+=line*loc.x*clamp(length(v)*.014,.043,.52)+vec2(-line.y,line.x)*loc.y*shape.x;
        #endif
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`
      varying vec2 loc;
      varying float life;
      #if !SMOKE
        varying vec3 sparkColor;
      #endif
      void main() {
        #if SMOKE
          vec2 p=loc+vec2(.0,.09*sin(10.*loc.x+5.*life));
          float curl=sin(11.*p.y+life*6.)*sin(9.*p.x-life*5.);
          float radial=1.-smoothstep(.04,1.,length(p)+.064*curl);
          gl_FragColor=vec4(mix(vec3(.58,.68,.82),vec3(1.),life),radial*life*(.34+.075*curl));
        #else
          float core=max(0.,1.-abs(loc.y));
          float a=core*sqrt(max(0.,1.-abs(loc.x)))*min(1.,life*3.);
          gl_FragColor=vec4(mix(sparkColor,vec3(1.),.22*core),a);
        #endif
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh=new THREE.Mesh(geom,material)
  mesh.name=smoke?'tyreMist':'sparks'
  mesh.visible=mesh.frustumCulled=false
  mesh.renderOrder=smoke?1:2
  scene.add(mesh)
  let next=0
  function emit(x:number,z:number,s:number,c:number,side:number,impact:boolean,ground:number,color=0xffac16){
    const p=entries[next]
    next=(next+1)%count
    const out=side*(smoke?Math.random()*2:1+Math.random()*5)
    const back=smoke?2*Math.random():5+Math.random()*13
    p.x=x; p.ground=ground; p.y=ground+(impact?.36:.094); p.z=z
    p.vx=s*back+c*out
    p.vz=c*back-s*out
    p.vy=smoke?.62+Math.random()*.8:Math.random()*(impact?5:2.6)
    p.life=p.maxLife=smoke?.27+.2*Math.random():.12+.19*Math.random()
    p.size=smoke?.48+.24*Math.random():.012+.017*Math.random()
    if(!smoke) p.tint.setHex(color)
  }
  function update(dt:number) {
    let n=0
    for(const p of entries){
      if(p.life<=0) continue
      p.life-=dt
      if(!smoke) p.vy-=11*dt
      p.x+=p.vx*dt; p.y+=p.vy*dt; p.z+=p.vz*dt
      if(!smoke && p.y<p.ground+.025) { p.y=p.ground+.025; p.vy=Math.abs(p.vy)*.38 }
      pos.setXYZ(n,p.x,p.y,p.z)
      vel.setXYZ(n,p.vx,p.vy,p.vz)
      shape.setXY(n,p.size,Math.max(0,p.life/p.maxLife))
      tint?.setXYZ(n,p.tint.r,p.tint.g,p.tint.b)
      n++
    }
    mesh.visible=n>0
    geom.instanceCount=n
    if(n>0) pos.needsUpdate=vel.needsUpdate=shape.needsUpdate=true
    if(n>0&&tint) tint.needsUpdate=true
  }
  return {emit,update,reset(){
    for(const p of entries) p.life=0
    mesh.visible=false
    next=0
  }}
}

export function createEffects(scene:THREE.Scene,car:THREE.Group,flame=0) {
  const marks=skidMarks(scene), smoke=particles(scene,true), sparks=particles(scene,false)
  const pulse=exhaustPulse(car,flame)
  const wake=createWake(car,flames[flame]??flames[0])
  let detail=true,wet=false
  // Previous axle basis in world coordinates. Interpolating this basis for
  // sub-frame emissions keeps smoke on the skid even with large sideslip.
  let trail=false,px=0,py=0,pz=0,ps=0,pc=0,pbank=0
  let lastHeight=0,lastFlight=0
  let haze=0, flashes=0, lastHit=0, lastBurst=0, lastCut=0
  function update(dt:number,d:Pick<ReturnType<typeof createDrive>,
    'speed'|'drift'|'boost'|'glow'|'burstKind'|'burstFlash'|'cutFlash'|'hit'|'contact'|'airHeight'|'airFlash'|'landFlash'|'slipAngle'>) {
    const {speed,drift,glow,burstKind,burstFlash,cutFlash}=d
    const hit=Math.max(d.hit,d.contact)
    const flight=Math.max(d.airFlash,d.landFlash)
    if(flight)pulse(d.landFlash?'double':'combo',flight)
    else pulse(burstKind,burstFlash)
    const slip=Math.min(1,Math.abs(d.slipAngle)*1.6)
    wake.update(speed,d.boost,Math.max(flight,burstFlash),slip,d.airHeight>0,detail)
    if(dt<=0)return
    const matrix=car.matrix.elements
    const c=matrix[0],s=-matrix[2]
    const strength=d.airHeight?0:Math.min(1,Math.abs(drift)*1.3+slip*.5)*Math.min(1,Math.abs(speed)/13)
    const heat=strength*slip*Math.min(1,Math.max(0,(speed-28)/29))
    const x=car.position.x+matrix[8]*1.36, z=car.position.z+matrix[10]*1.36
    const y=car.position.y+matrix[9]*1.36
    const bank=matrix[1]
    marks.update(dt,x,z,s,c,strength*(wet?.46:1),y,bank,detail&&!wet?heat:0)
    const step=Math.min(dt,.1)
    const budget=detail?1:.55
    if(!d.airHeight){
      haze+=step*budget*(wet?.2:1)*(strength*(20+Math.min(37,Math.abs(speed)*.62))+heat*18)
      flashes+=step*budget*(wet?.16:1)*(8*strength+heat*42+glow*75)
      if(lastHeight>0){haze+=3*budget;flashes+=12*budget}
    }
    lastHeight=d.airHeight
    const impact=hit>lastHit+.04
    lastHit=hit
    const samples=Math.floor(haze)
    const connected=trail&&(x-px)**2+(z-pz)**2<100
    for(let i=0;i<samples;i++){
      const t=connected?i/samples:0
      const ax=x+(px-x)*t,ay=y+(py-y)*t,az=z+(pz-z)*t
      const sx=s+(ps-s)*t,cx=c+(pc-c)*t,b=bank+(pbank-bank)*t
      for(let side=-1;side<=1;side+=2)
        smoke.emit(ax+side*cx*.862,az-side*sx*.862,sx,cx,side,false,ay+b*side*.862)
    }
    trail=strength>.04
    px=x;py=y;pz=z;ps=s;pc=c;pbank=bank
    haze%=1
    for(let i=Math.floor(flashes);i>0;i--){
      const side=Math.random()>.5+heat*.28*Math.sign(d.slipAngle)?1:-1
      sparks.emit(x+side*c*.95,z-side*s*.95,s,c,side,false,y+bank*side*.95,i%3?0xff9714:0xffe875)
    }
    flashes%=1
    if(impact) for(let i=0;i<Math.ceil(28*hit*budget);i++){
      const side=i%2?1:-1
      const d=1.2+Math.random()*1.8
      sparks.emit(x+side*c*1.02-s*d,z-side*s*1.02-c*d,s,c,side,true,y)
    }
    if(flight>lastFlight){
      for(let i=0;i<20*budget;i++){
        const side=i%2?1:-1
        sparks.emit(x+s+side*c*.29,z+c-side*s*.29,s,c,side,true,y,flame?flames[flame]:d.landFlash?0xffb846:0x2edfff)
      }
    }else if(burstKind&&burstFlash>lastBurst){
      const count=burstKind==='combo'?22:burstKind==='double'?16:10
      for(let i=0;i<count*budget;i++){
        const side=i%2?1:-1
        sparks.emit(x+s+side*c*.29,z+c-side*s*.29,s,c,side,true,y,flame?flames[flame]:burstColors[burstKind])
      }
    }
    if(cutFlash>lastCut) for(let i=0;i<12*budget;i++){
      const side=i%2?1:-1
      sparks.emit(x+side*c*.86,z-side*s*.86,s,c,side,false,y,0x49ffee)
    }
    lastFlight=flight
    lastBurst=burstFlash
    lastCut=cutFlash
    smoke.update(dt)
    sparks.update(dt)
  }
  function setQuality(scale:number){detail=scale>.875}
  function setWet(value:boolean){wet=value}
  return { update,setQuality,setWet,reset(){
    marks.reset(); smoke.reset(); sparks.reset(); wake.reset()
    trail=false
    pulse('',0)
    lastHeight=lastFlight=haze=flashes=lastHit=lastBurst=lastCut=0
  }}
}
