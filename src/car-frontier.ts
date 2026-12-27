import {door,fascia,fittings,diffuser,type TouringSkin} from './car-tour.ts'
type Point=[number,number,number]
const {sin,cos,PI}=Math
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t
const sides=[-1,1]
const graphite=0x232b3a,ink=0x090f1c,black=0x090b13,steel=0x454e60
const silver=0xdce4ef,cream=0xfff4de,orange=0xff840a,yellow=0xffe000
const ice=0xb2faff,white=0xfffff5,scarlet=0xff1222

/** Three roof lines share a pillar frame. Each pane is a curved patch joining
 * the exact roof and bonnet profiles, with extra width for the door seals. */
function cabin(c:TouringSkin,style:'hatch'|'coupe'|'truck'){
  const {trim,glass,body,paint,roof,hood,radius}=c
  const hatch=style==='hatch',sport=style==='coupe'
  const [front,a,b,end]=c.canopy
  const cap=hatch?cream:paint
  const top=sport?.601:hatch?.682:.733
  function arc(x:number,z:number){
    const t=(z-a)/(b-a)
    return roof-.054*(x/top)**2-(hatch?.063:.033)*(2*t-1)**2
  }
  const width=(v:number)=>lerp(radius,top,v)+.024*sin(PI*v)
  body.patch(cap,20,14,(u,v)=>{
    const x=top*(u*2-1),z=lerp(a,b,v)
    return [x,arc(x,z),z]
  },true)
  for(const s of sides){
    const side=(u:number,v:number,d=0):Point=>{
      const z=lerp(lerp(front,end,u),lerp(a,b,u),v)
      const x=width(v)
      return [s*(x+d),lerp(hood(x,z)-.018,arc(top,lerp(a,b,u)),v),z]
    }
    glass.patch(0x13223d,24,10,side,s>0)
    trim.patch(ink,24,2,(u,v)=>side(u,.085*v,.011),s>0)
    const surround=hatch?ink:paint
    body.patch(surround,2,8,(u,v)=>side(.053*u,v,.011),s>0)
    body.patch(surround,6,12,(u,v)=>side(1-u*(sport?.182+.116*v:.087),v,.013),s>0)
    body.patch(cap,24,3,(u,v)=>side(u,.86+.14*v,.014*sin(PI*(1-v)*.68)),s>0)
    if(hatch||sport)trim.patch(ink,2,10,(u,v)=>side((hatch?.537:.591)+.055*u,.09+.782*v,.009),s>0)
    // A thin edge reflection runs across the glass below the headlining.
    glass.patch(0x2a4365,14,1,(u,v)=>side(.066+.439*u,.789+.021*v+.033*u,.006),s>0)
    const window=(u:number,v:number,d=0):Point=>{
      const z=lerp(s<0?front:end,s<0?a:b,v),n=2*u-1,x=n*width(v)
      return [x,lerp(hood(x,z)-.02,arc(top*n,s<0?a:b),v),z+s*(d+.053*(1-n*n)*sin(PI*v))]
    }
    glass.patch(0x14213c,20,12,window,s<0)
    for(const u0 of [0,.967])body.patch(surround,2,12,(u,v)=>window(u0+.033*u,v,.011),s<0)
    trim.patch(ink,20,2,(u,v)=>window(u,.113*v,.008),s<0)
    body.patch(cap,20,1,(u,v)=>window(u,.933+.067*v,.008),s<0)
    const h=sport?.799:.892,z=sport?.418:hatch?.531:.313
    trim.box(ink,[s*(c.sideX(z,h)+.014),h,z],[.027,.033,.152],.011)
    if(!trim.compact){
      for(const edge of [front+.191,z+.127]){
        const skin=door(c,s)
        trim.patch(steel,1,10,(u,v)=>skin(edge+.007*u+.066*(1-v)**4,.27+v*(h-.186),.008),s>0)
      }
      // Seat backs and contrasting harnesses visible through lightly tinted glass.
      const z0=sport?.706:hatch?.631:.218
      trim.box(graphite,[s*.356,roof-.492,z0],[.437,.481,.142],.061,[.12,0,0])
      trim.box(ink,[s*.356,roof-.235,z0+.037],[.269,.176,.115],.047)
      for(const x of [.257,.45])body.box(hatch?orange:paint,[s*x,roof-.443,z0-.08],
        [.056,.333,.027],0,[.12,0,0])
    }
  }
}

