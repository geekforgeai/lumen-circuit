import type { Scene } from 'three'
import { Batch, at, dir, islandBuilder, seeded, type Frame, type Point } from './harbor.ts'
import type { Circuit } from './courses.ts'
import { Atlas, Shade, survey, type Painter, type Random } from './course-masonry.ts'

const tau=2*Math.PI,wood=0x623548,tile=0x383550,vermillion=0xe23936,gold=0xffc16a

function flower(c:Painter,x:number,y:number,size:number,color:string){
  c.beginPath()
  for(let i=0;i<5;i++){
    const a=i*tau/5
    c.moveTo(x,y)
    c.ellipse(x+size*.5*Math.cos(a),y+size*.5*Math.sin(a),size*.52,size*.33,a,0,tau)
  }
  c.fillStyle=color
  c.fill()
  c.beginPath()
  c.arc(x,y,size*.23,0,tau)
  c.fillStyle='#ffbd51'
  c.fill()
}

// The overhanging branches pass close to the camera. Paint clustered blooms at
// three sizes, including a falling edge where light gets through the canopy.
function blossom(c:Painter,r:Random,pale=false){
  const colors=pale?['#b04a82','#e56ba3','#ff9bc4','#ffc7dc','#ffe6e7','#fffbec']:
    ['#7b315f','#b63772','#e45186','#ff85b3','#ffb7c9','#ffe3e4']
  const clumps:Point[]=[[250,218,101],[180,271,92],[310,300,92]]
  for(let i=0;i<16;i++){
    const a=i*tau/16,d=120+29*r()
    clumps.push([251+d*Math.cos(a),260+d*Math.sin(a),61+25*r()])
  }
  clumps.sort((a,b)=>b[1]-a[1])
  for(const [cx,cy,radius] of clumps){
    c.fillStyle=colors[1]
    c.beginPath()
    c.arc(cx,cy,radius*.79,0,tau)
    c.fill()
    for(let i=0;i<215;i++){
      const a=r()*tau,d=Math.sqrt(r()),x=Math.cos(a)*d,y=Math.sin(a)*d
      const lum=3.8-1.3*y-.81*x-cy/140+r()*1.8
      const tone=colors[Math.max(0,Math.min(5,Math.floor(lum)))]
      const u=cx+radius*x,v=cy+radius*y
      if(i>=197)flower(c,u,v,5+r()*8,tone)
      else{
        c.fillStyle=tone
        c.beginPath()
        c.ellipse(u,v,4+r()*10,4+r()*5,a,0,tau)
        c.fill()
      }
    }
  }
}

function lantern(c:Painter){
  c.beginPath()
  c.ellipse(252,252,204,220,0,0,tau)
  const glow=c.createRadialGradient(224,243,45,252,252,221)
  for(const [i,color] of ['#fff3b0','#ff9f6c','#ff664f','#df3940'].entries())glow.addColorStop(i/3,color)
  c.fillStyle=glow
  c.fill()
  c.save()
  c.clip()
  c.strokeStyle='#ffdf9d'
  c.lineWidth=5
  for(let y=58;y<470;y+=23){
    c.beginPath()
    c.moveTo(42,y)
    c.quadraticCurveTo(252,y+25,462,y)
    c.stroke()
  }
  flower(c,215,240,90,'#fffde2')
  flower(c,351,301,51,'#fffde2')
  c.restore()
  c.fillStyle='#411a2c'
  for(const y of [20,445])c.fillRect(172,y,160,39)
}

function cedar(c:Painter,r:Random){
  c.fillStyle='#39263c'
  c.fillRect(240,100,24,400)
  for(let i=18;i>0;i--)for(const side of [-1,1]){
    const y=22*i
    for(let j=0;j<10;j++){
      const x=252+side*i*10*j/10
      c.fillStyle=['#123949','#145050','#2d7357','#569752','#84b651'][Math.floor(r()*1.9+1.9-i*.075-side*.7)]
      c.beginPath()
      c.ellipse(x,y+4*j,23+12*r(),13+14*r(),side*.7,0,tau)
      c.fill()
    }
  }
}

