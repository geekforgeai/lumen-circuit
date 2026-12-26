import type { Scene } from 'three'
import { Batch, at, dir, seeded, islandBuilder, type Point } from './harbor.ts'
import type { Circuit } from './courses.ts'

const tau=2*Math.PI, white=0xfffdfa, red=0xff391e

function rotor(scene:Scene){
  const b=new Batch()
  for(let j=0;j<3;j++){
    const a=j*tau/3, c=Math.cos(a),s=Math.sin(a)
    const vertex=(x:number,y:number,z:number):Point=>[x*c-y*s,x*s+y*c,z]
    let prev=[vertex(0,-.48,0),vertex(0,.48,0),vertex(0,-.17,.45)]
    // Tapered fins with a folded leading edge and a red safety cap.
    for(const [r,w,sweep] of [[5,1.42,0],[16,.68,-.5],[19,.3,-.98]]){
      const next=[vertex(r,sweep-w,0),vertex(r,sweep+w,0),vertex(r,sweep-w*.42,w*.43)]
      const color=r>16?red:white
      for(let i=0;i<3;i++)b.quad(prev[i],next[i],next[(i+1)%3],prev[(i+1)%3],color,[.89,.72,1][i])
      prev=next
    }
  }
  b.tube([0,0,-1.6],[0,0,1.5],1.34,.87,white,12)
  b.tube([0,0,1.5],[0,0,2.4],.87,0,white,12)
  return b.draw(scene)
}

