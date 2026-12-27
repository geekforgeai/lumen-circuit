import * as T from 'three'
import {Batch,at,dir,paint,seeded,type Frame,type Point} from './harbor.ts'
import type {Circuit} from './courses.ts'
import {Atlas,survey,type Random,type Painter} from './course-masonry.ts'
import {cloudSea,crag,peaks,pine} from './course-ridge.ts'

const tau=Math.PI*2
const bronze=0xb86d21, sun=0xffca5b, dark=0x6d3216, stone=0x8c8280, red=0xed3420

// These guardians face slightly inward to frame the approaching driver.
// Tapered rings sweep from the spine of the neck down the muzzle.
function dragon(b:Batch,road:Frame,side:number){
  const [x,h,z]=at(road,15.1*side,0)
  const f={...dir(x,z,Math.atan2(road.tx,-road.tz)+side*.72),y:h}
  const p=(d:number,y:number,a:number)=>at(f,d,y,a)
  const horn=(side:number,chain:number[][],color:number)=>{
    for(let i=1;i<chain.length;i++){
      const [u,v,w,r]=chain[i-1], [a,c,d,e]=chain[i]
      b.tube(p(u*side,v,w),p(a*side,c,d),r,e,color,6)
    }
  }
  for(const [y,w,l,c] of [[-6,4.2,6.4,stone],[.4,4,.3,bronze],[.7,3.6,2.6,0xad9c8a],
    [3.3,4.1,.3,dark],[3.6,4.2,.24,sun],[3.84,3.5,.18,stone]])b.box(f,0,y,0,w,l,w,c)
  for(let i=0;i<4;i++){
    const g={...dir(x,z,Math.atan2(f.tx,-f.tz)+tau*.25*i),y:h}
    b.box(g,0,.92,-1.82,2.94,2.17,.09,0x635a51)
    b.box(g,0,1.04,-1.87,2.7,1.93,.08,stone)
    for(let j=0;j<8;j++){
      const emblem=(t:number,r:number)=>at(g,r*Math.cos(t*tau/8),2+r*Math.sin(t*tau/8),-1.92)
      b.quad(emblem(j,.42),emblem(j,.69),emblem(j+1,.69),emblem(j+1,.42),sun)
    }
  }
  b.tube(p(0,4,.45),p(0,6.4,.38),1.38,1.02,bronze,11)
  for(let i=0;i<3;i++)b.tube(p(0,4.13+i*.43,.46),p(0,4.27+i*.43,.46),1.47-i*.09,1.47-i*.09,sun,11)
  const rings=[
    [1.4,6.02,.45,.72],[.6,6.52,1.2,1.18],[-.38,6.82,1.1,1.07],[-1.4,6.49,.74,.63],
    [-2.02,6.4,.58,.31],[-2.54,6.5,.67,.49],[-2.91,6.48,.56,.36]]
  const v=(i:number,k:number)=>{
    const [a,y,rx,ry]=rings[i]
    return p(Math.cos(k*tau/12)*rx,y+Math.sin(k*tau/12)*ry,a)
  }
  for(let k=0;k<12;k++){
    for(let i=1;i<rings.length;i++){
      b.quad(v(i-1,k),v(i,k),v(i,k+1),v(i-1,k+1),
        k===1||k===4?sun:bronze,1+.34*Math.sin((k+.5)*tau/12))
    }
    b.tri(p(0,6.48,-2.91),v(6,k),v(6,k+1),bronze)
  }
  b.tube(p(0,5.87,-.44),p(0,5.47,-2.68),.61,.26,bronze,7)
  b.tube(p(0,5.64,-1.24),p(0,5.8,-2.55),.41,.21,0x812911,6)
  for(const sign of [-1,1]){
    const q=(a:number,y:number,z:number)=>p(sign*a,y,z)
    b.tube(q(.93,6.87,-.91),q(1.04,6.87,-1.05),.34,.3,dark,7)
    b.tube(q(.98,6.87,-1.04),q(1.06,6.87,-1.12),.24,.18,0x47ffff,7)
    b.tube(q(.31,6.63,-2.83),q(.31,6.68,-2.96),.12,.075,dark,6)
    b.tube(q(.4,6.25,-2.35),q(.44,5.81,-2.33),.14,.01,0xffecad,6)
    horn(sign,[[.7,7.23,-.28,.31],[1.21,8.21,.67,.17],[1.47,8.36,1.6,.12],[1.53,9,2.1,0]],sun)
    horn(sign,[[1.19,8.19,.6,.14],[1.49,8.93,.66,0]],sun)
    horn(sign,[[.59,6.92,-1.54,.2],[1.26,7.34,-.46,.26],[1.8,7.82,.24,0]],sun)
    horn(sign,[[.45,6.42,-2.65,.11],[1.37,6.18,-2.26,.096],[1.82,6.3,-1.57,.062],[2.01,6.97,-1.14,0]],sun)
    for(let i=0;i<5;i++){
      const y=5.46+i*.38
      b.tube(q(.91,y,-.47),q(1.41+i*.1,y+.14+i*.14,1.47),.44,0,i%2?bronze:sun,6)
    }
  }
}

