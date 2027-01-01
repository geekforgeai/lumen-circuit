import type { Scene } from 'three'
import { at, Batch, createCourse, dir, islandBuilder, paint, seeded, type Frame } from './harbor.ts'
import type { Circuit } from './courses.ts'
import { frontage, Shade } from './course-masonry.ts'

export type TrialPad=boolean|'hairpin'

/** Private practice circuits. No race IDs, shortcuts or leaderboard entries. */
export function createTrainingCourse(bench:TrialPad=false):Circuit {
  if(bench==='hairpin'){
    // From the 160 m start the tangent is 18 m ahead. Both parallel
    // lanes use the normal road and barrier solver with 8 m of pavement.
    const route=createCourse([[0,-184,6],[12,-184,6],[12,500,6],[0,500,6]])
    const segments=route.segments.slice()
    // Combine each pair of tangent quarter circles into a single U.
    for(const i of [5,1])segments.splice(i,3,{...segments[i],distance:Math.PI/segments[i].k})
    return {...route,segments,halfWidth:4,height:()=>0,divider:undefined,shortcut:undefined}
  }
  if(bench){
    const route=createCourse([[0,-620,135],[500,-620,135],[500,350,135],[0,350,135]])
    return {...route,halfWidth:84,height:()=>0,divider:undefined,shortcut:undefined}
  }
  const route=createCourse([
    [0,-285,91], [265,-285,82], [365,-440,82],
    [690,-440,68], [690,-304,68],
    [448,-304,78], [448,185,82], [0,185,82]
  ])
  // Two tangent quarter circles share a centre. Show one 180° exercise
  // instead of announcing another turn at the apex of the same hairpin.
  const segments=route.segments.slice()
  const [entry,,exit]=segments.slice(7,10)
  const hairpin={...entry,distance:exit.s+exit.distance-entry.s}
  segments.splice(7,3,hairpin)
  function glowSide(s:number){
    const u=(((s%route.length)+route.length)%route.length-hairpin.s)/hairpin.distance
    if(u>=0 && u<1)return u>.16 && u<.84 ? 1 : 0
    return route.glowSide(s)
  }
  return {...route,segments,glowSide,halfWidth:13,height:()=>0,divider:undefined,shortcut:undefined}
}

const white=0xf6fbff, navy=0x102755, blue=0x145fea, orange=0xff731c
const sky=0x49d9ff, steel=0x7085a6, glass=0x21559a

// One texture for gantries, coaching signs, distance boards and pit branding.
const labels=['逐光训练场   /   DRIFT ACADEMY','01   入弯练习    TURN IN',
  '02   连续换向    S TURNS','03   发夹弯    HAIRPIN','04   出弯双喷    DOUBLE BOOST',
  '100','50','25','起漂','弯心','出弯','LUMEN   /   RACING SCHOOL']
class Signs extends Batch {
  board(f:Frame,x:number,y:number,z:number,w:number,h:number,id:number){
    this.quad(at(f,x-w/2,y,z),at(f,x+w/2,y,z),at(f,x+w/2,y+h,z),at(f,x-w/2,y+h,z),white)
    const u=id<5||id===11?1:.25
    const v=1-(id+1)*.078125
    this.uv.push(.003,v+.002,u-.003,v+.002,u-.003,v+.076,.003,v+.076)
  }
  finish(scene:Scene){
    this.draw(scene,paint(1024,1024,c=>{
      labels.forEach((text,i)=>{
        const w=i<5||i===11?1024:256
        c.save()
        c.translate(0,i*80)
        c.scale(w/1024,1)
        c.fillStyle=i===7||i===8?'#ff691a':i===10?'#087e90':'#102755'
        c.fillRect(0,0,1024,80)
        c.fillStyle=i===8?'#fff8cb':'#33d5ff'
        c.fillRect(0,0,1024,6)
        c.fillRect(0,74,1024,6)
        if(w===1024){
          for(const side of [0,1])for(let k=0;k<3;k++){
            c.fillStyle=['#166cff','#42dcff','#ff851d'][k]
            c.setTransform(1,0,-.44,1,side*875+k*37+25,i*80)
            c.fillRect(16,9,25,62)
          }
        }
        c.restore()
        c.fillStyle='#fff'
        c.textAlign='center'
        c.textBaseline='middle'
        c.font='italic 900 '+(w===1024?54:62)+'px "Microsoft YaHei",sans-serif'
        c.fillText(text,w/2,i*80+42,w===1024?670:238)
      })
    }))
  }
}

