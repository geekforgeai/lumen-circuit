import type {Scene} from 'three'
import {at,Batch,dir,islandBuilder,paint,seeded,type Frame,type Point} from './harbor.ts'
import {COMPACT as road} from './compact-road.ts'
import {redBend} from './compact-drill.ts'

// World x points down the approach straight (F), world z to the right (X).
const white=0xf7fbff,blue=0x1560ec,navy=0x0d265c,glass=0x267ab4,orange=0xff751c
const {capF,halfWidth:w,gateX,gateStart,gateEnd,gateRadius,dividerRadius,islandHalf,islandF,islandRadius}=road
const gateCentre=(gateX+gateRadius-dividerRadius)/2
const pi=Math.PI

function guideArrow(c:CanvasRenderingContext2D,tint:string,x:number,y:number,a:number,s=1){
  c.save();c.translate(x,y);c.rotate(a);c.scale(s,s)
  c.beginPath();c.moveTo(0,-1.35);c.lineTo(1,.76)
  c.lineTo(0,.19);c.lineTo(-1,.76);c.closePath()
  c.strokeStyle='#162750';c.lineWidth=.18;c.setLineDash([]);c.stroke()
  c.fillStyle=tint;c.fill();c.restore()
}

function redGuide(c:CanvasRenderingContext2D){
  const x=redBend.entry[0],out=redBend.out[4],start=-.55
  const near=dividerRadius+road.halfCar,width=road.redMaxX-near
  c.save()
  c.setLineDash([])
  // Show the actual return scoring window, alongside the narrow approach.
  c.fillStyle='#ff495c42'
  c.fillRect(near,-gateStart,width,gateStart-gateEnd)
  c.fillStyle='#ffd276'
  for(const y of [-gateStart,-gateEnd])c.fillRect(near,y-.1,width,.2)
  for(let y=-gateStart;y<-gateEnd;y+=2)c.fillRect(road.redMaxX-.07,y,.14,1.12)

  // Two tangent cubics through the turn, in canvas (X, -F) metres.
  // Leave red margins on both sides of the widest replay trace (0.60 m).
  c.beginPath()
  c.moveTo(x,78)
  c.lineTo(...redBend.entry)
  c.bezierCurveTo(...redBend.into)
  c.bezierCurveTo(...redBend.out)
  c.lineTo(out,-road.finishF+.8)
  c.lineWidth=1.42;c.strokeStyle='#13234888';c.stroke()
  c.lineWidth=1.22;c.strokeStyle='#fff0da';c.stroke()
  c.lineWidth=1;c.strokeStyle='#fa2140';c.stroke()
  for(const y of [68,51,36,24,14,4])guideArrow(c,'#ffffff',x,y,0,.75)
  guideArrow(c,'#ffffff',redBend.into[4],redBend.into[5],pi/2,.82)
  for(const y of [1,9,19,29,39])guideArrow(c,'#ffffff',out,y,pi,.73)

  // Flush turn-in marker. Keep the apex and the divider tip unobstructed.
  c.fillStyle='#ffdb48'
  for(const d of [-1.68,.65])c.fillRect(x+d,start-.15,1.03,.3)
  guideArrow(c,'#ffdb48',x,start,0,.83)
  c.translate(x-3.54,start);c.scale(1,1.55)
  c.fillStyle='#162750';c.fillRect(-1.63,-.86,3.26,1.72)
  c.fillStyle='#ffdf65';c.textAlign='center';c.textBaseline='middle'
  c.scale(1/12,1/12)
  c.font='900 16px "Microsoft YaHei",sans-serif'
  c.fillText('右漂',0,0,34)
  c.restore()
}

