import * as T from 'three'
import {at,dir,Batch,paint,seeded,type Point,type Frame} from './harbor.ts'
import {survey} from './course-masonry.ts'
import type {Circuit} from './courses.ts'

const dark=0x50334b, stone=0xcd9171, gold=0xffb336, brass=0xe57828, jade=0x07818a
const lava=-46, tau=2*Math.PI

// Individual voussoirs, a stepped turquoise mosaic and a gilded sunburst
// crown. The narrower blue gates on the bypass use the same radial layout.
function sunGate(b:Batch,f:Frame,r:number,cut=false){
  const unit=r/12, edge=cut?0x6effff:gold
  const p=(a:number,d:number,z:number)=>at(f,Math.cos(a)*d*unit,(Math.sin(a)*d+2)*unit,z*unit)
  for(let j=0;j<20;j++){
    const a=j*Math.PI/20, c=a+.156, m=(a+c)/2
    const band=(u:number,v:number,z:number,tint:number,from=a,to=c)=>{
      b.quad(p(from,u,z),p(to,u,z),p(to,v,z),p(from,v,z),tint)
    }
    for(const z of [-1.65,1.65]){
      band(12,15.4,z,j%3===0?0xffbf84:stone)
      band(12.35,12.58,z*1.01,edge)
      band(13,14.87,z*1.01,jade,a+.004,c-.004)
      band(12.86,13,z*1.01,brass)
      band(14.87,15.05,z*1.01,gold)
      band(13.34,14.5,z*1.02,edge,a+.035,c-.035)
      band(13.59,14.25,z*1.03,jade,a+.052,c-.052)
      band(13.85,14.06,z*1.04,gold,m,c)
    }
    b.quad(p(a,12,-1.65),p(c,12,-1.65),p(c,12,1.65),p(a,12,1.65),j%2?0x81413b:0xb76035)
    b.quad(p(a,15.4,-1.65),p(c,15.4,-1.65),p(c,15.4,1.65),p(a,15.4,1.65),gold)
    if(j>=2&&j<18&&!cut){
      const tip=p(m,j%2?19.7:17.6,0)
      b.tri(p(a,15.4,0),p(m,15.4,-1),tip,0xffde52)
      b.tri(p(m,15.4,-1),p(c,15.4,0),tip,brass)
      b.tri(p(c,15.4,0),p(a,15.4,0),tip,gold)
    }
  }
  for(const side of [-1,1]){
    const d=side*13.7*unit
    b.box(f,d,-4,0,3.4*unit,4+2.04*unit,3.3*unit,stone)
    b.box(f,d,.4*unit,0,3.8*unit,.48*unit,3.6*unit,edge)
  }
}

function volcano(b:Batch,x:number,z:number,r:number,h:number,rand:()=>number){
  const n=48, tiers=[1,.84,.61,.43,.27,.133]
  const rings=tiers.map((t,j)=>Array.from({length:n},(_,i):Point=>{
    const a=tau*i/n, w=t*r*(1+rand()*.12)
    return [x+Math.cos(a)*w,[-49,h*.18,h*.22,h*.43,h*.66,h][j]+rand()*h*.046,z+Math.sin(a)*w]
  }))
  for(let i=0;i<n;i++){
    const k=(i+1)%n
    for(let j=1;j<tiers.length;j++){
      const [a,c,u,v]=[rings[j-1][i],rings[j-1][k],rings[j][k],rings[j][i]]
      const molten=(i%7===1 || i===12) && (j>2 || i%3===0)
      b.tri(a,c,u,molten?0xff5617:j===2?0x923f39:dark,.72+rand()*.46)
      b.tri(u,v,a,molten?0xffaf1a:0x744052,.8+rand()*.47)
      if(molten)b.tube(a,v,1.35,.62,0xffef66,4)
    }
    b.tri(rings[5][i],rings[5][k],[x,h+4,z],0xffed55)
  }
  for(let i=0;i<30;i++){
    const a=tau*rand(),d=rand()*r*.11
    const base:Point=[x+d*Math.cos(a),h,z+d*Math.sin(a)]
    b.tube(base,[base[0]+rand()*4-2,h+4+13*rand(),base[2]+rand()*4-2],r*.013,0,i%2?0xff7214:0xffda49,4)
  }
  for(let i=0;i<26;i++){
    const u=i/25, w=(.06+.18*u)*r
    const a=x+r*.55*u+(rand()-.5)*w, y=h+11+r*.45*u
    b.tube([a,y-.3*w,z],[a+.13*w,y+.3*w,z],w*.6,w*.56,i%3?0x69405a:0x86455b,9)
  }
}