function pavement(scene:Scene,route:Circuit,b:Batch,hairpin=false){
  const {length,halfWidth:w,sample}=route
  const road=new Batch(),n=Math.ceil(length/(hairpin?1:5))*2
  const repeats=Math.round(length/26)
  for(let i=0;i<n;i++){
    const s=length*i/n,f=sample(s),g=sample(length*(i+1)/n)
    road.quad(at(f,-w,0),at(f,w,0),at(g,w,0),at(g,-w,0),white)
    const v=repeats*i/n,h=repeats*(i+1)/n
    road.uv.push(0,v,1,v,1,h,0,h)
    const apex=route.glowSide(s)
    for(const side of [-1,1]){
      const band=(x:number,y:number,d:number,e:number,tint:number)=>
        b.quad(at(f,x*side,y),at(f,d*side,e),at(g,d*side,e),at(g,x*side,y),tint)
      band(w-.88,.012,w,.08,i%2?white:side===apex?orange:blue)
      band(w,0,w,.73,i%4<2?white:blue)
      band(w,.73,w+.52,.73,side===apex?orange:white)
      band(w+.52,.73,w+.52,-.2,steel)
      // Keep the median rail but leave the return lane clear of fences.
      if(hairpin && side===1)continue
      band(w+.52,-.04,w+4,-.04,i%4<2?0x92bfd5:0x8eb4d1)
      band(w+4,-.08,w+19,-.08,i%12<6?0x82bd59:0x94c74d)
      // The low blue safety fence follows the verge, below all corner signs.
      band(w+9,-.15,w+9,1.09,i%6<3?0x245ba5:0x2e70c5)
      band(w+9,1.09,w+9,1.3,white)
      if(i%4===0)b.box(f,side*(w-.01),.39,0,.04,.15,.64,0xffca52)
      if(!hairpin&&!apex&&i%4===0)band(4.12,.009,4.25,.009,0xaab7d1)
      if(side===apex)band(w-1.95,.019,w-1.56,.019,i%2?0xffc62b:0xfff3be)
    }
  }
  const r=seeded()
  road.draw(scene,paint(512,512,c=>{
    const pixels=c.createImageData(512,512)
    for(let y=0;y<512;y++)for(let x=0;x<512;x++){
      const j=4*(x+512*y)
      const tone=77+13*(r()+r()-1)+3*Math.sin(.05*x)-21*Math.exp(-Math.min(x,511-x)*.08)
      pixels.data[j]=tone
      pixels.data[j+1]=tone+11
      pixels.data[j+2]=tone+33
      pixels.data[j+3]=255
    }
    c.putImageData(pixels,0,0)
    c.fillStyle='#f9fbff'
    for(const x of [19,489])c.fillRect(x,0,4,512)
  }))
  if(hairpin)return
  const start=sample(0)
  for(let i=0;i<36;i++)for(let j=0;j<3;j++){
    const x=(i-18)*.65,z=(j-1)*.65
    b.quad(at(start,x,.023,z),at(start,x+.65,.023,z),at(start,x+.65,.023,z+.65),
      at(start,x,.023,z+.65),(i+j)%2?white:navy)
  }
}