// Raised tiled eaves with ridges at all four corners.
function beacon(b:Batch,p:Point,yaw:number){
  const f={...dir(p[0],p[2],yaw),y:p[1]}
  b.box(f,0,-3,0,19,14,19,0xcab29b)
  b.box(f,0,10.2,0,20,.86,20,0x77696b)
  b.box(f,0,11,0,15,11,15,0x85311a)
  for(let k=0;k<4;k++){
    const e={...dir(f.x,f.z,yaw+k*tau/4),y:f.y}
    for(let i=-4;i<=4;i++){
      b.box(e,i*2.22,10.92,-9.06,1.36,1.7,1.24,0xdac5ab)
      if(i%3===0)b.box(e,i*2.22,5.64,-9.51,1.1,2.15,.18,0x53464b)
    }
    for(let level=0;level<2;level++){
      const h=12+level*6.8
      for(let i=-3;i<=3;i++){
        b.box(e,i*2,h,-7.56,1.31,2.76,.13,0xffb146)
        b.box(e,i*2,h,-7.68,.16,2.76,.15,0xdf4523)
      }
      b.box(e,0,h+2.96,-7.75,16,.61,.63,red)
      const w=12.6-level*1.33
      const u=(i:number,a:number)=>at(e,i*a,h+3.9+Math.pow(i/4,4)*1.96,-w)
      for(let i=-4;i<4;i++){
        const tip=(d:number)=>at(e,d*1.4,h+7.19,-5.6)
        b.quad(u(i,w/4),u(i+1,w/4),tip(i+1),tip(i),0x253147,.72+k*.095)
        b.tube(u(i,w/4),u(i+1,w/4),.26,.26,sun,4)
        b.tube(u(i,w/4),tip(i),.15,.13,i===-4?bronze:0x617397,4)
      }
      if(level)b.tri(at(e,0,h+10.96,0),at(e,-5.6,h+7.19,-5.6),at(e,5.6,h+7.19,-5.6),0x293458)
    }
  }
  b.tube(at(f,0,29),at(f,0,32),.43,.12,sun)
}