// One metre-scaled drawing for the entire exercise. The guide paint is flush
// with the asphalt, so it neither flickers nor hides the measured tyre traces.
function pavement(scene:Scene,red:boolean){
  const scale=12,width=512,top=36,bottom=-120,height=(top-bottom)*scale
  const asphalt=paint(width,height,c=>{
    const grain=document.createElement('canvas')
    grain.width=grain.height=192
    const ctx=grain.getContext('2d')!,texel=ctx.createImageData(192,192),r=seeded()
    for(let i=0;i<texel.data.length;i+=4){
      const v=76+r()*22
      texel.data[i]=v;texel.data[i+1]=v+10;texel.data[i+2]=v+28;texel.data[i+3]=255
    }
    ctx.putImageData(texel,0,0)
    c.fillStyle=c.createPattern(grain,'repeat')!
    c.fillRect(0,0,width,height)
    c.setTransform(scale,0,0,scale,width/2,top*scale)
    const stroke=(color:string,size:number,dash:number[]=[])=>{
      c.strokeStyle=color;c.lineWidth=size;c.setLineDash(dash);c.stroke()
    }
    // Canvas coordinates are plan view, with positive F pointing up.
    c.beginPath()
    c.moveTo(-w,120);c.lineTo(-w,-capF);c.arc(0,-capF,w,pi,2*pi);c.lineTo(w,120)
    stroke('#101c4355',3.2);stroke('#eaf6ff',1.4);stroke('#226ffc',1.4,[2.4,2.4])
    c.beginPath()
    c.moveTo(0,120);c.lineTo(0,0)
    c.moveTo(gateX,-gateEnd);c.lineTo(gateX,-gateStart)
    stroke('#131e4466',2.25);stroke('#f6fbff',1.68)
    c.fillStyle=red?'#ff3d552b':'#ffac372e'
    c.fillRect(gateX+gateRadius,-gateStart,2*(-gateCentre-dividerRadius),gateStart-gateEnd)
    const warm='#ff9a29',cool='#65dfff'
    if(red)redGuide(c)
    else for(const inner of [false,true]){
      // Follow the clean Snow Owl 62 runs, including the run-up between
      // pressing drift and reaching full lateral grip.
      const x=inner?12.1:14.5,out=inner?gateCentre:-13.26,tint=inner?warm:cool
      const start=inner?6:-7
      c.beginPath()
      c.moveTo(x,78)
      c.lineTo(x,inner?2.2:-11.2)
      if(inner){
        c.bezierCurveTo(x,-3.55,9.05,-6.98,5.09,-6.98)
        c.bezierCurveTo(.9,-6.98,out,-3.35,out,2.1)
      }else{
        c.bezierCurveTo(x,-21.2,8,-27.82,0,-27.82)
        c.bezierCurveTo(-7.55,-27.82,out,-22.2,out,-14.2)
      }
      c.lineTo(out,-road.finishF-2)
      stroke('#1e2b471f',2.7)
      stroke(tint,.23,inner?[1.4,.84]:[])
      // The inside approach starts its turn sooner than the outer lane.
      const arrow=(x:number,y:number,a:number,s=1)=>guideArrow(c,tint,x,y,a,s)
      for(const y of [70,55,38,22])arrow(x,y,0)
      arrow(x,start,0)
      if(inner){
        arrow(9.26,-5.02,-.79)
        arrow(5.09,-6.98,-pi/2)
        arrow(-1.35,-3.49,-2.63)
      }else{
        arrow(12.43,-20.28,-.51)
        arrow(0,-27.82,-pi/2)
        arrow(-11.09,-22.01,-2.55)
      }
      for(const y of [4,14,24,37])arrow(out,y,pi,inner?.76:1)
    }
    // Keep the run-up and the catch area visually distinct from the two
    // drivably narrow openings. No gate or prop extends onto the centre line.
    for(let i=0;i<24;i++)for(let j=0;j<2;j++){
      c.fillStyle=(i+j)%2?'#ffffff':'#14234b'
      c.fillRect((red ? .9 : -w+.4)+i*.8,-road.finishF+(j-1)*.8,.81,.81)
    }
    for(const x of red?[-5.9,9]:[-9,5]){
      c.beginPath();c.moveTo(x,6);c.lineTo(x,109);stroke('#f5faff99',.14,[3.3,3.6])
    }
    for(let i=0;i<3;i++){
      c.fillStyle='#ffffffa8'
      c.fillRect(red?-19.5:1,84+i*.7,18.5,.21)
      c.fillRect(red?1:-19.5,66+i*.7,18.5,.21)
    }
    c.fillStyle='#14204140'
    c.transform(1,-.06,0,1,0,0)
    c.fillRect(-w,-road.finishF-5,w*2,2.9)
    c.fillRect(-w,-road.finishF-5.6,w*2,.22)
  })
  const b=new Batch()
  const vertex=(p:Point)=>{
    b.vertex(p,white,1)
    b.uv.push(.5+p[2]*scale/width,(p[0]-bottom)*scale/height)
    b.indices.push(b.indices.length)
  }
  for(const x of [-w,w]){
    vertex([bottom,0,x]);vertex([capF,0,x]);vertex([x<0?capF:bottom,0,-x])
  }
  for(let i=0;i<48;i++){
    const arc=(j:number):Point=>[capF+w*Math.sin(j*pi/48),0,w*Math.cos(j*pi/48)]
    vertex([capF,0,0]);vertex(arc(i));vertex(arc(i+1))
  }
  b.draw(scene,asphalt)
}

