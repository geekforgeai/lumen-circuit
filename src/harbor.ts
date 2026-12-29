import * as THREE from 'three'
import type {CourseId} from './catalog.ts'
import type {Shortcut} from './tour.ts'
import {createCourse,ROAD_HALF_WIDTH as W,type Frame} from './track-layout.ts'
import {GRID} from './race.ts'
export {createCourse,type Frame} from './track-layout.ts'

type Course = ReturnType<typeof createCourse>
const TAU = Math.PI*2

export type Point = [number,number,number]
export const at=(f:Frame,d:number,y:number,a=0):Point=>[f.x-f.tz*d+f.tx*a,y+(f.y??0)+a*(f.grade??0),f.z+f.tx*d+f.tz*a]
export const dir=(x:number,z:number,t:number):Frame=>({x,z,tx:Math.sin(t),tz:-Math.cos(t)})
const cross=(a:Point,b:Point):Point=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const sub=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const unit=(a:Point):Point=>{const d=Math.hypot(...a)||1;return [a[0]/d,a[1]/d,a[2]/d]}
const move=(a:Point,b:Point,t:number):Point=>[a[0]+b[0]*t,a[1]+b[1]*t,a[2]+b[2]*t]

// Colour and sunlight baked into batches. One draw per opaque batch, no per-prop objects.
export class Batch {
  pos:number[]=[]
  rgb:number[]=[]
  indices:number[]=[]
  uv:number[]=[]
  palette=new Map<number,THREE.Color>()
  vertex(v:Point,c:number,l:number) {
    let color=this.palette.get(c)
    if(!color) this.palette.set(c,color=new THREE.Color(c))
    this.pos.push(...v)
    this.rgb.push(color.r*l,color.g*l,color.b*l)
  }
  tri(a:Point,b:Point,c:Point,tint:number,light=1) {
    const i=this.pos.length/3
    this.vertex(a,tint,light);this.vertex(b,tint,light);this.vertex(c,tint,light)
    this.indices.push(i,i+1,i+2)
  }
  quad(a:Point,b:Point,c:Point,d:Point,tint:number,light=1,farLight=light) {
    const i=this.pos.length/3
    this.vertex(a,tint,light);this.vertex(b,tint,farLight)
    this.vertex(c,tint,farLight);this.vertex(d,tint,light)
    this.indices.push(i,i+1,i+2,i,i+2,i+3)
  }
  tube(a:Point,b:Point,ra:number,rb:number,tint:number,n=7) {
    const axis=unit(sub(b,a))
    const v=unit(cross(axis,Math.abs(axis[1])>.95 ? [0,0,1] : [0,1,0]))
    const w=cross(axis,v)
    let p=move(a,v,ra),q=move(b,v,rb)
    for(let j=1;j<=n;j++) {
      const ang=j*TAU/n, x=Math.cos(ang), z=Math.sin(ang)
      const u=move(move(a,v,x*ra),w,z*ra)
      const t=move(move(b,v,x*rb),w,z*rb)
      const l=.66+.29*Math.cos(ang-.33)
      if(rb) this.quad(p,u,t,q,tint,l)
      else this.tri(p,u,b,tint,l)
      if(rb && rb>.17) this.tri(b,t,q,tint)
      p=u;q=t
    }
  }
  box(f:Frame,d:number,y:number,a:number,width:number,h:number,depth:number,c:number) {
    const l=d-width/2, r=d+width/2, s=a-depth/2, t=a+depth/2
    const A=at(f,l,y,s),B=at(f,r,y,s),C=at(f,r,y,t),D=at(f,l,y,t)
    const E=at(f,l,y+h,s),F=at(f,r,y+h,s),G=at(f,r,y+h,t),H=at(f,l,y+h,t)
    this.quad(A,B,F,E,c,.81);this.quad(C,D,H,G,c,.60)
    this.quad(B,C,G,F,c,.52);this.quad(D,A,E,H,c,.89)
    this.quad(E,F,G,H,c);this.quad(A,B,C,D,c,.43)
  }
  draw(scene:THREE.Scene,map:THREE.Texture|null=null) {
    const geom=new THREE.BufferGeometry()
    geom.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3))
    geom.setAttribute('color',new THREE.Float32BufferAttribute(this.rgb,3))
    if(this.uv.length)geom.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2))
    geom.setIndex(this.indices)
    const material=new THREE.MeshBasicMaterial({vertexColors:true,map,side:THREE.DoubleSide})
    const mesh=new THREE.Mesh(geom,material)
    mesh.receiveShadow=true
    scene.add(mesh)
    return mesh
  }
}

export function seeded() {
  let seed=97831
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}

export function paint(w:number,h:number,fn:(brush:CanvasRenderingContext2D)=>void) {
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  fn(c.getContext('2d')!)
  const texture=new THREE.CanvasTexture(c)
  texture.colorSpace=THREE.SRGBColorSpace
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping
  texture.anisotropy=4
  return texture
}