function gantry(b:Batch,t:Signs,shade:Shade,f:Frame,id:number){
  for(const side of [-1,1]){
    const x=14.5*side
    b.box(f,x,-.2,0,1.6,8.45,1.56,navy)
    b.box(f,x,1,-.82,1.26,6.4,.14,blue)
    for(let i=0;i<3;i++)b.box(f,x,1.3+i*.58,-.92,1.27,.27,.12,i===2?orange:white)
    b.tube(at(f,x,4.9),at(f,side*10.5,7.45),.4,.25,sky,6)
  }
  b.box(f,0,7,0,31.8,2.65,1.95,white)
  b.box(f,0,6.82,0,31.8,.19,2,blue)
  t.board(f,0,7.1,-1.02,31.45,2.38,id)
  for(let i=-2;i<=2;i++)b.box(f,i*.88,6.43,-.85,.65,.39,.24,0x1ff9bc)
  shade.strip(f,-13,13,2.1,4.6,2.9)
  shade.strip(f,-13,13,5.15,5.42,2.9)
}

function cone(b:Batch,f:Frame,x:number){
  b.box(f,x,.73,0,.7,.09,.7,navy)
  const p=(y:number)=>at(f,x,y)
  b.tube(p(.82),p(1.18),.28,.19,orange,7)
  b.tube(p(1.18),p(1.37),.19,.14,white,7)
  b.tube(p(1.37),p(1.68),.14,.05,orange,7)
}

function instructions(b:Batch,t:Signs,shade:Shade,route:Circuit){
  const {sample,halfWidth:w}=route
  const turns=route.segments.filter(seg=>seg.k)
  for(const [s,id] of [[42,0],[turns[0].s-77,1],[turns[1].s-70,2],[turns[3].s-90,3],[1450,4]]){
    gantry(b,t,shade,sample(s),id)
  }
  for(const arc of turns){
    const side=Math.sign(arc.k)
    const sign=(s:number,d:number,id:number)=>{
      const f=sample(s)
      b.box(f,d,0,0,.13,1.95,.12,navy)
      b.box(f,d,1.38,0,4.4,1.55,.18,white)
      t.board(f,d,1.43,-.109,4.28,1.44,id)
    }
    const outside=-side*(w+2.5)
    const approach=route.segments[route.segments.indexOf(arc)-1]
    for(const [metres,id] of [[100,5],[50,6],[25,7]]){
      if(approach.distance<=metres+10)continue
      sign(arc.s-metres,outside,id)
      const f=sample(arc.s-metres)
      for(const x of [-1,1]){
        const p=(d:number,z:number)=>at(f,x*(w-d),.021,z)
        b.quad(p(1.3,-.21),p(3.6,-.21),p(3.6,.21),p(1.3,.21),id===7?orange:white)
      }
    }
    sign(arc.s-8,outside,8)
    sign(arc.s+arc.distance*.5,-outside,9)
    sign(arc.s+arc.distance+6,outside,10)
    for(const side of [-1,1]){
      for(let j=0;j<3;j++)cone(b,sample(arc.s-9-j*4),side*(w+.24))
    }
    // Three chevrons face the approach, so they remain legible on the U-turn.
    for(let s=arc.s+12;s<arc.s+arc.distance-8;s+=23){
      const [x,,z]=at(sample(s),-side*(w+3.65),0)
      const p=sample(s-23),f=dir(x,z,Math.atan2(x-p.x,p.z-z))
      b.box(f,0,-.1,0,.26,2,.26,steel)
      b.box(f,0,1.37,0,5.94,2.34,.21,navy)
      for(const d of [-1.71,0,1.71])for(const up of [-1,1]){
        const point=(u:number,v:number)=>at(f,d+u*side,2.53+v*up,-.13)
        b.quad(point(-.7,.92),point(.12,.92),point(.85,0),point(0,0),0xffc20d)
      }
    }
  }
}

