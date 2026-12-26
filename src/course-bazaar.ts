import type { Scene } from 'three'
import { Batch, at, dir, islandBuilder, seeded, type Frame, type Point } from './harbor.ts'
import type { Circuit } from './courses.ts'
import { Atlas, Shade, frontage, survey, shadeBases, type Painter, type Random } from './course-masonry.ts'

const rose=0xd37351,sun=0xffbf77,teal=0x0aa9c4,gold=0xffc14c,ink=0x492247,tau=2*Math.PI

function tilework(c:Painter){
  c.fillStyle='#13678b';c.fillRect(0,0,504,504)
  c.strokeStyle='#ffe7a0'
  for(let i=0;i<=2;i++)for(let j=0;j<=2;j++){
    c.save();c.translate(i*252,j*252);c.scale(2,2)
    c.rotate(Math.PI/8)
    for(const [outer,inner,shade] of [[92,29,0x28c0c6],[52,36,0x145585],[30,16,0x00afc9]]){
      c.beginPath()
      for(let t=0;t<16;t++){
        const a=t*tau/16,r=t%2?inner:outer
        c.lineTo(r*Math.cos(a),r*Math.sin(a))
      }
      c.closePath()
      c.fillStyle='#'+shade.toString(16).padStart(6,'0')
      c.fill()
      c.lineWidth=4
      c.stroke()
    }
    c.restore()
  }
}

function domeTiles(c:Painter){
  const light=c.createLinearGradient(0,0,0,504)
  light.addColorStop(0,'#53f2f1');light.addColorStop(.44,'#04a5be');light.addColorStop(1,'#05547e')
  c.fillStyle=light;c.fillRect(0,0,504,504)
  c.lineWidth=4;c.strokeStyle='#ffce71'
  for(let j=-3;j<=3;j++)for(const side of [-1,1]){
    c.beginPath();c.moveTo(j*252,0);c.lineTo(j*252+side*504,504);c.stroke()
  }
}

function facade(c:Painter,r:Random){
  const wall=c.createLinearGradient(0,0,504,504)
  wall.addColorStop(0,'#c25e46');wall.addColorStop(.4,'#ffe69c');wall.addColorStop(1,'#eb814e')
  c.fillStyle=wall;c.fillRect(0,0,504,504)
  for(let j=0;j<12;j++)for(let i=-1;i<=6;i++){
    c.fillStyle=r()<.56?'#fff7ba33':'#99203c1c'
    c.fillRect(i*84+(j%2)*42,j*42,80,39)
  }
  c.fillStyle='#763044';c.fillRect(0,0,504,22)
  c.fillStyle='#ffdd8a';c.fillRect(0,22,504,9)
  for(let j=0;j<3;j++)for(let i=0;i<4;i++){
    c.save();c.translate(63+i*126,42+j*153)
    c.beginPath()
    c.moveTo(-33,117);c.lineTo(-33,49)
    c.quadraticCurveTo(-39,23,0,0);c.quadraticCurveTo(39,23,33,49)
    c.lineTo(33,117);c.closePath()
    c.lineWidth=9;c.strokeStyle='#ffd792';c.stroke()
    c.fillStyle=r()<.15?'#ffb823':'#632638'
    c.fill()
    c.fillStyle='#ffba68';c.fillRect(-48,118,96,8)
    c.clip()
    c.strokeStyle='#a24c38';c.lineWidth=3
    for(let n=-4;n<=4;n++)for(const side of [-1,1]){
      c.beginPath();c.moveTo(n*33,0);c.lineTo(n*33+117*side,117);c.stroke()
    }
    c.restore()
  }
}

function palmLeaves(c:Painter,r:Random){
  for(let i=0;i<18;i++){
    const angle=(i%2?-1:1)*(1.55-i*.084),size=231-58*Math.abs(Math.cos(i))
    const color=['#345532','#5a7324','#90a226','#9ab425','#645d22'][i%5]
    const p=(t:number,d:number)=>[249+Math.sin(angle)*t*size+d,174+size*(1.76*t*t-2.25*t*Math.cos(angle*.66))] as const
    c.strokeStyle=color;c.lineWidth=6;c.beginPath()
    for(let k=0;k<=18;k++)c.lineTo(...p(k/18,0))
    c.stroke()
    for(let k=0;k<=17;k++){
      const u=k/18,h=(32+r()*52)*Math.sin(u*2.76)
      const [x,y]=p(u,0),[a,b]=p(u+.08,0)
      c.fillStyle=k%3===1?'#bec024':color
      c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.lineTo(a+.17*h*Math.sin(angle),y+h);c.fill()
    }
  }
}