// Flared eaves, lit paper windows and a capped ridge on each storey.
function inn(b:Batch,f:Frame,size:number,levels:number){
  const h=size*.34
  for(let i=0;i<levels;i++){
    const w=size*(1-i*.11),y=h*i
    b.box(f,0,y,0,w,h,w*.78,wood)
    for(const s of [-1,1]){
      for(let k=-2;k<=2;k++){
        const x=k*w*.18,l=x-w*.079,u=x+w*.079
        b.quad(at(f,l,y+h*.24,w*.392*s),at(f,u,y+h*.24,w*.392*s),
          at(f,u,y+h*.74,w*.392*s),at(f,l,y+h*.74,w*.392*s),k===0?0xffdd86:0xffbc7f)
        b.quad(at(f,.502*w*s,y+h*.24,l*.72),at(f,.502*w*s,y+h*.24,u*.72),
          at(f,.502*w*s,y+h*.74,u*.72),at(f,.502*w*s,y+h*.74,l*.72),0xffb374)
      }
      const roof=(x:number,z:number,k:number)=>at(f,x*w,y+k*h,z*w*s)
      b.quad(roof(-.62,.54,.99),roof(.62,.54,.99),roof(.41,.22,1.16),roof(-.41,.22,1.16),tile)
      b.quad(roof(-.41,.22,1.16),roof(.41,.22,1.16),roof(.3,0,1.49),roof(-.3,0,1.49),0x59536c)
      b.quad(roof(.62*s,.54,.99),roof(.62*s,-.54,.99),roof(.41*s,-.22,1.16),roof(.41*s,.22,1.16),0x40374e)
      b.tri(roof(.41*s,.22,1.16),roof(.41*s,-.22,1.16),roof(.3*s,0,1.49),0x65506b)
      b.box(f,0,y+h*.94,.54*w*s,1.25*w,h*.055,.15,gold)
    }
  }
  if(levels>2)b.tube(at(f,0,(levels+.36)*h),at(f,0,(levels+2)*h),.6,0,gold)
}

