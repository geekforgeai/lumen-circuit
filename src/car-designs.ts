import type {Parts} from './car'
import {vehicles} from './catalog.ts'
import {sakuraCabin,sakuraLights,sakuraLivery,sakuraWing} from './car-sakura.ts'
import {citrus,fennec,owl,dragon,openDeck,type TouringSkin} from './car-tour.ts'
import {kingfisher,moon,ray,bear} from './car-frontier.ts'

type XYZ=[number,number,number]
type Profile=[number,number,number,number,number]
type Form={
  id:number
  nose:number
  frontAxle:number
  tailHeight:number
  width:Profile
  crown:Profile
  shoulder:Profile
  canopy:[number,number,number,number]
  roof:number
  radius:number
  coachwork?:(skin:TouringSkin)=>void
  taillightX?:number
}
export type Model={
  id:number
  name:string
  frontAxle:number
  tailHeight:number
  tailLights:number[]
  build?:(body:Parts,trim:Parts,glass:Parts,light:Parts,color?:number,driver?:boolean)=>void
}

// Dimensions are in metres. Each longitudinal profile goes from front bumper
// to front axle, beltline, rear axle and tail. The back axle and exhaust datum
// are shared with the original car so that tyre marks and boost pulses line up.
const designs:Form[]=[
  {id:12,nose:-2.26,frontAxle:-1.39,tailHeight:.74,
    width:[.89,.996,.915,1.005,.91],crown:[.705,.88,.938,.928,.864],
    shoulder:[.812,.986,.92,1.012,.891],canopy:[-.99,-.21,.38,1.625],roof:1.385,radius:.79},
  {id:23,nose:-1.715,frontAxle:-.987,tailHeight:.825,
    width:[.884,.966,.927,.981,.872],crown:[.975,1.026,1.047,1.047,1.032],
    shoulder:[.932,1.01,1.041,1.04,1.014],canopy:[-.908,-.247,1.504,2.075],roof:1.645,radius:.84},
  {id:31,nose:-1.884,frontAxle:-1.089,tailHeight:.699,
    width:[.819,.982,.902,.99,.831],crown:[.663,.817,.89,.911,.826],
    shoulder:[.782,.941,.904,.988,.827],canopy:[-1.069,-.227,.477,1.31],roof:1.395,radius:.763},
  {id:39,nose:-2.235,frontAxle:-1.295,tailHeight:.785,
    width:[.927,1.006,.93,1.027,.944],crown:[.772,.903,.959,1.008,.968],
    shoulder:[.798,.963,.944,1.018,.961],canopy:[-.834,-.173,.749,1.432],roof:1.447,radius:.838},
  {id:56,nose:-2.24,frontAxle:-1.41,tailHeight:.65,
    width:[.944,1.022,.895,1.034,.958],crown:[.46,.601,.827,.822,.762],
    shoulder:[.673,.898,.838,.982,.856],canopy:[-1.39,-.309,.302,1.443],roof:1.239,radius:.746},
  {id:88,nose:-2.254,frontAxle:-1.442,tailHeight:.72,
    width:[.953,1.043,.951,1.048,.968],crown:[.421,.543,.641,.833,.821],
    shoulder:[.695,.97,.776,.99,.85],canopy:[-1.348,.03,.422,1.588],roof:1.214,radius:.555},
  {id:16,nose:-1.719,frontAxle:-.995,tailHeight:.684,taillightX:.591,coachwork:citrus,
    width:[.789,.974,.886,.977,.806],crown:[.617,.827,.847,.875,.78],
    shoulder:[.771,.978,.881,.974,.817],canopy:[-.63,-.27,.765,1.05],roof:1.29,radius:.731},
  {id:46,nose:-2.125,frontAxle:-1.321,tailHeight:.752,coachwork:fennec,
    width:[.91,1.012,.922,1.028,.917],crown:[.897,.98,1.012,1.045,.981],
    shoulder:[.901,1.012,.996,1.051,.992],canopy:[-.927,-.246,.679,1.75],roof:1.516,radius:.83},
  {id:62,nose:-2.321,frontAxle:-1.456,tailHeight:.895,taillightX:.771,coachwork:owl,
    width:[.903,1.019,.945,1.029,.935],crown:[.75,.961,1.012,1.059,1.038],
    shoulder:[.846,1.01,1.001,1.063,1.054],canopy:[-1.256,-.291,1.564,2.088],roof:1.536,radius:.855},
  {id:99,nose:-2.366,frontAxle:-1.506,tailHeight:.696,coachwork:dragon,
    width:[.956,1.039,.882,1.055,.971],crown:[.405,.542,.656,.818,.826],
    shoulder:[.701,.933,.798,.982,.879],canopy:[-1.192,-.249,.43,1.562],roof:1.393,radius:.673},
  {id:28,nose:-1.685,frontAxle:-.981,tailHeight:.84,taillightX:.758,coachwork:kingfisher,
    width:[.866,.971,.889,.998,.838],crown:[.822,1.021,1.046,1.052,.994],
    shoulder:[.921,1.017,1.009,1.063,.971],canopy:[-.908,-.275,1.39,2.066],roof:1.691,radius:.817},
  {id:53,nose:-2.294,frontAxle:-1.446,tailHeight:.711,taillightX:.569,coachwork:moon,
    width:[.919,.995,.936,.99,.933],crown:[.686,.879,.949,.937,.91],
    shoulder:[.762,.946,.936,1.003,.911],canopy:[-.785,.092,.708,1.72],roof:1.412,radius:.819},
  {id:81,nose:-2.418,frontAxle:-1.496,tailHeight:.663,taillightX:.632,coachwork:ray,
    width:[.977,1.065,.936,1.082,.969],crown:[.411,.574,.619,.738,.611],
    shoulder:[.653,.993,.79,.982,.728],canopy:[-1.543,-.26,.244,1.69],roof:1.237,radius:.567},
  {id:35,nose:-2.406,frontAxle:-1.561,tailHeight:.779,taillightX:.819,coachwork:bear,
    width:[.967,.981,.929,.998,.948],crown:[.966,1.072,1.038,1.018,1.01],
    shoulder:[.947,1.021,1.024,1.035,1.022],canopy:[-1.26,-.624,.284,.46],roof:1.671,radius:.858}
]

