import * as T from 'three'
import {at,Batch,dir,seeded,type Frame,type Point} from './harbor.ts'
import type {Circuit} from './courses.ts'
import {crag,pine,peaks,cloudSea} from './course-ridge.ts'

const white=0xfffcf4, blue=0x1952ca, glass=0x164581, gold=0xffb80a, steel=0x37537a
const tau=Math.PI*2

// Chevron bands are projected onto the profile in small strips so that
// the ramp curves visibly even from a low chase camera.
function pads(b:Batch,route:Circuit){
  const {start,end}=route.launch!
  for(const landing of [false,true]){
    const anchor=landing?end:start-30
    const tint=landing?0x06e8ff:gold
    const p=(s:number,x:number,h:number)=>at(route.sample(anchor+s),x,h)
    for(let i=0;i<30;i++){
      b.quad(p(i,-6,.028),p(i,6,.028),p(i+1,6,.028),p(i+1,-6,.028),0x213d70,.62)
      for(const side of [-1,1]){
        b.quad(p(i,6*side,.033),p(i,6.22*side,.033),p(i+1,6.22*side,.033),p(i+1,6*side,.033),tint)
        if(i%4<3)b.quad(p(i,8*side,.033),p(i,8.65*side,.033),p(i+1,8.65*side,.033),p(i+1,8*side,.033),tint)
      }
    }
    for(const side of [-1,1]){
      for(let i=0;i<5;i++){
        const s=i*6+.15
        const chevron=(u:number,w:number,y:number,c:number)=>{
          for(let k=0;k<3;k++){
            const a=side*5.6*(1-k/3),z=a-side*5.6/3
            b.quad(p(s+k+u,a,y),p(s+k+1+u,z,y),p(s+k+1+u+w,z,y),p(s+k+u+w,a,y),c)
          }
        }
        chevron(0,2.55,.064,landing?0x168ac6:0xeb6c18)
        chevron(.29,2.06,.079,tint)
        chevron(1.94,.39,.097,landing?0xf9ffff:0xfffb90)
      }
      const f=route.sample(landing?end:start)
      b.box(f,10.34*side,-1.6,0,.48,3.7,.48,blue)
      b.box(f,10.34*side,1.56,0,.56,.7,.56,tint)
    }
    b.box(route.sample(landing?end:start),0,-1.65,0,20.8,1.65,.3,0xaccced)
  }
}

function viaduct(b:Batch,route:Circuit){
  const {start,end}=route.launch!,cut=route.shortcut!
  const longSide=(s:number)=>(s>=cut.start&&s<=cut.end?-.5*cut.width:0)
  const spans=(length:number,sample:(s:number)=>Frame,deck:number)=>{
    const n=Math.ceil(length/70)
    for(let i=0;i<n;i++){
      const t=length*i/n,f=sample(t)
      const low=-128-(f.y??0)
      b.box(f,0,low,0,deck*.71,-low-5,3.5,0xc7e6ff)
      b.box(f,0,-8,0,deck*.76,2.8,5.4,white)
      for(const side of [-1,1]){
        for(let k=0;k<6;k++){
          const rib=(j:number,y:number)=>{
            const h=sample(t+length*j/(n*6))
            return at(h,deck*.41*side,y)
          }
          const depth=(j:number)=>-1.6-14*((j-3)/3)**2
          b.quad(rib(k,-.51),rib(k+1,-.51),rib(k+1,depth(k+1)),rib(k,depth(k)),white)
          b.quad(rib(k,-1),rib(k+1,-1),rib(k+1,-.74),rib(k,-.74),gold)
        }
      }
    }
  }
  spans(route.length-end+start,s=>{
    const u=(end+s)%route.length
    const f=route.sample(u),[x,,z]=at(f,longSide(u),0)
    return {...f,x,z}
  },16)
  b.box(route.sample(start-3),0,-150,0,14,149,4,0xc7e6ff)
  spans(cut.length,cut.sample,cut.width)
}

// Copper shutter opening on a scalloped observatory dome.
function observatory(b:Batch,x:number,z:number,y:number){
  const p=(a:number,r:number,h:number):Point=>[x+r*Math.cos(a),y+h,z+r*Math.sin(a)]
  const band=(h:number,H:number,r:number,R:number,c:number)=>b.tube([x,y+h,z],[x,y+H,z],r,R,c,32)
  band(-3,.8,11,16,0x909cb5)
  band(.8,1.9,16,16,white)
  band(1.9,2.6,16.2,16.2,gold)
  band(2.6,11,13,13,white)
  band(3.4,9.3,13.2,13.2,glass)
  band(7.9,9.1,13.25,13.25,0x379dd8)
  band(10.6,11.8,14.7,14.7,gold)
  band(11.8,13.2,13.5,12.6,white)
  for(let i=0;i<32;i++){
    const a=tau*i/32,c=a+tau/32
    b.tube(p(a,13.23,3),p(a,13.23,10),.24,.24,i%4?white:blue,5)
    const dome=(t:number,k:number)=>p(t,12.15*Math.cos(k*.25),13.2+12.15*Math.sin(k*.25))
    for(let j=0;j<6;j++){
      const shade=.67+.17*Math.cos(a-2)+.027*j
      const tint=i===8||i===9?steel:i===7||i===10?gold:white
      b.quad(dome(a,j),dome(c,j),dome(c,j+1),dome(a,j+1),tint,shade)
    }
  }
  band(25.22,25.8,1.1,.85,gold)
  band(25.8,30,.14,.08,steel)
  band(30,30.65,.36,.26,0xff4910)
}

