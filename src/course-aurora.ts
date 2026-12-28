import * as T from 'three'
import { Batch, at, dir, paint, seeded, type Frame, type Point } from './harbor.ts'
import { survey } from './course-masonry.ts'
import type { Circuit } from './courses.ts'

const tau=2*Math.PI, sea=-20
const silver=0xbcd4fc, steel=0x46639c, dusk=0x162b51, ice=0xefffff, aqua=0x43ffe8, amber=0xffc368
type Random=()=>number

// One seamless painted volume covers each half of the barrel vault. Keep
// silhouettes in the distance, then layer a nearer school in actual 3D.
function aquarium(){
  const random=seeded()
  return paint(1024,512,c=>{
    const depth=c.createLinearGradient(0,0,0,512)
    depth.addColorStop(0,'#78fffc')
    depth.addColorStop(.1,'#00c8e6')
    depth.addColorStop(.41,'#03679a')
    depth.addColorStop(.72,'#0a386b')
    depth.addColorStop(1,'#081b43')
    c.fillStyle=depth;c.fillRect(0,0,1024,512)
    const shaft=c.createLinearGradient(0,0,0,406)
    shaft.addColorStop(0,'#cbffff86');shaft.addColorStop(1,'#00deff00')
    c.fillStyle=shaft
    for(let i=0;i<52;i++){
      const x=random()*1024,w=2+random()**3*37
      const d=110*Math.cos(x/1024*tau)
      for(const u of [x-1024,x,x+1024]){
        c.beginPath()
        c.moveTo(u,0);c.lineTo(u+w,0)
        c.lineTo(u+d+w*2,406);c.lineTo(u+d,406);c.fill()
      }
    }
    for(let i=0;i<1530;i++){
      const y=500*random()**4
      c.fillStyle=i%3?'#cfffff70':'#3fadc78a'
      c.beginPath()
      c.ellipse(1024*random(),y,y<75?2+random()*12:1,random()*1.8,0,0,tau);c.fill()
    }
    for(let i=0;i<9;i++){
      const x=84+random()*820,y=96+random()*251
      for(let j=0;j<23;j++){
        const d=(random()-.5)*151,u=x+d,v=y+(random()-.5)*42+Math.sin(d*.03)*14
        const r=1+random()*3.6
        c.fillStyle=i%2?'#003459a0':'#49e7f69d'
        c.beginPath()
        c.ellipse(u,v,r,.39*r,-.12,0,tau)
        c.moveTo(u+r*.9,v);c.lineTo(u+1.7*r,v-r*.71);c.lineTo(u+1.7*r,v+r*.55);c.fill()
      }
    }
    for(let i=0;i<128;i++){
      const x=1024*random(),h=28+random()**3*139
      for(let j=-2;j<=2;j++){
        c.fillStyle=['#003b54','#008478','#075879','#062b4f'][i%4]
        c.beginPath();c.moveTo(x,512)
        c.quadraticCurveTo(x-9,512-.44*h,x+8*j,512-h+Math.abs(j)*12)
        c.quadraticCurveTo(x+4,512-.55*h,x+6,512);c.fill()
      }
    }
  })
}