// Pit boxes and glazed timing decks. A single local frame lets each
// assembly follow the orientation of its straight, including the return.
function pits(b:Batch,t:Signs,f:Frame){
  b.box(f,0,-.2,0,100,6.4,13,0xdce8f9)
  b.box(f,0,5.8,-1,102,.74,15.6,blue)
  b.box(f,0,6.5,0,99,3.25,12.8,glass)
  b.box(f,0,8.1,-6.42,99,.23,.14,0x75d3ff)
  b.box(f,0,9.7,0,102,.75,16,white)
  b.box(f,0,10.4,0,102,.18,16,orange)
  for(let i=0;i<10;i++){
    const x=i*10-45
    b.box(f,x,0,-6.59,8.4,4.36,.29,navy)
    b.box(f,x,4.36,-6.59,8.4,.48,.32,i%3?blue:orange)
    for(let l=0;l<4;l++)b.box(f,x,1.12+l*.8,-6.78,8.4,.7,.08,steel)
    for(const y of [0,6.53])b.box(f,x-4.72,y,-6.7,.41,y?3.27:5.81,.81,white)
    b.box(f,x,6.5,-6.52,.19,3.23,.13,white)
  }
  for(const x of [-32,0,32])t.board(f,x,6.69,-7.14,28,2.71,11)
  for(const x of [-41,-14,14,41]){
    b.tube(at(f,x,10),at(f,x,16),.10,.07,steel,5)
    b.quad(at(f,x,16),at(f,x+3,15.5),at(f,x+3,13.8),at(f,x,14.4),x<0?blue:orange)
  }
}

function controlTower(b:Batch,t:Signs,f:Frame){
  b.box(f,0,-1,0,12,28,13,white)
  b.box(f,0,0,-6.66,7,27,.59,blue)
  for(let i=1;i<7;i++)b.box(f,0,i*3.1,-7,9,1.38,.2,navy)
  for(let i=0;i<2;i++){
    const y=22+i*5.3,w=21-i*3
    b.box(f,0,y,0,w+2,.74,19,white)
    b.box(f,0,y+.74,0,w,4.36,16,glass)
    for(const z of [-8.1,8.1]){
      b.box(f,0,y+3.52,z,w,.45,.1,0x6acfff)
      for(let k=-3;k<=3;k++)b.box(f,k*w/7,y,z,.25,5.3,.18,white)
    }
    b.box(f,0,y+4.75,0,w+1,.54,17,orange)
  }
  t.board(f,0,22.84,-8.34,20,2.88,11)
  b.box(f,0,32.6,0,20,.45,18,white)
  for(const x of [-3,1,4]){
    const top=x<0?45:39
    b.tube(at(f,x,33),at(f,x,top),.21,.13,steel,6)
    b.tube(at(f,x,top),at(f,x,top+1),.2,.2,orange,6)
  }
}

function grandstand(b:Batch,t:Signs,f:Frame){
  b.box(f,0,-.2,0,86,3.9,20,0xc3d4df)
  for(let i=0;i<8;i++){
    const z=i*2-6.8
    b.box(f,0,3.6,z,86,1+i*1.14,2.05,i%2?blue:0x417ffd)
    for(const x of [-31,-11,11,31]){
      b.box(f,x,4.45+i*1.14,z,17,.41,1.9,(i+Math.abs(x))%3?white:orange)
    }
  }
  for(const x of [-40,-20,0,20,40]){
    b.box(f,x,-.15,9,1.35,16,1.35,navy)
    b.tube(at(f,x,13.4,9),at(f,x,17.25,-8),.36,.31,steel,5)
    b.tube(at(f,x,16,9),at(f,x,17.25,-8),.28,.26,steel,5)
  }
  b.box(f,0,17.25,0,89,.69,22,white)
  b.box(f,0,17.25,-11,89,.36,.32,orange)
  for(const x of [-28,0,28])t.board(f,x,.3,-10.18,27,3.12,11)
}

