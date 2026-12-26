import * as T from 'three'
import { at, Batch, dir, paint, seeded, type Frame, type Point } from './harbor.ts'
import type { Circuit } from './courses.ts'
import { frontage, survey } from './course-masonry.ts'

const tau=Math.PI*2
const snow=0xf8fbff, ice=0xabcaf5, cliff=0x516685
const red=0xed273c, steel=0x323f62, water=-34
const villages=[68,344,1310,1688,2220,2616,3096,3383]
const villageSide=(s:number,length:number)=>Math.cos(tau*3*s/length+.69)>0?-1:1

// Steep, snow-capped spurs. Sharp ridges catch the warm first light on just
// one side, and the snow line drops into the gullies between them.
function peak(b:Batch,x:number,z:number,h:number,r:number,random:()=>number,horizon=false){
  const n=horizon?38:19, ring:Point[][]=[]
  const low=horizon?-150:water,lean=.24*random()
  const tip:Point=[x-r*lean,h,z+r*.05]
  const phase=tau*random()
  for(let i=0;i<n;i++){
    const a=i*tau/n+phase, rise=(i%2?.47:.3)+.22*random()
    const radius=r*(.68+.31*random())
    const p=(u:number,v:number):Point=>[x+Math.cos(a)*u*radius-r*lean*v,
      low+(h-low)*v,z+Math.sin(a)*u*radius+r*.05*v]
    ring.push([p(1,0),p(.75,.17+random()*.09),p(.52,rise),p(.27,.62+random()*.18),p(.11,.79+random()*.1)])
  }
  for(let i=0;i<n;i++){
    const a=ring[i],c=ring[(i+1)%n]
    const sun=Math.cos(i*tau/n+phase+1.9)
    const shade=.87+.14*sun
    for(let j=0;j<4;j++){
      const frost=sun>.36?snow:0xc7e1ff
      const stone=horizon?0x7eade1:0x6c8fbc
      const tint=j===3||j===2&&i%4?frost:j<1?0x84b2ed:stone
      b.tri(a[j],c[j],a[j+1],tint,shade)
      b.tri(a[j+1],c[j],c[j+1],j===2&&i%3===0?stone:tint,shade*(i%2===0?.69:1.08))
    }
    b.tri(a[4],c[4],tip,sun>.69?0xffdda3:sun>-.2?snow:0xb3cefa,i%2?.9:1.06)
  }
}

// Keep the distant Alps on the same horizon through every switchback.
// Near crags, firs and the cableway all have normal world-space parallax.
function range(scene:T.Scene,random:()=>number){
  const b=new Batch()
  for(let i=0;i<30;i++){
    const a=tau*i/30
    const h=64+random()*107+(i%5===0?87:0)
    peak(b,944*Math.sin(a),-944*Math.cos(a),h,227+random()*214,random,true)
  }
  const mesh=b.draw(scene)
  mesh.frustumCulled=false
  mesh.material.fog=false
  mesh.material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',
      'vec3 transformed=position+cameraPosition;')
  }
}

// Render a pair of crossed, cutout boughs per fir, with three different
// snow loads on a single texture. This leaves the high alpine horizon open.
function needles(){
  const random=seeded()
  return paint(768,512,c=>{
    for(let i=0;i<3;i++){
      const x=i*256+128
      c.fillStyle='#37405d';c.fillRect(x-5,306,10,202)
      for(let j=10;j>=0;j--){
        const y=4+37*j, radius=13+8.9*j+random()*18
        for(const side of [-1,1]){
          const edge=radius*(.87+random()*.13)
          const depth=48+random()*28
          for(let k=0;k<4;k++){
            c.fillStyle=['#142f4c','#23607a','#79a0da',side<0?'#f7fbff':'#d3e6ff'][k]
            const w=edge*(1-.045*k)
            const d=depth*(k===3?.54:k===2?.81:1)
            c.beginPath()
            c.moveTo(x,y)
            c.quadraticCurveTo(x+w*.47*side,y+d*.86,x+w*side,y+d)
            for(let branch=12;branch>=0;branch--){
              const t=branch/13
              const v=y+d*(.42+.76*t)+21+random()*18-7*k+(k>1?i*4:0)
              c.lineTo(x+(w*t+random()*9)*side,v)
              c.lineTo(x+w*t*side,v-(k<2?11:5))
            }
            c.lineTo(x,y+22)
            c.fill()
          }
        }
      }
    }
  })
}
function fir(b:Batch,p:Point,h:number,random:()=>number){
  const angle=random()*tau
  const u=Math.floor(random()*3)/3
  for(const a of [angle,angle+Math.PI/2]){
    const corner=(side:number,y:number):Point=>[p[0]+Math.sin(a)*h*.3*side,p[1]+y,p[2]+Math.cos(a)*h*.3*side]
    b.quad(corner(-1,-.75),corner(1,-.75),corner(1,h),corner(-1,h),snow)
    b.uv.push(u,0,u+1/3,0,u+1/3,1,u,1)
  }
}

