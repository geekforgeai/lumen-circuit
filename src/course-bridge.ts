import * as T from 'three'
import { Batch, at, dir, paint, seeded, type Frame, type Point } from './harbor.ts'
import type { Circuit } from './courses.ts'

const cyan=0x48eaff, lilac=0xff8aff, white=0xe8faff, tau=Math.PI*2
export const bridgeTowers=[540,696,1480,2250] as const

/** Baked emissive strips are expanded slightly by an additive halo.
 * One atlas and one draw avoids bloom passes over the whole screen. */
function light(halo:Batch,a:Point,b:Point,r:number,color:number){
  const [x,y,z]=[b[0]-a[0],b[1]-a[1],b[2]-a[2]]
  const flat=Math.hypot(x,z)||1, length=Math.hypot(x,y,z)||1
  const u=-r*x*y/flat/length,v=r*flat/length,w=-r*z*y/flat/length
  const point=(p:Point,k:number):Point=>[p[0]+u*k,p[1]+v*k,p[2]+w*k]
  halo.quad(point(a,-1),point(b,-1),point(b,1),point(a,1),color)
  halo.uv.push(0,0,1,0,1,1,0,1)
}

function stayBridge(b:Batch,halo:Batch,f:Frame){
  for(const side of [-1,1]){
    // White forked pylons with a deep-blue inset and a light ribbon along
    // their inside edge. The lower opening is wider than the racing surface.
    const p=(x:number,y:number,z=0)=>at(f,x*side,y,z)
    const beam=(a:number,h:number,c:number,k:number,w:number,v:number)=>{
      for(const d of [-1,1]){
        b.quad(p(a-w,h,1.5*d),p(a+w,h,1.5*d),p(c+v,k,1.5*d),p(c-v,k,1.5*d),0xd5ceff)
        b.quad(p(a+d*w,h,-1.5),p(a+d*w,h,1.5),p(c+d*v,k,1.5),p(c+d*v,k,-1.5),d<0?0x748dd9:0x7e67b7)
        const low=p(a-w,h,1.54*d),high=p(c-v,k,1.54*d)
        b.tube(low,high,.19,.19,cyan,5)
        light(halo,low,high,1.24,cyan)
      }
    }
    b.box(f,side*13.7,-6,0,6,6.1,8,0x38408d)
    beam(13.7,0,3.4,30,1.64,1.59)
    beam(3.4,30,1.56,53,1.59,.88)
    b.box(f,0,28,0,7,2.8,2.94,0x859cd1)
    b.box(f,0,28,0,6,.32,3.4,cyan)
    b.box(f,0,30,0,.31,19,1.2,cyan)
    for(const sign of [-1,1])for(let i=0;i<9;i++){
      const h=31+2.3*i, a=12+6.8*i
      const start=p(3.35-i*.18,h,sign*1.57)
      const end=p(10.84,1,sign*a)
      b.tube(start,end,.12,.12,0xd1ffff,4)
      light(halo,start,end,1.13,cyan)
      b.box(f,side*10.84,-.95,sign*a,1.05,2.31,1.4,0x626bba)
    }
  }
}

function observationWheel(b:Batch,halo:Batch,f:Frame){
  const p=(i:number,r:number,a=0)=>at(f,Math.cos(i*tau/36)*r,48+Math.sin(i*tau/36)*r,a)
  b.box(f,0,-6,0,59,10,28,0x35307a)
  b.box(f,0,2,0,61,.55,29,lilac)
  for(const side of [-1,1]){
    b.tube(at(f,22*side,4),p(0,0),1.34,.82,0xe5baff)
    b.tube(at(f,22*side,4,-1.5),p(0,0,-1.5),.45,.35,cyan)
  }
  for(let i=0;i<36;i++){
    const a=p(i,40),c=p(i+1,40)
    b.tube(a,c,.53,.53,0xffd7fd,5)
    b.tube(p(i,35),p(i+1,35),.24,.24,lilac,4)
    b.tube(p(0,0),p(i,39),.16,.16,i%2?0xffb0ff:0xbacbff,4)
    light(halo,a,c,3.8,lilac)
    const angle=i*tau/36
    b.box(f,40*Math.cos(angle),46+40*Math.sin(angle),0,2.14,2.52,2.15,i%2?lilac:white)
  }
  b.tube(p(0,0,-4),p(0,0,4),3,3,0xffdbff)
}

