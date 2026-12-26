import type { Scene } from 'three'
import { Batch, at, dir, islandBuilder, seeded, type Frame, type Point } from './harbor.ts'
import type { Circuit } from './courses.ts'
import { Atlas, Shade, frontage, survey, shadeBases, type Painter, type Random } from './course-masonry.ts'

const white=0xfff9eb,clay=0xea7641,blue=0x2167b1,tau=2*Math.PI

// Each silhouette is built once. Clusters have an irregular outline and
// sunlit tips, so the far hillside and the fruit up close share one material.
function foliage(c:Painter,r:Random,kind:'orange'|'azalea'|'cypress'){
  const pink=kind==='azalea',slim=kind==='cypress'
  const tones=slim?['#0d4652','#136158','#248054','#488c46','#7bb038']:
    ['#174a2c','#307121','#549023','#90b221','#c3db32']
  const spot=(x:number,y:number,size:number,color:string|CanvasGradient)=>{
    c.fillStyle=color
    c.beginPath()
    c.arc(x,y,size,0,tau)
    c.fill()
  }
  const spots:Point[]=[]
  const n=slim?18:12
  for(let i=0;i<n;i++){
    const a=tau*i/n
    spots.push(slim?[244+35*r(),68+i*21,44+i*6]:[252+142*Math.cos(a),253+141*Math.sin(a),60+r()*24])
  }
  if(!slim)spots.push([215,204,102],[314,316,87])
  spots.sort((a,b)=>b[1]-a[1])
  for(const [cx,cy,rad] of spots){
    spot(cx,cy,rad*.85,tones[cy>300?0:1])
    for(let i=0;i<192;i++){
      const a=r()*tau,d=Math.sqrt(r()),x=Math.cos(a)*d,y=Math.sin(a)*d
      const light=r()*.42+.57-.26*y-.2*x-.32*cy/504
      c.fillStyle=tones[Math.max(0,Math.min(4,Math.floor(light*4.8)))]
      c.beginPath()
      c.ellipse(cx+rad*x,cy+rad*y,7+r()*12,4+r()*4,a+.66,0,tau)
      c.fill()
    }
    if(pink){
      for(let i=0;i<48;i++){
        const a=r()*tau,d=.79*rad*Math.sqrt(r())
        spot(cx+d*Math.cos(a),cy+d*Math.sin(a),6+r()*9,['#ff46a0','#ee1476','#b80561','#ff8ac7'][i%4])
      }
    }else if(!slim){
      for(let i=0;i<2;i++){
        const x=cx-48+r()*96,y=cy+r()*48-5,sz=16+r()*8
        const grad=c.createRadialGradient(x-sz*.26,y-sz*.4,0,x,y,sz)
        ;['#fff16a','#ffc21b','#ff8a02','#d95004'].forEach((color,j)=>grad.addColorStop(j/3,color))
        spot(x+3,y+6,sz*1.1,'#38280c94')
        spot(x,y,sz,grad);spot(x-sz*.36,y-sz*.41,sz*.11,'#fffbbd')
      }
    }
  }
}

function shutter(c:Painter){
  c.fillStyle='#73809855';c.fillRect(48,53,414,420)
  c.fillStyle='#faf3df';c.fillRect(102,23,300,425)
  c.fillStyle='#7492ca';c.fillRect(131,36,240,380)
  c.fillStyle='#192e66';c.fillRect(147,49,224,368)
  for(const x of [36,356]){
    c.fillStyle='#0056a7';c.fillRect(x,55,112,379)
    for(let i=0;i<19;i++){
      c.fillStyle='#132d72';c.fillRect(x+9,65+i*19,96,10)
      c.fillStyle='#2f92da';c.fillRect(x+9,60+i*19,96,7)
    }
  }
  c.fillStyle='#84bdea';c.fillRect(167,68,171,339)
  c.fillStyle='#496fa4';c.beginPath();c.moveTo(167,380);c.lineTo(337,100);c.lineTo(337,407);c.lineTo(167,407);c.fill()
  c.fillStyle='#f3fcff';c.fillRect(247,55,14,366);c.fillRect(152,240,196,13)
  c.fillRect(90,408,324,28)
}