// The three inside obstacles are rounded all the way down to road level.
// Unlike a line of overlapping boxes this leaves all 3.2 m of the exit clear.
function capsule(b:Batch,f:Frame,len:number,r:number,h:number,tint:number,stripes=true){
  const n=Math.ceil(len/2),steps=16
  for(const side of [-1,1]){
    const point=(a:number,y:number,x=r)=>at(f,x*side,y,a*side)
    for(let j=0;j<n;j++){
      const a=len*(j/n-.5),z=a+len/n,c=stripes&&j%2?white:tint
      b.quad(point(a,h*.2),point(z,h*.2),point(z,h),point(a,h),c,.78)
      b.quad(point(a,h),point(z,h),point(z,h,0),point(a,h,0),c)
      b.quad(point(a,0),point(z,0),point(z,h*.2),point(a,h*.2),navy)
    }
    const tip=(j:number,y:number)=>at(f,side*r*Math.cos(j*pi/steps),y,side*(len/2+r*Math.sin(j*pi/steps)))
    for(let j=0;j<steps;j++){
      const c=stripes&&r>2&&Math.floor(j/2)%2?white:tint
      b.quad(tip(j,0),tip(j+1,0),tip(j+1,h),tip(j,h),c,.72+.17*Math.cos(pi*j/steps))
      b.tri(tip(j,h),tip(j+1,h),point(len/2,h,0),c)
    }
  }
}

function barriers(b:Batch){
  const end=dir(road.floorF,0,pi/2)
  for(let i=0;i<20;i++)b.box(end,w*((i+.5)/10-1),-.2,-.3,w/10,1.05,.6,i%2?white:blue)
  const inner=dir(road.floorF/2,0,pi/2)
  capsule(b,inner,-road.floorF,dividerRadius,.79,blue)
  capsule(b,dir((gateStart+gateEnd)/2,gateX,pi/2),gateStart-gateEnd,gateRadius,.69,orange)
  const island=dir(islandF,0,pi)
  capsule(b,island,islandHalf*2,islandRadius,.58,orange)
  capsule(b,island,islandHalf*2,islandRadius-.58,.61,0x73be5c,false)
  const leg=(x:number):Frame=>({x,z:0,tx:1,tz:0})
  const ring=(a:number):Frame=>({x:capF,z:0,tx:Math.cos(a),tz:-Math.sin(a)})
  function rail(f:Frame,g:Frame,side:number,i:number){
    const edge=(a:Frame,y:number,d=0)=>at(a,(w+d)*side,y)
    const c=i%2?white:blue
    b.quad(edge(f,0),edge(g,0),edge(g,.85),edge(f,.85),c,.78)
    b.quad(edge(f,.85),edge(g,.85),edge(g,.85,.6),edge(f,.85,.6),c)
    b.quad(edge(f,.85,.6),edge(g,.85,.6),edge(g,-.3,.6),edge(f,-.3,.6),c,.66)
  }
  for(let i=0;i<48;i++){
    for(const side of [-1,1])rail(leg(-120+(120+capF)*i/48),leg(-120+(120+capF)*(i+1)/48),side,i)
    rail(ring(i*pi/48),ring((i+1)*pi/48),1,i>>1)
  }
}