function skyline(scene:T.Scene,b:Batch){
  const r=seeded(),glass=new Batch()
  // Windows are a sparse repeating pattern on the facades instead of one
  // box for each lit room. Small districts on both shores frame the bends.
  for(const [x,z,angle,n] of [
    [247,-574,0,13],[-90,-820,0,16],[248,-1085,Math.PI/2,25],
    [660,-587,0,28],[649,83,0,18],[194,371,Math.PI/2,24],[-176,45,0,15],
  ]){
    const f=dir(x,z,angle)
    b.box(f,0,-6,0,70,6,n*17,0x201f57)
    for(const side of [-1,1])for(let i=0;i<n;i++){
      const w=9+r()*7,l=8+r()*6,h=9+Math.pow(r(),1.85)*71
      const d=side*(10+10*r()),a=17*(i-n/2)+7
      const col=[0xffbcb9,0xb0d3ff,0xe0e5ff,0xffd797][i%4]
      glass.box(f,d,0,a,w,h,l,col)
      for(const width of [w,w,l,l,w,w]){
        glass.uv.push(0,0,width/19,0,width/19,h/49,0,h/49)
      }
      b.box(f,d,h,a,w+.18,.65,l+.22,i%3===0?lilac:cyan)
      if(h>49){
        b.box(f,d,h+.65,a,w*.64,3,l*.64,0x5767a8)
        b.box(f,d,h+3.64,a,.39,5,.39,white)
        for(const x of [-1,1])b.box(f,d+x*w/2,0,a-l/2,.33,h,.33,col)
      }
    }
  }
  glass.draw(scene,paint(192,512,c=>{
    c.fillStyle='#25265a';c.fillRect(0,0,192,512)
    for(let y=0;y<512;y+=16)for(let x=0;x<192;x+=12){
      c.fillStyle=r()<.63?'#37458f':r()<.6?'#c8d1ff':'#ffebaf'
      c.fillRect(x+1,y+3,8,7)
    }
  }))
}

export function bridgeScene(scene:T.Scene,track:Circuit){
  const b=new Batch(), halo=new Batch()
  skyline(scene,b)
  observationWheel(b,halo,dir(-66,-323,.19))
  observationWheel(b,halo,dir(207,322,Math.PI))
  // Restrict cable anchors to long straights. The towers follow the tangent
  // exactly, keeping the bridge portal centred in the driver's field of view.
  for(const s of bridgeTowers)stayBridge(b,halo,track.sample(s))
  const steps=Math.ceil(track.length/1.25)
  for(let i=0;i<steps;i++){
    const f=track.sample(i*track.length/steps),next=track.sample((i+1)*track.length/steps)
    const wave=(k:number)=>.36+.19*Math.sin(k*tau*183/steps)
    for(const side of [-1,1]){
      const u=9.96*side
      const y=wave(i),v=wave(i+1)
      b.quad(at(f,u,y-.057),at(next,u,v-.057),at(next,u,v+.057),at(f,u,y+.057),0xffc6ff)
      light(halo,at(f,u,y),at(next,u,v),.4,lilac)
      light(halo,at(f,side*10.1,1),at(next,side*10.1,1),.29,cyan)
      if(i%4===0)b.box(f,side*9.91,.05,0,.1,.135,.83,0xffdb71)
    }
    if(i%27===0)b.box(f,0,-6,0,13,5.9,3,0x25265f)
  }
  b.draw(scene)
  const glow=halo.draw(scene,paint(8,64,c=>{
    for(let y=0;y<64;y++){
      const alpha=Math.pow(1-Math.abs((y+.5)/32-1),3)
      c.fillStyle='rgba(255,255,255,'+alpha+')';c.fillRect(0,y,8,1)
    }
  }))
  Object.assign(glow.material,{transparent:true,depthWrite:false,forceSinglePass:true,blending:T.AdditiveBlending})
}