function flags(scene:T.Scene,b:Batch,route:Circuit){
  const cloth=new Batch()
  for(const side of [-1,1])for(let s=32;s<route.length;s+=78){
    if(s>162&&s<688&&side===1)continue
    const f=route.sample(s)
    // The fixed top rail leaves the lower tails free to move.
    const p=(u:number,y:number)=>at(f,side*(10.75+u),y,.3*u+Math.sin(3*u)*.22)
    b.tube(p(0,-1.51),p(0,6.51),.091,.079,bronze,6)
    b.tube(p(0,6.48),p(0,6.85),.24,.064,sun,6)
    b.tube(p(0,6.3),p(2.35,6.3),.06,.06,sun,4)
    for(let i=0;i<8;i++){
      const x=.1+.252*i,z=x+.252
      const y=(v:number)=>1.62+.69*Math.sin(v*1.31)
      cloth.quad(p(x,y(x)),p(z,y(z)),p(z,6.2),p(x,6.2),0xfffafa,.86+.21*Math.sin(x*3))
      cloth.uv.push(i/8,0,(i+1)/8,0,(i+1)/8,1,i/8,1)
    }
  }
  const mesh=cloth.draw(scene,paint(256,512,c=>{
    const g=c.createLinearGradient(0,0,228,486)
    g.addColorStop(0,'#bd1307');g.addColorStop(.54,'#ff4510');g.addColorStop(1,'#bd160a')
    c.fillStyle=g;c.fillRect(0,0,256,512)
    c.strokeStyle='#ffcf54';c.lineWidth=6
    c.strokeRect(9,9,238,494);c.strokeRect(23,22,210,467)
    c.translate(128,199)
    c.rotate(Math.PI/4)
    c.strokeRect(-65,-65,130,130)
    c.lineWidth=10
    for(let i=0;i<4;i++){
      c.beginPath()
      c.moveTo(0,0);c.lineTo(0,-46);c.lineTo(48,-46);c.lineTo(48,-18);c.lineTo(22,-18)
      c.stroke();c.rotate(Math.PI/2)
    }
    c.rotate(-Math.PI/4);c.lineWidth=5
    c.beginPath();c.moveTo(-23,116);c.lineTo(0,220);c.lineTo(23,116);c.closePath();c.stroke()
  }))
  const time={value:0}
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.breeze=time
    shader.vertexShader='uniform float breeze;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float wind=sin(dot(position.xz,vec2(1.7,2.4))+breeze);
      transformed.xz+=vec2(.17,.22)*wind*(1.-uv.y);
    `)
  }
  return (t:number)=>{time.value=t*3.6}
}

// Branches and small tufts are drawn once per colour, then re-used on
// crossed cards. This preserves a fine silhouette on the inner slopes.
function maple(c:Painter,r:Random,tones:string[]){
  c.strokeStyle='#693929';c.lineCap='round'
  const branch=(x:number,y:number,z:number,h:number,w:number)=>{
    c.lineWidth=w
    c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+24,y-w*2,z,h);c.stroke()
  }
  branch(243,516,263,298,21)
  branch(263,298,243,125,11)
  for(let k=0;k<13;k++){
    const sign=k%2?1:-1
    const u=(12-k)/12
    const x=244+sign*(38+r()*89+34*u),y=88+u*207+r()*28
    branch(246,190+u*209,x,y,6+r()*4)
    for(let i=0;i<144;i++){
      const a=r()*tau,d=Math.sqrt(r()),v=Math.sin(a)*d
      const p=x+Math.cos(a)*d*87,q=y+v*57
      c.fillStyle=tones[Math.floor(Math.min(3,Math.max(0,1.7-v*2.27+(r()-.5)*2)))]
      const w=6+r()*19
      c.beginPath();c.moveTo(p,q);c.lineTo(p-w,q-w*.53);c.lineTo(p+w*.18,q-w*.71)
      c.lineTo(p+w,q-w*.21);c.closePath();c.fill()
    }
  }
}

function scales(scene:T.Scene,route:Circuit){
  const g=new Batch(), c=route.shortcut!
  const n=Math.ceil(route.length/4)
  for(let i=0;i<n;i++)for(const side of [-1,1]){
    const s=i*route.length/n,t=(i+1)*route.length/n
    if(side===c.side && s<c.end && t>c.start)continue
    const p=(u:number,y:number)=>at(route.sample(u),side*9.984,y)
    g.quad(p(s,.11),p(s,.62),p(t,.62),p(t,.11),0xffffff)
    g.uv.push(0,0,0,1,2,1,2,0)
  }
  g.draw(scene,paint(512,128,c=>{
    c.fillStyle='#743315'
    c.fillRect(0,0,512,128)
    for(let row=2;row>=0;row--)for(let j=-1;j<=8;j++){
      const x=(j+row%2*.5)*64,y=row*42
      const v=c.createLinearGradient(x,y,x,y+47)
      v.addColorStop(0,'#7b3211');v.addColorStop(1,'#de8434')
      c.fillStyle=v;c.strokeStyle='#ffd068';c.lineWidth=6
      c.beginPath();c.arc(x,y,32,0,Math.PI);c.fill();c.stroke()
    }
    c.fillStyle='#ffca5b';c.fillRect(0,0,512,7);c.fillRect(0,120,512,8)
  }))
}

// Short grassy shelves across the convex face of each bend. Keep the gorge
// side open. The direct route has its own bridge piers across the gap.
function terraces(scene:T.Scene,b:Batch,route:Circuit,r:Random){
  const cut=route.shortcut!
  const grove=new Atlas()
  for(const side of [-1,1]){
    const step=route.length/Math.ceil(route.length/8)
    const edge=(s:number)=>{
      const f=route.sample(s)
      const p=(u:number,h:number)=>at(f,u*side,h)
      const hill=Math.max(0,Math.sin(s*.023)*side)
      const w=r()*4
      return [p(9,-.48),p(11.1,-.54),p(17+w,-1.8+hill*4),
        p(20+w,-5+hill*4),p(28+w,-6.4+hill*4),p(31+r()*5,-20),p(32+r()*6,-345)]
    }
    let a=edge(0)
    const first=a
    for(let i=1;i<=Math.round(route.length/step);i++){
      const s=i*step
      const q=s>=route.length-.02?first:edge(s)
      if(side!==cut.side || s<cut.start-2 || s-step>cut.end+3){
        const shades=[0x86633c,0xb2d334,0x6c857b,0x75ae26,0xb5955e,0x687898]
        const light=.81+r()*.20
        for(let k=0;k<shades.length;k++){
          b.tri(a[k],a[k+1],q[k],shades[k],light)
          b.tri(q[k],q[k+1],a[k+1],shades[k],light*.89)
        }
        if(i%3===1 && (s>810||s<158)){
          const size=6+r()*6
          if(r()<.33)pine(b,a[2],size*.69,r)
          else {
            const angle=r()*tau,id=Math.floor(r()*4)
            grove.card(id,a[2],size,size,angle)
            grove.card(id,a[2],size,size,angle+tau/4)
          }
        }
        if(i%3===0 && s>780){
          const sign=Math.sin(.043*s)*side
          if(sign>.23)b.tube(a[4],at(route.sample(s-step),side*25,sign*6),6,3,0x8cab2e,7)
        }
      }
      a=q
    }
  }
  grove.finish(scene,[
    c=>maple(c,r,['#691836','#bc3115','#ff6824','#ffb33b']),
    c=>maple(c,r,['#823425','#c95a1a','#ffa926','#ffda48']),
    c=>maple(c,r,['#234738','#4d8127','#91bd20','#d4eb47']),
    c=>maple(c,r,['#20493c','#337437','#639d27','#afd733'])
  ])
  for(let d=32;d<cut.length;d+=48){
    const f=cut.sample(d)
    b.box(f,0,-338,0,2.53,338,3.65,0x817373)
    b.box(f,0,-4,0,5.5,3.4,4.52,0xd5ae82)
    b.box(f,0,-1.6,0,5.91,.76,4.95,bronze)
  }
}

// A pale crest turns into several parallel streams. Sharing the scrolling
// texture keeps all of the cascades in a single draw.
function cascade(b:Batch,f:Frame,r:Random){
  for(const [d,w] of [[-6,7],[2,9],[9,2.5]]){
    const bands=[[0,0],[5,-1],[10,-5],[15,-14],[22,-60],[29,-346]]
    const edge=(i:number,v:number)=>at(f,d+v*w*(.46+i*.026),bands[i][1],bands[i][0])
    for(let i=1;i<bands.length;i++){
      b.quad(edge(i,-1),edge(i,1),edge(i-1,1),edge(i-1,-1),i<=2?0xf1ffff:0x9cfaff)
      const a=bands[i][1]/45,t=bands[i-1][1]/45
      b.uv.push(0,a,1,a,1,t,0,t)
    }
  }
  for(let i=0;i<16;i++){
    const d=r()*22-11
    const x=at(f,d,-.19,3)
    b.tri(x,at(f,d+2,-.19,3),at(f,d+1,1.4*r(),3),0xffffff)
    b.uv.push(0,0,1,0,.5,1)
  }
}

export function spineScene(scene:T.Scene,route:Circuit){
  const b=new Batch(),water=new Batch(),r=seeded(),{clear}=survey(route)
  cloudSea(scene,route,true)
  peaks(scene,route,true)
  terraces(scene,b,route,r)
  const breeze=flags(scene,b,route)
  scales(scene,route)
  const stations=[
    [-85,139,-226,1.83],[102,137,-385,-1.3],[-63,144,-662,2.39],
    [530,124,-763,-1.73],[87,100,-1040,1.38],[504,53,-1310,-1.62],
    [90,2,-1660,1.56],[528,-5,-1880,-1.46],[-141,-37,-1830,.25],
    [-447,16,-1678,1.5],[-121,25,-1150,-1.2],[-390,114,-549,-1.21],
    [-147,123,-37,1.15]
  ]
  for(const [x,y,z,angle] of stations){
    const f={...dir(x,z,angle),y}
    if(!clear(f,53))continue
    crag(b,[x,y,z],52,-237,r,true)
    beacon(b,[x,y,z],angle+Math.PI)
    cascade(water,{...f,x:x+f.tx*13,z:z+f.tz*13,y:y-.1},r)
    for(const side of [-1,1])pine(b,at(f,side*16,0,6.2),8+r()*5,r,true)
  }
  for(const side of [-1,1]){
    for(const s of [62,717,1051,3021,5112])dragon(b,route.sample(s),side)
  }
  b.draw(scene)
  const streaks=paint(128,512,c=>{
    c.fillStyle='#64d2ff'
    c.fillRect(0,0,128,512)
    for(let i=0;i<330;i++){
      const x=r()*128,y=r()*512,h=8+r()*163,w=.7+r()*3
      c.fillStyle=i%5?'#e2ffff5f':'#ffffffaa'
      c.fillRect(x,y,w,h)
      if(y+h>512)c.fillRect(x,y-512,w,h)
    }
  })
  water.draw(scene,streaks)
  return (seconds:number)=>{breeze(seconds);streaks.offset.y=seconds*.42%1}
}