function academy(b:Batch,t:Signs,shade:Shade,route:Circuit){
  const side=(s:number,d:number)=>frontage(route.sample(s),d)
  pits(b,t,side(38,-34))
  controlTower(b,t,side(123,-36))
  grandstand(b,t,side(72,41))
  grandstand(b,t,side(587,-46))
  grandstand(b,t,side(802,-49))
  controlTower(b,t,side(865,-58))
  pits(b,t,side(1527,-40))
  grandstand(b,t,side(1594,41))
  grandstand(b,t,side(2000,-41))
  // Banked floodlights and windsocks double as distance cues on straights.
  for(let s=18,i=0;s<route.length;s+=48,i++){
    const f=route.sample(s),x=i%2?-19:19
    if(i%3===0){
      const p=(h:number,z=0)=>at(f,x,h,z)
      b.tube(p(-.2),p(12),.16,.10,steel,6)
      for(let j=0;j<4;j++)b.tube(p(11-.24*j,j),p(10.76-.24*j,j+1),.62-j*.09,.53-j*.09,j%2?white:orange,8)
    }else{
      b.tube(at(f,x,-.2),at(f,x,15),.26,.13,steel,6)
      b.box(f,x,14.5,0,5,1.7,.51,navy)
      for(let k=-2;k<=2;k++)b.box(f,x+.91*k,14.71,-.28,.75,1.28,.12,white)
      const sign=Math.sign(x)
      shade.strip(f,13*sign,7*sign,2,2.28,3.2)
      shade.strip(f,9*sign,5*sign,4.59,5.83,.53)
    }
  }
}

function balloon(b:Batch,x:number,y:number,z:number){
  const shape=[[0,6],[3,10],[9,19],[14,33],[13,39],[9,44],[0,47]]
  const point=(i:number,j:number):[number,number,number]=>{
    const angle=Math.PI*i/8
    const [r,h]=shape[j]
    return [x+r*Math.cos(angle),y+h,z+r*Math.sin(angle)]
  }
  for(let i=0;i<16;i++){
    for(let j=1;j<shape.length;j++){
      const color=j===4?white:i%2?orange:blue
      b.quad(point(i,j-1),point(i+1,j-1),point(i+1,j),point(i,j),color,.79+.21*Math.sin(Math.PI*i/8))
    }
  }
  const f=dir(x,z,.66)
  b.box(f,0,y,0,4,3,4,navy)
  for(const side of [-1,1])b.tube(at(f,side*1.9,y+3),at(f,side*3.4,y+10),.13,.13,navy,4)
}

function grounds(b:Batch,route:Circuit){
  const r=seeded(),hill=islandBuilder(b,r)
  // Level infield, with a ring of stepped mountains and distant glass towers.
  b.quad([-870,-.13,-1240],[1440,-.13,-1240],[1440,-.13,1030],[-870,-.13,1030],0x9dcc65)
  balloon(b,101,48,-394)
  balloon(b,740,30,-546)
  balloon(b,220,55,310)
  for(let i=0;i<41;i++){
    const a=Math.PI*2*i/41
    const x=340+(745+r()*122)*Math.cos(a),z=-142+(642+r()*123)*Math.sin(a)
    hill(x,z,105+r()*117,48+r()*134,0x599d7f,0x5587a1,-1)
  }
  for(const [cx,cz] of [[-186,-70],[115,-510],[426,-660],[907,-234],[723,163],[201,379]]){
    for(let i=0;i<13;i++){
      const f=dir(cx+r()*154-77,cz+r()*143-72,r()*.9)
      const w=12+r()*22,h=27+r()*84
      b.box(f,0,-1,0,w,h,w,i%2?0x8cc6e3:0x6fa0c6)
      b.box(f,0,h-2,0,w+1,2,w+1,white)
      for(let y=6;y<h-5;y+=7)b.box(f,0,y,0,w+.45,.94,w+.43,0xa7deff)
    }
  }
  for(let i=0;i<145;i++){
    const s=i*route.length/145
    const f=route.sample(s),x=(i%2?1:-1)*(56+r()*17),h=8+r()*9
    const p=(y:number)=>at(f,x,y)
    b.tube(p(-.2),p(h*.52),.5,.32,0x75483b,5)
    b.tube(p(h*.22),p(h*.83),h*.24,0,0x267e65,7)
    b.tube(p(h*.45),p(h),h*.20,0,0x65b349,7)
  }
}

