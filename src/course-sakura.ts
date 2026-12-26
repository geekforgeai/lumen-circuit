import type { Scene } from 'three'
import { Batch, at, dir, islandBuilder, paint, seeded, type Frame, type Point } from './harbor.ts'
import type { Circuit } from './courses.ts'

const red=0xf1381e, ink=0x2e233b, gold=0xffc35a, tau=Math.PI*2

function torii(b:Batch,f:Frame){
  const p=(x:number,y:number,z=0)=>at(f,x,y,z)
  for(const side of [-1,1]){
    const x=11.5*side
    b.tube(p(x,-2),p(x,1.7),.92,.87,ink,8)
    b.tube(p(x,1.7),p(x,11.3),.77,.68,red,8)
    for(const h of [1.7,10.9])b.tube(p(x,h),p(x,h+.18),.82,.82,gold,8)
    b.box(f,x,11.07,0,2.45,.52,2,ink)
    // A pair of hanging paper lanterns beneath the crosspiece.
    const a=9.45*side
    b.tube(p(a,8.5),p(a,7.35),.06,.06,gold,5)
    b.tube(p(a,7.38),p(a,7.02),.36,.62,red,8)
    b.tube(p(a,7.02),p(a,6.1),.62,.62,0xff6832,8)
    b.tube(p(a,6.1),p(a,5.76),.62,.36,red,8)
    b.tube(p(a,5.76),p(a,5.58),.37,.36,ink,8)
    b.tube(p(a,5.58),p(a,4.95),.05,.11,gold,5)
  }
  b.box(f,0,8.5,0,27.5,.85,.8,red)
  for(const side of [-1,1]){
    // Raised eaves, with a thin gold line under the dark roof.
    for(const [x,u,h,v] of [[0,10,0,.05],[10,14,.05,.33],[14,16,.33,.84]]){
      for(const [y,t,w,c] of [[11.52,.84,.84,red],[12.36,.15,1,gold],[12.51,.46,1.15,ink]]){
        const q=(d:number,a:number,z:number)=>p(d*side,y+a,z)
        for(const k of [-w,w])b.quad(q(x,h,k),q(u,v,k),q(u,v+t,k),q(x,h+t,k),c)
        b.quad(q(x,h,-w),q(x,h,w),q(u,v,w),q(u,v,-w),c,.55)
        if(u===16)b.quad(q(u,v,-w),q(u,v,w),q(u,v+t,w),q(u,v+t,-w),c,.7)
      }
    }
  }
  b.box(f,0,8.7,0,2.66,3.3,1.2,gold)
  b.box(f,0,8.93,0,2.3,2.88,1.26,ink)
  for(let i=0;i<5;i++){
    const a=i*tau/5
    const petal=(r:number,t:number)=>p(r*Math.sin(t),10.36+r*Math.cos(t),-.65)
    b.quad(petal(.08,a),petal(.72,a-.44),petal(1,a),petal(.72,a+.44),0xffb7c9)
  }
}

function pagoda(b:Batch,f:Frame,floors:number){
  b.box(f,0,-7,0,21,7,21,0x747080)
  for(let k=0;k<floors;k++){
    const y=6*k,w=6-k*.61
    b.box(f,0,y,0,w*2,5.1,w*2,0xffe2be)
    b.box(f,0,y,0,2*w+.2,.72,2*w+.2,red)
    for(let side=0;side<4;side++){
      const a=side*tau/4
      const g={...f,tx:f.tx*Math.cos(a)-f.tz*Math.sin(a),tz:f.tz*Math.cos(a)+f.tx*Math.sin(a)}
      for(let i=-2;i<=2;i++){
        b.box(g,i*w/2,y,w,.4,5,.48,red)
        if(i!==2)b.box(g,(i+.5)*w/2,y+1.6,w,w*.31,2,.13,ink)
      }
      const eave=(u:number,v:number,h:number)=>at(g,u*v,h+y,v)
      for(const [span,rise,color] of [[w+4,4.27,red],[w+4.2,4.9,0x374465]]){
        const outer=(u:number)=>eave(u,span,rise+Math.pow(u,4)*1.2)
        for(const u of [-1,-.5,0,.5]){
          const v=u+.5
          b.quad(outer(u),outer(v),eave(v,w,6.2),eave(u,w,6.2),color,[.84,1,.64,.48][side])
          if(color===red)b.quad(outer(u),outer(v),eave(v,span,4.89+Math.pow(v,4)*1.2),
            eave(u,span,4.89+Math.pow(u,4)*1.2),gold)
        }
      }
      if(k===floors-1)b.tri(eave(-1,w,6.2),eave(1,w,6.2),at(g,0,y+9),0x374465,[.84,1,.64,.48][side])
    }
  }
  const top=floors*6+3
  b.tube(at(f,0,top),at(f,0,top+7),.5,0,gold)
  for(let i=0;i<6;i++)b.tube(at(f,0,top+i),at(f,0,top+i+.37),1.03-i*.12,.57,gold)
}

