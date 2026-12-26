import * as T from 'three'
import { Batch, at, dir, paint, seeded, type Frame, type Point } from './harbor.ts'
import { frontage, survey } from './course-masonry.ts'
import type { Circuit } from './courses.ts'

const ink=0x27224e, basalt=0x38315f, warm=0xffbd63, pink=0xff59bc, blue=0x4bc5ff
const red=0xb63a3d, timber=0x673049, water=-35

// Buildings and windows are batched separately: glass curtain walls for
// the skyline and warm, timber-framed shop fronts along the older bank.
function glass(){
  const random=seeded()
  return paint(384,768,c=>{
    c.fillStyle='#141b48'
    c.fillRect(0,0,384,768)
    for(let y=0;y<768;y+=24){
      const lit=random()<.078,tone=random()
      for(let x=0;x<384;x+=16){
        const bright=random()
        c.fillStyle=lit?(bright<.5?'#ffe8be':'#ff9d8f'):
          bright<.27?(tone>.6?'#ffb696':'#a2c9ff'):bright<.58?'#504b98':'#263873'
        c.fillRect(x+1,y+1,14,19)
        c.fillStyle=lit?'#ff767ac9':'#25156090'
        c.fillRect(x+1,y+4+(random()*9|0),14,5)
      }
    }
    for(let x=0;x<384;x+=96){
      c.fillStyle='#9168e4';c.fillRect(x,0,2,768)
      c.fillStyle='#1b1532';c.fillRect(x+2,0,3,768)
    }
  })
}
function windows(){
  const random=seeded()
  return paint(384,256,c=>{
    const light=c.createLinearGradient(0,0,0,256)
    light.addColorStop(0,'#b84627')
    light.addColorStop(.36,'#ff9652')
    light.addColorStop(.8,'#ffe995')
    light.addColorStop(1,'#ff9860')
    c.fillStyle=light
    c.fillRect(0,0,384,256)
    for(let x=0;x<384;x+=48){
      if(random()<.33){
        c.fillStyle='#b32c4380'
        c.fillRect(x,0,48,256)
      }
      c.fillStyle='#944249'
      c.fillRect(x,0,4,256)
      c.fillRect(x+24,0,3,74)
    }
    c.fillStyle='#532337'
    for(const y of [0,36,72,180,236])c.fillRect(0,y,384,5)
    for(const x of [0,192])c.fillRect(x,0,12,256)
    c.fillRect(0,241,384,15)
  })
}