function villa(b:Batch,t:Atlas,f:Frame,floors:number,tower=false){
  const h=floors*4.3,w=6.55
  b.box(f,0,-3,0,2*w,h+3,2*w,white)
  b.box(f,0,h-.48,0,2*w+.32,.44,2*w+.32,0xffeccb)
  for(let j=0;j<4;j++){
    const g={...f,...(j===1?{tx:-f.tz,tz:f.tx}:j===2?{tx:-f.tx,tz:-f.tz}:j===3?{tx:f.tz,tz:-f.tx}:{})}
    const p=(x:number,y:number,z=-w-.04)=>at(g,x,y,z)
    // Four sloping terracotta planes with a tiled eave.
    b.quad(p(-7,h,-7),p(7,h,-7),p(7,h+.38,-7),p(-7,h+.38,-7),0xb64d32)
    b.tri(p(-7,h+.38,-7),p(7,h+.38,-7),p(0,h+2.63,0),clay,[1.2,1,.71,.92][j])
    for(let k=0;k<floors;k++)for(const x of [-4.25,0,4.25]){
      const y=k*4.3+.34
      t.tile(3,p(x-1.63,y),p(x+1.63,y),p(x+1.63,y+3.75),p(x-1.63,y+3.75))
      if(j===0 && k===1 && (tower||floors===3)){
        b.box(g,x,y,-w-.5,3.4,.23,1.2,white)
        b.box(g,x,y+.84,-w-1,.2+3,.09,.08,0x203656)
        for(let i=-2;i<=2;i++)b.box(g,x+i*.74,y+.13,-w-1,.06,.72,.06,0x203656)
        t.card(1,p(x,y-.64,-w-1.22),3.7,1.5,Math.atan2(g.tx,-g.tz))
      }
    }
  }
  if(tower){
    const p=(x:number,y:number,z=0)=>at(f,x,h+y,z)
    b.box(f,0,h,0,5,7,5,white)
    b.box(f,0,h+6.82,0,6,.47,6,white)
    for(const x of [-2,2])for(const z of [-2,2])b.box(f,x,h+7,z,.69,4.8,.69,white)
    b.tube(p(0,9),p(0,11.75),1.4,.47,0xb57224,10)
    b.box(f,0,h+11.45,0,5.8,.37,5.8,white)
    b.tube(p(0,11.8),p(0,13.2),2.5,1.96,clay,16)
    b.tube(p(0,13.2),p(0,14.6),1.96,.23,0xff9843,16)
    b.tube(p(0,14),p(0,16.36),.19,.08,0xffcc31)
  }
}

function grove(b:Batch,t:Atlas,f:Frame,s:number,phase:number){
  const p=(x:number,y:number,z=0)=>at(f,x*s,y*s,z*s)
  b.tube(p(0,-1.2),p(.16,2.97),s*.28,s*.16,0x7a4a31,6)
  for(let i=0;i<3;i++){
    const a=i*tau/3+phase,x=1.4*Math.cos(a),z=1.4*Math.sin(a)
    b.tube(p(.12,1.7),p(x,3.8,z),s*.17,s*.09,0x794836,5)
    t.card(0,p(x,2,z),4.32*s,4.27*s,a+.44,.86)
  }
  for(let i=0;i<2;i++)t.card(0,p(0,3.67),4.75*s,4.51*s,phase+Math.PI*i/2,1.04)
}

function pergola(b:Batch,t:Atlas,shade:Shade,route:Circuit){
  const c=route.shortcut!,w=c.width/2+.82
  for(const base of [28,c.length-70]){
    if(base<28 || base>28&&base<94)continue
    for(let i=0;i<6;i++){
      const f=c.sample(base+8*i)
      b.box(f,0,6.09,0,2*w+1.65,.65,.65,white)
      shade.strip(f,-w+.89,w-.89,.4,1.13,1.26)
      for(const side of [-1,1]){
        const x=side*w
        b.box(f,x,-.3,0,.61,6.7,.61,white)
        b.box(f,x,-.3,0,.93,1.53,.93,0xeee4cb)
        b.box(f,x,5.73,0,.96,.4,.96,white)
        b.tube(at(f,x,4.25),at(f,x-1.98*side,6.25),.33,.35,white,4)
        if(i!==5){
          b.box(f,x,6.55,4,.4,.47,8.75,white)
          t.card(1,at(f,x,5.11,4),11,3.65,Math.PI/2)
        }
        for(let k=0;k<3;k++){
          const pos=(k*.36+.33)*x
          t.card(k===0&&side===-1?0:1,at(f,pos,5.56+.27*Math.sin(i+k),-.45),4.1,k===0?2.4:3.5,-.08)
        }
      }
    }
  }
}

function sail(b:Batch,f:Frame,s:number){
  const p=(x:number,y:number,z=0)=>at(f,x*s,y*s-12,z*s)
  b.box(f,0,-12.1,0,10*s,1.49*s,2.5*s,white)
  b.box(f,0,-11.8,0,10.2*s,.5*s,2.65*s,blue)
  b.tube(p(0,.8),p(0,14),.105*s,.07*s,0x304776)
  b.tri(p(-5,2),p(-.26,2),p(-.26,13.6),white)
  b.tri(p(5,2.1),p(.26,2.1),p(.26,12.46),0xdbefff)
  b.tri(p(0,14),p(0,13.05),p(2.33,13.52),clay)
}