function dome(t:Atlas,b:Batch,f:Frame,h:number,r:number){
  const n=16
  const point=(i:number,u:number):Point=>{
    const a=tau*i/n,d=r*Math.cos(u)
    return at(f,Math.cos(a)*d,h+Math.sin(u)*r*.84,Math.sin(a)*d)
  }
  for(let i=0;i<n;i++)for(let j=0;j<4;j++){
    const u=j*tau/16,v=(j+1)*tau/16
    const light=.73+.32*Math.cos(i*tau/n-.53)+.07*j
    const y=.504+j*.123
    t.quad(point(i,u),point(i+1,u),point(i+1,v),point(i,v),0xffffff,light)
    t.uv.push(.504,y,.996,y,.996,y+.123,.504,y+.123)
  }
  b.tube(at(f,0,h-.4),at(f,0,h+.13),r+.25,r+.12,gold,12)
  b.tube(at(f,0,h+.83*r),at(f,0,h+1.28*r),r*.096,.02,gold,7)
}

// A solid pointed arch. The same profile is used by the lantern passage
// and, at a much larger scale, by the aqueduct beyond the market.
function arch(b:Batch,t:Atlas,f:Frame,r:number,h:number,ornate:boolean){
  const w=ornate?r+3.85:r+2,top=h+r*1.46,depth=ornate?2.7:4.6
  for(const side of [-1,1]){
    const u=(w-r)
    b.box(f,side*(r+u/2),ornate?-.5:-6,depth/2,u,h+(ornate?.5:6),depth,sun)
    if(ornate){
      for(const y of [1,h-.33,top]){
        b.box(f,side*(r+u/2),y,depth/2,u+.48,.33,depth+.56,0xffdc99)
      }
      b.box(f,side*(w-.24),0,depth/2,.86,top,depth+1,rose)
    }
    const steps=ornate?12:8
    for(let j=0;j<steps;j++){
      const a=j*Math.PI/(2*steps),d=(j+1)*Math.PI/(2*steps)
      const p=(angle:number,k:number,z=0)=>at(f,
        side*((r+k)*Math.cos(angle)+(ornate?.1*r*Math.sin(angle*4):0)),h+(r*1.24+k)*Math.sin(angle),z)
      const roof=(angle:number,z=0)=>at(f,w*side*Math.cos(angle),top,z)
      b.quad(p(a,0),p(a,0,depth),p(d,0,depth),p(d,0),ink,.83)
      for(const z of [0,depth]){
        b.quad(p(a,0,z),p(d,0,z),roof(d,z),roof(a,z),sun,.87)
      }
      b.quad(p(a,0,-.04),p(d,0,-.04),p(d,.49,-.04),p(a,.49,-.04),j%2?0xfbb767:0xffdc8d)
    }
    if(ornate){
      const edge=(x:number,y:number)=>at(f,side*x,y,-.06)
      b.quad(edge(r,.1),edge(r+.42,.1),edge(r+.42,h),edge(r,h),0xffdb82)
      for(let i=0;i<3;i++){
        const q=(x:number,y:number)=>at(f,x*side,y,-.09)
        const x=r+.44+.9*i
        t.tile(0,q(x,1.5),q(x+.93,1.5),q(x+.93,h-.44),q(x,h-.44))
      }
    }
  }
  b.box(f,0,top,depth/2,w*2,.52,depth+.26,rose)
  if(ornate){
    b.box(f,0,top+.43,depth/2,w*2,2.2,depth,sun)
    for(let i=-4;i<=4;i++){
      const x=i*w*2/9
      const p=(dx:number,y:number)=>at(f,x+dx,top+y,-.05)
      t.tile(0,p(-w/9,.55),p(w/9,.55),p(w/9,2.45),p(-w/9,2.45))
      b.box(f,x,top+2.53,depth/2,1.03,1.14,depth,0xffbf73)
    }
  }
}

function lantern(b:Batch,f:Frame,x:number,y:number){
  const p=(h:number)=>at(f,x,y+h)
  b.tube(p(0),p(.29),.1,.51,ink,5)
  b.tube(p(.29),p(1.39),.51,.47,0xffde5b,6)
  b.tube(p(1.39),p(1.85),.59,.11,0x803038,6)
  b.tube(p(1.85),p(3.6),.05,.05,ink,4)
}

function minaret(b:Batch,f:Frame,h:number){
  const p=(y:number)=>at(f,0,y)
  b.box(f,0,-.6,0,7.4,7.9,7.4,sun)
  b.tube(p(7),p(h),3.7,2.6,0xf59a42,8)
  for(const y of [h-4,h]){
    b.tube(p(y),p(y+.6),3.41,3.62,rose,8)
    b.tube(p(y+.6),p(y+1),3.68,3.72,gold,8)
  }
  b.tube(p(h+1),p(h+4),2.83,2.12,teal,10)
  b.tube(p(h+4),p(h+6),2.12,0,gold,10)
}