// Glow is deliberately small and local. No full-screen bloom pass.
function glow(halo:Batch,f:Frame,x:number,y:number,z:number,r:number,tint:number){
  const p=(u:number,v:number)=>at(f,x+r*u,y+r*v,z)
  halo.quad(p(-1,-1),p(1,-1),p(1,1),p(-1,1),tint)
  halo.uv.push(0,0,1,0,1,1,0,1)
}
function lantern(b:Batch,halo:Batch,f:Frame,x:number,y:number,z:number){
  const p=(v:number)=>at(f,x,y+v,z)
  b.tube(p(.94),p(.63),.15,.24,ink,5)
  b.tube(p(.64),p(.23),.24,.54,0xff5830,7)
  b.tube(p(.23),p(-.23),.54,.54,0xffb332,7)
  b.tube(p(-.23),p(-.64),.54,.24,0xff5830,7)
  b.tube(p(-.68),p(-1.14),.045,.085,warm,4)
  glow(halo,f,x,y,z-.56,2.3,0xff631c)
}
function eaves(b:Batch,f:Frame,y:number,w:number,d:number){
  for(let i=0;i<4;i++){
    const g:Frame={...f,tx:[f.tx,-f.tz,-f.tx,f.tz][i],tz:[f.tz,f.tx,-f.tz,-f.tx][i]}
    const width=i%2===0?w:d,depth=i%2===0?d:w
    const lip=(u:number,h:number)=>at(g,(width+1.65)*u,y+Math.pow(u,6)*1.29+h,depth+1.65)
    const ridge=(u:number,h:number)=>at(g,(width-1.65)*u,y+h,depth-1.65)
    const inner=(u:number)=>at(g,(width+.27)*u,y+.56,depth+.27)
    for(let j=-2;j<2;j++){
      const u=j/2,v=(j+1)/2
      b.quad(lip(u,-.1),lip(v,-.1),lip(v,0),lip(u,0),warm)
      b.quad(lip(u,0),lip(v,0),inner(v),inner(u),0x4c447f)
      b.quad(inner(u),inner(v),ridge(v,1.65),ridge(u,1.65),ink)
    }
  }
  b.box(f,0,y+.52,0,2*w-3.22,1.13,2*d-3.22,ink)
}
function teahouse(b:Batch,panes:Batch,halo:Batch,f:Frame,floors:number,w:number,d:number){
  const low=water-(f.y??0)
  b.box(f,0,low,0,2*w+.8,-low+1.2,2*d+.8,basalt)
  for(let j=0;j<floors;j++){
    const y=1+j*5
    b.box(f,0,y,0,2*w,5.25,2*d,timber)
    b.box(f,0,y+.4,0,2*w+1.6,.41,2*d+1.6,red)
    b.box(f,0,y+.8,0,2*w+1.63,.09,2*d+1.63,warm)
    for(let i=0;i<4;i++){
      const g:Frame={...f,tx:[f.tx,-f.tz,-f.tx,f.tz][i],tz:[f.tz,f.tx,-f.tz,-f.tx][i]}
      const width=i%2===0?w:d,depth=i%2===0?d:w
      const p=(x:number,v:number)=>at(g,x*width*.94,y+v,depth+.025)
      panes.quad(p(-1,1.15),p(1,1.15),p(1,4.13),p(-1,4.13),0xfff5de)
      panes.uv.push(0,0,width*.46,0,width*.46,1,0,1)
      b.box(g,width*.96,y+.6,depth,.32,4.2,.48,red)
    }
    eaves(b,f,y+4.54,w,d)
    for(const side of [-1,1])lantern(b,halo,f,side*(w-.52),y+3.74,-d-1.14)
  }
}
function tower(b:Batch,facades:Batch,f:Frame,w:number,d:number,h:number,color:number){
  const height=h-water
  const shape=Math.round(w)%4
  const tint=[0xb1e2ff,0xffb7fa,0xbcb0ff,0xffd7ab][shape]
  const corners=[[-1,1],[1,1],[1,-1],[-1,-1]]
  const p=(i:number,y:number,scale=1)=>{
    const [x,z]=corners[i%4]
    return at(f,x*w*.5*scale,y,z*d*.5*scale)
  }
  for(let i=0;i<4;i++){
    const u=w%1,v=d%1
    const dx=(i%2?d:w)/(34+shape*6),dy=height/(82+shape*10)
    facades.quad(p(i,water),p(i+1,water),p(i+1,h),p(i,h),tint,[.76,1,.61,.87][i])
    facades.uv.push(u,v,u+dx,v,u+dx,v+dy,u,v+dy)
    b.quad(p(i,h-.94,1.004),p(i+1,h-.94,1.004),p(i+1,h),p(i,h),color)
    if(shape===1||h>112){
      const [x,z]=corners[i]
      const a=at(f,x*(w*.5-.48),water,z*(d*.5+.08))
      const c=at(f,x*(w*.5-.48),h,z*(d*.5+.08))
      b.quad(p(i,water,1.005),a,c,p(i,h,1.005),color)
    }
  }
  b.quad(p(0,h),p(1,h),p(2,h),p(3,h),ink)
  if(h>80)b.box(f,0,h,0,w*.67,4,d*.63,ink)
  if(h>104){
    b.box(f,0,h+4,0,.51,14,.51,pink)
    b.box(f,0,h-8,0,w+.25,.45,d+.25,color)
  }
}

function banks(b:Batch,route:Circuit){
  const {left,right,front,back,clear}=survey(route)
  const random=seeded()
  // Build out from the river rather than placing towers at water level.
  // The skyline steps up in tiers on both sides of the valley.
  for(let z=front-84;z<back+142;z+=64){
    for(const side of [-1,1]){
      const edge=side<0?left:right
      const f=dir(edge+side*(219+46*random()),z,.05)
      const h=39+79*random()
      b.tube(at(f,0,water-2),at(f,0,h),118,34,0x2d245c,8)
      b.tube(at(f,0,h),at(f,18,h+25),35,0,0x3b2f6f,7)
    }
  }
  for(let i=0;i<60;i++){
    const g=route.sample(route.length*i/60)
    const f=frontage(g,Math.cos(i*.3)<0?-88:88)
    f.y=0
    if(!clear(f,53))continue
    const h=-9+17*random()
    b.tube(at(f,0,water),at(f,0,h),52,30,0x393061,9)
    b.tube(at(f,0,h-.2),at(f,0,h+.3),30.4,30.4,warm,9)
    b.tube(at(f,0,h+.29),at(f,0,h+.43),30.4,30.4,basalt,9)
  }
}