const {abs,max,min,cos,sin,sqrt,PI}=Math
const black=0x070d1a, carbon=0x151c30, graphite=0x313956, silver=0xc5cfec
const white=0xfffdfa,red=0xff0b26,ice=0x14eaff,lime=0xc1ff09
const rear=2.105, axle=1.36, hub=.371, sides=[-1,1]
const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const clamp=(x:number)=>min(1,max(0,x))

export function shapeCar(id:number):Model {
  const design=designs.find(d=>d.id===id)
  const vehicle=vehicles.find(v=>v.id===id)
  if(!design||!vehicle)return {id:7,frontAxle:-axle,name:'海风 07',tailHeight:.742,tailLights:[.44,.674]}
  const {frontAxle,tailHeight}=design
  const name=vehicle.name+' '+id
  return {id,name,frontAxle,tailHeight,tailLights:[design.taillightX??(id===23?.579:.61)],
    build(body,trim,glass,light,color=vehicle.color,driver=true){
      build(design,body,trim,glass,light,color,color===vehicle.color,driver)
    }}
}

function build(d:Form,body:Parts,trim:Parts,glass:Parts,light:Parts,paint:number,factory:boolean,driver:boolean){
  const {nose,frontAxle,id}=d
  const proto=id===88,wedge=id===56,hatch=id===23,targa=id===31,gt=id===12,sakura=id===39
  const flared=sakura||id===46||id===53||id===35
  const stations=[nose,frontAxle,0,axle,rear]
  const section=(z:number,v:Profile)=>{
    const i=z<frontAxle?0:z<0?1:z<axle?2:3
    const t=clamp((z-stations[i])/(stations[i+1]-stations[i]))
    const a=v[max(0,i-1)], b=v[i], c=v[i+1], e=v[min(4,i+2)]
    return b+t*.5*(c-a+t*(2*a-5*b+4*c-e+t*(3*(b-c)+e-a)))
  }
  const width=(z:number)=>section(z,d.width)
  const band=(z:number)=>width(z)-(wedge?.083:targa?.164:.112)
  const roll=wedge?.068:hatch?.086:.106
  const hood=(x:number,z:number)=>{
    const crown=section(z,d.crown), shoulder=section(z,d.shoulder)
    const n=clamp(abs(x)/band(z))
    const f=proto?n**3*(4-3*n):wedge?n: n*n*(3-2*n)
    return mix(crown,shoulder,f)-.018*n**8
  }
  const taper=(x:number,z:number)=>z+(z<0?.151:-.092)*x*x*clamp((abs(z)-(z<0?-nose:rear)+.34)/.34)**2
  const surface=(x:number,z:number,offset=0):XYZ=>[x,hood(x,z)+offset,taper(x,z)]
  const well=(z:number)=>{
    const distance=min(abs(z-frontAxle),abs(z-axle))
    return distance<.415?hub+sqrt(.415**2-distance**2):.173
  }
  const sideX=(z:number,y:number)=>width(z)-.073*clamp((.722-y)/.51)**2*
    clamp(min(z-frontAxle,axle-z)/.37)
  const n=proto||id===81?28:18
  if(id===16)openDeck(body,paint,nose,rear,band,surface)
  else body.patch(paint,n,72,(u,v)=>{
    const z=mix(nose,rear,v)
    return surface((u*2-1)*band(z),z)
  },true)
  trim.box(black,[0,.27,(nose+rear)/2],[1.464,.275,rear-nose-.09],.044)
  for(const s of sides){
    // A rolled shoulder blends across the arch into each inset door.
    const panel=proto?silver:paint
    body.patch(panel,5,72,(u,v)=>{
      const z=mix(nose,rear,v), x=s*mix(band(z),width(z),sin(u*PI/2))
      return [x,hood(band(z),z)-roll*(1-cos(u*PI/2)),taper(x,z)]
    },s>0)
    body.patch(paint,4,96,(u,v)=>{
      const z=mix(nose,rear,v),y=mix(hood(band(z),z)-roll,well(z),u)
      const x=s*sideX(z,y)
      return [x,y,taper(x,z)]
    },s>0)
    if(proto||wedge){
      body.patch(proto?silver:carbon,6,68,(u,v)=>{
        const z=mix(nose,rear,v), from=proto?.555+.04*sin(z*3):.294+.267*clamp((z-nose)/.95)
        return surface(s*mix(from,proto?band(z):from+.038,u),z,.006)
      },s>0)
    }
    if(gt){
      // Parallel enamel bands continue across nose and tail.
      body.patch(0xffead0,3,68,(u,v)=>surface(s*mix(.019,.129,u),mix(nose,rear,v),.004),s>0)
      body.patch(carbon,4,12,(u,v)=>surface(s*mix(.418,.438+.092*sin(PI*v),u),mix(-1.858,-1.213,v),.008),s>0)
    }
    for(const center of [frontAxle,axle]){
      const edge=(u:number,v:number):XYZ=>{
        const a=mix(-.435,PI+.435,v)
        const r=.401+u*(flared?.124:hatch?.103:.065)
        // Square the pick-up's outer lip without changing the wheel clearance.
        const component=(t:number)=>id===35?Math.sign(t)*abs(t)**(1-.387*u):t
        const y=hub+r*component(sin(a)),z=center+r*component(cos(a))
        return [s*mix(flared||id===81?1.082:hatch?1.057:1.036,sideX(z,y)-.009,u*u),y,z]
      }
      body.patch(id===35?carbon:hatch?graphite:panel,4,36,edge,s>0)
      if(flared&&!trim.compact){
        trim.patch(carbon,1,36,(u,v)=>{
          const [x,y,z]=edge(.864+.057*u,v)
          return [x+s*.004,y,z]
        },s>0)
        for(let i=0;i<7;i++){
          const [x,y,z]=edge(.74,.074+.142*i)
          trim.cyl(id===35||id===53?silver:graphite,[x,y,z],.013,.017,true)
        }
      }
      trim.patch(black,2,36,(u,v)=>{
        const [x,y,z]=edge(0,v)
        const k=1-.105*u
        return [x-s*.259*u,hub+(y-hub)*k,center+(z-center)*k]
      },s<0)
    }
    if(d.coachwork)continue
    const sidePanel=(target:Parts,color:number,z0:number,z1:number,
      bottom:(v:number)=>number,top:(v:number)=>number,delta=.01)=>{
      target.patch(color,2,32,(u,v)=>{
        const z=mix(z0,z1,v),y=mix(bottom(v),top(v),u)
        return [s*(sideX(z,y)+delta),y,z]
      },s<0)
    }
    const start=frontAxle+.408,stop=axle-.4
    const belt=hatch?black:targa?paint:carbon
    trim.box(belt,[s*.909,.173,(start+stop)/2],[.212,.125,stop-start+.11],.021)
    if(!targa){
      sidePanel(trim,carbon,start,stop,()=>.184,v=>hatch?.32+v*.115:.226+v**4*.161)
      sidePanel(body,hatch?lime:proto?0xa93bff:paint,start,stop,
        v=>hatch?.269+.128*v:.198,v=>hatch?.301+.128*v:.237,.024)
      if(proto)light.box(0xc65fff,[s*1.015,.165,(start+stop)/2],[.009,.018,stop-start])
    }else{
      for(let i=0;i<2;i++){
        const wave=(v:number)=>.204+i*.114+v*.144+.088*sin(.91+v*6.2)
        sidePanel(body,white,start,stop,wave,v=>wave(v)+.078)
      }
    }
    if(wedge||proto){
      sidePanel(trim,black,wedge?.15:.44,.927,v=>.33+.225*(1-v)**2,v=>.61+.16*v,.011)
      sidePanel(trim,graphite,wedge?.15:.44,.927,v=>.592+.16*v,v=>.617+.16*v,.018)
    }else if(gt&&!trim.compact){
      sidePanel(trim,carbon,.56,.841,v=>.485-.112*v,v=>.678+.083*v,.022)
      sidePanel(body,paint,.548,.692,v=>.48-.122*v,v=>.707+.069*v,.032)
      sidePanel(trim,graphite,.691,.711,v=>.438-.01*v,v=>.718+.006*v,.031)
    }else if(!hatch&&!sakura){
      sidePanel(trim,carbon,.576,.818,v=>.533-.095*v,v=>.675+.085*v,.018)
      sidePanel(body,paint,.57,.742,v=>.492-.095*v,v=>.695+.085*v,.027)
    }
    const mainColor=factory ? (sakura?0x661736:hatch||wedge?black:white) : contrast(paint)
    const mid=sakura?-.456:(start+stop)/2-(hatch?.026:.11)
    stamp(body,mainColor,id,(x,y)=>{
      const z=mid-s*x*(sakura?.91:1)
      const h=(proto?.4:hatch?.504:sakura?.488:.445)+y*(sakura?.91:1)
      return [s*(sideX(z,h)+.016),h,z]
    })
    if(!proto){
      for(const z0 of [start+.126,stop-.35]){
        trim.patch(0x3a4356,1,12,(u,v)=>{
          const y=.277+v*(hood(band(z0),z0)-roll-.277)
          const z=z0+u*.004+.05*(1-v)**3
          return [s*(sideX(z,y)+.006),y,z]
        },s>0)
      }
      trim.box(carbon,[s*(width(stop-.48)+.013),hatch?.901:.76,stop-.48],[.017,.022,.141],.009)
    }
    // Mirrors have separate painted caps and dark inset glass.
    const mz=d.canopy[0]+.361, my=hood(.7,mz)+.059
    trim.box(carbon,[s*.878,my,mz],[.344,.033,.048],.012,[0,-s*.235,0])
    body.box(proto?silver:paint,[s*1.054,my+.043,mz+.025],[.214,.121,.161],.055)
    glass.box(0x405878,[s*1.054,my+.043,mz+.102],[.16,.084,.012],.006)
  }
  if(d.coachwork){
    d.coachwork({body,trim,glass,light,paint,nose,frontAxle,rear,canopy:d.canopy,
      roof:d.roof,radius:d.radius,hood,surface,taper,driver,
      // Wrap the upper edge of a decal around the rolled shoulder.
      sideX(z,y){
        const edge=band(z),h=hood(edge,z)
        if(y<=h-roll)return sideX(z,y)
        const rise=clamp(1-(h-y)/roll)
        return mix(edge,width(z),sqrt(1-rise*rise))
      },
      stamp:(ink,at)=>stamp(body,factory||id===16||id===35||id===81?ink:contrast(paint),id,at)})
  }else if(sakura){
    sakuraLivery(body,trim,sideX,surface)
    sakuraCabin(body,trim,glass,paint,d.canopy,d.roof,d.radius,hood)
    sakuraLights(body,trim,light,paint,nose,rear,taper)
    sakuraWing(body,trim,light,paint)
    trim.box(carbon,[0,.556,rear+.017],[.343,.114,.042],.018)
    stamp(body,0xffe3d7,39,(x,y)=>[x*.24,y*.24+.522,rear+.043])
    for(const s of sides)trim.cyl(silver,[s*.132,.558,rear+.041],.009,.006)
  }else{
    cabin(d,body,trim,glass,paint,hood)
  }
  faces(d,body,trim,light,paint,hood,taper)
  if(!sakura&&!d.coachwork)wings(d,body,trim,light,paint)
}