const labels=['内线   3.2 m','外线   180°','F I N I S H','逐光训练场','40 m','25 m','10 m','LUMEN']
class Signs extends Batch {
  board(f:Frame,x:number,y:number,a:number,width:number,height:number,id:number){
    const l=x-width/2,r=x+width/2
    this.quad(at(f,l,y,a),at(f,r,y,a),at(f,r,y+height,a),at(f,l,y+height,a),white)
    const u=(id%2)*.5,v=1-(1+(id>>1))*.25
    this.uv.push(u+.003,v+.006,u+.497,v+.006,u+.497,v+.244,u+.003,v+.244)
  }
  finish(scene:Scene,red:boolean){
    this.draw(scene,paint(1024,512,c=>{
      const boards=red?['红线专练','高速入弯',...labels.slice(2)]:labels
      boards.forEach((label,i)=>{
        const x=i%2*512,y=(i>>1)*128
        c.fillStyle=red&&(i===0||i===2)?'#d52343':i===0?'#e85b0d':i===1?'#0966d6':'#102755'
        c.fillRect(x,y,512,128)
        c.fillStyle=i===0?'#ffd683':'#53deff'
        for(const j of [0,117])c.fillRect(x,y+j,512,11)
        c.textAlign='center'
        c.textBaseline='middle'
        c.font='italic 900 80px "Microsoft YaHei", sans-serif'
        c.fillStyle='#fff'
        c.fillText(label,x+256,y+67,454)
      })
    }))
  }
}

function landmarks(b:Batch,signs:Signs,red:boolean){
  const f=dir(road.finishF,0,pi/2),back=dir(road.finishF,0,-pi/2)
  for(const side of [-1,1]){
    const x=(w+1)*side
    b.box(f,x,-.25,0,1.25,7.3,2.25,white)
    b.box(f,x,1.2,0,1.33,2.7,2.33,blue)
    b.box(f,x,4.1,0,1.33,.4,2.33,orange)
  }
  b.box(f,0,.7,0,.6,6.5,1.6,white)
  b.box(f,0,7,0,45,2.6,1.85,navy)
  b.box(f,0,9.6,0,45.5,.3,2.1,white)
  b.box(f,0,6.85,0,45.5,.15,2.1,blue)
  const side=red?-1:1
  signs.board(f,side*6,7.08,-.96,10.9,2.44,0)
  signs.board(f,side*16.5,7.08,-.96,9.5,2.44,1)
  signs.board(f,-side*10.5,7.08,-.96,11,2.44,3)
  signs.board(back,red?-7.6:10.5,7.08,-.96,13,2.44,2)
  signs.board(back,-side*10.5,7.08,-.96,11,2.44,7)

  for(const [id,F] of [-40,-25,-10].entries()){
    const g=dir(F,side*(w+2.35),pi/2+side*.32)
    b.box(g,0,-.2,0,.21,2,.23,navy)
    b.box(g,0,1.32,0,3.15,1.46,.25,white)
    signs.board(g,0,1.4,-.16,3,1.3,id+4)
  }
  // Turn arrows sit behind the outer kerb, clear of the camera as it cuts
  // across the low centre island and returns above the narrow lane.
  for(let i=1;i<12;i++){
    const a=i*pi/12,g=dir(capF+(w+2)*Math.sin(a),(w+2)*Math.cos(a),pi-a)
    b.box(g,0,-.3,0,.18,1.65,.24,navy)
    b.box(g,0,1.15,0,4.9,2.23,.33,navy)
    for(const x of [-1.46,0,1.46]){
      const p=(d:number,h:number)=>at(g,x+side*d,2.26+h,-.18)
      for(const s of [-1,1])b.quad(p(-.69,0),p(-.05,0),p(.65,.91*s),p(.01,.91*s),s<0?0xff9430:0xffd14c)
    }
  }
}