export function capeScene(scene:Scene,course:Circuit){
  const b=new Batch(), r=seeded(), island=islandBuilder(b,r)
  const {sample,length}=course
  const count=Math.ceil(length/7)
  // The left verge follows the higher ridge; on the right there is just
  // enough room for a guardrail before the cliff drops into the sea.
  for(const side of [-1,1]){
    let first:Point[]=[],prev:Point[]=[]
    for(let i=0;i<=count;i++){
      const s=i*length/count, f=sample(s), t=i*tau/count
      const high=side===-1
      const lift=high?7+3.6*Math.sin(t*11)+2*Math.cos(t*17):.1
      const row=i===count?first:[
        at(f,side*10.31,-.09),
        at(f,side*(high?15:11.5),high?.52+r()*1.04:-.31),
        at(f,side*(high?24+r()*3:12.2+r()),lift*.64+r()-.75),
        at(f,side*(high?32+r()*2:13+r()*2),lift-.65-r()*.95),
        at(f,side*(high?37:15+r()*4),-8-r()*6),
        at(f,side*(high?41:22+r()*7),-36-course.height(s)),
      ]
      if(i===0)first=row
      else {
        const colors=[0x9ace36,0x80b829,0x729d2d,0xded7b5,0x8b9ca2]
        for(let j=0;j<5;j++){
          const k=.75+.35*r()
          const color=j===1&&high&&r()<.23?0xc5ba9b:colors[j]
          b.tri(prev[j],row[j],row[j+1],color,k)
          b.tri(prev[j],prev[j+1],row[j+1],color,k*(.7+r()*.36))
        }
        if(high) {
          for(let j=0;j<7;j++){
            const d=11+r()*2.5, a=r()*6.8, y=(d-11)*.19+.07
            const p=at(f,-d,y,a), h=.3+.56*r()
            b.tri(p,at(f,-d-.38,y+h,a-.18),at(f,-d-.8,y,a+.28),j%2?0xa9d634:0x709512)
            if(j%3===0)b.tri(at(f,-d,y+h,a),at(f,-d-.32,y+h+.23,a+.03),at(f,-d-.25,y+h-.16,a+.14),0xffe543)
          }
        }
      }
      prev=row
    }
  }
  for(let i=0;i<52;i++){
    const a=i*tau/52
    island(-320+Math.sin(a)*(735+r()*90),-116+Math.cos(a)*(650+r()*60),72+62*r(),-18+44*r(),0x449c88,0x839493,-35)
  }
  for(const [x,z,size,h] of [
    [127,-305,68,1],[245,-185,160,15],[-188,-448,60,14],[-178,-372,45,-6],
    [-728,-310,60,-10],[-849,-213,146,27],[-455,-601,90,15],[-188,336,84,11],
    [-378,340,110,-3],[146,225,93,-3],
  ])island(x,z,size,h,0x79b249,0xcad1c1,-35)

  const blades=rotor(scene)
  const moving:{mesh:typeof blades,phase:number,rate:number}[]=[]
  function turbine(x:number,z:number,base:number,h:number,yaw:number,radius:number){
    island(x,z,radius,base,0x84b93e,0xcabfaa,-35)
    const axis=dir(x,z,-yaw)
    b.tube([x,base-8,z],[x,base+h,z],1.69,.63,white,12)
    b.tube([x,base+1,z],[x,base+3,z],1.55,1.49,red,12)
    b.tube(at(axis,0,base+h,-1.72),at(axis,0,base+h,3.65),1.28,.86,white,10)
    const mesh=moving.length?blades.clone():blades
    if(mesh!==blades)scene.add(mesh)
    mesh.position.set(...at(axis,0,base+h,-2.28))
    mesh.rotation.order='YXZ'
    mesh.rotation.y=yaw
    moving.push({mesh,phase:r()*tau,rate:.52+.33*r()})
  }
  // Offshore wind farm visible over the crest of the first hairpin.
  turbine(-41,-298,13,31,-.14,45)
  turbine(19,-238,4,33,-.32,30)
  turbine(-116,-326,6,34,.42,55)
  turbine(-226,-263,21,42,1.26,32)
  turbine(-405,-604,17,43,.8,57)
  for(const [s,d,h] of [
    [98,-29,27],[202,-34,35],[314,-28,38],[397,29,38],[516,-28,39],[630,-28,29],
    [773,-33,42],[883,-27,34],[1020,-30,36],[1170,-26,40],[1275,-30,41],
    [1400,29,32],[1595,-29,40],[1730,-34,48],[1895,-29,34],[2020,-28,35],[2207,-29,40],
  ]){
    const f=sample(s),[x,,z]=at(f,d,0),base=course.height(s)+(d<0?10:3)
    turbine(x,z,base,h,Math.atan2(-f.tx,-f.tz)-.47,Math.abs(d)-12)
  }
  // Observation decks and striped windsocks are braking markers at the cliff edge.
  for(const s of [107,362,937,1570,2062]){
    const f=sample(s)
    const [x,,z]=at(f,19,0), y=course.height(s)
    b.tube([x,-35,z],[x,y-1,z],2.1,1.45,0x9fa7b6,8)
    b.tube([x,y-3,z],[x,y-.34,z],2.3,6.8,0xb3c6d6,18)
    b.tube([x,y-.34,z],[x,y,z],6.9,6.9,white,18)
    for(let j=0;j<18;j++){
      const a=j*tau/18
      const p=(t:number,h:number):Point=>[x+6.62*Math.cos(t),y+h,z+6.62*Math.sin(t)]
      b.quad(p(a,0),p(a,1.8),p(a+tau/18,1.8),p(a+tau/18,0),0x54a8d3,.73+.21*Math.sin(a))
      b.tube(p(a,0),p(a,1.89),.08,.08,white,4)
      b.tube(p(a,1.8),p(a+tau/18,1.8),.11,.11,white,4)
    }
    b.box(f,12.3,-.6,0,4,.6,3,0x8e9aaa)
    b.tube(at(f,-12,-1),at(f,-12,8),.13,.07,0xeefaff)
    for(let j=0;j<6;j++){
      const p=(t:number)=>at(f,-12-.72*t,7.8-.053*t*t,t*.26)
      b.tube(p(j),p(j+1),.59-j*.056,.59-(j+1)*.056,j%2?white:0xff5f15)
    }
  }
  b.draw(scene)
  return (time:number)=>{for(const {mesh,phase,rate} of moving)mesh.rotation.z=phase+rate*time}
}