function asphalt(spring=false) {
  return paint(1024,1024,c=>{
    const r=seeded()
    // Wheel paths, worn paint and the shoulder's contact shadow share one
    // mip chain. Bake the profile once across the width of a 20 m tile.
    const wear=Float32Array.from({length:1024},(_,x)=>{
      const edge=Math.min(x,1023-x)
      if(edge<44)return 29+(edge>40?12:0)
      if(edge>=47&&edge<=55)return 202
      const u=x/1024, lane=Math.abs(u*3%1-.5), wheel=lane-.133
      const seam=lane-.48
      return 80+3*Math.cos(u*TAU*3)+1.1*Math.sin(x*.65)+1.4*Math.sin(x*.22)
        -30*Math.exp(-(edge-39)/34)-8.6*Math.exp(-wheel*wheel*190)-6*Math.exp(-seam*seam*5500)
    })
    // A seamless, low contrast aggregate layer breaks up the long tyre
    // grooves. Interpolate one row at a time instead of another texture.
    const fleck=Float32Array.from({length:32*32},()=>10*r()-5)
    const row=new Float32Array(33)
    const im=c.createImageData(1024,1024)
    for(let y=0;y<1024;y++){
      const a=y&~31,b=(a+32)%1024,t=(y&31)/32
      for(let j=0;j<32;j++)row[j]=fleck[a+j]*(1-t)+fleck[b+j]*t
      row[32]=row[0]
      for(let x=0;x<1024;x++) {
        const i=(x+1024*y)*4,k=x>>5
        const stone=row[k]+(row[k+1]-row[k])*(x&31)/32
        const val=wear[x]+stone+27*(r()-.5)
        im.data[i]=val; im.data[i+1]=val+9; im.data[i+2]=val+28;im.data[i+3]=255
      }
    }
    c.putImageData(im,0,0)
    for(let i=0;i<760;i++) {
      c.fillStyle=r()<.5?'#0813300e':'#eaf8ff0c'
      const x=r()*1020,y=r()*1024,w=1+r()*3,h=r()*82
      c.fillRect(x,y,w,h)
      if(y+h>1024)c.fillRect(x,y-1024,w,h)
    }
    if(spring)for(let i=0;i<620;i++){
      const x=58+Math.pow(r(),3)*230
      c.fillStyle=i%2?'#ff78aaa1':'#ffdaeac2'
      c.beginPath()
      c.ellipse(r()<.5?x:1024-x,r()*1024,1.4+r(),2+r()*2,r()*Math.PI,0,TAU)
      c.fill()
    }
  })
}