function grille(c:TouringSkin,y:number,h:number,width:number){
  const front=fascia(c,false)
  for(const s of sides){
    front(c.trim,black,.022,s,[[0,y],[width,y]],[[0,y+h],[width-.071,y+h]])
    for(let i=0;i<4;i++){
      const h0=y+h*(i+.58)/4
      front(c.trim,graphite,.029,s,[[0,h0],[width-.083,h0]],[[0,h0+.008],[width-.083,h0+.008]])
    }
    if(!c.trim.compact)for(let i=0;i<6;i++){
      const x=(width-.106)*(i+.53)/6
      front(c.trim,graphite,.032,s,[[x,y],[x+.008,y]],[[x+.032,y+h],[x+.04,y+h]])
    }
  }
}

export function kingfisher(c:TouringSkin){
  const {body,trim,light,surface,paint}=c
  const front=fascia(c,false),tail=fascia(c,true)
  cabin(c,'hatch')
  fittings(c,orange,orange,cream,-.124,.613,1.02)
  diffuser(c,.441,orange)
  grille(c,.177,.399,.548)
  for(const s of sides){
    const skin=door(c,s)
    // Separate vanes and a central quill in ivory, tapering above the rear arch.
    body.patch(cream,2,38,(u,v)=>skin(-.443+1.689*v,.264+.645*v**1.43+u*.027,.022),s<0)
    for(let i=0;i<4;i++){
      body.patch(cream,3,12,(u,v)=>{
        const z=.176+i*.195+(.198+i*.034)*v
        const y=.408+.092*i+(.231+.006*i)*v-.03*sin(v*PI)
        return skin(z+.119*u*(1-v*v),y,.019)
      },s<0)
      body.patch(cream,2,12,(u,v)=>skin(.137+i*.178+.329*v,
        .401+.079*i+v*(.089+i*.009)+u*.071*(1-v*v),.025),s<0)
    }
    body.patch(orange,2,26,(u,v)=>skin(-.495+1.312*v,.223+.349*v**1.341+u*(.05-.043*v),.022),s<0)
    trim.patch(ink,4,13,(u,v)=>surface(s*(.42+.175*u),-1.418+v*.342+.084*u,.009),s>0)
    front(trim,ink,.026,s,[[.209,.684],[.489,.603],[.781,.646]],[[.262,.734],[.509,.763],[.846,.847]])
    front(light,ice,.041,s,[[.263,.685],[.497,.633],[.754,.669]],[[.372,.698],[.514,.674],[.807,.787]])
    trim.box(black,[s*.721,.379,c.taper(.721,c.nose)-.03],[.191,.416,.084],.039)
    for(const x of [.686,.753]){
      light.box(orange,[s*x,.399,c.taper(x,c.nose)-.093],[.039,.277,.021],.009,[0,0,s*.143])
      light.box(cream,[s*x,.399,c.taper(x,c.nose)-.105],[.012,.225,.011],0,[0,0,s*.143])
    }
    tail(trim,black,.028,s,[[.531,.597],[.815,.644]],[[.683,.921],[.837,.902]])
    tail(light,scarlet,.049,s,[[.57,.626],[.788,.675]],[[.657,.727],[.808,.867]])
    tail(light,orange,.052,s,[[.651,.774],[.745,.768]],[[.692,.848],[.758,.841]])
    body.box(orange,[s*.495,1.604,1.475],[.483,.072,.347],.029,[-.174,0,-s*.143])
    trim.box(ink,[s*.507,1.551,1.391],[.153,.132,.173],.025,[.286,0,0])
  }
  trim.box(ink,[0,.61,2.117],[.61,.161,.046],.02)
  light.box(scarlet,[0,1.514,1.546],[.61,.023,.033])
  body.box(cream,[0,1.563,1.385],[1.356,.109,.227],.048)
  trim.box(black,[0,1.114,1.957],[.521,.021,.042],.008,[0,0,.07])
  body.box(paint,[0,.509,2.103],[.904,.039,.041])
}