// One speckled texture covers every blossom cluster. A tree is a branching
// trunk with overlapping, individually shaded crowns, visible from both sides.
function orchard(b:Batch,flowers:Batch,r:()=>number){
  return function tree(f:Frame,d:number,scale:number){
    const p=(x:number,y:number,z:number)=>at(f,d+x*scale,y*scale,z*scale)
    const trunk=p(r()-.5,3,r()-.5)
    b.tube(p(0,-1.25,0),trunk,.44*scale,.28*scale,0x6b3c41,5)
    const phase=r()*tau
    const tint=[0xffbdde,0xff9cc6,0xffd2df,0xffc8df][Math.floor(r()*4)]
    for(let j=0;j<5;j++){
      const a=phase+j*tau/4, radius=j===4?0:2.6+r()
      const x=radius*Math.cos(a),y=j===4?8.2:5.7+1.65*r(),z=radius*Math.sin(a)
      const h=2+.68*r(),w=j===4?3.8:2.8+.95*r()
      if(j<4)b.tube(trunk,p(x,y,z),.25*scale,0,0x783f41,4)
      const ring=Array.from({length:10},(_,i)=>{
        const t=a+i*tau/10, u=w*(.85+r()*.25)
        return p(x+Math.cos(t)*u,y+h*((i%2?-.46:.31)+r()*.15),z+Math.sin(t)*u)
      })
      const top=p(x,y+h,z),low=p(x,y-h,z)
      for(let i=0;i<10;i++){
        const l=.9+.13*Math.cos(a+i*tau/10-.2)
        const left=ring[i],right=ring[(i+2)%10]
        flowers.tri(left,right,i%2?low:top,tint,l*(i%2?.75:1.57))
        flowers.tri(left,right,ring[(i+1)%10],tint,l*(i%2?1.03:1.25))
        flowers.uv.push(0,.5,.6,.5,.3,1,0,.5,.6,.5,.3,0)
      }
    }
  }
}

function mountain(b:Batch,r:()=>number,x:number,z:number,y:number,size:number){
  const n=30, points:Point[][]=[]
  for(let i=0;i<n;i++){
    const a=i*tau/n, radius=size*(.92+r()*.16)
    const p=(w:number,h:number):Point=>[x+Math.cos(a)*w*radius,h,z+Math.sin(a)*w*radius]
    points.push([p(1,-36),p(.68,y*.33),p(.3+r()*.14,y*(.63+r()*.16)),p(.095,y-r()*4)])
  }
  for(let i=0;i<n;i++){
    const a=points[i],c=points[(i+1)%n]
    for(let j=0;j<3;j++){
      const tint=[0x45698e,0x536cab,0xf8faff][j]
      const light=.83+.22*Math.cos(i*tau/n-.34)
      b.tri(a[j],c[j],a[j+1],tint,light)
      b.tri(a[j+1],c[j],c[j+1],tint,light*.83)
    }
  }
}

function coastal(s:number){return s>1310 && s<1790 || s>2065 && s<2275}

function hills(b:Batch,r:()=>number,route:Circuit){
  const n=Math.ceil(route.length/6)
  // Gleaming cliff faces on one side, rolling grass on the other. The ridge
  // changes sides as the track descends to the bay.
  for(const side of [-1,1]){
    let first:Point[]=[],prev:Point[]=[]
    for(let i=0;i<=n;i++){
      const s=i*route.length/n, f=route.sample(s),a=i*tau/n
      const rise=side*Math.cos(a*3+.35)+.48*Math.sin(8*a+.15)
      const h=side<0&&coastal(s)?-6:2+12*Math.max(-.2,rise)
      const row=i===n?first:[
        at(f,side*10.32,-.09),at(f,side*14,.11+r()*.42),at(f,side*19,h*.16),
        at(f,side*(24+3*r()),h*.76),at(f,side*(30+r()*4),h+r()*1.6),
        at(f,side*(35+r()*6),-5-r()*4),at(f,side*45,-36-route.height(s)),
      ]
      if(i===0)first=row
      else for(let j=0;j<6;j++){
        const shade=.72+r()*.32
        const tint=[0xa7cf56,0x87be51,h>9?0xb2a8a2:0x72ac4c,0x639945,0x728d7c,0x647888][j]
        b.tri(prev[j],row[j],prev[j+1],tint,shade)
        b.tri(prev[j+1],row[j],row[j+1],tint,shade*.83)
      }
      prev=row
    }
  }
}

