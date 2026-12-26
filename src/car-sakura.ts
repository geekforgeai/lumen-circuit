import type {Parts} from './car'

type XYZ=[number,number,number]
type Skin=(x:number,y:number,offset:number)=>XYZ
const {PI,sin,cos,abs}=Math
const sides=[-1,1]
const carbon=0x141628,black=0x090d19,smoke=0x20223d,wine=0x851943
const pearl=0xfffbf2,rose=0xff4477,blush=0xffbcc9
const mix=(a:number,b:number,u:number)=>a+(b-a)*u

// Five notched petals laid directly onto curved sheet metal, including the
// little emblem in the light panel. No alpha textures or extra draw calls.
function blossom(parts:Parts,skin:Skin,x:number,y:number,r:number,color:number,depth:number){
  for(let k=0;k<5;k++){
    const a=k*2*PI/5+.214
    parts.patch(color,r<.1||parts.compact?2:4,r<.1||parts.compact?4:6,(u,v)=>{
      const t=2*u-1
      const d=r*(.108+.892*v-.172*v**4*(1-abs(t))**2)
      const w=t*r*(.047+.329*sin(v*2.72))
      return skin(x+d*sin(a)+w*cos(a),y+d*cos(a)-w*sin(a),depth)
    })
  }
}

export function sakuraLivery(body:Parts,trim:Parts,sideX:(z:number,y:number)=>number,hood:Skin){
  for(const s of sides){
    const door:Skin=(z,y,offset)=>[s*(sideX(z,y)+offset),y,z]
    // Lift the feathers above the rear arch from a blossom at the door sill.
    for(let i=0;i<4;i++){
      const feather=(color:number,width:number,offset:number)=>body.patch(color,1,16,(u,v)=>{
        const z=mix(.01,1.035-i*.121,v)
        const y=.599-.041*i+(.241-.069*i)*v-.076*sin(PI*v)
        return door(z,y+(u-.5)*width*(.033+sin(PI*v)**.77),offset)
      })
      feather(wine,.119,.012+.004*i)
      feather(i===3?blush:pearl,.084,.015+.004*i)
    }
    body.patch(wine,2,20,(u,v)=>door(mix(-.84,.85,v),.246+.115*v*v+u*.063,.019))
    body.patch(pearl,2,20,(u,v)=>door(mix(-.84,.853,v),.265+.114*v*v+u*.02,.023))
    blossom(body,door,.012,.551,.219,wine,.033)
    blossom(body,door,.012,.551,.192,pearl,.039)
    if(!body.compact){
      blossom(body,door,.012,.551,.087,rose,.044)
      blossom(body,door,.287,.748,.069,pearl,.019)
      blossom(body,door,-.69,.383,.056,pearl,.015)
    }
    trim.box(wine,[s*1.017,.182,.04],[.021,.053,1.79])
    body.box(pearl,[s*1.029,.172,.04],[.009,.014,1.78])
    // Paired hood vents sit behind the raised lights.
    for(let i=0;i<4;i++){
      trim.patch(carbon,5,1,(u,v)=>hood(s*(.447+.233*u),-1.485+i*.093+v*.058+.041*u,.007))
    }
  }
  blossom(body,hood,.019,-1.537,.304,wine,.009)
  blossom(body,hood,.019,-1.537,.274,pearl,.015)
  if(!body.compact){
    blossom(body,hood,.019,-1.537,.121,rose,.022)
    blossom(body,hood,-.274,-1.236,.106,pearl,.015)
    blossom(body,hood,.332,-1.797,.075,pearl,.015)
  }
}

// A straight beltline, narrow pillars and an almost flat roof give the coupe
// a stepped rear deck. Windshields and side windows share the pillar edges.
export function sakuraCabin(body:Parts,trim:Parts,glass:Parts,paint:number,
                            canopy:number[],roof:number,radius:number,hood:(x:number,z:number)=>number){
  const [start,a,b,end]=canopy
  const top=.661
  const cap=(x:number,z:number)=>roof-.036*(x/top)**2-.036*(z-.26)**2
  const panel=(x:number,z:number,v:number):XYZ=>{
    const w=x*mix(radius,top,v)
    return [w,mix(hood(w,z)-.017,cap(w,z),v),z]
  }
  body.patch(carbon,14,8,(u,v)=>{
    const z=mix(a,b,v),x=(2*u-1)*top
    return [x,cap(x,z),z]
  },true)
  for(const s of sides){
    const side=(u:number,v:number,offset=0):XYZ=>{
      const z=mix(mix(start,a,v),mix(end,b,v),u)
      const [x,y]=panel(s,z,v)
      return [x+s*offset,y,z]
    }
    glass.patch(0x1a203c,28,8,side,s>0)
    trim.patch(black,26,2,(u,v)=>side(.05+u*.79,v*.115,.008),s>0)
    trim.patch(carbon,3,8,(u,v)=>side(.619+u*.072,.085+v*.848,.009),s>0)
    body.patch(paint,3,8,(u,v)=>side(.054*u,v,.014*u),s>0)
    body.patch(paint,6,8,(u,v)=>side(1-(1-u)*(.163+.069*v),v,.014*(1-u)),s>0)
    body.patch(paint,28,2,(u,v)=>side(u,.929+.071*v,.017*(1-v)),s>0)
    body.patch(paint,2,14,(u,v)=>{
      const z=mix(a,b,v),x=s*top*(1-u*.102)
      return [x,cap(x,z)+.006*sin(u*PI),z]
    },s<0)
    const windshield=(u:number,v:number,offset=0):XYZ=>{
      const z=s>0?mix(end,b,v):mix(start,a,v)
      const [x,y]=panel(u*2-1,z,v)
      return [x,y+offset,z+s*offset]
    }
    glass.patch(0x172340,20,8,windshield,s<0)
    trim.patch(black,20,2,(u,v)=>windshield(u,v*.107,.006),s<0)
    trim.patch(carbon,20,2,(u,v)=>windshield(u,.918+.082*v,.006),s<0)
    for(const edge of [0,1]){
      body.patch(paint,2,8,(u,v)=>windshield(edge+(1-2*edge)*u*.039,v,.006))
    }
  }
}