// Pairs of upturned red gates mark the downtown sector. The soft lantern
// arc is above the chase camera even at a crest or in a long slide.
function market(b:Batch,halo:Batch,f:Frame){
  for(const side of [-1,1]){
    const d=side*12
    b.box(f,d,-4.4,0,1.4,15.4,1.7,red)
    b.box(f,side*11.5,-5.1,0,4.5,5,3,basalt)
    b.box(f,d,0,0,2.5,2,2.24,ink)
    b.box(f,d,2,0,1.68,.37,1.95,warm)
    b.quad(at(f,d,5.73),at(f,d,10),at(f,d*.6,10),at(f,d*.9,8.8),red)
    for(let j=0;j<4;j++){
      const x=j*3.68*side,v=(j+1)*3.68*side
      const y=11+(j/4)**4*1.66,h=11+((j+1)/4)**4*1.66
      const p=(u:number,rise:number,a:number)=>at(f,u,rise,a)
      b.quad(p(x,y,-2),p(v,h,-2),p(v,h+1.35,0),p(x,y+1.35,0),ink)
      b.quad(p(x,y,-2),p(v,h,-2),p(v,h-.16,-2),p(x,y-.16,-2),warm)
      b.quad(p(x,y,2),p(v,h,2),p(v,h+1.35,0),p(x,y+1.35,0),ink)
      b.quad(p(x,y,-2),p(v,h,-2),p(v,h,2),p(x,y,2),timber)
    }
  }
  b.box(f,0,10,0,28,1.12,2.1,timber)
  b.box(f,0,10,0,27,.16,2.25,warm)
  for(let j=-4;j<=4;j++){
    const h=8+j*j*.08
    b.tube(at(f,j*2.3,h+.68),at(f,j*2.3,10),.04,.04,red,4)
    lantern(b,halo,f,2.3*j,h,0)
  }
}

// The expressway passes through the open ground floor of a riverfront
// guildhall. The lintel spans the whole lane and follows the downhill entry.
function gateway(b:Batch,panes:Batch,halo:Batch,route:Circuit){
  const c=route.shortcut!
  const f={...c.sample(64),grade:0},low=water-(f.y??0)
  const w=c.width/2+.7,depth=8.5
  for(const side of [-1,1]){
    b.box(f,side*(w+3.1),low,0,6.2,7.2-low,depth*2,timber)
    b.box(f,side*(w+.35),-3,-depth,.7,10.2,1.2,ink)
    b.box(f,side*(w+.35),-3,-depth-.61,.38,9.53,.11,blue)
    b.box(f,side*(w+.35),-3,-depth-.68,.16,9.53,.05,0xe1ffff)
    for(let x=0;x<=6;x++){
      b.box(f,side*(w+.16),-2,-depth+2.7*x,.24,9.2,.43,x%2?warm:blue)
    }
    for(const d of [w+2.1,w+4.88])lantern(b,halo,f,d*side,5.78,-depth-1)
  }
  b.box(f,0,6.4,0,w*2,1.6,depth*2,ink)
  b.box(f,0,6.34,-depth-.62,w*2+1.1,.34,.16,blue)
  b.box(f,0,6.38,-depth-.73,w*2+1.1,.12,.05,0xc2fcff)
  for(let i=0;i<3;i++){
    const g={...f,y:(f.y??0)+7.2+5*i},dx=w+6.2-.19*i
    b.box(g,0,0,0,dx*2,5.2,depth*2,timber)
    b.box(g,0,0,0,dx*2+1.2,.81,depth*2+1,red)
    for(const sign of [-1,1]){
      const p=(x:number,v:number)=>at(g,x*(dx-.3),v,(depth+.025)*sign)
      panes.quad(p(-1,1.22),p(1,1.22),p(1,4.1),p(-1,4.1),0xffe5c5)
      panes.uv.push(0,0,4,0,4,1,0,1)
    }
    eaves(b,g,4.42,dx,depth)
    for(const x of [-1,1]){
      lantern(b,halo,g,dx*x,3.56,-depth-1.3)
      b.box(g,dx*x,0,-depth,.36,5.2,.64,red)
    }
  }
}

function monorail(scene:T.Scene,b:Batch,root:Frame,clear:(f:Frame,r:number)=>boolean){
  const v=new Batch(),f=dir(0,0,0)
  b.box(root,0,-2.2,0,740,2.2,4.23,0x4f486d)
  b.box(root,0,-.54,0,740,.2,4.36,0xadb3ff)
  for(let d=-348;d<350;d+=58){
    const [x,,z]=at(root,d,0)
    if(!clear(dir(x,z,0),5))continue
    b.box(root,d,-75,0,3.38,73.4,3,basalt)
    b.box(root,d,-5.6,0,5.2,3.41,4,0x615996)
    b.box(root,d,-4.37,0,5.3,.26,4.1,pink)
  }
  for(const x of [-18,0,18]){
    v.box(f,x,.1,0,17.76,3.42,3.6,0xe2dcff)
    v.box(f,x,1.1,0,17.36,1.86,3.78,ink)
    v.box(f,x,.37,0,17.92,.43,3.78,0xc64bfa)
    v.box(f,x,3.53,0,16,.17,2.49,0x9495cb)
    for(let i=-4;i<=4;i++){
      v.box(f,x+i*1.83,1.41,0,1.36,1.23,3.84,i%3?0xffd5fe:0x759eff)
    }
  }
  for(const sign of [-1,1]){
    v.box(f,sign*27,.38,0,1.06,2.42,3.47,0xdad8ff)
    v.box(f,sign*27.5,1.12,0,.65,1.57,3.14,ink)
    for(const side of [-1,1])v.box(f,sign*27.55,.46,side*1.25,.75,.36,.38,sign>0?0xbbeaff:0xff547e)
  }
  const train=v.draw(scene)
  train.rotation.y=Math.atan2(-root.tx,-root.tz)
  return (seconds:number)=>{
    const x=(seconds*16+272)%672-336
    train.position.set(...at(root,x,0))
  }
}