const tunnel={start:244,spacing:14,count:20}
export function insidePassage(s:number){
  return s>=tunnel.start&&s<=tunnel.start+tunnel.spacing*tunnel.count
}
function passage(scene:T.Scene,route:Circuit,b:Batch){
  const panels=new Batch(),fish=new Batch(),random=seeded()
  const {start,spacing,count}=tunnel,steps=9
  for(let j=0;j<=count;j++){
    const frame=route.sample(start+j*spacing),next=route.sample(start+(j+1)*spacing)
    const gate=j===0||j===count
    for(const side of [-1,1]){
      const p=(f:Frame,i:number,dr=0,dz=0)=>{
        const a=Math.PI*i/(2*steps)
        return at(f,side*(16+dr)*Math.cos(a),-1.7+(15+dr)*Math.sin(a),dz)
      }
      for(let i=0;i<steps;i++){
        if(j<count){
          panels.quad(p(frame,i),p(next,i),p(next,i+1),p(frame,i+1),0xffffff)
          const u=j/4+(side===1?.32:0),v=i/steps,t=(i+1)/steps
          panels.uv.push(u,v,u+.25,v,u+.25,t,u,t)
          if(i===4||i===7){
            b.quad(p(frame,i,-.14),p(next,i,-.14),p(next,i+.1,-.14),p(frame,i+.1,-.14),steel)
          }
        }
        const w=gate?1.24:.53
        function strip(d:number,z:number,e:number,t:number,tint:number){
          b.quad(p(frame,i,d,z),p(frame,i+1,d,z),p(frame,i+1,e,t),p(frame,i,e,t),tint)
        }
        strip(0,-w,-.68,-w,silver)
        strip(.23,-w,.23,w,steel)
        strip(.23,-w,0,-w,ice)
        strip(-.68,-w,-.68,w,dusk)
        strip(-.68,w,.23,w,steel)
        strip(-.7,-.78*w,-.7,-.24*w,j%3?ice:aqua)
        if(gate)strip(-.66,-w-.02,-.43,-w-.02,aqua)
      }
      if(j===count||random()<.25)continue
      const g=route.sample(start+j*spacing+spacing*.5)
      const y=4+random()*2
      for(let k=0;k<11;k++){
        const t=random()*7-3.5,h=y+(random()-.5)*2.7+.7*Math.sin(.84*t)
        const x=side*(12.9-.42*(h-4)-random()*.58),r=.24+random()*.33
        const q=(u:number,v:number,w=0)=>at(g,x+w*r,h+v*r,t+side*u*r)
        const head=q(-1,0),tail=q(.8,0),top=q(0,.34),belly=q(0,-.39)
        const eye=q(-.36,0,-.54*side)
        fish.tri(head,top,eye,ice);fish.tri(top,eye,tail,0x7ae5ff)
        fish.tri(head,eye,belly,0x2f96c8);fish.tri(belly,eye,tail,0x086298)
        fish.tri(tail,q(1.36,.48),q(1.36,-.5),0x74bce0)
      }
    }
  }
  panels.draw(scene,aquarium())
  const shoal=fish.draw(scene)
  return (seconds:number)=>{
    shoal.position.y=.18*Math.sin(1.94*seconds)
    shoal.position.z=.64*Math.sin(1.43*seconds)
  }
}

// Circular gardens are elevated on a stack of lit terraces. Staggering the
// rings by half a bay gives the dome its triangular steel lattice.
function garden(b:Batch,glass:Batch,f:Frame,r:number,random:Random){
  const p=(x:number,y:number,z:number)=>at(f,x*r,sea+y*r,z*r)
  function layer(y:number,h:number,w:number,top:number,col:number){
    b.tube(p(0,y,0),p(0,y+h,0),w*r,top*r,col,32)
  }
  layer(-.05,.10,1.12,1.12,steel)
  layer(.05,.013,1.12,1.12,aqua)
  layer(.063,.117,1.02,1.02,0xffab51)
  layer(.18,.028,1.06,1.06,ice)
  layer(.208,.12,.98,.98,0x1f6272)
  layer(.328,.016,1,1,amber)
  layer(.344,.045,1.025,.98,silver)
  layer(.389,.22,.52,.52,0x283956)
  layer(.609,.031,.59,.59,amber)
  layer(.64,.044,.63,.62,silver)
  for(let j=0;j<76;j++){
    const a=tau*j/76,c=Math.cos(a),s=Math.sin(a)
    const bar=(w:number,h:number)=>p(1.025*c+w*s,h,1.025*s-w*c)
    b.quad(bar(-.006,.044),bar(.006,.044),bar(.006,.18),bar(-.006,.18),dusk)
    const top=j%3===0,d=top?.53*random():.61+random()*.21
    const y=top?.684:.389,h=.13+random()*.22
    const q=(dy:number)=>p(c*d,y+dy*h,s*d)
    b.tube(q(0),q(.72),.011*r,.007*r,0x512e38,4)
    b.tube(q(.13),q(.85),r*h*.34,0,j%2?0x006155:0x228658,6)
    b.tube(q(.46),q(1),r*h*.25,0,j%2?0x50c86b:0x9bbc49,5)
  }
  const n=22,levels=5
  function node(i:number,j:number){
    const a=(i+j*.5)*tau/n,t=Math.PI*.5*j/levels
    return p(Math.cos(a)*Math.cos(t),.39+Math.sin(t),Math.sin(a)*Math.cos(t))
  }
  for(let i=0;i<n;i++)for(let j=0;j<levels;j++){
    const a=node(i,j),u=node(i+1,j),v=node(i,j+1),w=node(i+1,j+1)
    glass.tri(a,u,v,(i+j)%4===0?ice:0x51aeed)
    b.tube(a,u,.006*r,.006*r,steel,4)
    b.tube(a,v,.005*r,.005*r,silver,4)
    if(j<levels-1){
      glass.tri(u,v,w,0x466ce3)
      b.tube(u,v,.006*r,.006*r,dusk,4)
    }
  }
}