function ocean(scene:THREE.Scene) {
  const time={value:0}
  const material=new THREE.ShaderMaterial({
    uniforms:{time},
    vertexShader:`
      varying vec3 plane;
      void main() {
        plane = (modelMatrix * vec4(position,1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(plane,1.);
      }
    `,
    fragmentShader:`
      uniform float time;
      varying vec3 plane;
      float random(vec2 p){
        return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));
      }
      void main() {
        vec2 uv=plane.xz;
        float depth = length(cameraPosition-plane);
        float ripple = sin(uv.x*.56+uv.y*2.3+time*1.6)+cos(uv.x*.12-uv.y*1.55-time)
                     +.5*cos(uv.x*1.7+uv.y*2.1-time*.8);
        float shallows=.5+.34*sin(uv.x*.023+uv.y*.08)+.15*ripple;
        vec3 col = mix(vec3(.005,.27,.71),vec3(.013,.72,.79),shallows);
        float fleck=random(floor(uv*vec2(.9,5.)+vec2(0.,time*.46)));
        col += .92*smoothstep(1.96,2.34,ripple*.72+fleck*.92)*(1.-smoothstep(60.,220.,depth));
        col = mix(col,vec3(.49,.76,.98),smoothstep(75.,680.,depth));
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const water=new THREE.Mesh(new THREE.PlaneGeometry(4100,4100),material)
  water.rotation.x=-Math.PI/2
  water.position.set(300,-5,-110)
  scene.add(water)
  return (seconds:number)=>{time.value=seconds}
}

const white=0xf5faff, blue=0x1568ed, navy=0x0a2354, gold=0xffae16
export function roadway(scene:THREE.Scene, course:Course & {shortcut?:Shortcut,launch?:{start:number,end:number}}, theme:CourseId='harbor') {
  const title={harbor:'WHITE SAIL',cape:'WIND CAPE',port:'SUNSET PORT',bridge:'STAR TIDE',sakura:'SAKURA PASS',
    citrus:'CITRUS BAY',bazaar:'GOLDEN SOUK',frost:'FROST RIDGE',neon:'NEON LOOP',
    hanami:'HANAMI LAKE',aurora:'POLAR CITY',skyway:'CLOUD ASCENT',caldera:'SUN FORGE',spine:'DRAGON SPINE'}[theme]
  const night=theme==='bridge'||theme==='neon'||theme==='aurora'
  const sunset=theme==='port'||theme==='bazaar'||theme==='hanami'||theme==='caldera'
  const spring=theme==='sakura'||theme==='hanami'
  const kerb=theme==='spine'?0xea392c:theme==='caldera'?0xff9608:spring?0xf1417f:
    theme==='citrus'?0xff8424:theme==='bazaar'?0x208cad:blue
  const rail=theme==='hanami'?0x834338:spring?0xe94070:kerb
  const cap=theme==='skyway'?0xffbc10:spring?0xff759f:theme==='citrus'?0xffaf40:0x498afe
  const ground=new Batch(), b=new Batch(), panels=new Batch()
  const laneMask:number[]=[]
  const {length,sample}=course
  const n=Math.ceil(length/3.3/2)*2
  const repeats=Math.round(length/20)
  const fork=course.shortcut, gap=course.launch
  const steps=Array.from({length:n+1},(_,i)=>length*i/n)
  if(fork)steps.push(fork.start,fork.end)
  if(gap)steps.push(gap.start,gap.end)
  steps.sort((a,b)=>a-b)
  let prev=sample(0)
  for(let i=0;i<steps.length-1;i++) {
    const s=steps[i],next=steps[i+1],curr=sample(next)
    if(gap && s>=gap.start && next<=gap.end){
      // Keep only a flight reference in this span. All road geometry,
      // including the shoulders and both guard rails, stops at the lip.
      prev=curr
      continue
    }
    const island=fork && s>=fork.start && next<=fork.end?fork:undefined
    const road=night?0x96adf0:sunset?0xffdbd5:white
    const left=island?.side===-1?island.right:-W,right=island?.side===1?island.left:W
    ground.quad(at(prev,left,0),at(prev,right,0),at(curr,right,0),at(curr,left,0),road)
    const v=repeats*s/length,w=repeats*next/length
    // Match the full-width pavement at the two junctions. The lane markings
    // and wet reflections then fan out to the edges of each separate deck.
    const blend=(d:number)=>island?Math.max(0,1-Math.min(d-island.start,island.end-d)/24):0
    const from=blend(s),to=blend(next)
    const pad=gap&&next>gap.start-30&&s<gap.end+30
    const split=theme==='port'&&s>108&&s<280 || !!island || pad
    const ink=!split&&(night||!course.glowSide(s))&&s>8&&s<length-8?1:0
    const uv=(l:number,r:number)=>{
      const u=(l+W)/(2*W),t=(r-W)/(2*W)
      ground.uv.push(from*u,v,1+from*t,v,1+to*t,w,to*u,w)
      laneMask.push(ink,ink,ink,ink)
    }
    uv(left,right)
    if(island){
      const a=island.sample((s-island.start)*island.ratio),z=island.sample((next-island.start)*island.ratio)
      const half=island.width/2
      ground.quad(at(a,-half,0),at(a,half,0),at(z,half,0),at(z,-half,0),road)
      uv(island.center-half,island.center+half)
      for(const side of [-1,1]){
        const line=(d1:number,y1:number,d2:number,y2:number,c:number,shade=1)=>
          b.quad(at(a,d1*side,y1),at(a,d2*side,y2),at(z,d2*side,y2),at(z,d1*side,y1),c,shade,1)
        line(half,0,half,.78,night?0x233983:0x577890,.36)
        line(half,.78,half+.22,.78,0xc1edff)
        line(half+.22,.78,half+.22,-.85,0x3f5278)
        line(half-.15,.013,half,.013,0x02a9ca)
        if(i%2)line(half-.45,.025,half-.21,.025,0x57ffff)
        if(night)line(half-.02,.59,half-.02,.72,0x40ffff)
      }
    }
    for(const side of [-1,1]) {
      const ribbon=(d1:number,y1:number,d2:number,y2:number,col:number,light=1,farLight=light)=>
        b.quad(at(prev,d1*side,y1),at(prev,d2*side,y2),
          at(curr,d2*side,y2),at(curr,d1*side,y1),col,light,farLight)
      if(island?.side===side){
        const x=side*(side>0?right:left)
        ribbon(x,0,x,.81,night?0x172454:i%2?kerb:white,.33,1)
        ribbon(x,.81,x+.3,.81,night?0xff4ca6:0xffda53)
        ribbon(x+.3,.81,x+.3,-.85,0x405172)
        continue
      }
      if(fork && s>fork.start-54 && s<fork.start && side===fork.side && i%2)
        ribbon(Math.abs(fork.center)-.21,.023,Math.abs(fork.center)+.21,.023,0x3beefb)
      // Raked shoulders and contact shade are baked into the opaque batch.
      // Let the face catch a little more sky on the sun-facing side.
      const light=night?1:.86+.13*side*(.4*prev.tz-prev.tx)
      const curb=night?0x3a548c:i%2?white:kerb
      ribbon(9.23,.012,9.32,.069,curb,.43,.92)
      ribbon(9.32,.069,9.89,.075,curb,1,.39)
      ribbon(9.89,.075,10.4,.075,0x52667e,.47,.66)
      ribbon(10.4,.075,10.4,theme==='skyway'?-1.65:-5.5,theme==='skyway'?0xe4f6ff:0x7f97b3)
      const wall=theme==='spine'?0x893d1f:theme==='caldera'?0x635160:theme==='hanami'?rail:
        night?0x283472:i%2?0xe2eeff:rail
      ribbon(10,0,10,.59,wall,.21*light,light)
      ribbon(10,.59,10.07,.68,wall,light,1.32)
      if(theme==='neon'){
        ribbon(9.98,.27,9.98,.48,0xd720a9)
        ribbon(9.97,.36,9.97,.44,0xffb5f1)
      }else if(theme==='aurora'){
        ribbon(9.98,.24,9.98,.49,0x00a5ff)
        ribbon(9.97,.32,9.97,.42,0x64ffef)
      }else if(theme==='caldera'){
        ribbon(9.98,.06,9.98,.21,0xfc5123)
        if(i%3===0)ribbon(8.48,.02,8.78,.02,0xffc520)
      }
      ribbon(10.07,.68,10.4,.68,theme==='spine'?0xf7b846:night?0x5484eb:i%2?white:cap,1.09,.78)
      ribbon(10.4,.68,10.4,.075,0x617794,1,.48)
      const goldRail=theme==='spine'||theme==='skyway'
      ribbon(10.13,.965,10.13,1.085,goldRail?0xffb337:night?0x53dbff:0x829cd0,night?.62:.19,1.08)
      ribbon(10.13,1.085,10.28,1.085,goldRail?0xffda75:night?0xc6fbff:0xc7e3ff,1.15,.71)
      // The wall and handrail already close the ends of each post.
      const post=(d:number,z:number,h:number)=>at(prev,d*side,h,z)
      b.quad(post(10.14,-.054,.68),post(10.14,-.054,1),post(10.14,.054,1),post(10.14,.054,.68),0x647ba5,.36,1)
      for(const z of [-.054,.054])
        b.quad(post(10.14,z,.68),post(10.14,z,1),post(10.26,z,1),post(10.26,z,.68),0x526482,.36,.72)
      // Night routes already carry illuminated strips at this height.
      if(!night&&i%5===1) {
        const stud=(d:number,y:number,h:number,a:number,tint:number)=>
          b.quad(post(d,-a,y),post(d,-a,y+h),post(d,a,y+h),post(d,a,y),tint,.65,1.13)
        stud(9.962,.35,.21,.28,0x162947)
        stud(9.943,.389,.135,.22,0xffc34a)
      }
    }
    prev=curr
  }
  for(const seg of course.segments) {
    if(!seg.k) continue
    const side=Math.sign(seg.k)
    const divided=fork && seg.s>=fork.start && seg.s<fork.end
    for(let a=seg.s+.18*seg.distance;a<seg.s+.84*seg.distance;a+=4.2) {
      const f=sample(a)
      const stripe=(w:number,l:number,y:number,col:number)=>{
        const x=divided && fork.side===side?fork.split-1.28*side:8.22*side
        b.quad(at(f,x-w,y,-l),at(f,x+w,y,-l),at(f,x+w,y,l),at(f,x-w,y,l),col)
      }
      stripe(.43,.84,.022,0x926436)
      stripe(.35,.76,.027,0xffb818)
      stripe(.21,.61,.032,0xfffabb)
    }
    for(let a=seg.s+4;a<seg.s+seg.distance;a+=21) {
      // Boards face the approaching driver's line of sight, including on tight turns.
      if(divided && -side===fork.side && Math.min(a-fork.start,fork.end-a)<76)continue
      const p=at(sample(a),-12.61*side,0)
      const approach=sample(a-24)
      const f=dir(p[0],p[2],Math.atan2(p[0]-approach.x,approach.z-p[2]))
      f.y=p[1]
      b.box(f,0,1.2,0,4.65,1.69,.16,0x102140)
      b.box(f,0,1.22,-.088,4.58,.068,.012,0xe1eefe)
      b.box(f,0,.28,0,.21,.94,.17,navy)
      b.tube(at(sample(a),-10.28*side,.3),at(f,0,.32),.14,.14,navy,5)
      for(const d of [-1.35,0,1.35])for(const h of [-1,1]){
        const chev=(offset:number,thick:number,rise:number,z:number,c:number)=>{
          const x=d+side*offset
          b.quad(at(f,x,2.065+h*rise,z),at(f,x+side*thick,2.065+h*rise,z),
            at(f,x+side*(thick+.49),2.065,z),at(f,x+side*.49,2.065,z),c)
        }
        chev(-.62,.73,.715,-.09,0xff9a00)
        chev(-.49,.461,.629,-.107,0xffef65)
        chev(-.39,.252,.59,-.122,0xffffdf)
      }
    }
  }
  // The six starting boxes share the road furniture batch and actual grid.
  for(const [s,lane] of GRID){
    const f=sample(s)
    const p=(x:number,a:number)=>at(f,lane+x,.019,a)
    b.quad(p(-1.54,2.42),p(1.54,2.42),p(1.54,2.55),p(-1.54,2.55),white,.91)
    for(const side of [-1,1]){
      const u=1.54*side,v=1.42*side
      b.quad(p(u,2.42),p(v,2.42),p(v,.72),p(u,.72),white,.82)
      b.quad(p(u,-1.5),p(v,-1.5),p(v,-2.35),p(u,-2.35),white,.82)
    }
  }
  for(let i=0;i<30;i++)for(let row=0;row<3;row++) {
    const x=-9+i*.6,z=row*.6-.90
    const y=sample(-z).y??0, y2=sample(-z-.6).y??0
    b.quad([x,y+.016,z],[x+.6,y+.016,z],[x+.6,y2+.016,z+.6],[x,y2+.016,z+.6],(i+row)%2?white:0x192334)
  }
  // Keep the finish gantry at the end of each existing batch. The low
  // finish camera can then omit both posts and the banner without a
  // separate mesh, material, or index upload.
  let finishFrame=0,finishPanel=0
  for(const gate of [1,2,0]){
    if(!gate){finishFrame=b.indices.length;finishPanel=panels.indices.length}
    const s=length*gate/3
    const f=sample(s)
    for(const side of [-1,1]) {
      b.box(f,10.85*side,-2,0,1,8.55,1.25,navy)
      b.box(f,10.85*side,2.25,-.65,.88,4.2,.065,kerb)
      b.box(f,10.85*side,1.56,-.65,.88,.38,.065,gold)
    }
    b.box(f,0,6.5,0,23,2.42,1.3,navy)
    b.box(f,0,6.46,0,23.3,.15,1.5,spring?0xff82b4:0x16dcff)
    panels.quad(at(f,-11.36,6.65,-.68),at(f,11.36,6.65,-.68),
      at(f,11.36,8.8,-.68),at(f,-11.36,8.8,-.68),white)
    const low=(2-gate)/3, high=(3-gate)/3
    panels.uv.push(0,low,1,low,1,high,0,high)
  }
  const pavement=ground.draw(scene,asphalt(spring))
  pavement.name='road-surface'
  pavement.geometry.setAttribute('laneMask',new THREE.Uint8BufferAttribute(laneMask,1))
  // Keep the sun glint in world space as the car turns.
  pavement.material.onBeforeCompile=shader=>{
    const varyings='varying vec3 roadPoint;\nvarying float laneInk;\n'
    shader.vertexShader='attribute float laneMask;\n'+varyings+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n roadPoint=position; laneInk=laneMask;')
    shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 ray=normalize(roadPoint-cameraPosition);
      float grain=clamp(.47+diffuseColor.b*3.,.6,1.25);
      ${!night&&!sunset?`
        float sun=max(0.,dot(ray,normalize(vec3(-.41,-.19,-1.))));
        float rim=1.-smoothstep(.01,.10,min(vMapUv.x,1.-vMapUv.x));
        diffuseColor.rgb*=1.-.22*rim;
        // Cool grazing light from the sky and warm highlights in worn
        // patches. Both use the existing asphalt sample.
        float haze=1.-smoothstep(.035,.33,abs(ray.y));
        diffuseColor.rgb+=grain*(vec3(.019,.034,.058)*haze+vec3(.151,.102,.06)*pow(sun,36.));
      `:sunset?`
        vec3 reflection=normalize(vec3(-.36,-.105,-1.));
        float sun=max(0.,dot(ray,reflection));
        diffuseColor.rgb+=grain*vec3(.99,.31,.06)*(.21*pow(sun,20.)+.55*pow(sun,190.));
      `:`
        float edge=min(vMapUv.x,1.-vMapUv.x);
        float lamp=1.-abs(fract(vMapUv.y*4.+.5)-.5)*2.;
        lamp=mix(lamp,.577,smoothstep(.2,.7,fwidth(vMapUv.y)*4.));
        float reach=1.-smoothstep(.03,.2,edge);
        diffuseColor.rgb+=grain*reach*(vec3(.018,.033,.115)+vec3(.21,.10,.031)*lamp*lamp);
        diffuseColor.rgb+=grain*vec3(.045,.015,.055)*(1.-smoothstep(.03,.33,edge));
        ${theme==='aurora'?`
          float phase=dot(roadPoint.xz,vec2(14.,21.));
          float glitter=sin(phase)*.008*(1.-smoothstep(.7,3.,fwidth(phase)));
          float u=fract(vMapUv.x+ray.x*.056+glitter);
          vec3 polar=vec3(.0,.34,.5)*pow(max(0.,1.-abs(u-.13)*4.),3.);
          polar+=vec3(.0,.27,.54)*pow(max(0.,1.-abs(u-.87)*4.),3.);
          float pearl=pow(max(0.,sin(roadPoint.x*.15+roadPoint.z*.19)),5.);
          float flare=pow(max(0.,1.-abs(min(u,1.-u)-.13)*7.),3.);
          polar+=vec3(.87,.05,.56)*flare*pearl;
          diffuseColor.rgb+=grain*polar*(.39+.75*pearl+.14*lamp);
        `:theme==='neon'?`
          float phase=dot(roadPoint.xz,vec2(12.,18.));
          float ripple=.012*sin(phase)*(1.-smoothstep(.7,3.,fwidth(phase)));
          float strip=fract(vMapUv.x+ripple+ray.x*.028);
          float pink=pow(max(0.,1.-abs(strip-.155)*4.),3.);
          float violet=pow(max(0.,1.-abs(strip-.84)*4.),2.);
          float streak=pow(max(0.,sin(roadPoint.z*.087+roadPoint.x*.042)),6.);
          diffuseColor.rgb+=grain*(vec3(.43,.016,.21)*pink+vec3(.06,.12,.52)*violet)*(.52+.66*streak);
          diffuseColor.rgb+=grain*vec3(.25,.09,.014)*streak*pow(abs(strip-.5)*2.,2.);
        `:''}
      `}
    `).replace('#include <alphamap_fragment>',`
      #include <alphamap_fragment>
      // Filter 13 cm paint in surface space, after wet reflections. Use
      // the continuous UV derivative across each tiling seam and fade
      // dashes as their gaps become smaller than a screen pixel.
      vec2 laneUV=vMapUv*vec2(1.,2.);
      vec2 footprint=max(fwidth(laneUV),vec2(.0001));
      vec2 centre=abs(vec2(abs(laneUV.x-.5)-1./6.,fract(laneUV.y)-.5));
      vec2 size=vec2(.0065,.33);
      vec2 coverage=clamp((size*.5-centre)/footprint+.5,0.,1.);
      coverage=min(coverage,size/footprint);
      float ink=laneInk*coverage.x*coverage.y*(1.-smoothstep(.28,.72,footprint.y));
      vec3 stripe=${night?'vec3(.51,.65,.98)':'vec3(.49,.56,.69)'};
      diffuseColor.rgb=mix(diffuseColor.rgb,stripe*(.86+.14*grain),ink);
    `)
  }
  const signs=panels.draw(scene,paint(2048,576,c=>{
    for(const text of [title,'SECTOR  01','SECTOR  02']) {
      c.save()
      const fade=c.createLinearGradient(0,0,2048,0)
      const accent=spring?'#d52467':'#194ced'
      fade.addColorStop(0,accent);fade.addColorStop(.45,'#10234b')
      fade.addColorStop(.55,'#10234b');fade.addColorStop(1,accent)
      c.fillStyle=fade;c.fillRect(0,0,2048,192)
      c.transform(1,0,-.21,1,20,0)
      for(const x of [0,2048-48*7]) for(let i=0;i<7;i++)for(let j=0;j<4;j++)if((i+j)%2===0) {
        c.fillStyle='#edfaff'; c.fillRect(x+i*48,j*48,48,48)
      }
      c.fillStyle='#efffff'; c.textAlign='center'
      c.font='1000 130px "Arial Black", Arial, sans-serif'
      c.fillText(text,1024,144,900)
      for(const x of [452,1490]) {
        c.fillStyle='#ffcb16'
        c.fillRect(x,55,35,86);c.fillRect(x+56,55,35,86)
      }
      c.restore()
      c.translate(0,192)
    }
  }))
  signs.userData.finishStart=finishPanel
  b.draw(scene).userData.finishStart=finishFrame
}

