import * as T from 'three'
import {Batch,dir,at,paint,seeded,type Point} from './harbor.ts'
import type {Circuit} from './courses.ts'
import {survey,type Random} from './course-masonry.ts'

const tau=2*Math.PI

// Broad, windswept tufts, layered to give the bonsai pines their silhouette.
export function pine(b:Batch,p:Point,size:number,r:Random,red=false){
  const f={...dir(p[0],p[2],r()*tau),y:p[1]}
  const q=(x:number,y:number,z:number)=>at(f,x*size,y*size,z*size)
  const trunk=0x70442c
  b.tube(q(0,-.17,0),q(.23,.91,0),size*.067,size*.02,trunk,4)
  for(let i=0;i<3;i++){
    const side=i%2?-.3:.36
    const x=i===2?.18:side,y=.47+i*.24,z=i===2?-.03:i*.195
    const base=q(x,y,z),tip=q(x,y+.135,z)
    const w=size*(i===2?.35:.32)
    if(i<2)b.tube(q(.1,.39,0),base,size*.043,size*.023,trunk,4)
    b.tube(q(x,y-.018,z),tip,w*.51,w,red?0xb02818:0x247656,6)
    b.tube(tip,q(x,y+.26,z),w,w*.56,red?0xff6524:0x88c63d,6)
  }
}

// Six bands of fractured granite. The upper outline and grass rim agree
// with the flat landmark pedestal; the lower faces break into scree.
export function crag(b:Batch,p:Point,radius:number,base:number,r:Random,tall=false){
  const [x,y,z]=p
  const n=tall?14:9
  const section:Point[][]=[]
  const offset=r()*tau
  for(let i=0;i<n;i++){
    const a=i*tau/n+offset
    const scale=.80+r()*.20,shift=r()*.17
    const q=(u:number,h:number):Point=>[
      x+radius*u*scale*Math.cos(a),base+(y-base)*h,z+radius*u*scale*Math.sin(a)]
    const cap=tall?.45:.09+r()*.17
    section.push([q(1,0),q(.84,.26+shift),q(.68,.49+shift),q(.56,.70+shift),
      q(cap+.12,.873+shift*.42),q(cap,1)])
  }
  for(let i=0;i<n;i++){
    const a=section[i],c=section[(i+1)%n]
    const sun=Math.cos(i*tau/n+offset+1.7)
    const deep=tall?0x557997:0x649cc3
    const stone=sun>.08?0xf1c884:0x9faab3
    for(let k=0;k<5;k++){
      const tone=k===4?0x6da933:k<=1?deep:stone
      const light=.8+.26*sun+r()*.14
      b.tri(a[k],c[k],a[k+1],tone,light)
      b.tri(c[k],c[k+1],a[k+1],k===3&&i%4===2?0x4f9634:tone,light*(i%3===0?.61:.87))
    }
    b.tri(a[5],c[5],p,0x9aca36)
    if(tall && i%4===1)pine(b,a[5],radius*.14,r)
    if(i%3===0){
      const [u,v,w]=a[3]
      b.tube([u,v-2,w],[u,v+1,w],radius*.1,radius*.128,0x56892b,5)
      b.tube([u,v+.82,w],[u,v+2.3,w],radius*.128,radius*.05,0x90b54b,5)
    }
  }
}

export function peaks(scene:T.Scene,route:Circuit,highlands=false){
  const b=new Batch(),r=seeded()
  const {front,back,left,right,clear}=survey(route)
  const floor=highlands?-235:-122
  const stride=highlands?138:160
  for(let i=left-525;i<right+525;i+=stride){
    for(let j=front-545;j<back+525;j+=stride){
      const x=i+r()*88,z=j+r()*92
      if(!highlands && Math.abs(x)<240 && z>-525 && z<120)continue
      const radius=33+r()*63
      if(!clear(dir(x,z,0),radius+3))continue
      const y=highlands?42+154*r():r()*105-14
      crag(b,[x,y,z],radius,floor,r)
      if(r()>.4)pine(b,[x,y,z],12+r()*7,r)
    }
  }
  b.draw(scene)
}