function foothills(b:Batch,trees:Batch,route:Circuit,random:()=>number){
  const {left,right,back,front,clear}=survey(route)
  for(let x=left-110;x<=right+140;x+=132){
    for(let z=front-98;z<=back+162;z+=135){
      const r=58+random()*68
      const f=dir(x+random()*51,z+random()*53,0)
      if(clear(f,r*1.16))peak(b,f.x,f.z,14+random()*54,r,random)
    }
  }
  const cut=route.shortcut!
  // Wooded ledges alongside the cableway.
  for(let t=10;t<cut.length;t+=25){
    const f=cut.sample(t)
    const x=65+19*Math.sin(t*.045)
    const p=at(f,x,0),h=3+15*random()
    if(!clear(dir(p[0],p[2],0),25))continue
    const g=dir(p[0],p[2],t*.25)
    b.tube(at(g,0,water-2),at(g,0,h),21,13,0x7592b1)
    b.tube(at(g,0,h-4),at(g,0,h+1),14.4,13,snow)
    for(let i=0;i<7;i++){
      fir(trees,at(g,8*Math.cos(t+i),h,8*Math.sin(t+i)),9+random()*9,random)
    }
  }
}

// A shelf of cut stone on one side gives way to the valley on the other.
// Leave the inside of the shortcut fork clear for the portal and viaduct.
function banks(b:Batch,trees:Batch,track:Circuit,random:()=>number){
  const shortcut=track.shortcut!
  const n=Math.ceil(track.length/5.2)
  for(const side of [-1,1]){
    let first:Point[]=[],prev:Point[]=[]
    const open=(s:number)=>side===shortcut.side&&s>shortcut.start-28&&s<shortcut.end+29
    for(let i=0;i<=n;i++){
      const s=i*track.length/n, a=tau*i/n, f=track.sample(s)
      const village=villages.some(t=>s>t-23&&s<t+83&&side===villageSide(t,track.length))
      const level=village?-.45:side*Math.cos(3*a+.69)+.65*Math.cos(7*a+.1)
      const rise=Math.min(1,Math.max(0,level+.06)),h=rise*(9+6*random())
      const foot=.25+random()*.75
      const row=i===n?first:[
        at(f,10.36*side,-.14),at(f,13.6*side,foot),at(f,16*side,.68+random()),
        at(f,(18+3*random())*side,h*(.35+.5*random())+.36),at(f,(22+2*random())*side,h+.5),
        at(f,29*side,h*.69-.4),at(f,37*side,water-2-(f.y??0)),
      ]
      if(i===0)first=row
      else if(!open(s)&&!open(s-track.length/n)){
        for(let j=0;j<6;j++){
          const tint=j===5?cliff:j===2&&rise>.28?0x7992b8:j===3&&rise>.3?ice:snow
          const light=.83+.2*random()
          b.tri(prev[j],row[j],row[j+1],tint,light)
          b.tri(prev[j],row[j+1],prev[j+1],tint,light*(j<2?.95:.75))
        }
      }
      prev=row
      if(i===n||open(s))continue
      if(!village&&(level>-.28||random()<.16)){
        if(i%3&&rise>.1)fir(trees,row[2],5+8*random(),random)
        fir(trees,row[4],7+13*random(),random)
        if(rise>.25)fir(trees,row[5],10+14*random(),random)
      }
      if(i%5===0){
        b.box(f,10.71*side,0,0,.14,2.5,.14,0xff5623)
        for(const y of [1.38,2.02])b.box(f,10.71*side,y,0,.151,.23,.151,snow)
      }
    }
  }
}

