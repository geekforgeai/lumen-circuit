import type { Scene } from 'three'
import { Batch, at, dir, paint, type Frame, type Point } from './harbor.ts'
import type { Circuit } from './courses.ts'

export type Painter=CanvasRenderingContext2D
export type Random=()=>number

// Buildings face the driver's side of the road. Forward is into the building.
export function frontage(f:Frame,d:number,y=0):Frame{
  const [x,h,z]=at(f,d,y)
  return {x,z,y:h,tx:-f.tz*Math.sign(d),tz:f.tx*Math.sign(d)}
}

// Bake cool contact shade at the bottom of walls and market stalls. This
// also grounds the foliage cutouts without a shadow-map pass on mobile.
export function shadeBases(b:Batch){
  for(let i=0;i<b.rgb.length;i+=3){
    const y=b.pos[i+1]
    if(y>5||y<-.8)continue
    const t=Math.max(0,1-y/5)
    b.rgb[i]*=1-.35*t
    b.rgb[i+1]*=1-.28*t
    b.rgb[i+2]*=1-.14*t
  }
}

// Test the whole footprint against BOTH ribbons, including the returning leg
// of a hairpin. These towns are flat, so a horizontal clearance test suffices.
export function survey(route:Circuit){
  const lanes:{x:number,z:number,r:number}[]=[]
  const cut=route.shortcut!
  for(let s=0;s<route.length;s+=3){
    const {x,z}=route.sample(s)
    lanes.push({x,z,r:route.halfWidth+.65})
  }
  for(let s=0;s<cut.length;s+=2){
    const {x,z}=cut.sample(s)
    lanes.push({x,z,r:cut.width/2+.65})
  }
  function clear(f:Frame,radius:number){
    for(const p of lanes){
      const dx=f.x-p.x,dz=f.z-p.z,R=radius+p.r
      if(dx*dx+dz*dz<R*R)return false
    }
    return true
  }
  const x=lanes.map(v=>v.x),z=lanes.map(v=>v.z)
  return {clear,left:Math.min(...x),right:Math.max(...x),front:Math.min(...z),back:Math.max(...z)}
}

// Pack four painted motifs into one draw call, including the opaque and
// cutout parts of the architecture. Reserve a gutter around each tile.
export class Atlas extends Batch {
  tile(id:number,a:Point,b:Point,c:Point,d:Point,light=1,tint=0xffffff){
    this.quad(a,b,c,d,tint,light)
    const u=(id%2)*.5+.004,v=(id<2?.5:0)+.004
    this.uv.push(u,v,u+.492,v,u+.492,v+.492,u,v+.492)
  }
  card(id:number,p:Point,w:number,h:number,angle:number,light=1){
    const f={...dir(p[0],p[2],angle),y:p[1]}
    this.tile(id,at(f,-w/2,0),at(f,w/2,0),at(f,w/2,h),at(f,-w/2,h),light)
  }
  finish(scene:Scene,tiles:((c:Painter)=>void)[]){
    const mesh=this.draw(scene,paint(1024,1024,c=>{
      tiles.forEach((draw,i)=>{
        c.save()
        c.translate((i%2)*512+4,(i<2?0:512)+4)
        c.beginPath()
        c.rect(0,0,504,504)
        c.clip()
        draw(c)
        c.restore()
      })
    }))
    mesh.material.alphaTest=.45
  }
}

// A low-cost shadow pass for repeated trees, pergolas and arches.
export class Shade extends Batch {
  strip(f:Frame,left:number,right:number,near:number,far:number,skew=0,leaves=false){
    const p=(x:number,z:number)=>at(f,x,.015,z)
    this.quad(p(left,near),p(right,near+skew),p(right,far+skew),p(left,far),0x241633)
    const s=leaves?1:.02
    this.uv.push(0,0,s,0,s,s,0,s)
  }
  finish(scene:Scene,r:Random){
    const mesh=this.draw(scene,paint(128,128,c=>{
      c.fillStyle='#fff'
      c.fillRect(0,121,6,7)
      for(let i=0;i<560;i++){
        const a=r()*Math.PI*2,d=Math.sqrt(r())*52
        c.beginPath()
        c.arc(64+d*Math.cos(a),65+d*Math.sin(a),2+r()*6,0,Math.PI*2)
        c.fill()
      }
    }))
    Object.assign(mesh.material,{transparent:true,opacity:.25,depthWrite:false,forceSinglePass:true})
  }
}