export function moon(c:TouringSkin){
  const {body,trim,light,paint}=c
  const front=fascia(c,false),tail=fascia(c,true)
  cabin(c,'coupe')
  fittings(c,paint,steel,silver,.015,.588,1.143)
  diffuser(c,.435,graphite)
  grille(c,.148,.323,.553)
  for(const s of sides){
    const side=door(c,s)
    body.patch(silver,3,34,(u,v)=>side(-.891+1.774*v,.241+.16*v+u*.069*sin(PI*v),.014),s<0)
    body.patch(silver,3,29,(u,v)=>{
      const t=.031+v*1.41,z=1.397-(.539+u*.127*sin(v*PI))*cos(t)
      return side(z,.416+(.473+.071*u*sin(v*PI))*sin(t),.017)
    },s<0)
    for(let i=0;i<3;i++){
      trim.patch(ink,2,7,(u,v)=>side(-.928+.095*i+.06*u+.071*v,.546+.186*v,.019),s<0)
    }
    front(trim,black,.039,s,[[.178,.519],[.743,.532]],[[.406,.653],[.886,.701]])
    front(light,white,.049,s,[[.287,.539],[.498,.564],[.72,.553]],
      [[.402,.584],[.509,.605],[.821,.667]])
    front(trim,graphite,.041,s,[[.551,.181],[.839,.18]],[[.56,.399],[.763,.446]])
    front(trim,black,.044,s,[[.622,.202],[.789,.196]],[[.608,.38],[.763,.393]])
    tail(trim,ink,.017,s,[[0,.519],[.864,.532]],[[0,.835],[.895,.821]])
    tail(trim,black,.023,s,[[0,.544],[.831,.566]],[[0,.811],[.858,.797]])
    // A deep red radiused crescent, a warm core and split tips.
    for(const [color,width,d] of [[scarlet,.084,.038],[0xffc7a3,.024,.044]]){
      light.patch(color,28,2,(u,v)=>{
        const x=.56+.246*(2*u-1)
        return [s*x,.786-(.153+width*(1-v))*sin(PI*u)**.704,c.taper(x,c.rear)+d]
      },s<0)
    }
    tail(light,scarlet,.03,s,[[.579,.416],[.828,.416]],[[.579,.445],[.814,.445]])
  }
  // Rolled ducktail emerging from the boot lid, no elevated stays.
  for(const rear of [true,false]){
    body.patch(paint,34,7,(u,v)=>{
      const x=(u*2-1)*(.919-.021*v)
      return [x,.865+v*(.183+.033*x*x),c.taper(x,c.rear)+.084*v-(rear?0:.266-.216*v)]
    },!rear)
  }
  body.patch(paint,34,2,(u,v)=>{
    const x=(u*2-1)*.898
    return [x,1.048+.033*x*x,c.taper(x,c.rear)+.034+.05*v]
  },true)
  for(const s of sides)body.patch(paint,2,7,(u,v)=>{
    const x=s*(.919-.021*v)
    return [x,.865+v*(.183+.033*x*x),c.taper(x,c.rear)+.084*v-u*(.266-.216*v)]
  },s<0)
}