export function calderaScene(scene:T.Scene,route:Circuit){
  const r=seeded(), area=survey(route), b=new Batch(), cut=route.shortcut!
  const texture=paint(512,512,c=>{
    c.fillStyle='#ff7023'
    c.fillRect(0,0,512,512)
    for(let i=0;i<2700;i++){
      c.fillStyle=['#80233a','#b22c24','#ffd434','#ff3d12'][i%4]
      const x=r()*512,y=r()*512,rad=1+12*r()
      for(const u of [x-512,x,x+512])for(const v of [y-512,y,y+512]){
        c.beginPath();c.ellipse(u,v,rad*1.85,rad*.5,.3,0,tau);c.fill()
      }
    }
  })
  texture.repeat.set(29,29)
  const floor=new T.Mesh(new T.PlaneGeometry(3500,3500),new T.MeshBasicMaterial({map:texture}))
  floor.rotation.x=-Math.PI/2
  floor.position.set(-360,lava,-370)
  scene.add(floor)
  // Find clear craters between the two winding halves of the route.
  for(const [x,z,rad] of [[-76,-355,145],[350,-770,400],[-1110,-220,232],[-390,420,305],[-665,-1220,410]]){
    let w=rad
    while(w>30&&!area.clear(dir(x,z,0),w*1.14))w-=6
    if(w>30)volcano(b,x,z,w,w*.57,r)
  }
  for(const s of [135,741,route.length*.45,route.length*.72,route.length-110]){
    const f=route.sample(s)
    const radius=route.halfWidth+1.05
    if([-1,1].every(side=>{
      const [x,,z]=at(f,side*(radius+2),0)
      return area.clear(dir(x,z,0),1.9)
    }))sunGate(b,f,radius)
  }
  for(const u of [.26,.57,.82]){
    const f=cut.sample(cut.length*u)
    if([-1,1].every(side=>{
      const [x,,z]=at(f,side*5.75,0)
      return area.clear(dir(x,z,0),1.8)
    }))sunGate(b,f,5,true)
  }
  function tower(f:Frame,d:number,h:number){
    const depth=(f.y??0)-lava
    b.box(f,d,-depth,0,5.5,depth+1,5.5,dark)
    b.box(f,d,1,0,4.2,h,4.2,stone)
    for(const y of [1,2,h-.5,h+1])b.box(f,d,y,0,5.25,.55,5.25,y===2?brass:0xf6b880)
    b.box(f,d,3,0,2.6,h-4,4.26,jade)
    for(const x of [-1.4,1.4])b.box(f,d+x,3,0,.21,h-4,4.45,gold)
    b.tube(at(f,d,h*.6,-2.16),at(f,d,h*.6,-2.34),1.15,1.23,gold,10)
    b.tube(at(f,d,h*.6,-2.34),at(f,d,h*.6,-2.49),.86,.69,jade,10)
  }
  for(let s=24;s<route.length;s+=21){
    const f=route.sample(s)
    for(const side of [-1,1]){
      const d=side*(route.halfWidth+6+r()*2)
      const [x,,z]=at(f,d,0)
      if(!area.clear(dir(x,z,0),4.6))continue
      const h=r()
      if(Math.abs(s-135)<9)continue
      if(h>.8)tower(f,d,11+12*r())
      else b.tube([x,lava-1,z],at(f,d,h>.66?6:0),5.6,4.3,dark,6)
      if(h<.66)for(let i=0;i<8;i++){
        const pos=d-side*(1+2*r()),a=4*r()-2
        b.tube(at(f,pos,0,a),at(f,pos,.45+2*r(),a),1.18,.44,i%2?0x71862c:0xb2a828,5)
      }
    }
  }
  // Broken aqueducts on the caldera rim.
  for(const [x,z,t] of [[area.left-68,area.back,.1],[area.right+68,area.front,Math.PI+.08],
    [area.left,area.front-100,Math.PI*.52],[area.right,area.back+68,-Math.PI*.52]]){
    const f=dir(x,z,t)
    for(let i=0;i<38;i++){
      const a=i*26, h=48+Math.sin(i*.14)*14
      if(i%11===5)continue
      b.tube(at(f,0,lava,a),at(f,0,h,a),6.8,4.2,0xb57761,8)
      b.box(f,0,h-4,a,11,4.5,11,stone)
      b.box(f,0,h,a,10,4,26.4,stone)
      if(i%4===0)b.tube(at(f,0,h,a+9),at(f,0,lava,a+12),1.5,3.8,0xff9016,5)
    }
  }
  b.draw(scene)
  return (time:number)=>{texture.offset.set(.008*time,-.017*time)}
}