function stand(b:Batch,signs:Signs,f:Frame){
  b.box(f,0,-.3,0,64,2.6,13,white)
  for(let i=0;i<7;i++){
    const a=i*1.72-5.1
    b.box(f,0,2.3,a,64,.85*(i+1),1.72,i%2?blue:glass)
    for(const x of [-24,-8,8,24])b.box(f,x,3.08+i*.85,a,14,.32,1.57,(x+24)/16===i%4?orange:white)
  }
  for(const x of [-30,-10,10,30]){
    b.box(f,x,1,6.6,.75,10.5,.75,navy)
    b.tube(at(f,x,9.35,6.6),at(f,x,12,-6.75),.23,.16,white,5)
    b.tube(at(f,x,12.6),at(f,x,16.5),.075,.07,glass,5)
    b.quad(at(f,x,16.5),at(f,x+3.3,16.17),at(f,x+3.3,14.69),at(f,x,15),x<0?orange:blue)
  }
  b.box(f,0,12,0,66,.65,16,white)
  b.box(f,0,12,-8,66,.32,.27,orange)
  for(const x of [-24,0,24])signs.board(f,x,.27,-6.55,10,1.94,x?7:3)
}

function grounds(b:Batch,signs:Signs,red:boolean){
  // Keep the raised red-line camera's ground plane beyond the horizon fog.
  const r0=red?1000:280
  b.quad([-40-r0,-.18,-r0],[-40+r0,-.18,-r0],[-40+r0,-.18,r0],[-40-r0,-.18,r0],0x8ec75b)
  stand(b,signs,dir(-52,36,pi))
  stand(b,signs,dir(-52,-36,0))
  stand(b,signs,dir(55,22,pi/2))
  const tower=dir(45,-33,.83)
  b.box(tower,0,-.3,0,9,19,9,white)
  b.box(tower,0,0,-4.6,5.2,19,.3,blue)
  for(let i=0;i<2;i++){
    const y=17+i*4.2,size=18-2*i
    b.box(tower,0,y,0,size+1,.65,15,white)
    b.box(tower,0,y+.65,0,size,3.45,14,glass)
    b.box(tower,0,y+3.65,0,size,.41,14.2,0x66e6ff)
    for(const j of [-3,-2,-1,0,1,2,3])b.box(tower,j*size/7,y+.6,-7.1,.19,3.1,.28,white)
    b.box(tower,0,y+4.06,0,size+1,.16,15,orange)
  }
  signs.board(tower,0,17.73,-7.34,13,2.97,3)
  for(const x of [-3,0,3]){
    const top=x===0?35:31
    b.tube(at(tower,x,25.4),at(tower,x,top),.16,.08,navy)
    b.tube(at(tower,x,top),at(tower,x,top+.9),.11,.11,orange)
  }
  const r=seeded(),hill=islandBuilder(b,r)
  for(let i=0;i<26;i++){
    const a=i*pi/13
    hill(-40+190*Math.sin(a),157*Math.cos(a),43+21*r(),20+48*r(),0x58b493,0x779eb9,-1)
  }
  for(const side of [-1,1])for(let i=0;i<26;i++){
    const x=-136+i*6,z=side*(30+18*r()),h=5+6*r()
    if(x>-89&&x<-15&&Math.abs(z)<45)continue
    b.tube([x,-.2,z],[x,h*.45,z],.32,.17,0x6b6642,5)
    b.tube([x,h*.29,z],[x,h,z],h*.32,0,0x248b73,8)
    b.tube([x,h*.56,z],[x,h*1.2,z],h*.23,0,0x62bb64,8)
  }
}

export function buildCompactScene(scene:Scene,red=false){
  const b=new Batch(),signs=new Signs()
  pavement(scene,red)
  barriers(b)
  landmarks(b,signs,red)
  grounds(b,signs,red)
  b.draw(scene)
  signs.finish(scene,red)
}