export function sakuraLights(body:Parts,trim:Parts,light:Parts,paint:number,nose:number,
                             rear:number,taper:(x:number,z:number)=>number){
  const tail:Skin=(x,y,depth)=>[x,y,taper(x,rear)+depth]
  const strip=(parts:Parts,color:number,w:number,y:number,h:number,depth:number)=>{
    parts.patch(color,28,2,(u,v)=>tail((2*u-1)*w,y+h*v,depth))
  }
  strip(trim,carbon,.888,.619,.262,.013)
  strip(trim,black,.865,.646,.212,.022)
  strip(trim,0x52142e,.833,.688,.128,.028)
  strip(light,0xff2145,.829,.805,.019,.035)
  strip(trim,black,.102,.65,.202,.042)
  blossom(light,tail,0,.754,.079,blush,.048)
  for(const s of sides){
    // Twin projector pop-ups with a painted lid, shadowed recess and a
    // contrasting strip in the bumper directly below.
    const x=s*.624
    trim.box(carbon,[x,.884,-1.845],[.454,.216,.434],.039,[.262,0,0])
    trim.box(black,[x,.927,-2.053],[.452,.227,.074],.034)
    body.box(paint,[x,.989,-1.829],[.474,.06,.536],.027,[.266,0,0])
    light.box(pearl,[x,.929,-2.092],[.373,.134,.018],.009)
    trim.box(smoke,[x,.931,-2.106],[.328,.094,.014],.007)
    for(const dx of [-.084,.084]){
      light.cyl(0xcafaff,[x+dx,.933,-2.115],.042,.014)
    }
    trim.patch(black,10,1,(u,v)=>{
      const w=s*u*.853
      return [w,.615+v*.082,taper(w,nose)-.016]
    })
    light.patch(pearl,6,1,(u,v)=>{
      const w=s*(.387+u*.422)
      return [w,.636+.039*v,taper(w,nose)-.026]
    },s>0)
    // Three swept red blades reflected across the smoked centre strip.
    for(let i=0;i<3;i++){
      const blade=(color:number,y:number,w:number,h:number,depth:number)=>{
        light.patch(color,2,8,(u,v)=>{
          const x=.319+i*.166+v*.106+(u-.5)*w*(.365+.635*sin(PI*.92*v))
          return tail(s*x,y+v*h,depth)
        },s<0)
      }
      blade(0xf10836,.663,.135,.172,.041)
      blade(0xffb2b1,.68,.056,.152,.047)
    }
  }
  trim.box(wine,[0,.648,nose-.032],[.142,.132,.031],.015)
  blossom(light,(x,y,d)=>[-x,y,nose-d],0,.65,.056,pearl,.053)
}

export function sakuraWing(body:Parts,trim:Parts,light:Parts,paint:number){
  // A continuous gull-wing blade rises over the quarter panels.
  const blade=(u:number,v:number,height=0):XYZ=>{
    const t=u*2-1
    return [t*1.086,1.218+.159*t**4+.046*v+height,1.872+.269*v-.164*t*t]
  }
  body.patch(paint,32,3,(u,v)=>blade(u,v),true)
  trim.patch(carbon,32,3,(u,v)=>blade(u,v,-.066))
  body.patch(paint,32,1,(u,v)=>blade(u,0,-.066*v))
  trim.patch(wine,32,1,(u,v)=>blade(u,1,-.066*v),true)
  light.patch(0xff7899,32,1,(u,v)=>{
    const [x,y,z]=blade(u,1,-.042+.016*v)
    return [x,y,z+.004]
  })
  for(const s of sides){
    trim.box(carbon,[s*.541,1.086,1.921],[.068,.298,.149],.021,[.33,0,-s*.263])
    body.box(paint,[s*1.065,1.373,1.851],[.068,.176,.421],.033,[-.281,0,-s*.26])
    body.box(pearl,[s*1.098,1.382,1.859],[.013,.039,.359],0,[-.281,0,-s*.26])
    for(let i=0;i<3;i++){
      body.patch(pearl,6,2,(u,v)=>blade(.5+s*(.319+.055*i+.054*u-.071*v),v,.006))
    }
  }
}