// Camera-facing cloud banks, all in one transparent draw. Heights stay
// below the local roads. Parallax makes the depth of the jump legible.
export function cloudSea(scene:T.Scene,route:Circuit,highlands=false){
  const r=seeded(),bank=new Batch()
  const floor=highlands?-232:-114
  const y=highlands?-127:-48
  const {front,back,left,right}=survey(route)
  const tex=paint(768,384,c=>{
    for(let k=0;k<4;k++)for(let i=0;i<105;i++){
      const t=r()*2-1
      const x=384+267*t
      const h=156-Math.abs(t)*95+36*Math.sin(t*5)
      const v=306-r()*h-k*12
      const d=12+r()*64
      const colour=c.createRadialGradient(x-d*.15,v-d*.27,0,x,v,d)
      colour.addColorStop(0,k===3?'#fefeff':'#c2dfff')
      colour.addColorStop(.61,k===3?'#f7feffe7':'#d0e7ffeb')
      colour.addColorStop(.82,k===3?'#e8f6ffde':'#c6dffcb3')
      colour.addColorStop(1,'#c5deff00')
      c.fillStyle=colour
      c.fillRect(x-d,v-d,d*2,d*2)
    }
    c.globalCompositeOperation='destination-in'
    const mask=c.createLinearGradient(0,249,0,384)
    mask.addColorStop(0,'white');mask.addColorStop(1,'#ffffff00')
    c.fillStyle=mask;c.fillRect(0,0,768,384)
  })
  const widths:number[]=[]
  const stride=highlands?155:114
  for(let x=left-400;x<=right+400;x+=stride)for(let z=front-405;z<=back+400;z+=stride){
    const width=215+r()*136
    const p:Point=[x+75*r(),y+9*r()-width*.225,z+79*r()]
    bank.quad(p,p,p,p,highlands?0xe8fcff:0xffffff)
    bank.uv.push(0,0,1,0,1,1,0,1)
    widths.push(width,width,width,width)
  }
  const mesh=bank.draw(scene,tex)
  tex.wrapS=tex.wrapT=T.ClampToEdgeWrapping
  mesh.geometry.setAttribute('width',new T.Float32BufferAttribute(widths,1))
  Object.assign(mesh.material,{transparent:true,depthWrite:false,forceSinglePass:true,opacity:highlands?.68:.95})
  mesh.material.onBeforeCompile=shader=>{
    shader.vertexShader='attribute float width; varying float level;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      vec3 right=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0]));
      vec3 transformed=position+width*((uv.x-.5)*right+vec3(0.,(uv.y-.5)*.5,0.));
      level=transformed.y;`)
    shader.fragmentShader='varying float level;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      diffuseColor.a*=smoothstep(${floor}.0,${floor+26}.0,level);`)
  }
  const clouds=paint(512,512,c=>{
    c.fillStyle='#acd5fa'
    c.fillRect(0,0,512,512)
    // Repeat around both edges for a seamless horizon below the cloud banks.
    for(let i=0;i<132;i++){
      const x=r()*512,y=r()*512,d=24+r()*56
      for(const u of [x,x<256?x+512:x-512])for(const v of [y,y<256?y+512:y-512]){
        if(u+d<0||v+d<0||u-d>512||v-d>512)continue
        const g=c.createRadialGradient(u-d*.2,v-d*.24,0,u,v,d)
        g.addColorStop(0,'#ffffff')
        g.addColorStop(.56,'#edf7ffed')
        g.addColorStop(.85,'#ccedffc4')
        g.addColorStop(1,'#cceeff00')
        c.fillStyle=g
        c.fillRect(u-d,v-d,d*2,d*2)
      }
    }
  })
  clouds.repeat.set(11,13)
  const base=new T.Mesh(new T.PlaneGeometry(4400,5000),new T.MeshBasicMaterial({map:clouds,color:highlands?0x71a8c1:0xffffff}))
  base.position.set((left+right)/2,floor,(front+back)/2)
  base.rotation.x=-Math.PI/2
  scene.add(base)
}