function lighthouse(b:Batch) {
  const x=55,z=-211, red=0xff463d
  const start=b.pos.length
  const cone=(y:number,h:number,r:number,s:number,color:number)=>{
    b.tube([x,y,z],[x,y+h,z],r,s,color,24)
  }
  cone(6,2,5.8,5.5,0x6f7991)
  for(let i=0;i<4;i++){
    cone(8+i*4.9,4.9,5-i*.38,4.62-i*.38,i%2?red:white)
  }
  cone(27.6,1.2,3.5,5.08,white);cone(28.8,.34,5.1,5.1,red)
  cone(29.14,2.1,3.1,3.1,0x4375a4)
  cone(31.22,.43,3.92,3.92,red);cone(31.65,2.55,4.13,.31,red)
  cone(34.18,.88,.43,.28,navy);cone(35.05,.45,.37,.05,gold)
  for(let i=0;i<16;i++) {
    const t=i*TAU/16,a=Math.cos(t),c=Math.sin(t),an=Math.cos(t+TAU/16),cn=Math.sin(t+TAU/16)
    b.tube([x+4.86*a,29,z+4.86*c],[x+4.86*a,30.18,z+4.86*c],.067,.067,white,4)
    b.tube([x+4.86*a,30.18,z+4.86*c],[x+4.86*an,30.18,z+4.86*cn],.08,.08,white,4)
    if(i%2) b.tube([x+3.1*a,29,z+3.1*c],[x+3.1*a,31.3,z+3.1*c],.18,.18,red,5)
    if(i%4===0) {
      for(const j of [0,2]) {
        b.box(dir(x,z,t),0,10+4.9*j,4.72-j*.38,1.08,1.75,.35,navy)
      }
    }
  }
  for(let i=start+1;i<b.pos.length;i+=3) b.pos[i]=6+(b.pos[i]-6)*.81
  const h=dir(65,-209,-.41)
  b.box(h,0,6,0,15,6,8,white)
  b.box(h,0,12,0,15.6,.94,8.6,red)
  for(let i=-1;i<=1;i++)b.box(h,i*4,8.1,-4.07,2,2,.15,0x17588d)
}