// Keep the tram separate from the static girders. The pantographs touch the
// contact wire throughout the run, even while the train slows at a station.
function railway(scene:Scene,b:Batch){
  const bridge={...dir(-14,-296,0),y:4},train=new Batch()
  b.box(bridge,-136,1.8,0,320,1.6,7,vermillion)
  b.box(bridge,-136,3.4,0,320,.42,6.4,tile)
  b.box(bridge,-136,11.42,0,320,.08,.08,tile)
  for(let i=0;i<=10;i++){
    const x=24-32*i
    b.box(bridge,x,3.6,3,.26,8.4,.27,tile)
    b.box(bridge,x,11.5,1,.22,.15,4.5,tile)
    if(i%2!==0)continue
    b.box(bridge,x,-28,0,7,10.4,9,0xab8c8c)
    b.box(bridge,x,-17.6,0,6,1,8,0xe7bc9e)
    b.box(bridge,x,-16.6,0,2.1,18.4,6,0xc82f39)
    if(i===10)break
    for(const side of [-1,1]){
      const z=side*2.75
      const arch=(j:number,y=0):Point=>at(bridge,x-4*j,-16.6+16.5*Math.sqrt(1-(1-j/8)**2)+y,z)
      for(let j=0;j<16;j++){
        b.quad(arch(j,1),arch(j+1,1),arch(j+1,1.67),arch(j,1.67),vermillion)
        b.quad(arch(j,1.67),arch(j+1,1.67),arch(j+1,1.91),arch(j,1.91),0xff8663)
        b.quad(arch(j),arch(j+1),arch(j+1,1),arch(j,1),0x9c253a)
        if(j<6||j>10){
          b.tube(arch(j,.98),at(bridge,x-4*j,1.85,z),.46,.35,vermillion,4)
          b.tube(arch(j,.98),at(bridge,x-4*(j+1),1.85,z),.29,.29,0xc42934,4)
        }
      }
    }
  }
  for(const side of [-1,1]){
    const x=side*9.6
    train.box(bridge,x,4.32,0,18.7,4.8,4.2,0xe52634)
    train.box(bridge,x,6.27,0,18.79,2.52,4.34,0xffdd9a)
    train.box(bridge,x,8.97,0,18.96,.49,4.36,tile)
    train.box(bridge,x,5.42,0,18.78,.12,4.26,gold)
    for(const s of [-1,1]){
      train.box(bridge,x+s*5.7,3.8,0,3.25,.95,3.61,0x251830)
      train.box(bridge,x+side*9.42,6.58,s, .1,1.82,1.65,0x293a58)
      train.box(bridge,x+side*9.37,5.61,s*1.48,.24,.42,.45,0xfff6c0)
      train.tube(at(bridge,x,9.44),at(bridge,x+s*1.49,10.48),.1,.1,tile,4)
      train.tube(at(bridge,x+s*1.49,10.48),at(bridge,x,11.42),.1,.1,tile,4)
      for(let k=-4;k<=4;k++){
        const u=x+2*k,z=2.18*s
        train.box(bridge,u,6.56,z,1.66,1.86,.08,0x263b59)
        train.quad(at(bridge,u-.8,8.36,z+s*.05),at(bridge,u+.75,8.36,z+s*.05),
          at(bridge,u+.25,7.87,z+s*.05),at(bridge,u-.8,7.87,z+s*.05),0x889cc2)
      }
    }
  }
  for(const x of [-296,24]){
    b.box(bridge,x,-29,0,23,32.8,28,0xa78584)
    b.box(bridge,x,1.15,0,24,.9,29,0x643342)
    b.box(bridge,x,2.05,0,24,.2,29,0xffaf6c)
    for(let k=-2;k<=2;k++){
      b.box(bridge,x+k*4.7,-27,-14,.84,28,.84,0x775660)
      b.box(bridge,x+k*4.7,1.77,-14.68,.22,.92,.22,gold)
    }
    inn(b,{...dir(x-14,-306,0),y:7.8},11,2)
  }
  const tram=train.draw(scene)
  return (seconds:number)=>{tram.position.x=-136+139*Math.cos((seconds-10)*.108)}
}

function summit(b:Batch,r:Random){
  const rings:Point[][]=[]
  for(let i=0;i<44;i++){
    const a=i*tau/44,d=1+.085*r()
    const p=(radius:number,y:number):Point=>[-91-.34*radius+Math.cos(a)*radius*d,y,-580+Math.sin(a)*radius*d]
    const dr=r()
    rings.push([p(146,-34),p(99,21+5*r()),p(67,38+r()*8),p(26+31*dr,76-27*dr),p(9,87+r()*2)])
  }
  const colors=[0x305776,0x44558a,0x6c6fa3,0xfff4ed]
  for(let i=0;i<rings.length;i++){
    const a=rings[i],z=rings[(i+1)%rings.length]
    const sun=.98-.41*Math.cos(tau*i/rings.length)
    for(let j=0;j<4;j++){
      b.tri(a[j],z[j],a[j+1],colors[j],sun*(.9+r()*.23))
      const color=j===2&&i%4===0?0xffdcd9:colors[j]
      b.tri(a[j+1],z[j],z[j+1],color,sun*(.79+r()*.2))
    }
  }
}

