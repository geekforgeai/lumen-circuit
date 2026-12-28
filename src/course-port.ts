import type { Scene } from 'three'
import { Batch, at, dir, paint, seeded, type Frame, type Point } from './harbor.ts'
import type { Circuit } from './courses.ts'

const orange=0xff6421, steel=0x363155, cream=0xffdec4
const colors=[0xe85224,0x2369dd,0xbe3532,0xffa732,0x26a9be,0x5154b7]

// Corrugation and doors share a texture so a whole stack costs one draw.
function cargoTexture(){
  return paint(1024,256,c=>{
    c.fillStyle='#fff';c.fillRect(0,0,1024,256)
    for(let i=0;i<1024;i+=32){
      c.fillStyle='#b9b6c6';c.fillRect(i,12,16,232)
      c.fillStyle='#d7d2db';c.fillRect(i+15,12,5,232)
    }
    c.strokeStyle='#938ca0';c.lineWidth=7;c.strokeRect(3,3,1018,250)
    for(const x of [14,1002]){
      c.fillStyle='#716d83';c.fillRect(x,2,9,251)
      c.fillStyle='#fff';c.fillRect(x-4,3,7,250)
    }
    for(const x of [32,947]){
      c.fillStyle='#fff';c.fillRect(x,9,46,5)
      c.fillStyle='#484459';c.fillRect(x,14,40,11)
    }
  })
}

function container(batch:Batch,f:Frame,d:number,y:number,a:number,w:number,h:number,l:number,c:number){
  batch.box(f,d,y,a,w,h,l,c)
  for(const width of [w,w,l,l,w,w]){
    const u=width/11
    batch.uv.push(0,0,u,0,u,1,0,1)
  }
}

function crane(b:Batch,x:number,z:number,angle:number){
  const f=dir(x,z,angle)
  const p=(d:number,y:number,a=0)=>at(f,d,y,a)
  b.box(f,0,-4.5,0,34,4.35,38,0x805470)
  b.box(f,0,-1.22,0,34.1,.4,38.1,0xffaf37)
  for(const side of [-1,1]){
    const d=side*12
    b.box(f,d,-4,0,3.4,6.3,16,steel)
    for(const z of [-6,6]){
      b.box(f,d,1,z,1.65,25,2,orange)
      b.box(f,d,3,z,1.68,1.6,2.04,cream)
      b.tube(p(d,13,z),p(0,25,z),.57,.57,orange,4)
    }
    b.box(f,d,24,0,2,2.3,14,orange)
    b.box(f,d,26,0,1.7,16,2.3,orange)
    b.box(f,d,42,0,2.3,1.4,2.7,cream)
    for(const z of [-5,5])for(const end of [-35,23]){
      b.tube(p(d,42),p(end,26,z),.128,.128,steel,4)
    }
  }
  for(const z of [-5.8,5.8])b.box(f,-5,24,z,64,2.2,1.7,orange)
  for(let i=-36;i<=26;i+=6)b.box(f,i,24,0,.62,1,11,orange)
  b.box(f,-7,25,0,13,3.5,8,cream)
  b.box(f,-5,25.4,0,6.7,2.6,8.2,steel)
  for(const d of [-5,5])for(const a of [-4,4])b.tube(p(d,25,a),p(d,15),.082,.082,steel,4)
  b.box(f,0,14,0,12,1,2.8,0xffbd20)
  for(let i=-5;i<=5;i+=2)b.box(f,i,14,0,.8,1,2.82,steel)
}

function freighter(b:Batch,boxes:Batch,f:Frame){
  const p=(x:number,y:number,a:number)=>at(f,x,y,a)
  for(const side of [-1,1]){
    const x=13*side
    for(const [y,h,d,c] of [[-5,4,12,0xb92d20],[-1,9,17,0x2e2f5a],[8,.5,17,cream]]){
      b.box(f,x*.5,y,0,13,h,123,c)
      b.quad(p(x,y,61.5),p(x,y+h,61.5),p(0,y+h,61.5+d),p(0,y,61.5+d),c,side<0?.7:.92)
    }
    b.tube(p(x,7,48),p(x,3,56),.3,.3,cream)
  }
  b.box(f,0,8.5,-47,19,10,16,cream)
  b.box(f,0,18,-47,26,3,10,cream)
  b.box(f,0,19,-47,26.2,1.5,10.2,steel)
  b.box(f,0,21,-47,26.5,.5,10,cream)
  b.box(f,-4,21,-47,4,4,4,orange)
  b.tube(p(0,20,-47),p(0,32,-47),.35,.12,cream)
  for(const h of [24,27,30])b.box(f,0,h,-47,7,.18,.18,cream)
  for(let i=0;i<8;i++)for(let j=0;j<3;j++)for(let k=0;k<2+(i+j)%3;k++){
    container(boxes,f,-8+8*j,8.5+3*k,-29+i*11,7.8,3,10.6,colors[(i+j*2+k)%6])
  }
}