function supports(b:Batch,route:Circuit){
  const c=route.shortcut!
  for(let s=14;s<route.length;s+=39){
    const f=route.sample(s),low=water-(f.y??0)
    if(s>c.start&&s<c.end){
      const near=c.sample((s-c.start)*c.ratio)
      if(Math.abs(f.x-near.x)<13)continue
    }
    b.box(f,0,low,0,5.54,-low-2,4.59,basalt)
    b.box(f,0,-6.22,0,12,4.8,4.86,0x494366)
    b.box(f,0,-5.72,0,12.1,.31,4.91,pink)
  }
  for(let t=32;t<c.length-22;t+=33){
    const f=c.sample(t),low=water-(f.y??0)
    b.box(f,0,low,0,3.61,-low-.4,3.58,basalt)
    b.box(f,0,-2,0,5.9,1.3,3.82,0x5e5192)
    b.box(f,0,-1.29,0,5.96,.22,3.84,blue)
  }
}

export function neonScene(scene:T.Scene,route:Circuit){
  const b=new Batch(),panes=new Batch(),facades=new Batch(),halo=new Batch()
  const {clear,left,right,front,back}=survey(route)
  const c=route.shortcut!,random=seeded()
  const rail=c.sample(c.length*.5)
  const cabins=monorail(scene,b,{...dir(rail.x+35,rail.z,.29),y:33},clear)
  const express=monorail(scene,b,{...dir(180,-163,-.16),y:27},clear)
  banks(b,route)
  supports(b,route)
  gateway(b,panes,halo,route)
  for(const side of [-1,1]){
    for(let t=104;t<c.length-54;t+=34){
      const g=frontage(c.sample(t),side*(17+random()*10),-5+random()*7)
      if(clear(g,12.4))teahouse(b,panes,halo,g,random()>.65?3:2,7.4,6.55)
    }
  }

  const occupied:Frame[]=[]
  for(const s of [342,1736,1787,2698,3536,3578,3620])market(b,halo,route.sample(s))
  for(let s=48;s<route.length;s+=28){
    const side=Math.cos(s*.012)<0?1:-1
    const f=route.sample(s)
    const g=frontage(f,side*26,-3.7+random()*3.3)
    const station=s%817
    if(station<156&&clear(g,13)&&Math.abs(rail.z-g.z)>119){
      teahouse(b,panes,halo,g,2+(random()>.6?1:0),8.16,5.4)
      occupied.push(g)
    }
  }

  // Leave a long river glade between the high viaducts. Vary the density
  // and height of the skyline from the hillside to the central business area.
  for(let x=left-164;x<right+201;x+=53){
    for(let z=front-201;z<back+217;z+=56){
      const g=dir(x+11*random(),z+10*random(),.07*(random()-.5))
      const river=g.x>118&&g.x<327&&g.z>front&&g.z<back
      if(river||!clear(g,40)||random()<.31)continue
      if(occupied.some(p=>(p.x-g.x)**2+(p.z-g.z)**2<38**2))continue
      const h=23+random()**2*142
      const tint=[0xff86bd,blue,0x9c6bff,0x567af5][Math.floor(random()*4)]
      const w=16+random()*19,d=19+random()*13
      b.box(g,0,water,0,w+5,11,d+6,basalt)
      b.box(g,0,water+11,0,w+5,.46,d+6,tint)
      tower(b,facades,g,w,d,h,tint)
    }
  }
  b.draw(scene)
  panes.draw(scene,windows())
  facades.draw(scene,glass())
  const lamps=halo.draw(scene,paint(64,64,ctx=>{
    const g=ctx.createRadialGradient(32,32,0,32,32,32)
    g.addColorStop(0,'#fffffff0')
    g.addColorStop(.38,'#ffffff42')
    g.addColorStop(1,'#ffffff00')
    ctx.fillStyle=g;ctx.fillRect(0,0,64,64)
  }))
  Object.assign(lamps.material,{transparent:true,depthWrite:false,forceSinglePass:true,blending:T.AdditiveBlending})
  return (seconds:number)=>{cabins(seconds);express(seconds-9)}
}