export function hanamiScene(scene:Scene,route:Circuit){
  const b=new Batch(),crowns=new Atlas(),shade=new Shade(),petals=new Batch()
  const r=seeded(),island=islandBuilder(b,r),fork=route.shortcut!,land=survey(route)
  const train=railway(scene,b)
  summit(b,r)

  const grove=(p:Point,size:number,pine=false)=>{
    const angle=r()*tau,id=pine?3:r()<.58?0:1
    for(let i=0;i<2;i++)crowns.card(id,p,size*(pine?.48:1),size*(pine?1.2:.65),angle+i*tau/4,1-i*.07)
  }
  // Several layers of blue hills recede into the sunset. Leave a window
  // for the peak, the sunset and the railway on the first lakeside bend.
  for(let i=0;i<44;i++){
    const a=tau*i/44,x=275+Math.sin(a)*790,z=-506+Math.cos(a)*995
    const radius=155+82*r()
    if(land.clear(dir(x,z,0),radius))island(x,z,radius,40+115*r(),0x39616d,0x3d405e,-35)
  }
  for(const [x,z,rad,h] of [
    [-297,-486,103,50],[-180,-411,78,23],[-212,-229,64,29],[-249,-981,108,70],
    [-71,-413,66,-6],[-10,-378,40,-8],
    [-221,24,102,37],[261,-652,117,58],[275,-486,116,33],[191,-66,123,31],
    [732,-1010,100,73],[694,-532,75,34],[159,-1363,124,78],[384,362,112,38]
  ]){
    island(x,z,rad,h,0x2f675a,0x525775,-33)
    for(let i=0;i<48;i++){
      const angle=r()*tau,d=.1+r()*.25
      grove([x+Math.sin(angle)*rad*d,h-(h+28)*(d+.06),z+Math.cos(angle)*rad*d],13+19*r(),r()<.71)
    }
  }
  for(const [cx,cz,y] of [[-125,-218,-12],[197,-952,4],[727,-195,-15],[282,295,-18]]){
    island(cx,cz,68,y+10,0x516639,0x625868,-32)
    for(let i=0;i<9;i++){
      const a=i*tau/9,x=cx+38*Math.sin(a),z=cz+39*Math.cos(a)
      const h=y+r()*5
      const f={...dir(x,z,a+.3),y:h}
      b.box(f,0,-27-h,0,18,h+27,14,0x73616c)
      inn(b,f,9+4*r(),i%2+1)
      grove(at(f,8,-2),14+7*r())
    }
    const shrine={...dir(cx,cz,.3),y:y+10}
    b.box(shrine,0,-9,0,27,9,22,0x544b59)
    inn(b,shrine,19,5)
    for(let i=0;i<17;i++){
      const a=i*tau/17
      grove([cx+22*Math.cos(a),y,cz+22*Math.sin(a)],19+12*r(),i%3!==0)
    }
  }

  // On the outside of the fork, the bank follows the shorter deck. No
  // terrain cuts through the racing line when the two roads reunite.
  function bank(s:number,side:number){
    const cut=side>0&&s>=fork.start&&s<=fork.end
    const f=cut?fork.sample((s-fork.start)*fork.ratio):route.sample(s)
    const d=cut?fork.width/2:route.halfWidth
    const edge=(u:number,y:number)=>at(f,(d+u)*side,y)
    const a=Math.max(0,Math.min(1,.58+.88*Math.sin(11*tau*s/route.length+side*1.62)))
    const open=side===-1&&(s<338||s>3250&&s<3520)
    const ridge=open?0:a
    return {f,d,ridge,open,edge}
  }
  for(const side of [-1,1]){
    const steps=Math.ceil(route.length/8)
    let prev:Point[]=[]
    for(let i=0;i<=steps;i++){
      const s=i*route.length/steps
      const {edge,ridge}=bank(s,side)
      const h=4+ridge*(14+4*r())
      const line=[edge(.4,-.2),edge(2,.22),edge(7+r(),ridge*5-1),
        edge(17+3*r(),ridge*h-2),edge(24+5*r(),ridge*h*.82-6),edge(35,-44)]
      if(i)for(let j=0;j<5;j++){
        const c=[0x92a343,0x78822e,0x846977,0x52733c,0x47405b][j]
        const l=.74+r()*.23+.13*side
        b.tri(prev[j],prev[j+1],line[j],c,l)
        b.tri(prev[j+1],line[j],line[j+1],c,l*(.69+r()*.26))
      }
      prev=line
    }
    for(let s=11;s<route.length-5;s+=10+6*r()){
      const {f,edge,ridge,d,open}=bank(s,side)
      if(open)continue
      const outside=ridge<.32
      if(outside&&r()<.71)continue
      if(ridge>.42){
        grove(edge(20,ridge*12-1),19+13*r(),r()<.64)
        grove(edge(14,ridge*7),14+10*r(),r()<.21)
        grove(edge(3,-.27),4+4*r(),r()<.4)
      }
      const h=4.85+1.73*r(),joint=edge(2,h*.57)
      b.tube(edge(3.36,-.29),joint,.74,.49,wood,6)
      const elbow=edge(-.8,h)
      b.tube(joint,elbow,.55,.31,wood,5)
      const angle=Math.atan2(f.tx,-f.tz)+.46*r()-.23
      for(const j of [-1,0,1]){
        const reach=j===0?3+r()*7:-1.7+r()*6
        const p=at(f,(d-reach)*side,h+.7+r()*1.4,j*(3+r()*1.5))
        b.tube(elbow,p,.37,.089,wood,4)
        const size=8+6*r()
        const clump=j===0?0:1
        crowns.card(clump,[p[0],p[1]-1.5,p[2]],size,size*.52,angle+j*.58)
        crowns.card(clump,[p[0],p[1]-.8,p[2]],size*.85,size*.57,angle+side*.81)
        if(!j){
          const twig=at(f,(d-reach-1)*side,h,2.1)
          b.tube(p,twig,.098,.036,wood,4)
          crowns.card(1,[twig[0],twig[1]-.6,twig[2]],5,2.8,angle-.67)
          const center=(d-reach)*side,radius=size*.63
          shade.strip(f,Math.max(.3-d,center-radius),Math.min(d-.3,center+radius),-5,5,2.3,true)
        }
      }
      grove(edge(4,h-1),13+5*r())
      // small irregular flurries, all moved by a single draw call
      for(let j=0;j<10;j++){
        const a=r()*5,distance=(r()*2-1)*d
        const p=(x:number,y:number,z:number)=>at(f,x+distance,y,z+a)
        const y=.66+4.96*r(),c=r()>.38?0xffaac8:0xffe9e4
        petals.quad(p(-.09,y,0),p(.026,y+.06,-.049),p(.11,y,.018),p(.01,y-.05,.04),c)
      }
    }
    for(let s=8;s<route.length;s+=29){
      const {f,d}=bank(s,side)
      const a=Math.atan2(f.tx,-f.tz)
      const x=side*(d+.25)
      b.box(f,x,.35,0,.23,3.93,.25,wood)
      b.box(f,x,3.72,0,.36,.18,.34,gold)
      b.box(f,x-side*.38,3.91,0,1.43,.16,.18,wood)
      b.tube(at(f,x,4.25),at(f,x,4.58),.21,0,gold,6)
      const p=at(f,x-side*.84,2.57)
      crowns.card(2,p,1.24,1.42,a)
      crowns.card(2,p,1.24,1.42,a+tau/4)
    }
  }

  // The narrow lane is a floating vermilion gallery across open water.
  for(let s=25;s<fork.length-15;s+=20){
    const f=fork.sample(s),half=fork.width/2
    for(const side of [-1,1]){
      b.box(f,side*(half+.25),-45,0,.54,51.5,.63,vermillion)
      b.box(f,side*(half+.25),.1,0,.62,1.41,.68,tile)
      b.box(f,side*(half+.25),4.6,0,.69,.16,.8,gold)
    }
    b.box(f,0,5,0,9.8,.37,.38,vermillion)
    b.box(f,0,6.2,0,11.5,.56,.71,vermillion)
    b.box(f,0,6.76,0,11.7,.21,.87,tile)
    b.box(f,0,5.32,0,1.01,1,.67,gold)
    shade.strip(f,-half,half,-.37,.37,.38)
  }
  b.draw(scene)
  crowns.finish(scene,[c=>blossom(c,r),c=>blossom(c,r,true),lantern,c=>cedar(c,r)])
  shade.finish(scene,r)
  const flakes=petals.draw(scene)
  const wind={value:0}
  flakes.material.onBeforeCompile=shader=>{
    shader.uniforms.wind=wind
    shader.vertexShader='uniform float wind;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float phase=dot(position.xz,vec2(.07,.17));
      transformed+=vec3(.81*sin(wind+phase),.43*cos(wind*1.7+phase),1.7*sin(wind*.74-phase));`)
  }
  return (seconds:number)=>{
    train(seconds)
    wind.value=seconds
  }
}