function contrast(color:number){
  const r=(color>>16)&255,g=(color>>8)&255,b=color&255
  return r*.299+g*.587+b*.114>161?0x101935:white
}


// The livery number follows the door skin; each stroke is part of the baked
// coloured mesh, without a separate texture or render pass.
function stamp(parts:Parts,ink:number,id:number,at:(x:number,y:number)=>XYZ){
  const glyphs:Record<string,string>={'1':'bc','2':'abdeg','3':'abcdg','4':'bcfg','5':'acdfg','6':'acdefg','8':'abcdefg','9':'abcdfg'}
  const strokes=[[0,.28,.136,.28],[.136,.28,.136,.14],[.136,.14,.136,0],
    [.136,0,0,0],[0,0,0,.14],[0,.14,0,.28],[0,.14,.136,.14]]
  for(const [i,digit] of [...String(id)].entries()){
    for(const chr of glyphs[digit]){
      const index=chr.charCodeAt(0)-97
      const [x0,y0,x1,y1]=strokes[index]
      parts.patch(ink,1,3,(u,v)=>{
        const y=mix(y0,y1,v)+(x0===x1?Math.sign(y1-y0)*(v-.5):u-.5)*.053
        const x=mix(x0,x1,v)+(y0===y1?Math.sign(x1-x0)*(v-.5):u-.5)*.053
        return at(x-.193+i*.212+(y-.14)*.19,y)
      })
    }
    if(digit==='1') parts.patch(ink,1,3,(u,v)=>at(-.114+i*.212+.082*v,.22+u*.05+.032*v))
  }
}