// Solid wall between the lanes is identical to the non-driveable interval
// in the race simulation. The right lane cuts the inside of the first turn.
function split(b:Batch,boxes:Batch,shadow:Batch,track:Circuit){
  const {start,end,left,right}=track.divider!
  const stop=166, centre=(left+right)/2
  const f=track.sample(start)
  for(let j=0;j<3;j++){
    const a=j*12+6
    for(const side of [centre,11.96]){
      for(let h=0;h<2;h++)container(boxes,f,side,2.9*h,a,right-left,2.88,12,colors[(j+h+1)%6])
    }
    for(let k=0;k<4;k++){
      container(boxes,f,7.2,5.8,a-4.5+3*k,11.3,2.9,3,k%2?0x2469de:0xe74723)
      b.box(f,6.6,5.66,a-4.5+3*k,2.9,.14,.26,0xffef8b)
    }
    for(const d of [right+.09,9.88]){
      b.box(f,d,.08,a,.16,.13,12,0xffc24e)
      b.box(f,d,5.58,a,.15,.22,12,0xffaf26)
    }
  }
  shadow.quad(at(f,right,.017,-.5),at(f,10,.017,-.5),at(f,10,.017,stop-start),at(f,right,.017,stop-start),0x151335)
  for(let j=0;j<5;j++){
    b.box(f,centre,.05+j*.94,-.15,right-left,.92,.32,j%2?steel:0xffb20e)
  }
  // Paired outward chevrons show that the covered lane can be entered.
  b.box(f,centre,1.34,-.34,right-left,1.25,.12,steel)
  for(const side of [-1,1])for(const h of [-1,1]){
    const p=(d:number,y:number)=>at(f,centre+side*d,1.97+y*h,-.41)
    b.quad(p(.06,.52),p(.33,.52),p(.71,0),p(.44,0),0xffec67)
  }
  for(const d of [-3.6,6.56]){
    // The fork is signalled on the asphalt before the central pier.
    for(const a of [-21,-17,-13])for(const side of [-1,1]){
      const p=(x:number,z:number)=>at(f,d+x*side,.029,a+z)
      b.quad(p(0,0),p(1.18,-1),p(1.18,-.29),p(0,.71),0xfff3dc)
    }
  }
  for(let s=stop;s<end;s+=2){
    const p=track.sample(s),q=track.sample(Math.min(end,s+2))
    for(const d of [left,right]){
      b.quad(at(p,d,0),at(q,d,0),at(q,d,1.08),at(p,d,1.08),s%4?0xffb32a:steel)
      const edge=d===left?d-.018:d+.018
      b.quad(at(p,edge,.8),at(q,edge,.8),at(q,edge,.92),at(p,edge,.92),0xffffcc)
    }
    b.quad(at(p,left,1.08),at(q,left,1.08),at(q,right,1.08),at(p,right,1.08),0xe2822b)
  }
  b.box(track.sample(end),centre,0,0,right-left,1.08,.14,0xffab23)
}

export function portScene(scene:Scene,track:Circuit){
  const b=new Batch(), boxes=new Batch(), shadow=new Batch(), r=seeded()
  split(b,boxes,shadow,track)
  freighter(b,boxes,dir(-107,-215,2.86))
  freighter(b,boxes,dir(807,-260,.3))
  freighter(b,boxes,dir(355,310,1.9))
  // Quays below the box stacks follow the road instead of filling the bay.
  for(const [s,n,side] of [
    [20,12,1],[198,20,1],[343,9,-1],[455,14,1],[642,9,1],[721,7,-1],[874,16,1],
    [1060,7,-1],[1190,17,1],[1460,7,-1],[1550,10,1],[1790,10,-1],[1990,13,1],[2160,10,1],
  ]){
    for(let i=0;i<n;i++){
      const f=track.sample(s+i*11.8)
      b.box(f,side*31,-4.5,0,42,4.3,23,0x7e7180)
      const count=1+Math.floor(r()*4)
      for(let h=0;h<count;h++) {
        container(boxes,f,side*(15.4+.25*r()),2.96*h-.2,0,3.7,2.95,11.65,colors[Math.floor(r()*6)])
      }
    }
  }
  for(const [x,z,angle] of [
    [39,-156,0],[34,-75,0],[52,52,0],[-62,-347,0],[44,-358,0],[128,-350,0],
    [-92,90,-.24],[-124,181,-.28],
    [396,-315,0],[493,-454,.33],[584,-464,.26],[631,-288,0],[630,-176,0],
    [353,-145,.22],[533,70,0],[175,196,Math.PI/2],[27,225,Math.PI/2],
  ])crane(b,x,z,angle)
  for(let i=0;i<61;i++){
    const a=i*2*Math.PI/61, h=9+r()*28
    const f=dir(347+Math.sin(a)*695,-175+Math.cos(a)*598,a)
    b.box(f,0,-4,0,22+r()*54,h,16,0x76506e)
    if(i%3===0){
      b.box(f,4,h-4,0,3,h,3,0xac5c65)
      b.box(f,4,2*h-4,0,3.1,1,3.1,cream)
    }
  }
  b.draw(scene)
  boxes.draw(scene,cargoTexture())
  const shade=shadow.draw(scene)
  Object.assign(shade.material,{transparent:true,opacity:.65,depthWrite:false,forceSinglePass:true})
}