export function ray(c:TouringSkin){
  const {body,glass,trim,light,paint,surface,hood}=c
  const front=fascia(c,false),tail=fascia(c,true)
  const bubble=(a:number,v:number,d=0):Point=>{
    const z=lerp(c.canopy[0],c.canopy[3],v),span=sin(PI*v)
    const x=c.radius*sin(a)*(.48+.52*span)
    return [x,lerp(hood(x,z)-.013,c.roof+.119*(.452-v),span**1.237*cos(a)**.753)+d,z]
  }
  glass.patch(0x0f1933,30,45,(u,v)=>bubble((u-.5)*PI,v),true)
  body.patch(paint,14,9,(u,v)=>bubble((u-.5)*.734,.535+v*.171,.011),true)
  trim.box(ink,[0,1.197,.257],[.267,.118,.166],.056)
  body.box(paint,[0,1.236,.269],[.309,.083,.173],.039)
  diffuser(c,.464,yellow)
  for(const s of sides){
    const skin=door(c,s)
    body.patch(paint,3,45,(u,v)=>bubble(s*(1.339+.212*u),v,.019),s>0)
    trim.patch(ink,5,29,(u,v)=>skin(-.924+1.846*v,.199+.144*v**4+u*(.359+.146*v),.013),s<0)
    body.patch(yellow,2,31,(u,v)=>skin(-.886+1.733*v,.198+.126*v**3+.037*u,.022),s<0)
    trim.box(black,[s*.928,.142,.012],[.238,.069,1.913],.028)
    c.stamp(white,(x,y)=>skin(.091-s*x,.297+y,.034))
    body.patch(yellow,4,34,(u,v)=>{
      const z=c.nose+1.762*v
      return surface(s*(.387+.382*v+.124*(1-v)*u),z,.021)
    },s>0)
    trim.patch(black,6,18,(u,v)=>surface(s*(.252+.107*u+.126*v),c.nose+.376+.69*v+.097*u,.026),s>0)
    trim.patch(black,5,19,(u,v)=>surface(s*(.516+.16*u),.15+.963*v,.018),s>0)
    front(trim,black,.018,s,[[0,.132],[.42,.147],[.878,.16]],[[0,.372],[.473,.445],[.924,.547]])
    front(body,paint,.042,s,[[.073,.132],[.151,.149]],[[0,.407],[.054,.415]])
    front(trim,steel,.053,s,[[.427,.149],[.465,.159]],[[.304,.409],[.338,.422]])
    tail(trim,black,.018,s,[[0,.361],[.856,.184]],[[0,.578],[.891,.658]])
    for(const [aft,color] of [[false,0x43e7ff],[true,scarlet]] as const){
      const z=aft?c.rear:c.nose
      for(const [width,ink,depth] of [[.067,color,.038],[.019,aft?0xffd2ab:white,.041]]){
        light.patch(ink,26,2,(u,v)=>{
          const x=u*.886
          const y=aft?.536+.128*sin(u*2.839):.383+.129*sin(u*1.946)
          return [x*s,y+width*(v-.5),c.taper(x,z)+(aft?depth:-depth)]
        },s===(aft?-1:1))
      }
    }
    // Two independently raked stabilisers with a yellow swept leading edge.
    const fin=(u:number,v:number,f:number):Point=>{
      const z=lerp(.933+.729*v,1.957+.093*v,u),x=.637+.109*v+(.054-.042*v)*f
      return [s*x,lerp(hood(.657,z)-.03,1.343+.038*sin(PI*u),v),z]
    }
    for(const edge of sides){
      body.patch(paint,12,6,(u,v)=>fin(u,v,edge),s===edge)
      body.patch(yellow,3,6,(u,v)=>fin(u*(.073+.123*v),v,edge*1.173),s===edge)
    }
    body.patch(paint,10,1,(u,v)=>fin(u,1,2*v-1),s<0)
    for(const t of [0,1])body.patch(t?paint:yellow,1,8,(u,v)=>fin(t,v,2*u-1),s<0)
    for(const x of [.581,.722,.864])trim.box(graphite,[s*x,.222,2.104],[.027,.21,.197],0,[.283,0,0])
  }
}