function cabin(d:Form,body:Parts,trim:Parts,glass:Parts,paint:number,hood:(x:number,z:number)=>number){
  const [start,a,b,end]=d.canopy
  const {id}=d
  const hatch=id===23,proto=id===88,gt=id===12,targa=id===31
  const radius=(z:number)=>d.radius*(1-.04*Math.min(abs(z-.207),1.35)**2)
  const dome=(t:number,z:number,margin=0):XYZ=>{
    const angle=t*PI/2
    const x=radius(z)*sin(angle)
    const slope=z<a?(a-z)/(a-start):z>b?(z-b)/(end-b):0
    const mid=d.roof-.034*(z-.21)**2
    const y=hood(x,z)
    const h=(1-clamp(slope)**(hatch?1.66:gt?1.32:1.65))*(cos(angle)**(hatch?.415:gt?.505:.713))
    return [x+margin*sin(angle),mix(y-.014,mid,h)+margin*cos(angle),z]
  }
  glass.patch(proto?0x251456:0x152547,24,48,(u,v)=>dome(2*u-1,mix(start,end,v)),true)
  if(!proto){
    const cap=(u:number,v:number)=>dome(mix(-.655,.655,u),mix(a,b,v),.012)
    if(id!==56)body.patch(targa?carbon:paint,22,12,cap,true)
    if(targa)body.patch(silver,24,5,(u,v)=>dome(mix(-1,1,u),mix(.395,.638,v),.021),true)
    for(const s of sides){
      if(gt)body.patch(0xffead0,3,10,(u,v)=>{
        const z=mix(a,b,v)
        return dome(s*Math.asin(mix(.019,.129,u)/radius(z))*2/PI,z,.016)
      },s>0)
      const frame=targa?carbon:paint
      body.patch(frame,3,42,(u,v)=>dome(s*mix(.616,.677,u),mix(start,end,v),.018),s>0)
      if(gt&&!trim.compact){
        trim.patch(black,1,32,(u,v)=>dome(s*mix(.598,.623,u),mix(start,end,v),.02),s>0)
        trim.patch(black,1,32,(u,v)=>dome(s*mix(.675,.701,u),mix(start,end,v),.02),s>0)
        trim.patch(black,20,1,(u,v)=>dome(mix(-.61,.61,u),(s>0?b:a)+s*.024*v,.016),s>0)
      }
      if(!targa)body.patch(frame,8,20,(u,v)=>dome(s*mix(.642,.998,v),mix(b-.009+.39*v,end,u),.016),s<0)
      trim.patch(carbon,2,8,(u,v)=>dome(s*mix(.634,.998,v),.184+.113*u+.037*v,.016),s<0)
      trim.patch(carbon,2,28,(u,v)=>dome(s*mix(gt?.966:.921,.994,u),mix(start,end,v),.017),s>0)
    }
  }
  if(hatch){
    body.box(paint,[0,1.654,.098],[.524,.113,.452],.048,[-.023,0,0])
    trim.box(black,[0,1.664,-.12],[.422,.065,.024],.01)
    body.box(paint,[0,1.032,-1.216],[.552,.139,.398],.033,[-.121,0,0])
    trim.box(carbon,[0,1.036,-1.411],[.455,.059,.028],.013)
    trim.box(black,[0,1.133,2.055],[.48,.025,.026],.009,[0,0,.145])
  }
  if(id===56){
    for(let i=0;i<5;i++){
      trim.box(carbon,[0,1.091-i*.066,.943+i*.114],[.783+i*.036,.032,.157],.012,[.42,0,0])
    }
  }
  if(proto){
    for(const s of sides){
      body.patch(paint,2,36,(u,v)=>dome(s*mix(.707,.781,u),mix(start,end,v),.018),s>0)
    }
    for(const s of sides){
      body.patch(paint,3,24,(u,v)=>{
        const z=.451+v*1.454
        return [s*mix(.102,.022,u),mix(.715,1.12+.388*v**2.62,u),z]
      },s>0)
    }
    body.patch(paint,3,24,(u,v)=>[mix(-.022,.022,u),1.12+.388*v**2.62,.451+v*1.454],true)
    body.patch(paint,3,3,(u,v)=>[mix(-1,1,u)*mix(.102,.022,v),mix(.715,1.508,v),1.905])
  }
}