function boat(b:Batch,f:Frame,size:number,accent:number) {
  const p=(x:number,y:number,z=0)=>at(f,x*size,y*size-4.92,z*size)
  b.box(f,0,-5,0,size*10,size*1.18,3.2*size,white)
  b.box(f,0,-4.88,0,size*10.1,size*.31,3.25*size,accent)
  b.tube(p(0,1),p(0,15),.106*size,.055*size,navy,5)
  b.tri(p(-6.3,2),p(-.27,2),p(-.27,14.9),white)
  b.tri(p(5.6,2.1),p(.27,2),p(.27,13.6),0xe2f1ff)
  for(const side of [-1,1]) {
    b.quad(p(-5.96,2.59,.04*side),p(-.23,3.7,.04*side),
      p(-.23,5.28,.04*side),p(-5.35,3.88,.04*side),accent)
  }
  b.tri(p(0,14.85),p(0,13.9),p(2.25,14.4),0xff493b)
}

function bridge(b:Batch) {
  // The remote cable-stayed bridge crosses the mouth of the bay.
  const f=dir(-30,-505,-.26)
  b.box(f,0,6.4,0,980,2.25,13,0xb0d2ec)
  b.box(f,0,8.65,0,980,.67,13.32,white)
  for(let i=-460;i<=460;i+=46)b.box(f,i,-5,0,3.26,11.4,9,0x91b0bd)
  for(const d of [-184,0,184]) {
    for(const side of [-1,1]){
      b.tube(at(f,d+8*side,8,0),at(f,d,54,0),2.2,1.13,white,7)
      for(let i=1;i<=8;i++) b.tube(at(f,d+side*(.48*i),54-i*1.41,0),at(f,d+side*(12+i*9),9,0),.31,.24,white,4)
    }
  }
}