function curtainWall(){
  const random=seeded()
  return paint(512,1024,c=>{
    c.fillStyle='#0c234a';c.fillRect(0,0,512,1024)
    for(let y=0;y<1024;y+=32){
      const level=random()
      for(let x=0;x<512;x+=32){
        const lit=level>.92||random()<.18
        c.fillStyle=lit?(random()<.53?'#ffe9ad':'#b3edff'):(random()<.65?'#174483':'#2764aa')
        c.fillRect(x+1,y+1,29,21)
        c.fillStyle=lit?'#ffc273':'#417bdb'
        c.fillRect(x+2,y+1,26,4)
        c.fillStyle='#00244a87'
        c.fillRect(x+14,y+1,2,21)
        c.fillRect(x+1,y+11,29,1)
      }
    }
    for(let i=0;i<512;i+=128){
      c.fillStyle='#65d7ff';c.fillRect(i,0,2,1024)
      c.fillStyle='#17407b';c.fillRect(i+3,0,4,1024)
    }
  })
}

// Deform both ends of a ruled curtain wall into a sail. The lower blocks
// use the same UV density and one rectangular storey for the entire height.
function tower(b:Batch,walls:Batch,f:Frame,w:number,h:number,sail=false){
  const n=sail?9:1
  const p=(i:number,u:number,v:number):Point=>{
    const t=i/n
    const cw=sail?1-.968*t**3:1
    return at(f,w*(u*cw+(1-cw)*.5),sea+4+h*t,w*v*(sail?.77*cw:1))
  }
  const led=sail?aqua:silver
  b.box(f,0,sea-.5,0,w+4,4.5,w+4,dusk)
  b.box(f,0,sea+3,0,w+4.15,.37,w+4.15,amber)
  const corners=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]
  for(let j=0;j<4;j++){
    const [x,z]=corners[j],[u,v]=corners[(j+1)%4]
    for(let i=0;i<n;i++){
      const a=p(i,x,z),d=p(i+1,x,z)
      walls.quad(a,p(i,u,v),p(i+1,u,v),d,0xffffff,j%2?.49:1)
      walls.uv.push(0,i/n*h/96,w/38,i/n*h/96,w/38,(i+1)/n*h/96,0,(i+1)/n*h/96)
      if(sail){
        b.tube(a,d,1.24,1.24,led,5)
        b.tube(p(i,x*1.07,z*1.07),p(i+1,x*1.07,z*1.07),.29,.29,ice,4)
      }
    }
  }
  if(!sail){
    const y=sea+h+4
    b.quad(at(f,-w*.5,y,-w*.5),at(f,-w*.5,y,w*.5),at(f,w*.5,y,w*.5),at(f,w*.5,y,-w*.5),steel)
    b.box(f,0,y,0,w*.71,1.7,w*.71,led)
  }
}

function transit(scene:T.Scene,b:Batch,clear:(f:Frame,r:number)=>boolean,z:number){
  const f=dir(0,z,0),train=new Batch(),car=dir(0,0,0)
  const y=24
  b.box(f,-330,y-2.3,0,2500,2.3,5.4,silver)
  b.box(f,-330,y-2.58,0,2500,.28,5.62,steel)
  b.box(f,-330,y-.32,0,2500,.28,5.48,ice)
  for(let x=-1510;x<917;x+=92){
    const q=dir(x,z,0)
    if(!clear(q,16))continue
    b.tube(at(q,0,sea),at(q,0,y-17),3.6,2.34,silver,7)
    for(const side of [-1,1]){
      b.tube(at(q,0,y-18),at(q,side*12,y-2),2.3,4,silver,6)
      b.box(q,side*14,y-2.8,0,4,.3,4,amber)
    }
  }
  for(let j=-1;j<=1;j++){
    const x=19*j
    train.box(car,x,.08,0,18.6,3.96,3.83,silver)
    train.box(car,x,1.04,0,18.63,2.44,3.9,dusk)
    train.box(car,x,.53,0,18.68,.31,3.96,aqua)
    for(let i=-4;i<=4;i++)train.box(car,x+i*1.89,1.32,0,1.68,1.71,4,0xffda98)
  }
  for(const side of [-1,1]){
    const p=(x:number,y:number,d:number)=>at(car,side*(28.3+x),y,d)
    for(const d of [-1.9,1.9]){
      train.quad(p(0,.08,d),p(0,4,d),p(3,3.4,d),p(6,.46,d*.32),silver)
      train.tri(p(0,1.7,d*1.01),p(0,3.55,d*1.01),p(4,1.83,d*.85),dusk)
    }
    train.quad(p(0,4,-1.9),p(0,4,1.9),p(3,3.4,1.9),p(3,3.4,-1.9),silver)
    train.quad(p(3,3.4,-1.9),p(3,3.4,1.9),p(6,.46,.61),p(6,.46,-.61),dusk)
  }
  const express=train.draw(scene)
  return (seconds:number)=>{
    const x=((seconds*31+1400)%2490+2490)%2490-1580
    express.position.set(x,y,z)
  }
}