export function bear(c:TouringSkin){
  const {body,trim,light,paint,nose,taper,surface}=c
  const front=fascia(c,false),tail=fascia(c,true)
  cabin(c,'truck')
  fittings(c,graphite,steel,cream,-.359,.579,1.053)
  grille(c,.338,.493,.601)
  diffuser(c,.459,graphite)
  // The bed cover starts at the cab's back wall, with a shallow inset rail.
  trim.patch(graphite,16,18,(u,v)=>surface((2*u-1)*.802,.459+1.619*v,.009),true)
  trim.box(ink,[0,1.075,.468],[1.668,.053,.085],.016)
  trim.box(ink,[0,1.06,2.05],[1.684,.057,.055],.016)
  light.box(scarlet,[0,1.563,.354],[.616,.033,.038],.01)
  for(let j=0;j<9;j++){
    trim.patch(steel,15,1,(u,v)=>surface((2*u-1)*.784,.599+j*.154+.011*v,.014),true)
  }
  const trimBar=(color:number,y:number,h:number,d:number)=>{
    for(const s of sides)tail(trim,color,d,s,[[0,y],[.716,y]],[[0,y+h],[.716,y+h]])
  }
  trimBar(ink,.485,.327,.013)
  trimBar(paint,.493,.301,.022)
  trimBar(black,.746,.063,.035)
  trimBar(cream,.598,.024,.034)
  for(const s of sides){
    const side=door(c,s)
    trim.patch(ink,4,22,(u,v)=>side(-.893+1.692*v,.284+.123*v+u*.417,.012),s<0)
    for(const y0 of [.26,.7]){
      body.patch(cream,2,32,(u,v)=>{
        const z=-1.109+2.054*v
        const step=.121*Math.max(0,Math.min(1,(z+.811)/.146))
        return side(z,y0+step+.033*u,.024)
      },s<0)
    }
    trim.patch(ink,1,42,(u,v)=>side(-1.08+2.011*v,.195+.039*u,.017),s<0)
    body.patch(cream,3,24,(u,v)=>surface(s*(.39+.027*u),nose+v*1.213,.014),s>0)
    trim.patch(ink,2,22,(u,v)=>surface(s*(.778+.038*u),.485+1.554*v,.022),s>0)
    trim.patch(ink,1,13,(u,v)=>side(.442+u*.013,.256+.753*v,.028),s<0)
    trim.box(graphite,[s*.721,.63,taper(.721,nose)-.027],[.418,.469,.113],.046)
    trim.box(black,[s*.721,.633,taper(.721,nose)-.068],[.348,.365,.111],.044)
    for(const y of [.485,.788]){
      light.box(cream,[s*.699,y,taper(.721,nose)-.139],[.273,.051,.031],.014)
    }
    light.box(cream,[s*.832,.638,taper(.721,nose)-.139],[.049,.345,.03],.014)
    front(trim,black,.04,s,[[0,.149],[.56,.151]],[[0,.292],[.491,.298]])
    front(trim,graphite,.031,s,[[.616,.154],[.887,.154]],[[.601,.304],[.819,.346]])
    tail(trim,black,.036,s,[[.72,.459],[.909,.478]],[[.72,.905],[.904,.91]])
    tail(light,scarlet,.048,s,[[.769,.497],[.868,.497]],[[.769,.872],[.86,.872]])
    tail(light,cream,.052,s,[[.774,.541],[.869,.548]],[[.774,.577],[.863,.584]])
  }
  body.box(paint,[0,1.055,-1.753],[.692,.206,.682],.081,[-.079,0,0])
  trim.box(black,[0,1.052,-2.084],[.579,.107,.047],.02)
  for(let i=-4;i<=4;i++)trim.box(steel,[i*.054,1.052,-2.109],[.008,.088,.007])
}