function palm(b:Batch,p:Point,h:number,r:()=>number) {
  const t=r()*TAU, top:Point=[p[0]+Math.cos(t)*.16*h,p[1]+h,p[2]+Math.sin(t)*.16*h]
  const mid:Point=[p[0]+Math.cos(t)*.14*h,p[1]+.61*h,p[2]+Math.sin(t)*.14*h]
  b.tube(p,mid,.041*h,.028*h,0x996849,7)
  b.tube(mid,top,.028*h,.021*h,0xb57d43,7)
  for(let i=0;i<12;i++) {
    const a=t+i*2.4, len=(.35+r()*.16)*h, cx=Math.cos(a),cz=Math.sin(a)
    const drop=(i%2?.38:.64)+r()*.16
    const leaf=(s:number,d:number):Point=>[
      top[0]+(cx*s-cz*d)*len,top[1]+len*(s*.505-s*s*drop-Math.abs(d)*.62),
      top[2]+(cz*s+cx*d)*len,
    ]
    const color=[0x95c738,0x488f22,0xaad72b,0x46aa31,0x8fd512,0x338434][i%6]
    for(const side of [-1,1]){
      for(let j=0;j<5;j++){
        const s=j/5,n=(j+1)/5
        const light=(side===1?.89:.69)+.09*r()
        b.quad(leaf(s,0),leaf(s-.048,side*.12*Math.sin(Math.PI*s)),
          leaf(n-.009,side*.105*Math.sin(Math.PI*n)),leaf(n,0),color,light)
      }
    }
  }
}

const pennants=[[24,5],[316,4],[555,4],[752,5],[1090,3],[1400,4],[1710,4],[1990,2]]
const nearPalms=[16,74,132,355,771,1141,1498,1699,1970]
function flags(b:Batch,course:Course) {
  for(const [a,n] of pennants) {
    for(let i=0;i<n;i++) for(const side of [-1,1]){
      const f=course.sample(a+17*i),d=side*10.53
      b.tube(at(f,d,-.82),at(f,d,6.51),.066,.047,0xe3f6ff,5)
      const p=(x:number,y:number)=>at(f,d+side*x,y+Math.sin(x*2.1)*.13,x*.21)
      const cols=[0x0046df,white,gold,white,0x01297c]
      for(let j=0;j<5;j++) {
        const strip=(u:number)=>[2.3,3.24+u*.63,3.54+u*.63,4.18+u*.63,4.43+u*.63,6.46][j]
        const upper=(u:number)=>[3.24+u*.63,3.54+u*.63,4.18+u*.63,4.43+u*.63,6.46][j]
        for(let k=0;k<3;k++){
          const u=k*.46,v=(k+1)*.46
          b.quad(p(u,strip(u)),p(v,strip(v)),p(v,upper(v)),p(u,upper(u)),cols[j],1-k*.06)
        }
      }
    }
  }
}