/** Thin panels following the curved nose or tail. All boundary points are
 * fractional positions across the half-width of the car, in metres. */
type XY=[number,number]
function faces(d:Form,body:Parts,trim:Parts,light:Parts,paint:number,
               hood:(x:number,z:number)=>number,taper:(x:number,z:number)=>number){
  const {id,tailHeight}=d
  const hatch=id===23,proto=id===88,gt=id===12,targa=id===31,wedge=id===56
  const at=(side:number,face:number,z:number,depth:number,x:number,y:number):XYZ=>
    [side*x,y,taper(x,z)+face*depth]
  for(const face of sides){
    const aft=face>0, z=aft?rear:d.nose,w=d.width[aft?4:0]
    const roll=wedge?.068:hatch?.086:.106
    const shoulder=w-(wedge?.083:targa?.164:.112)
    body.patch(paint,42,6,(u,v)=>{
      const x=w*(2*u-1)
      const q=clamp((abs(x)-shoulder)/(w-shoulder))
      const y=mix(.145,hood(x,z)-roll*(1-sqrt(max(0,1-q*q))),v)
      return at(1,face,z,0,x,y)
    },!aft)
    const plate=(target:Parts,color:number,depth:number,s:number,low:XY[],high:XY[])=>{
      for(let i=1;i<low.length;i++){
        const [a,b]=low[i-1],[c,e]=low[i],[f,g]=high[i-1],[h,j]=high[i]
        target.patch(color,6,1,(u,v)=>at(s,face,z,depth,
          mix(mix(a,c,u),mix(f,h,u),v),mix(mix(b,e,u),mix(g,j,u),v)),face*s<0)
      }
    }
    // A wrap-around splitter follows the varying radius of the bumper,
    // returning to the front of the wheel arch instead of a straight shelf.
    const outline=id===62?lime:id===99?0xffb247:proto?0xb160ff:hatch?lime:gt?0x343958:paint
    const lip=(u:number,v:number,depth:number):XYZ=>{
      const x=(u*2-1)*(w+.078)
      const y=.073+v+abs(x)**4*(wedge||proto?.05:.026)
      return [x,y,taper(x,z)+face*(.107-.16*abs(x)**7+depth)]
    }
    trim.patch(black,36,2,(u,v)=>lip(u,v*.055,0),!aft)
    body.patch(outline,36,1,(u,v)=>lip(u,.055+v*.023,.001),!aft)
    trim.patch(carbon,36,2,(u,v)=>lip(u,.078,-.303*v),!aft)
    trim.patch(black,36,2,(u,v)=>lip(u,.001,-.303*v),aft)
    if(d.coachwork)continue
    const grilleTop=aft?(hatch?.536:wedge?.552:.472):hatch?.61:targa?.411:proto||wedge?.313:.427
    for(const s of sides){
      // Curved corners at either end of the undertray.
      const bottom=hatch?.577:.451
      const cornerX=w-.058
      body.box(paint,[s*cornerX,bottom*.5+.084,taper(cornerX,z)-face*.101],
        [.137,bottom-.148,.264],.052,[0,s*face*.214,-s*.137])
      const stripe=gt?0xffead0:paint
      if(gt)plate(body,stripe,.008,s,[[.019,.149],[.129,.149]],[[.019,hood(.019,z)+.001],[.129,hood(.129,z)+.001]])
      const w1=aft?targa?.682:.789:hatch?.553:wedge||proto?.605:.579
      const w2=w1-(targa?-.075:.116)
      plate(trim,carbon,.018,s,[[0,.113],[w1+.027,.113]],[[0,grilleTop+.031],[w2+.027,grilleTop+.031]])
      plate(trim,black,.027,s,[[0,.126],[w1,.126]],[[0,grilleTop],[w2,grilleTop]])
      if(hatch||proto)
        plate(body,outline,.037,s,[[0,grilleTop-.018],[w2,grilleTop-.018]],[[0,grilleTop],[w2,grilleTop]])
      if(!aft){
        for(let j=0;j<6;j++){
          const x=.025+j*(w2-.039)/6
          trim.box(graphite,[s*x,(grilleTop+.121)/2,taper(x,z)-.039],[.009,grilleTop-.131,.007],0,[0,0,-s*.11])
        }
        for(let j=0;j<4;j++){
          const y=mix(.174,grilleTop-.025,j/3)
          plate(trim,graphite,.045,s,[[0,y],[w2-.05,y]],[[0,y+.007],[w2-.05,y+.007]])
        }
        if(hatch){
          trim.box(carbon,[s*.698,.396,taper(.7,z)-.02],[.209,.304,.076],.038)
          trim.box(black,[s*.698,.39,taper(.7,z)-.053],[.186,.243,.038],.018)
          light.box(white,[s*.698,.39,taper(.7,z)-.077],[.11,.136,.012],.013)
          trim.box(black,[s*.698,.39,taper(.7,z)-.086],[.056,.071,.012])
        }else if(targa){
          trim.box(black,[s*.68,.297,taper(.68,z)-.083],[.183,.156,.058],.023)
        }else{
          const start=.541,end=w-.028
          plate(trim,carbon,.074,s,[[start+.097,.16],[end,.151]],[[start,.397],[end-.042,.472]])
          plate(trim,black,.08,s,[[start+.121,.169],[end-.025,.176]],[[start+.022,.382],[end-.064,.436]])
          if(gt&&!trim.compact){
            plate(body,paint,.105,s,[[.575,.141],[.675,.151]],[[.462,.43],[.503,.423]])
            plate(body,paint,.103,s,[[.657,.141],[.86,.151]],[[.675,.178],[.84,.182]])
          }
          if(!gt)plate(body,proto?silver:paint,.088,s,[[.421,.16],[.469,.15]],[[.769,.473],[.819,.467]])
        }
      }
      if(id===39){
        // Marker lamps below the separate pop-up and full-width tail assemblies.
        const y=aft?.374:.521
        plate(trim,carbon,.037,s,[[.589,y],[.844,y]],[[.614,y+.061],[.857,y+.061]])
        plate(light,aft?red:0xff9c44,.044,s,[[.62,y+.011],[.828,y+.011]],[[.638,y+.048],[.835,y+.048]])
      }else if(hatch||targa&&!aft){
        const x=hatch?(aft?.586:.571):.584, y=aft?tailHeight:hatch?.786:.643
        const zz=taper(x,z)
        if(targa){
          // Recessed, swept oval projector lamps.
          const lamp=(target:Parts,color:number,r:number,depth:number)=>
            target.cyl(color,[s*x,y,zz-depth],r,.028)
          lamp(trim,carbon,.16,.034)
          lamp(light,white,.138,.052)
          lamp(trim,black,.113,.067)
          lamp(trim,0x334670,.072,.079)
          light.cyl(white,[s*x-.025,y+.033,zz-.094],.019,.012)
        }else{
          if(s>0)trim.box(carbon,[0,y,z+face*.018],[1.571,.284,.063],.033)
          trim.box(black,[s*x,y,z+face*.043],[.403,.306,.057],.025)
          if(!aft&&s>0){
            trim.box(black,[0,y,z-.059],[.784,.208,.038],.016)
            trim.box(graphite,[0,y,z-.081],[.749,.039,.015])
            body.box(paint,[0,y,z-.094],[.186,.063,.024],.012)
          }
          light.box(aft?red:white,[s*x,y,z+face*.078],[.32,.212,.042],.021)
          trim.box(aft?0x5c102b:0x1d2c4a,[s*x,y,z+face*.096],[.256,.144,.032],.016)
          if(!aft)light.box(white,[s*x,y,z-.119],[.052,.089,.012])
        }
      }else if(aft&&targa){
        if(s>0)trim.box(black,[0,.674,rear+.017],[1.506,.197,.076],.038)
        light.box(red,[s*.49,.688,2.165],[.413,.126,.046],.023)
        trim.box(0x57081e,[s*.49,.688,2.187],[.351,.077,.024],.012)
      }else{
        const y=aft?tailHeight:wedge?.446:proto?.437:.598
        const col=aft?red:proto?ice:white
        const startX=gt?(aft?.194:.298):proto?.157:.241
        const lift=aft?(gt?.078:.091):gt?.146:.184
        const rise=aft?.054:gt?.035:.061
        const x1=.482,x2=gt?.862:.915
        const edge=(target:Parts,color:number,depth:number,t:number)=>{
          plate(target,color,depth,s,[[startX,y-.035],[x1,y-.082-t],[x2-.089,y-.007-t]],
            [[startX+.078,y+.047+t],[x1,y+.055+t],[x2,y+lift+t]])
        }
        edge(trim,carbon,.015,.02)
        edge(trim,black,.029,.012)
        if(aft&&gt){
          plate(light,col,.046,s,[[.258,y-.008],[.36,y-.062],[.647,y-.055],[.754,y-.011]],
            [[.267,y+.019],[.369,y-.021],[.644,y-.019],[.823,y+.079]])
          plate(light,0xff5352,.051,s,[[.277,y+.012],[.647,y+.015],[.695,y+.032]],
            [[.303,y+.039],[.669,y+.046],[.755,y+.063]])
        }else if(!aft&&gt){
          if(!trim.compact){
            plate(trim,0x416394,.037,s,[[.329,y-.013],[.44,y-.067],[.76,y-.004]],
              [[.372,y+.024],[.45,y+.004],[.838,y+lift]])
          }
          plate(light,white,.042,s,[[.342,y-.011],[.44,y-.053],[.748,y+.006]],
            [[.367,y+.006],[.445,y-.015],[.823,y+lift-.016]])
          plate(trim,0x2f3c58,.048,s,[[.505,y-.004],[.717,y+.038]],[[.512,y+.032],[.793,y+.119]])
        }else{
          const start=startX+.043
          plate(light,col,.042,s,[[start,y-.021],[x1,y-.051],[x2-.115,y+.007]],
            [[start+.07,y+.011],[x1,y-.051+rise],[x2-.009,y+lift-.012]])
          plate(light,col,.045,s,[[x2-.22,y+.004],[x2-.124,y+.019]],
            [[x2-.09,y+lift-.054],[x2-.037,y+lift-.019]])
        }
        plate(light,aft?0xffb7a8:0xfaffff,.056,s,
          [[x1,y-.04],[x2-.127,y+.02]],[[x1,y-.031],[x2-.11,y+.033]])
      }
      if(aft){
        if(wedge||proto){
          plate(trim,black,.019,s,[[0,.468],[.423,.504]],[[0,.741],[.432,.709]])
          for(let k=0;k<4;k++){
            const y=.532+k*.043
            plate(trim,graphite,.025,s,[[0,y],[.329,y]],[[0,y+.009],[.329,y+.009]])
          }
        }else if(gt){
          light.box(red,[0,.28,2.174],[.03,.273,.025],.009)
        }
      }
    }
  }
  // Centre nozzles are fixed to the same mounts as the nitro streaks.
  for(const s of sides){
    for(const x of gt?[.29,.542]:[.29]){
      const r=gt?.102:.128
      trim.cyl(graphite,[s*x,.313,2.214],r+.018,.164)
      trim.cyl(black,[s*x,.313,2.289],r,.034)
      trim.ring(silver,[s*x,.313,2.301],r,.009)
      light.ring(0x5bcdde,[s*x,.313,2.311],r*.767,.005)
    }
    for(const x of [.078,gt?.674:.468,gt?.736:.577])
      trim.box(carbon,[s*x,.202,2.123],[.023,.176,.176],0,[.253,0,0])
  }
}