// One train of red gondolas each way, sliding along the same parabolic
// cables. Their shared mesh moves in the vertex shader without draw calls
// per cabin or CPU-side per-frame geometry rebuilds.
function cableway(scene:T.Scene,b:Batch,f:Frame){
  const cars=new Batch(),offsets:number[]=[]
  const span=210,droop=13
  const p=(x:number,y:number,z:number)=>at(f,x,y+droop*(x/span)**2,z)
  for(const side of [-1,1]){
    const d=side*span
    b.box(f,d,-115,0,2.6,127,2.6,steel)
    b.box(f,d,12.9,0,2.3,1,15,steel)
    b.box(f,d,3,0,16,10,11,0xe5edf4)
    b.box(f,d,5,0,16.2,5.4,11.2,steel)
    b.box(f,d,12.8,0,17,.86,12,red)
    b.box(f,d,13.7,0,17.2,.52,12,snow)
    const z=side*4
    for(let j=0;j<28;j++){
      const start=span*(j/14-1)
      b.tube(p(start,0,z),p(start+span/14,0,z),.095,.095,steel,4)
    }
    for(let j=0;j<5;j++){
      const g=dir(0,0,0)
      cars.box(g,0,-2.1,z,.22,2.1,.22,steel)
      cars.box(g,0,-5.9,z,3.5,3.84,2.9,red)
      cars.box(g,0,-4.84,z,3.56,2.17,2.97,0x163164)
      cars.box(g,0,-3.1,z,3.58,.23,2.99,0x75bdea)
      for(const x of [-1.72,0,1.72])cars.box(g,x,-4.84,z,.16,2.2,3.04,red)
      cars.box(g,0,-5.55,z,3.55,.15,3,0xffb35d)
      while(offsets.length<cars.pos.length/3)offsets.push(side*(1+j/5+.03*side))
    }
  }
  const mesh=cars.draw(scene),time={value:0}
  mesh.frustumCulled=false
  mesh.position.set(f.x,f.y??0,f.z)
  mesh.rotation.y=Math.atan2(-f.tx,-f.tz)
  mesh.geometry.setAttribute('phase',new T.Float32BufferAttribute(offsets,1))
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.travel=time
    shader.vertexShader='attribute float phase; uniform float travel;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`
        float x=fract(abs(phase)+travel*sign(phase))*2.-1.;
        vec3 transformed=position+vec3(x*${span}.0,x*x*${droop}.0,0.);
      `)
  }
  return (seconds:number)=>{time.value=seconds*.013}
}

// The warm lamps, chamfered profile and snow cap identify the narrow option
// from the main racing line. All wall samples follow the shortcut's grade.
function snowshed(b:Batch,track:Circuit){
  const c=track.shortcut!
  let start=16
  for(;start<c.length-45;start+=2){
    const g=c.sample(start)
    let clear=true
    for(let s=c.start;s<c.end;s+=2){
      const f=track.sample(s)
      if((f.x-g.x)**2+(f.z-g.z)**2<17**2){clear=false;break}
    }
    if(clear)break
  }
  const half=c.width/2+.6
  const n=5
  for(let j=0;j<=n;j++){
    const f=c.sample(start+4*j),next=c.sample(start+4*(j+1))
    for(const side of [-1,1]){
      const inside=[[half,-1],[half,4.4],[half-1.45,5.84],[0,5.84]]
      const outside=[[half+1.2,-1],[half+1.2,4.79],[half-.95,6.93],[0,6.93]]
      const points=(v:number[],frame:Frame=f)=>at(frame,v[0]*side,v[1])
      for(let i=0;i<3;i++){
        const a=points(inside[i]),p=points(inside[i+1]),q=points(outside[i+1]),r=points(outside[i])
        if(j===0||j===n)b.quad(a,p,q,r,0xa3b3c8)
        if(j===n)continue
        b.quad(a,p,points(inside[i+1],next),points(inside[i],next),0x495577)
        b.quad(r,q,points(outside[i+1],next),points(outside[i],next),i>0?snow:cliff)
      }
      if(j<n){
        b.box(f,side*1.53,5.65,1.75,1.44,.13,.72,0xffb039)
        b.box(f,side*1.53,5.63,1.75,1.27,.05,.58,0xfff8ce)
        b.box(f,side*2,6.83,2,4,.63+.24*Math.sin(j*1.1),4.2,snow)
        b.box(f,side*(half+.53),-.86,0,1.34,5.4,.3,0x8b9db9)
      }
    }
  }
}

function viaduct(b:Batch,track:Circuit){
  const c=track.shortcut!
  const arches=Math.max(1,Math.round(c.length/95))
  for(let j=0;j<=arches;j++){
    const t=c.length*j/arches,g=c.sample(t)
    const low=water-(g.y??0)-1
    b.box(g,0,low,0,c.width+.4,-low-6,4.8,0x7592bb)
    b.box(g,0,-6.6,0,c.width+1.2,.97,5.44,0xb3d4f4)
    // Above the valley, carry the red truss through to three open steel
    // gantries. Keep both the driver's view and the camera path free.
    if(j>0&&j<arches){
      for(const side of [-1,1]){
        const x=side*(c.width/2+.64)
        b.box(g,x,-.7,0,.65,7.8,.8,red)
        b.tube(at(g,x,4.2),at(g,x*.44,6.6),.26,.26,red,4)
        for(const sign of [-1,1]){
          const k=c.sample(t+14*sign)
          b.tube(at(g,x,6.86),at(k,x,.16),.26,.26,0xff4a49,5)
          for(let segment=1;segment<=3;segment++){
            const brace=c.sample(t+3.5*sign*segment)
            b.tube(at(brace,x,.25),at(brace,x,6.85-1.67*segment),.16,.16,red,4)
          }
        }
      }
      b.box(g,0,6.44,0,c.width+1.91,.67,.8,red)
      b.box(g,0,7.11,0,c.width+1.96,.19,.84,snow)
    }
    if(j===arches)break
    for(let i=0;i<16;i++){
      const next=c.sample(t+(i+1)*c.length/arches/16)
      const f=c.sample(t+i*c.length/arches/16)
      const y=(k:number)=>-2.32-3.5*((k-8)/8)**2
      for(const side of [-1,1]){
        const x=side*(c.width/2+.26)
        const a=at(f,x,y(i)),p=at(next,x,y(i+1)),q=at(f,x,-.57),r=at(next,x,-.57)
        b.tube(a,p,.44,.44,red,6)
        b.tube(q,r,.47,.47,0xff4957,6)
        b.tube(i%2?a:q,i%2?r:p,.25,.25,0xed2135,4)
        if(i%2===0)b.tube(a,q,.22,.22,red,4)
        b.quad(at(f,x,-.18),at(next,x,-.18),at(next,x,-.72),at(f,x,-.72),red)
      }
    }
  }
}

function lodges(b:Batch,route:Circuit){
  const {clear}=survey(route)
  for(const site of villages){
    const side=villageSide(site,route.length)
    for(let i=0;i<3;i++){
      const f=frontage(route.sample(site+i*30),side*35,i===1?4:0)
      if(!clear(f,17))continue
      const h=i===1?10:6
      const low=water-(f.y??0)
      b.tube(at(f,0,low),at(f,0,.3),16,12,0x6578a0)
      b.tube(at(f,0,.3),at(f,0,1),12.1,12,snow)
      b.box(f,0,1,0,15,h-1,12,i%2?0xc25945:0x995251)
      for(const end of [-1,1]){
        b.tri(at(f,-7.5,h,end*6),at(f,7.5,h,end*6),at(f,0,h+5.31,end*6),red)
        for(let y=2.4;y<h;y+=4){
          for(let x=-6;x<=6;x+=3){
            b.box(f,x,y,6*end,1.86,1.92,.25,steel)
            b.box(f,x,y+.14,6*end,1.55,1.64,.31,0xffdd87)
          }
          b.box(f,0,y-.46,6*end,15.84,.33,2.34,snow)
        }
      }
      for(const side of [-1,1]){
        const eave=side*9
        b.quad(at(f,0,h+5.46,-7.22),at(f,0,h+5.46,7.22),at(f,eave,h-.13,7.22),at(f,eave,h-.13,-7.22),
          side<0?snow:ice)
        b.box(f,eave,h-.57,0,.18,.49,14.47,snow)
      }
      b.box(f,4,h+1.6,3,1.8,3.1,1.8,steel)
      b.box(f,4,h+4.68,3,2.1,.53,2.1,snow)
    }
  }
}

export function frostScene(scene:T.Scene,route:Circuit){
  const b=new Batch(),trees=new Batch(),random=seeded()
  range(scene,random)
  banks(b,trees,route,random)
  foothills(b,trees,route,random)
  snowshed(b,route)
  viaduct(b,route)
  lodges(b,route)
  const c=route.shortcut!
  const base=c.sample(c.length*.55)
  const animate=cableway(scene,b,{...dir(base.x,base.z,.25),y:35})
  const lift=cableway(scene,b,{...dir(-8,-113,-.17),y:46})
  const forest=trees.draw(scene,needles())
  forest.material.alphaTest=.45
  b.draw(scene)
  return (seconds:number)=>{animate(seconds);lift(seconds+3)}
}