export function citrusScene(scene:Scene,route:Circuit){
  const b=new Batch(),t=new Atlas(),shade=new Shade(),r=seeded()
  const island=islandBuilder(b,r)
  const {left,right,front,back,clear}=survey(route),c=route.shortcut!
  const cx=(left+right)/2,cz=(front+back)/2
  const land=(f:Frame,radius:number,h:number)=>island(f.x,f.z,radius,h,0x76ad3d,0xd4bdac,-12.5)
  // Limestone coast with anchorages and distant headlands.
  for(let i=0;i<41;i++){
    const a=tau*i/41
    const f=dir(cx+Math.cos(a)*((right-left)/2+325),cz+Math.sin(a)*((back-front)/2+364),0)
    if(clear(f,159))island(f.x,f.z,56+r()*96,6+39*r(),0x549157,0xaca5ad,-12.5)
  }
  for(let i=0;i<17;i++){
    const a=tau*i/17
    const f=dir(cx+Math.cos(a)*((right-left)/2+91),cz+Math.sin(a)*((back-front)/2+124),r()*2-.8)
    if(clear(f,36))sail(b,f,1.55+.45*r())
  }
  const n=Math.ceil(route.length/7)
  for(let i=0;i<n;i++){
    const s=i*route.length/n,f=route.sample(s),g=route.sample((i+1)*route.length/n)
    // A retaining wall descends into the sea. Orchard terraces are carved
    // into the other bank, with a narrow grass verge under the citrus trees.
    for(const side of [-1,1]){
      const d=(side===-1?12:41)*side
      b.quad(at(f,side*9,-.2),at(f,d,-.2),at(g,d,-.2),at(g,side*9,-.2),side<0?0xe3d5b5:0x91c93b)
      b.quad(at(f,d,-.2),at(f,d,-13),at(g,d,-13),at(g,d,-.2),0xd5c6b3,.78+r()*.22)
    }
  }
  const v=c.sample(0)
  // The island between routes is below the asphalt, including at the merge.
  for(let i=0;i<80;i++){
    const edge=(j:number,inner:boolean):Point=>{
      const p=route.sample(c.start+j*(c.end-c.start)/80)
      return inner?[v.x+43,-.31,p.z]:[p.x,-.31,p.z]
    }
    b.quad(edge(i,false),edge(i,true),edge(i+1,true),edge(i+1,false),0x96bf38)
  }
  // A row of potted citrus marks the split from the seaward bend.
  for(const a of [34,44,54,c.length-44]){
    const f=frontage(c.sample(a),-7)
    if(Math.abs(f.x-route.sample(c.start+a/c.ratio).x)<4.85)continue
    b.tube(at(f,0,-.5),at(f,0,1.1),.64,1.1,clay)
    grove(b,t,f,.77,tau*r())
    for(let i=0;i<3;i++)t.card(1,at(f,0,.1),3.75,1.93,i*Math.PI/3)
  }
  pergola(b,t,shade,route)
  for(let a=24;a<c.length-20;a+=18){
    const f=frontage(c.sample(a),c.width/2+13+3*Math.sin(a))
    const tower=a===60
    if(clear(f,9.2)&&(tower||a%5!==0))villa(b,t,f,a%4?3:2,tower)
    const row=frontage(c.sample(a),c.width/2+34)
    if(clear(row,16)){
      const h=4+Math.floor(r()*8)
      b.box(row,0,-1,0,18,h+1,18,0xf5d7b4)
      villa(b,t,{...row,y:h},2)
    }
    const tree=frontage(c.sample(a),-10)
    if(clear(tree,3.5)){
      grove(b,t,tree,.98+r()*.45,tau*r())
      for(let k=0;k<2;k++)t.card(1,at(tree,-1,.02),7.34,2.54,k*Math.PI/2)
      shade.strip(c.sample(a),-4,2,-2.5,4,1.3,true)
    }
    for(const x of [10,26])for(let k=0;k<2;k++){
      if(x===10&&a%7<2)continue
      const p=at(c.sample(a),x,-.45,8)
      t.card(2,p,4,10+3*Math.sin(a),Math.PI*k/2)
    }
  }
  for(let s=13;s<route.length;s+=13.7){
    const f=route.sample(s),p=frontage(f,15+r()*1.4)
    const far=frontage(f,29+r()*3)
    if(clear(p,3.6)){
      if(r()<.17){
        for(let k=0;k<2;k++)t.card(2,at(p,0,-.6),4.5,15.7,k*Math.PI/2)
      }else{
        grove(b,t,p,.83+r()*.53,tau*r())
        if(r()<.67)shade.strip(f,3,11,-5,4.8,1.3,true)
      }
      t.card(1,at(p,-.5,0,-2),7.14,1.92,Math.atan2(p.tx,-p.tz))
    }
    if(s<c.start-20||s>c.end+31){
      const h=Math.sin(.015*s)
      if(h>-.33 && s>94 && clear(far,10)){
        villa(b,t,far,2+Math.floor(2*r()),r()<.15)
      }
      const hill=frontage(f,65+r()*21)
      if(clear(hill,47)&&r()<.8)land(hill,44,10+19*r())
    }
    if(r()<.17&&s>c.end+20){
      const ledge=frontage(f,-23)
      if(clear(ledge,12)){
        land(ledge,12,1)
        grove(b,t,ledge,1.54,tau*r())
      }
    }
  }
  shadeBases(b);shadeBases(t)
  b.draw(scene)
  t.finish(scene,[ctx=>foliage(ctx,r,'orange'),ctx=>foliage(ctx,r,'azalea'),ctx=>foliage(ctx,r,'cypress'),shutter])
  shade.finish(scene,r)
}