function wings(d:Form,body:Parts,trim:Parts,light:Parts,paint:number){
  const {id}=d
  if(id===31){
    body.box(paint,[0,.935,2.015],[1.623,.11,.244],.051,[-.19,0,0])
    body.box(paint,[0,.865,1.974],[1.326,.121,.205],.036)
    return
  }
  const height=id===23?1.615:id===88?1.408:id===56?1.225:1.322
  const z=id===23?1.833:1.872
  const span=id===23?.875:id===88?1.062:1.007
  const blade=id===88?paint:carbon
  trim.box(blade,[0,height,z],[span*2,.072,.247],.026,[-.109,0,0])
  trim.box(graphite,[0,height+.031,z+.126],[span*2,.035,.026],.009)
  if(id===88)light.box(0xb341ff,[0,height+.054,z+.133],[2*span,.009,.007])
  for(const s of sides){
    const x=s*(id===23?.575:.492), y0=id===23?1.215:id===56?.793:.813
    trim.box(carbon,[x,(height+y0)/2,z-.078],[.051,height-y0+.03,.139],.012,[id===23?.523:.323,0,0])
    const ends=id===23?black:paint
    body.box(ends,[s*span,height+.012,z],[.061,id===23?.132:.189,.338],.026,
      [id===56?-.456:-.151,0,id===88?-s*.396:0])
  }
}