function souk(b:Batch,t:Atlas,f:Frame,r:Random,spire:boolean,stalls=true){
  const h=spire?15:9+r()*4,w=6.6
  b.box(f,0,-1,0,2*w,h+1,2*w,rose)
  b.box(f,0,h-.05,0,2*w+.58,.5,2*w+.58,sun)
  for(let j=0;j<4;j++){
    const g={...f,tx:f.tx*Math.cos(j*tau/4)-f.tz*Math.sin(j*tau/4),
      tz:f.tx*Math.sin(j*tau/4)+f.tz*Math.cos(j*tau/4)}
    const p=(x:number,y:number)=>at(g,x,y,-w-.04)
    t.tile(2,p(-w,0),p(w,0),p(w,h),p(-w,h),[1.13,.88,.94,.61][j])
    if(!spire&&j===0)for(let i=-2;i<=2;i++)b.box(g,i*2.8,h+.37,-w+.58,1.7,.92,1.35,sun)
  }
  if(spire)dome(t,b,f,h+.5,5.84)
  if(!stalls)return
  const shadow=(x:number,z:number)=>at(f,x,-.125,-w-z)
  b.quad(shadow(-w,0),shadow(w,0),shadow(w-.82,5),shadow(-w-.82,5),0xb45b4b)
  for(let j=-1;j<=1;j+=2){
    const x=j*3.22
    const p=(u:number,y:number,a:number)=>at(f,x+u,y,-w-a)
    const col=r()<.57?0xff3242:teal
    // Sagging fabric between the striped poles.
    for(let i=0;i<6;i++){
      const u=i/3-1,v=u+1/3
      const a=(d:number)=>p(d*3.22,4.1+.54*d*d,4.27)
      const lower=(d:number)=>p(d*3.22,3.75+.53*d*d,4.29)
      const back=(d:number)=>p(d*3.22,6.04,0)
      const mid=(d:number)=>p(d*3.22,4.45+.48*d*d,2.67)
      b.quad(back(u),mid(u),mid(v),back(v),col,.83)
      b.quad(mid(u),a(u),a(v),mid(v),col,1.07)
      b.quad(a(u),lower(u),lower(v),a(v),i%2?gold:col)
    }
    b.tube(p(-3.18,-.39,4.2),p(-3.18,5.1,4.2),.1,.06,0x9c4832,5)
    b.box(f,x,0,-w-2.1,5,1.6,2.39,0xab483a)
    b.box(f,x,1.56,-w-2.1,5.11,.18,2.46,sun)
    for(const d of [-1,1]){
      b.tube(p(d,1.66,2),p(d,2.49,2),.44,.72,d>0?teal:0x9a393b,5)
      b.tube(p(d,2.49,2),p(d,2.76,2),.74,.18,d>0?sun:gold,5)
    }
  }
}

function arcade(b:Batch,t:Atlas,shade:Shade,route:Circuit){
  const c=route.shortcut!,w=c.width/2+.81
  const first=33,last=c.length-first
  const start=c.sample(first)
  const n=Math.round((last-first)/29),span=(last-first)/n
  for(let i=0;i<=n;i++){
    const f=c.sample(first+span*i)
    arch(b,t,f,w,4.85,true)
    lantern(b,f,0,6.17)
    shade.strip(f,-w+.7,w-.7,0,3)
    if(i<n){
      const string=(x:number,y:number)=>at(f,x,6.6+x*x*.045+y,span*.7)
      for(let j=-5;j<5;j++){
        const a=.99*j,z=.99*(j+1)
        b.tri(string(a,0),string(z,0),string((a+z)/2,-1.25),[0xff344a,teal,gold,0xffcdb6][(j+8+i)%4])
      }
      for(const side of [-1,1]){
        b.box(f,side*(w+1.83),-.17,span/2,1.4,7.74,span,0xab5147)
        const p=(y:number,z:number)=>at(f,side*(w+1.11),y,z)
        for(let j=0;j<3;j++){
          const k=span*j/3,l=k+span/3
          t.tile(2,p(0,k),p(0,l),p(7.54,l),p(7.54,k),.67)
        }
        b.box(f,side*(w+1.66),7.44,span/2,2.94,.48,span,0xffb778)
      }
    }
  }
  // A palace above the first gate makes the inner line readable from afar.
  dome(t,b,{...start,z:start.z-1.36},13.58,5.84)
}

function datePalm(b:Batch,t:Atlas,f:Frame,h:number,angle:number){
  const top=at(f,1.32,h)
  b.tube(at(f,0,-.73),top,.48,.28,0x81422e,7)
  for(let j=0;j<3;j++)t.card(3,at(f,1.32,h*.43),h*1.16,h*.85,j*tau/3+angle)
  for(let j=0;j<4;j++){
    const a=j*tau/4+angle
    b.tube(at(f,1.32,h-1),at(f,1.32+.53*Math.sin(a),h-.21,.53*Math.cos(a)),.28,.51,0x9c7729,4)
  }
}