function lookout(b:Batch){
  const r=seeded()
  for(const [x,z,y] of [[81,-345,65],[-185,-929,43],[777,-770,55]]){
    crag(b,[x,y,z],50,-126,r,true)
    observatory(b,x,z,y)
    for(let j=0;j<5;j++){
      const a=tau*j/5,c=x+Math.cos(a)*25,d=z+Math.sin(a)*25
      const h=y-13-r()*32
      crag(b,[c,h,d],19,-123,r)
      pine(b,[c,h,d],6+7*r(),r)
    }
  }
}

function cave(b:Batch,route:Circuit){
  const cut=route.shortcut!,r=seeded()
  const start=60,length=72
  const shell=(side:number,d:number,h:number,t:number)=>at(cut.sample(start+t),d*side,h)
  for(const side of [-1,1])for(let i=0;i<12;i++){
    const s=i*6,f=cut.sample(start+s)
    const profile=[[3.13,-1],[3.13,3.2],[2.05,5.36],[0,6.5]]
    const width=13+r()*6
    const rock=[[22,-37],[width,8],[7.9,21+r()*8],[0,28+r()*10]]
    const p=(a:number,j:number)=>shell(side,profile[j][0],profile[j][1],a)
    for(let j=0;j<3;j++){
      b.quad(p(s,j),p(s,j+1),p(s+6,j+1),p(s+6,j),j===1?0x59718f:0x40516f)
      if(i===0||i===11){
        const u=i===0?s:s+6
        const edge=(index:number,amt:number)=>shell(side,profile[index][0]*(1+amt),profile[index][1]*(1+amt),u)
        const out=(index:number)=>shell(side,rock[index][0],rock[index][1],u)
        b.quad(edge(j,0),edge(j+1,0),edge(j+1,.08),edge(j,.08),0x53ffff)
        b.quad(edge(j,.08),edge(j+1,.08),edge(j+1,.29),edge(j,.29),steel)
        b.tri(edge(j,.29),edge(j+1,.29),out(j+1),0x94a2ae)
        b.tri(edge(j,.29),out(j+1),out(j),0x748ca1)
      }
    }
    b.box(f,side*3.11,1.05,3,.08,.11,4,0x53ffff)
    b.box(f,side*.68,5.67,3,.64,.08,2.51,white)
  }
  for(let i=0;i<6;i++){
    const f=cut.sample(start+length*(i+.55)/6)
    const p=at(f,0,29+r()*12)
    crag(b,p,14,13+(f.y??0),r,true)
    pine(b,p,6,r)
    for(const sign of [-1,1]){
      const x=at(f,10*sign,20+r()*5)
      crag(b,x,7,-125,r)
    }
  }
  b.box(cut.sample(start+length/2),0,7,0,17,12,length-5,0x99a6ae)
}

// A single draw for two lines of cabins running along the parabolic cable.
function gondolas(scene:T.Scene,b:Batch){
  const batch=new Batch(),phases:number[]=[]
  const span=136,sag=10
  const f={...dir(0,-260,.08),y:56}
  const wire=(x:number,z:number)=>at(f,x,sag*(x/span)**2,z)
  for(const side of [-1,1]){
    const end=span*side,z=5*side
    b.box(f,end,-185,0,3.5,194,3.5,0xd1e7f1)
    b.box(f,end,0,0,16,8,17,white)
    b.box(f,end,3,0,16.2,4,17.3,glass)
    b.box(f,end,7,0,17,1.26,18,gold)
    b.box(f,end,8.26,0,18,.6,18,white)
    for(let j=0;j<32;j++){
      const x=span*(j/16-1)
      b.tube(wire(x,z),wire(x+span/16,z),.094,.094,steel,4)
    }
    for(let j=0;j<4;j++){
      const g=dir(0,0,0)
      const bar=(x:number,h:number,w:number,d:number,l:number,c:number)=>batch.box(g,x,h,z,w,d,l,c)
      bar(0,-2.5,.21,2.5,.24,steel)
      bar(0,-.27,1.72,.36,.65,steel)
      bar(0,-2.76,5,.4,4.55,gold)
      bar(0,-6.55,4.86,3.8,4.36,gold)
      bar(0,-5.43,4.96,2.24,4.41,glass)
      bar(0,-3.76,4.99,.45,4.44,0x3787bf)
      for(const x of [-2.43,0,2.43])bar(x,-5.5,.17,2.45,4.48,0xffcf32)
      bar(0,-6.72,4.65,.18,4.15,steel)
      while(phases.length<batch.pos.length/3)phases.push(side*(1+j*.25+.077*side))
    }
  }
  const mesh=batch.draw(scene),time={value:0}
  mesh.geometry.setAttribute('phase',new T.Float32BufferAttribute(phases,1))
  mesh.position.set(f.x,f.y,f.z)
  mesh.rotation.y=-.08
  mesh.frustumCulled=false
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.time=time
    shader.vertexShader='attribute float phase; uniform float time;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`
        float u=2.*fract(abs(phase)+time*sign(phase))-1.;
        vec3 transformed=position+vec3(u*${span}.0,u*u*${sag}.0,0.);
      `)
  }
  return (t:number)=>{time.value=t*.018}
}

export function skywayScene(scene:T.Scene,route:Circuit){
  const b=new Batch()
  cloudSea(scene,route)
  peaks(scene,route)
  viaduct(b,route)
  pads(b,route)
  cave(b,route)
  lookout(b)
  const update=gondolas(scene,b)
  b.draw(scene)
  return update
}