export function auroraScene(scene:T.Scene,route:Circuit){
  const random=seeded(),b=new Batch(),glass=new Batch(),walls=new Batch(),halos=new Batch()
  const {left,right,front,back,clear}=survey(route)
  const swim=passage(scene,route,b)
  const metro=transit(scene,b,clear,-252)
  const landmark:{x:number,z:number,r:number}[]=[]
  for(const [x,z,r] of [[-77,-179,50],[-419,-732,47],[-213,-1021,58]]){
    garden(b,glass,dir(x,z,0),r,random)
    landmark.push({x,z,r:r*1.14})
  }
  for(const [x,z,w,h] of [[-26,-396,39,87],[22,-398,47,112],[66,-395,32,90],
      [-260,-766,44,115],[-206,-766,48,167],[-673,-804,40,98]]){
    tower(b,walls,dir(x,z,0),w,h,true)
    landmark.push({x,z,r:w*.75})
  }
  // Reserve open water at the first turn and between the glasshouses.
  for(let x=left-254;x<right+262;x+=61)for(let z=front-232;z<back+258;z+=63){
    const f=dir(x+random()*9,z+random()*11,random()*.24)
    if(Math.abs(f.z+252)<36 || !clear(f,36) || random()<.27)continue
    if(f.x>-196 && f.x<132 && f.z>-449 && f.z<21)continue
    if(landmark.some(p=>Math.hypot(p.x-f.x,p.z-f.z)<p.r+32))continue
    tower(b,walls,f,18+random()*18,24+random()**2*76)
  }
  for(let s=7;s<route.length;s+=14){
    const f=route.sample(s),cut=route.shortcut!
    if(s>cut.start-2 && s<cut.end+2)continue
    for(const side of [-1,1]){
      const x=10.15*side
      const marker=(w:number,y:number,h:number,col:number)=>{
        b.quad(at(f,x-w,y),at(f,x+w,y),at(f,x+w,y+h),at(f,x-w,y+h),col)
      }
      marker(.109,1.06,.32,dusk)
      marker(.122,1.38,.063,0xff3599)
      marker(.123,1.443,.085,ice)
      marker(.122,1.528,.063,0xff3599)
      halos.quad(at(f,x-.88,.62,-.02),at(f,x+.88,.62,-.02),
        at(f,x+.88,2.38,-.02),at(f,x-.88,2.38,-.02),0xff389c)
      halos.uv.push(0,0,1,0,1,1,0,1)
    }
    if(s%42===7)b.tube(at(f,0,sea-(f.y??0)),at(f,0,-2.1),2.4,3.75,steel,7)
  }
  // Snow caps are backed by asymmetric shadowed faces beyond the skyline.
  for(let i=0;i<57;i++){
    const t=i*tau/57,x=-278+769*Math.cos(t),z=-591+1240*Math.sin(t)
    const f=dir(x,z,t),h=84+random()*122
    const tip=at(f,0,h)
    for(let j=0;j<7;j++){
      const rim=(u:number,k:number)=>at(f,k*193*Math.cos(u*tau/7),h-(h+32)*k,k*161*Math.sin(u*tau/7))
      const a=rim(j,.21+.08*(j%2)),d=rim(j+1,.21+.08*((j+1)%2))
      b.tri(a,tip,d,j%3?0x77a8e5:0xc5ddff)
      b.quad(a,d,rim(j+1,1),rim(j,1),j%3?0x213c77:0x314f96)
    }
  }
  b.draw(scene)
  walls.draw(scene,curtainWall())
  const lamps=halos.draw(scene,paint(64,64,c=>{
    const light=c.createRadialGradient(32,32,1,32,32,32)
    light.addColorStop(0,'#ffffffff');light.addColorStop(.28,'#ffffff77');light.addColorStop(1,'#ffffff00')
    c.fillStyle=light;c.fillRect(0,0,64,64)
  }))
  Object.assign(lamps.material,{transparent:true,depthWrite:false,forceSinglePass:true,blending:T.AdditiveBlending})
  const panes=glass.draw(scene)
  Object.assign(panes.material,{transparent:true,depthWrite:false,forceSinglePass:true,opacity:.23})
  return (seconds:number)=>{metro(seconds);swim(seconds)}
}