/** Bake soft stylised silhouettes on the tarmac without a second 3D render pass. */
function shadows(scene:THREE.Scene,course:Course) {
  const b=new Batch()
  const dark=0x071534
  const count=Math.ceil(course.length/3.3/2)*2
  let f0=course.sample(0)
  for(let i=0;i<count;i++){
    const f1=course.sample((i+1)*course.length/count)
    const border=(left:number,right:number,h:number,k:number)=>{
      b.quad(at(f0,left,h),at(f0,right,k),at(f1,right,k),at(f1,left,h),dark)
    }
    border(-9.94,-9.32,.087,.081)
    border(-9.32,-9.23,.081,.024)
    border(-9.03,-8.9,.018,.018)
    b.quad(at(f0,-9.25,.032,.04),at(f0,-9.25,.032,.18),
      at(f0,-9.01,.018,.3),at(f0,-9.01,.018,.16),dark)
    f0=f1
  }
  for(const [first,n] of pennants)for(let i=0;i<n;i++) {
    const f=course.sample(first+i*17)
    const p=(x:number,y:number)=>at(f,x,.013,y)
    b.quad(p(-9.8,0),p(-9.8,.13),p(-5.4,2.31),p(-5.4,2.18),dark)
    b.quad(p(-8.42,.72),p(-5.4,2.18),p(-6.75,2.59),p(-9.75,1.13),dark)
  }
  for(const s of [0,course.length/3,2*course.length/3]) {
    const f=course.sample(s)
    b.quad(at(f,-9.89,.014,1.78),at(f,-9.89,.014,3.46),at(f,9.89,.014,4.66),at(f,9.89,.014,2.98),dark)
  }
  const p=new Batch(),r=seeded()
  for(const s of nearPalms) {
    const f=course.sample(s)
    b.quad(at(f,-9.8,.013,1.84),at(f,-9.8,.013,2.3),at(f,-5,.013,4.64),at(f,-5,.013,4.31),dark)
    p.quad(at(f,-9.7,.014,.21),at(f,-.33,.014,.21),at(f,-.33,.014,8.6),at(f,-9.7,.014,8.6),dark)
    p.uv.push(0,0,1,0,1,1,0,1)
  }
  const texture=paint(256,256,c=>{
    c.fillStyle='#ffffff'
    c.filter='blur(2px)'
    c.translate(128,128)
    for(let i=0;i<12;i++) {
      c.rotate(2.4)
      const len=75+44*r(), w=6+10*r()
      c.beginPath()
      c.moveTo(0,0)
      c.quadraticCurveTo(len*.5,-w,len,0)
      c.quadraticCurveTo(len*.67,2*w,0,0)
      c.fill()
    }
  })
  for(const m of [b.draw(scene),p.draw(scene,texture)]) {
    Object.assign(m.material,{transparent:true,depthWrite:false,forceSinglePass:true,opacity:.27})
    m.renderOrder=-4
  }
}

export function islandBuilder(b:Batch,r:()=>number) {
  // Nested rocky shelves keep the grass edge visible against the bright water.
  return function island(x:number,z:number,radius:number,y:number,green=0x93cb2f,stone=0xd9d4cf,base=-5.5) {
    const n=radius>20?15:8
    const far=radius>32
    const phase=r()*TAU
    const rim:Point[][]=[]
    for(let i=0;i<n;i++){
      const t=phase+TAU*i/n, o=radius*(.79+.21*r())
      const top=y-(y-base)*r()*.15
      const p=(s:number,h:number):Point=>[x+s*o*Math.cos(t),h,z+s*o*Math.sin(t)]
      const shelf=far?.09+r()*.23:.39+r()*.22
      rim.push([p(1,base),p(.9,base+(y-base)*shelf),
        p(far?.45:.68,far?base+(top-base)*.64:top),p(far?.19:.6,top+(y-base)*.04)])
    }
    for(let i=0;i<n;i++){
      const l=rim[i],right=rim[(i+1)%n],t=phase+TAU*i/n
      const light=.74+.28*Math.sin(t-1.21)
      for(let j=0;j<3;j++){
        const c=j<(far?1:2)?stone:green
        // Directional bounce and ledge shadows use existing vertex colours.
        // Preserve the random sequence used to place all subsequent props.
        const a=light*(.93+r()*.2),d=light*(.78+r()*.21)
        const edge=j===0?.55:j===1?.78:.83
        const start=b.pos.length/3
        b.vertex(l[j],c,a*edge);b.vertex(l[j+1],c,a);b.vertex(right[j],c,a*edge)
        b.vertex(l[j+1],c,d);b.vertex(right[j+1],c,d);b.vertex(right[j],c,d*edge)
        b.indices.push(start,start+1,start+2,start+3,start+4,start+5)
      }
      b.tri(l[3],right[3],[x,y,z],green,.9+r()*.1)
    }
  }
}