export function sakuraScene(scene:Scene,route:Circuit){
  const b=new Batch(), flowers=new Batch(), r=seeded()
  const island=islandBuilder(b,r), tree=orchard(b,flowers,r)
  hills(b,r,route)
  mountain(b,r,132,-650,126,175)
  mountain(b,r,719,139,101,172)
  for(let i=0;i<33;i++){
    const a=i*tau/33
    island(380+Math.cos(a)*714,-202+Math.sin(a)*592,75+r()*105,5+62*r(),0x447e70,0x6b8496,-36)
  }
  for(const [x,z,h,radius] of [[241,-244,32,72],[430,-290,47,81],[690,-411,45,58],[86,-98,14,59],[545,-350,41,85]]){
    island(x,z,radius,h,0x56965e,0x768c7b,-36)
  }
  for(const [x,z,h,floors] of [[-19,-278,1,5],[283,-310,21,3],[574,-635,23,5],[657,-351,25,3],[359,157,2,5]]){
    island(x,z,49,h,0x689647,0x707b89,-36)
    pagoda(b,{...dir(x,z,.52),y:h},floors)
  }
  const shadows=new Batch()
  const gates=[69,453,915,1515,1555,1595,2096,2623]
  for(const s of gates){
    const f=route.sample(s)
    torii(b,f)
    shadows.quad(at(f,-9.9,.019,0),at(f,-9.9,.019,1.7),at(f,9.9,.019,4.1),at(f,9.9,.019,2.4),0x20142a)
    shadows.uv.push(0,0,0,.01,.01,.01,.01,0)
  }
  for(let s=14;s<route.length;s+=s<130?13.3:16.7){
    const f=route.sample(s), a=s*tau/route.length
    for(const side of [-1,1]){
      const bank=side*Math.cos(a*3+.35)+.48*Math.sin(8*a+.15)
      if(side<0 && (coastal(s) || s>90 && s<177))continue
      if(s>150 && bank<-.2 && r()<.8)continue
      if(gates.some(g=>Math.abs(s-g)<6))continue
      const d=15+r()*1.8
      tree(f,side*d,.85+r()*.46)
      if(side*(f.tz-f.tx)>.15){
        // Project onto the local grade in short strips so shadows follow the crest.
        const strip=(start:Frame,end:Frame,u:number,v:number)=>{
          const edge=(frame:Frame,x:number)=>at(frame,x*side,.02)
          shadows.quad(edge(start,9.6),edge(start,2.4),edge(end,2.4),edge(end,9.6),0x20142a)
          shadows.uv.push(.08,u,.97,u,.97,v,.08,v)
        }
        const mid=route.sample(s+3)
        strip(f,mid,.08,.47)
        strip(mid,route.sample(s+7),.47,.98)
      }
    }
  }
  b.draw(scene)
  flowers.draw(scene,paint(128,128,c=>{
    c.fillStyle='#fff2f9';c.fillRect(0,0,128,128)
    for(let i=0;i<2900;i++){
      c.fillStyle=r()<.58?'#ffffffd0':'#ec75a04a'
      c.beginPath()
      c.arc(128*r(),128*r(),.6+2.1*r(),0,tau)
      c.fill()
    }
  }))
  const shade=shadows.draw(scene,paint(128,128,c=>{
    c.fillStyle='#fff'
    c.fillRect(0,121,6,7)
    for(let i=0;i<480;i++){
      const a=tau*r(),d=r()*49
      c.beginPath()
      c.arc(40+d*Math.cos(a),64+d*Math.sin(a),1+r()*7,0,tau)
      c.fill()
    }
  }))
  Object.assign(shade.material,{transparent:true,depthWrite:false,opacity:.22,forceSinglePass:true})
}