// Reference paint only. The apex sits 5 m across and 24 m ahead of the car.
function redLine(b:Batch,origin:Frame){
  const path=(t:number)=>{
    if(t<=0)return [0,17+t]
    if(t>=20)return [12,37-t]
    const a=Math.PI*t/20
    return [6*(1-Math.cos(a))-Math.sin(a)**2,17+7*Math.sin(a)]
  }
  const edge=(t:number,side:number,h:number)=>{
    const [x,y]=path(t),p=path(t-.001),q=path(t+.001)
    const u=q[0]-p[0],v=q[1]-p[1],w=side/Math.hypot(u,v)
    return at(origin,x+v*w,h,y-u*w)
  }
  for(const [w,h,color] of [[.21,.032,0x6c1629],[.145,.044,0xff3543]]){
    for(let i=-17;i<37;i+=2)for(let k=0;k<5;k++){
      const t=i+k*.28,j=t+.28
      b.quad(edge(t,-w,h),edge(t,w,h),edge(j,w,h),edge(j,-w,h),color)
    }
    for(const side of [-1,1]){
      const p=(x:number,y:number)=>at(origin,12+x*side,h,y)
      b.quad(p(-w,6),p(w,6),p(.9+w,7.25),p(.9-w,7.25),color)
    }
  }
}

function openPad(b:Batch,signs:Signs,route:Circuit){
  // Ten-metre grid for comparing the width of two arcs from above.
  for(let s=-140;s<455;s+=10){
    const f=route.sample(s)
    for(let x=-80;x<=80;x+=10){
      const p=(u:number,v:number)=>at(f,x+u,.018,v)
      const tint=x===0?sky:0xacbcd1
      b.quad(p(-.085,-.85),p(.085,-.85),p(.085,.85),p(-.085,.85),tint)
      b.quad(p(-.85,-.085),p(.85,-.085),p(.85,.085),p(-.85,.085),tint)
    }
  }
  for(const side of [-1,1]){
    const front=(s:number)=>frontage(route.sample(s),side*113)
    grandstand(b,signs,front(62))
    grandstand(b,signs,front(236))
    pits(b,signs,front(-65))
    controlTower(b,signs,front(153))
    for(let s=-160;s<454;s+=12)cone(b,route.sample(s),side*84.3)
  }
  balloon(b,-147,51,-335)
  balloon(b,220,42,-90)
  const random=seeded(),hill=islandBuilder(b,random)
  for(let n=0;n<42;n++){
    const a=n*Math.PI/21
    hill(250+695*Math.cos(a),-75+777*Math.sin(a),74+random()*82,45+random()*139,0x599d7f,0x5587a1,-1)
  }
}

export function trainingScenery(scene:Scene,route:Circuit,bench:TrialPad=false){
  const b=new Batch(),signs=new Signs()
  if(bench)b.quad([-960,-.13,-1320],[1450,-.13,-1320],[1450,-.13,1130],[-960,-.13,1130],0x9dcc65)
  else grounds(b,route)
  pavement(scene,route,b,bench==='hairpin')
  const shade=bench?undefined:new Shade()
  if(bench==='hairpin'){
    redLine(b,route.sample(160))
    grandstand(b,signs,frontage(route.sample(130),-26))
    pits(b,signs,frontage(route.sample(250),-26))
    balloon(b,69,38,-138)
  }else if(shade){
    instructions(b,signs,shade,route)
    academy(b,signs,shade,route)
  }else openPad(b,signs,route)
  b.draw(scene)
  signs.finish(scene)
  shade?.finish(scene,seeded())
}