function landscape(scene:THREE.Scene,course:Course) {
  const r=seeded(), b=new Batch(), island=islandBuilder(b,r)
  // Mountain silhouettes outside the eight turns.
  for(let i=0;i<66;i++){
    const a=TAU*i/66
    const x=295+Math.cos(a)*(705+108*r()), z=-134+Math.sin(a)*(589+80*r())
    island(x,z,68+85*r(),5+51*r(),i%2?0x4f9e86:0x3f9784,0x819ba6)
  }
  for(const [x,z,rad,h] of [
    [-188,-228,60,19],[-223,-236,61,41],[-258,-255,40,19],
    [90,-578,33,17],[202,-564,43,24],[500,-548,65,23],
    [824,-214,81,36],[768,-279,48,18],[511,86,57,35],
    [380,299,53,27],[-116,153,62,13],[-164,105,60,12],
  ]) island(x,z,rad,h,0x54a354,0x879698)

  island(106,-132,93,11)
  island(59,-195,32,7)
  island(56,-209,17,7.8)
  island(146,-204,25,7)
  lighthouse(b)
  bridge(b)
  for(const [s,side,n] of [
    [30,1,20],[302,1,6],[437,-1,8],[650,1,8],[874,1,12],[1128,1,8],
    [1304,-1,10],[1554,1,9],[1858,1,14],
  ]) {
    for(let j=0;j<n;j++){
      const q=course.sample(s+11*j),d=side*(19+r()*4)
      const [x,,z]=at(q,d,0)
      const h=.84+4*r()
      island(x,z,Math.abs(d)-10.55,h,j%2?0xa6cd27:0x79b725)
      const [x1,,z1]=at(q,side*14,0,1+r()*5)
      island(x1,z1,3.02,1+r()*2.1,0x70b721,0xb0adad)
      if((j+n)%3===0 && (s!==30 || j===1 || j===7)) {
        const [px,,pz]=at(q,side*16,0)
        palm(b,[px,-1.2,pz],9.8+r()*4.6,r)
      }
    }
  }
  for(const s of nearPalms) {
    const [x,,z]=at(course.sample(s),-15.5,0)
    island(x,z,5.08,1.26,0x8bcf2b)
    palm(b,[x,1,z],10+r()*4,r)
  }
  // Green tufts break up the silhouette of the rock ledges around the beacon.
  for(let i=0;i<32;i++){
    const a=-.28-i*.057
    const d=10+r()*2.63
    const x=56+Math.cos(a)*d,z=-209+Math.sin(a)*d
    island(x,z,2.44+r()*1.5,4+r()*3.1,i%2?0x81ba20:0x6eae26,0x4b8c20,1.52)
  }

  // An active waterfront district faces the long return straight.
  for(let i=0;i<23;i++) {
    const x=130+i*19+r()*12,z=207+r()*73,h=13+r()*36
    const f=dir(x,z,0),wide=12+12*r()
    const color=[0xe6eef8,0x88c8f1,0x557bb5,0x68aee4][i%4]
    b.box(f,0,-5.5,0,wide,h+5.5,wide,color)
    for(let y=3;y<h-1;y+=3)b.box(f,0,y,0,wide+.39,.56,wide+.39,0xd6f1f9)
    b.box(f,0,h,0,wide*.6,3,wide*.6,0x708ca7)
    b.box(f,0,h+3,0,.26,4+r()*7,.26,white)
  }
  for(let i=0;i<9;i++) {
    const f=dir(212+17*i,182,.021)
    b.box(f,0,-5.6,0,18.3,6.7,27,0x8b989f)
    b.box(f,0,1,0,14,6.8,14,white)
    b.box(f,0,3,0,14.16,3.1,14.16,0x5ea1ce)
    b.box(f,0,7.8,0,15.7,1.04,15.7,i%2?0xf75847:blue)
    palm(b,at(f,7,0,11),11+r()*6,r)
  }
  // Beach architecture and wind turbines also act as distant braking cues.
  for(const [x,z] of [[508,-328],[562,-295],[481,-238],[516,-209]]) {
    island(x,z,32,5,0x8ec337)
    const f=dir(x,z,-.91)
    const y=34+8*r()
    b.tube([x,3,z],[x,y,z],1.69,.72,white,9)
    b.tube(at(f,0,y,-1.9),at(f,0,y,2),1.47,.8,white,9)
    const rot=r()*TAU
    for(let j=0;j<3;j++) {
      const a=rot+j*TAU/3,C=Math.cos(a),S=Math.sin(a)
      const p=(d:number,offset:number)=>at(f,d*C-S*offset,y+d*S+C*offset,2)
      b.quad(p(0,-.59),p(0,.59),p(6,1),p(21,-.65),white)
      b.tri(p(18,-.345),p(18,-.64),p(21,-.65),0xff6633)
    }
  }
  for(const [x,z,size] of [
    [-62,-198,1.09],[-93,-251,1.44],[-49,-304,1.76],[61,-330,1.29],[-9,-351,1.14],
    [24,-374,1.04],[153,-325,1.52],[133,-398,1.12],[229,-351,1.36],
    [305,-138,1.58],[246,-117,1.26],[285,-207,1.19],[474,-483,1.6],
    [666,-138,1.16],[731,-157,2.02],[700,-228,1.47],[438,22,1.36],
    [168,208,1.73],[63,198,1.61],[83,251,1.39],[119,215,.94],
    [-81,102,1.25],[-119,45,1.44],[-105,-99,1.5],
  ]) boat(b,dir(x,z,r()*TAU),size,r()>.4?blue:0xff8223)
  island(449,-632,57,27,0x4f9781,0x788eaa)
  island(-502,-378,73,36,0x4aa682,0x80909f)
  // West entrance light, across the water from the finish straight.
  // Use the existing scenery batch and place it after the seeded props.
  const jetty=dir(-104,91,.8)
  island(jetty.x,jetty.z,17,5)
  for(let i=0;i<7;i++){
    const [x,,z]=at(jetty,(i-3)*5,0,8+r()*4)
    island(x,z,4+r()*3,2+r()*2,i%2?0x91c732:0x5ca033)
    if(i===1||i===5)palm(b,[x,1,z],8+r()*3,r)
  }
  const mast=(y:number)=>at(jetty,0,y)
  for(let i=0;i<4;i++)
    b.tube(mast(4+i*4),mast(8+i*4),3.5-.33*i,3.17-.33*i,i%2?0xff4931:white,12)
  b.tube(mast(20),mast(21),3.18,3.18,white,12)
  b.tube(mast(21),mast(23.4),2,2,0x337cc3,10)
  b.tube(mast(23.4),mast(25.4),2.77,.1,0xf53725,12)
  b.tube(mast(25.4),mast(26.6),.2,.15,gold,5)
  b.tube(mast(21),mast(21.24),3.25,3.25,0xc91d28,12)
  for(const side of [-1,1])
    b.box(jetty,side*1.1,21,1.78,.16,2.4,.22,white)
  for(let i=0;i<3;i++)
    b.box(jetty,0,5.6+i*4,3.36-i*.33,.76,1.39,.17,navy)
  b.box(jetty,-6,3,-2,8,5,5,white)
  b.box(jetty,-6,8,-2,8.7,.82,5.4,0xe6371d)
  for(const x of [-8,-6,-4])b.box(jetty,x,5.6,.56,1,1.44,.14,0x164872)
  flags(b,course)
  b.draw(scene)
}

export function createHarbor(scene:THREE.Scene,course=createCourse()) {
  const update=ocean(scene)
  roadway(scene,course)
  landscape(scene,course)
  shadows(scene,course)
  return {...course,update}
}