function festival(b:Batch,shade:Shade,f:Frame,row:number){
  const w=11.4
  for(const side of [-1,1])b.tube(at(f,side*w,-.54),at(f,side*w,8.6),.18,.1,0x78403c,5)
  const p=(x:number,y:number)=>at(f,x,6.33+.016*x*x+y)
  for(let i=0;i<16;i++){
    const x=w*(i/8-1),z=x+w/8
    b.tri(p(x,0),p(z,0),p((x+z)/2,-1.66),[0xf1354f,gold,teal,0xffebcc][(i+row)%4])
  }
  shade.strip(f,-9.8,9.8,1,1.49,1.27)
}

export function bazaarScene(scene:Scene,route:Circuit){
  const b=new Batch(),t=new Atlas(),r=seeded(),shade=new Shade()
  const island=islandBuilder(b,r)
  const {clear,left,right,front,back}=survey(route),c=route.shortcut!
  const cx=(left+right)/2,cz=(front+back)/2
  b.box(dir(cx,cz,0),-right/2,-5.55,0,-left+96,5.22,back-front+80,0xeaa263)
  // Follow the right-hand curb closely enough to see turquoise water
  // and the aqueduct from the side window.
  for(let s=0;s<c.end+86;s+=4){
    const f=route.sample(s),g=route.sample(s+4)
    b.quad(at(f,-56,-.27),at(f,18,-.27),at(g,18,-.27),at(g,-56,-.27),0xeaa263)
    b.quad(at(f,18,-.27),at(f,18,-5.1),at(g,18,-5.1),at(g,18,-.27),rose)
  }
  // The waterway opens out in front of a great aqueduct.
  for(let i=-14;i<=14;i++){
    const f=dir(right+116,cz+46*i,Math.PI/2)
    arch(b,t,f,21,12,false)
    b.box(f,0,42.85,2.3,46,2.1,6.3,0xffbd79)
  }
  for(let i=0;i<36;i++){
    const a=i*tau/36
    const f=dir(cx+Math.sin(a)*((right-left)/2+293),cz+Math.cos(a)*((back-front)/2+299),0)
    if(clear(f,158)){
      const h=(i%3===0?90:27)+r()*59
      island(f.x,f.z,149,h,0xe68d60,0xbc5743,-7)
      island(f.x+44,f.z,104,h*.6,0xffb77b,0xa44548,-7)
    }
  }
  arcade(b,t,shade,route)
  for(const fraction of [.295,.681,.921]){
    for(let i=0;i<3;i++)festival(b,shade,route.sample(route.length*fraction+i*15),i)
  }
  for(let a=15;a<c.length-16;a+=15.7){
    const f=frontage(c.sample(a),-18.5)
    if(clear(f,10.1))souk(b,t,f,r,a%5<2)
  }
  // A market spine between the lanes is visible from the approach and
  // from the long outside route.
  for(let s=11;s<route.length;s+=18.5){
    const f=route.sample(s)
    for(const side of [-1,1]){
      const main=side<0
      const inside=s>c.start-16&&s<c.end+16
      const city=main?Math.cos(.019*s)>.08||inside:Math.sin(.008*s-1)>.56&&!inside
      const hall=frontage(f,side*24)
      if(city&&clear(hall,12)){
        const spire=r()<.2
        souk(b,t,hall,r,spire)
        if(r()<.45)shade.strip(f,side*9.82,side*5,-6,5,1.7)
      }else if(r()<.52){
        const palm=frontage(f,side*14.6)
        if(clear(palm,3.18))datePalm(b,t,palm,9.8+r()*5.1,tau*r())
      }
      if(!main&&s<c.end+48)continue
      const dune=frontage(f,side*(47+r()*10))
      if(clear(dune,31)&&r()<.44)island(dune.x,dune.z,30,1+r()*6,0xffbf70,0xe88f51,-5.4)
      const far=frontage(f,side*79)
      if(main&&!inside&&clear(far,18)&&r()<.32){
        const jf=r()*16
        if(jf>10)minaret(b,far,jf+16)
        else{
          b.box(far,0,-.6,0,16,jf+.7,16,0xb95643)
          souk(b,t,{...far,y:jf},r,true,false)
        }
      }
    }
  }
  shadeBases(b);shadeBases(t)
  b.draw(scene)
  t.finish(scene,[tilework,domeTiles,ctx=>facade(ctx,r),ctx=>palmLeaves(ctx,r)])
  shade.finish(scene,r)
}
