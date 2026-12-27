import type {Parts} from './car'

type Point=[number,number,number]
type XY=[number,number]
type Surface=(x:number,z:number,lift?:number)=>Point

export type TouringSkin={
  body:Parts,trim:Parts,glass:Parts,light:Parts,paint:number,
  nose:number,frontAxle:number,rear:number,canopy:number[],
  roof:number,radius:number,hood:(x:number,z:number)=>number,
  surface:Surface,sideX:(z:number,y:number)=>number,taper:(x:number,z:number)=>number,
  driver:boolean,stamp:(color:number,skin:(x:number,y:number)=>Point)=>void
}
const sides=[-1,1]
const {PI,sin,cos,abs,sqrt}=Math
const mix=(a:number,b:number,u:number)=>a+(b-a)*u
const black=0x080d1a,carbon=0x1c2334,steel=0x414e63,chrome=0xc2ccdf
const red=0xff1533,white=0xfffaff,ice=0xc7efff,orange=0xff8c18,cream=0xfff3cd
const blue=0x1544d6,lime=0xcaff15,copper=0xcb5e18,wine=0x8c2321,crimson=0xd60a2c,gold=0xfdb448

// Curved ribbons keep the paintwork in the same meshes as its sheet metal.
export function fascia(c:TouringSkin,aft:boolean){
  const face=aft?1:-1,z=aft?c.rear:c.nose
  return (p:Parts,ink:number,depth:number,s:number,bottom:XY[],top:XY[])=>{
    for(let i=1;i<bottom.length;i++){
      const [x0,y0]=bottom[i-1],[x1,y1]=bottom[i]
      const [x2,y2]=top[i-1],[x3,y3]=top[i]
      p.patch(ink,8,1,(u,v)=>{
        const x=s*mix(mix(x0,x1,u),mix(x2,x3,u),v)
        const y=mix(mix(y0,y1,u),mix(y2,y3,u),v)
        return [x,y,c.taper(x,z)+face*depth]
      },s!==face)
    }
  }
}

export function door(c:TouringSkin,s:number):Surface{
  return (z,y,lift=0)=>{
    const x=c.sideX(z,y)
    return [s*(x+lift),y,c.taper(x,z)]
  }
}

export function fittings(c:TouringSkin,mirror:number,belt:number,ink:number,z:number,y:number,scale=1){
  const {frontAxle,trim,body}=c
  const start=frontAxle+.413,end=.952
  for(const s of sides){
    const skin=door(c,s)
    const mz=c.canopy[0]+.347,my=c.hood(.698,mz)+.085
    trim.box(carbon,[s*.887,my,mz],[.316,.037,.065],.015,[0,-s*.19,0])
    body.box(mirror,[s*1.041,my+.052,mz+.023],[.192,.137,.171],.065)
    trim.box(steel,[s*1.041,my+.052,mz+.105],[.149,.082,.013],.005)
    trim.box(carbon,[s*.907,.175,(start+end)/2],[.19,.115,end-start+.058],.017)
    body.box(belt,[s*1.001,.203,(start+end)/2],[.029,.048,end-start+.055],.01)
    c.stamp(ink,(a,b)=>skin(z-s*a*scale,y+(b-.14)*scale,.032))
  }
}

export function diffuser(c:TouringSkin,height:number,accent:number){
  const tail=fascia(c,true)
  for(const s of sides){
    tail(c.trim,carbon,.016,s,[[0,.141],[.857,.15]],[[0,height+.042],[.743,height-.007]])
    tail(c.trim,black,.026,s,[[0,.145],[.819,.158]],[[0,height],[.715,height-.042]])
    tail(c.body,accent,.031,s,[[.45,height-.026],[.701,height-.042],[.804,.168]],
      [[.45,height-.002],[.726,height-.018],[.831,.168]])
  }
}

// The open cockpit reaches the seat pan. The dark inner wall follows
// the top edge so the driver and roll hoops sit inside the body.
const sill=.672, dash=-.55, back=.883
export function openDeck(p:Parts,paint:number,nose:number,rear:number,band:(z:number)=>number,top:Surface){
  for(const [a,b] of [[nose,dash],[back,rear]]){
    p.patch(paint,24,24,(u,v)=>{
      const z=mix(a,b,v)
      return top((u*2-1)*band(z),z)
    },true)
  }
  for(const s of sides){
    p.patch(paint,5,28,(u,v)=>{
      const z=mix(dash,back,v)
      return top(s*mix(sill,band(z),u),z)
    },s>0)
    p.patch(carbon,1,18,(u,v)=>top(s*sill,mix(dash,back,v),-.437*u),s>0)
    p.patch(carbon,18,1,(u,v)=>top(mix(-sill,sill,u),s>0?back:dash,-.464*v),s>0)
  }
}

function orangeBand(c:TouringSkin,top:Surface,start:number,end:number){
  for(const [w,ink,d] of [[.153,cream,.009],[.125,orange,.016]]){
    c.body.patch(ink,4,24,(u,v)=>top(.291+(2*u-1)*w,mix(start,end,v),d),true)
  }
}

function pilot(c:TouringSkin){
  const {body,trim}=c
  const x=-.326
  trim.box(carbon,[x,.854,.242],[.442,.455,.298],.147,[.17,0,0])
  for(const s of sides){
    body.box(orange,[x+s*.144,1.001,.151],[.055,.15,.283],.019,[.517,0,0])
    trim.box(steel,[x+s*.224,.942,-.041],[.109,.126,.472],.05,[.209,0,0])
    body.box(orange,[x+s*.208,.909,-.219],[.099,.1,.136],.033)
  }
  const sphere=(a:number,h:number,r:number):Point=>
    [x+r*sin(a)*cos(h),1.204+.201*sin(h),.187-r*1.12*cos(a)*cos(h)]
  body.patch(carbon,24,16,(u,v)=>sphere(PI*2*u,(v-.5)*PI,.18),true)
  trim.patch(black,16,5,(u,v)=>sphere((u-.5)*2.98,(v-.48)*.76,.192),true)
  body.patch(cream,4,16,(u,v)=>sphere(PI+(u-.5)*.348,(v-.5)*PI,.185),true)
  if(!body.compact){
    trim.patch(steel,12,2,(u,v)=>sphere((u-.5)*2.52,.19+.054*v,.193),true)
    for(const s of sides)trim.cyl(chrome,[x+s*.18,1.2,.196],.033,.019,true)
  }
}

export function citrus(c:TouringSkin){
  const {body,trim,light,glass,paint,surface,nose,rear}=c
  const front=fascia(c,false),tail=fascia(c,true)
  fittings(c,orange,paint,0x093946,-.046,.546,.85)
  orangeBand(c,surface,nose,dash)
  orangeBand(c,surface,back,rear)
  for(const [f,z,low] of [[front,nose,.449],[tail,rear,.45]] as const){
    for(const [w,ink,depth] of [[.153,cream,.01],[.125,orange,.017]]){
      const l=.291-w,r=.291+w
      f(body,ink,depth,1,[[l,low],[r,low]],[[l,c.hood(l,z)],[r,c.hood(r,z)]])
    }
  }
  trim.box(carbon,[0,.448,.198],[1.372,.12,1.45],.04)
  trim.box(black,[0,.81,-.461],[1.38,.171,.25],.072)
  trim.ring(steel,[-.325,.88,-.25],.155,.023)
  trim.cyl(black,[-.325,.88,-.308],.074,.115)
  // The windshield curves backwards at its corners.
  const screen=(u:number,v:number,offset=0):Point=>{
    const n=2*u-1
    return [n*mix(.758,.653,v),.825+v*(.469-.07*n*n),dash-.043+.159*n*n+.34*v-offset]
  }
  glass.patch(0x4779a1,24,6,screen,true)
  for(const h of [0,.948])trim.patch(black,26,2,(u,v)=>screen(u,h+v*.069,.008),true)
  for(const s of sides){
    const skin=door(c,s)
    body.patch(cream,4,36,(u,v)=>skin(-.046+.253*u*cos(2*PI*v),.546+.248*u*sin(2*PI*v),.018))
    trim.patch(black,3,8,(u,v)=>screen(s>0?.969+u*.039:.031-u*.039,v,.008))
    trim.box(steel,[s*.907,.732,.48],[.056,.032,.124],.012)
    trim.patch(carbon,2,14,(u,v)=>skin(.587+.005*u-.066*sin(v*PI),.257+.513*v,.009))
    trim.box(carbon,[s*.326,.833,.528],[.492,.698,.229],.113,[.119,0,0])
    trim.box(steel,[s*.326,.792,.411],[.342,.463,.173],.081,[.119,0,0])
    body.box(orange,[s*.518,.901,.448],[.061,.337,.171],.029,[.119,0,0])
    body.patch(cream,10,24,(u,v)=>{
      const a=u*2*PI,b=v*PI,r=.203+.043*cos(a)
      return [s*.342+cos(b)*r,.892+1.64*r*sin(b),.771+.043*sin(a)]
    })
    // Projectors, fog lamps, dark circular tail centres and ring LEDs.
    for(const aft of [true,false]){
      const z=aft?2.062:nose+.042,x=s*.591,y=aft?.683:.619,d=aft?1:-1
      body.cyl(paint,[x,y,z-d*.031],.172,.174)
      trim.cyl(black,[x,y,z],.158,.117)
      body.ring(aft?0xa5091e:chrome,[x,y,z+d*.06],.147,.015)
      trim.cyl(aft?0x660d16:0x304465,[x,y,z+d*.06],.116,.023)
      light.ring(aft?red:white,[x,y,z+d*.077],.122,.017)
      light.ring(aft?0xff9d7d:ice,[x,y,z+d*.087],.12,.006)
      if(!aft){
        trim.cyl(steel,[x,y,z-.082],.069,.019)
        light.cyl(white,[x-.021,y+.023,z-.095],.019,.013)
        body.cyl(paint,[x,.286,z-d*.031],.101,.168)
        trim.cyl(black,[x,.286,z],.09,.121)
        light.cyl(cream,[x,.286,z-.063],.067,.026)
      }
    }
    front(trim,carbon,.023,s,[[0,.153],[.302,.167],[.451,.318]],[[0,.444],[.398,.453],[.487,.47]])
    front(trim,black,.031,s,[[0,.178],[.291,.195],[.427,.322]],[[0,.407],[.392,.425],[.452,.437]])
  }
  if(c.driver)pilot(c)
  diffuser(c,.459,carbon)
}

// A hard-edged rally greenhouse and the taller estate have different beltlines,
// pillar positions and roof sweeps but share the four window seams.
function windows(c:TouringSkin,wagon:boolean){
  const {body,glass,trim,paint,roof,radius,hood}=c
  const [nose,a,b,end]=c.canopy
  const top=wagon?.667:.661
  const height=(x:number,z:number)=>roof-.046*(x/top)**2-(wagon?.028:.052)*(z-.296)**2
  const width=(v:number)=>mix(radius,top,v)+.018*sin(v*PI)
  const cabin=(x:number,z:number,v:number):Point=>[x,mix(hood(x,z)-.009,height(x,z),v),z]
  body.patch(paint,18,14,(u,v)=>{
    const x=top*(2*u-1),z=mix(a,b,v)
    return [x,height(x,z),z]
  },true)
  for(const s of sides){
    const side=(u:number,v:number,d=0):Point=>{
      const z=mix(mix(nose,a,v),mix(end,b,v),u)
      const [x,y]=cabin(s*width(v),z,v)
      return [x+s*d,y,z]
    }
    glass.patch(0x17213b,24,8,side,s>0)
    trim.patch(black,28,2,(u,v)=>side(u,.099*v,.009),s>0)
    body.patch(paint,28,2,(u,v)=>side(u,.898+.102*v,.008),s>0)
    const post=wagon?.417:.592
    trim.patch(black,2,8,(u,v)=>side(post+.059*u,v,.009),s>0)
    if(wagon){
      trim.patch(carbon,2,8,(u,v)=>side(.714+.041*u+.024*v,v,.008),s>0)
      trim.box(black,[s*.539,1.515,.669],[.054,.038,1.676],.015,[.014,0,0])
      for(const z of [-.083,1.415])trim.box(steel,[s*.539,1.479,z],[.059,.073,.14],.018)
    }
    body.patch(paint,3,10,(u,v)=>side(.049*u,v,.013),s>0)
    body.patch(paint,7,10,(u,v)=>side(1-(1-u)*(wagon?.073:.091+.167*v),v,.013),s>0)
    const shield=(u:number,v:number,d=0):Point=>{
      const z=s>0?mix(end,b,v):mix(nose,a,v),n=2*u-1
      const [x,y]=cabin(n*width(v),z,v)
      return [x,y,z+s*(d+.04*(1-n*n)*sin(v*PI))]
    }
    glass.patch(0x1a274b,24,10,shield,s<0)
    for(const edge of [0,.963]){
      body.patch(paint,2,8,(u,v)=>shield(edge+.037*u,v,.008),s<0)
    }
    for(const edge of [0,.924])trim.patch(black,18,2,(u,v)=>shield(u,.072*v+edge,.006),s<0)
    for(const z of wagon?[.082,.782]:[.531]){
      trim.box(steel,[s*(c.sideX(z,.855)+.012),.855,z],[.026,.035,.153],.01)
    }
    if(!trim.compact){
      for(const start of wagon?[-.879,.234]:[-.828,.685]){
        trim.patch(steel,1,10,(u,v)=>door(c,s)(start+.005*u+.048*(1-v)**3,.242+.667*v,.007))
      }
    }
  }
}

export function fennec(c:TouringSkin){
  const {body,trim,light,nose}=c
  fittings(c,carbon,c.paint,black,-.198,.596,1.117)
  windows(c,false)
  trim.box(carbon,[0,1.526,.092],[.476,.171,.46],.046,[-.067,0,0])
  trim.box(black,[0,1.537,-.139],[.386,.091,.028],.013)
  for(const z of [nose,c.rear]){
    const s=z>0?1:-1
    trim.box(carbon,[0,.46,z+s*.014],[1.897,.171,.139],.041)
    trim.box(steel,[0,.529,z+s*.07],[1.786,.02,.036],.007)
    trim.box(black,[0,.71,z+s*.025],[1.754,.336,.083],.024)
    trim.box(black,[0,.263,z+s*.042],[1.631,.217,.057],.021)
    for(let i=0;i<4;i++){
      trim.box(carbon,[0,.194+i*.044,z+s*.074],[.938,.012,.013])
      if(s<0)trim.box(steel,[0,.597+i*.062,z-.068],[.978,.01,.011])
    }
  }
  for(const s of sides){
    const skin=door(c,s)
    for(const [y,ink] of [[.218,wine],[.322,copper]]){
      const stripe=(u:number,v:number)=>{
        const z=mix(c.frontAxle+.413,.932,v)
        return skin(z,y+.092*u+.461*Math.max(0,(z-.269)/.661),.015)
      }
      body.patch(ink,2,33,stripe,s<0)
      body.patch(ink,2,19,(u,v)=>skin(.932+v*.875,.681+(y-.218)+u*.094+.143*Math.min(1,v*3.9),.025))
    }
    for(const [x,ink] of [[.279,copper],[.394,wine]]){
      body.patch(ink,4,23,(u,v)=>c.surface(s*(x+u*.098),mix(nose,-.922,v),.009),s>0)
    }
    for(const z of [c.frontAxle+.442,1.816]){
      trim.box(black,[s*.913,.227,z],[.279,.362,.044],.018,[-.073,0,0])
    }
    // Four amber lamps in black brushed cases sit proud of the nose.
    for(const dx of [.117,.352]){
      trim.cyl(carbon,[s*dx,.926,nose-.047],.116,.16)
      trim.ring(steel,[s*dx,.926,nose-.131],.095,.013)
      light.cyl(0xffa500,[s*dx,.926,nose-.132],.082,.021)
      light.cyl(0xffffb7,[s*dx,.926,nose-.145],.036,.012)
      if(!trim.compact)trim.box(copper,[s*dx,.926,nose-.154],[.152,.008,.008])
    }
    trim.box(steel,[s*.673,.709,nose-.072],[.347,.26,.063],.024)
    light.box(cream,[s*.673,.709,nose-.106],[.294,.218,.023],.012)
    light.box(white,[s*.673,.709,nose-.122],[.167,.117,.022],.011)
    light.box(orange,[s*.657,.459,nose-.092],[.187,.087,.026],.01)
    trim.box(carbon,[s*.68,.749,2.169],[.411,.296,.04],.018)
    for(const x of [.585,.773]){
      for(const [y,ink] of [[.692,red],[.803,orange]]){
        light.box(ink,[s*x,y,2.192],[.161,.091,.014],.007)
        light.box(y>.7?0xffcf48:0xff5857,[s*x,y,2.204],[.113,.052,.014],.007)
      }
    }
    body.box(copper,[s*.946,1.28,1.905],[.065,.213,.368],.022,[-.256,0,0])
    trim.box(carbon,[s*.549,1.122,1.871],[.065,.335,.16],.013,[.288,0,0])
  }
  trim.box(black,[0,1.281,1.909],[1.899,.077,.242],.021,[-.112,0,0])
}

export function owl(c:TouringSkin){
  const {body,trim,light}=c
  windows(c,true)
  fittings(c,lime,lime,blue,-.371,.598,.998)
  const nose=fascia(c,false),tail=fascia(c,true)
  diffuser(c,.451,lime)
  for(const s of sides){
    const skin=door(c,s)
    // A folded range of cobalt peaks and snowcaps climbs above the back tyre.
    const range=[[-1.02,.26],[-.407,.319],[-.048,.419],[.328,.788],[.53,.621],
      [.892,.914],[1.125,.831],[1.503,.953]]
    for(let j=1;j<range.length;j++){
      const [z0,y0]=range[j-1],[z1,y1]=range[j]
      const point=(u:number,v:number,d:number)=>{
        const z=mix(z0,z1,v)
        const arch=.371+sqrt(Math.max(0,.433**2-(z-1.36)**2))
        return skin(z,mix(z>.9?arch:.19,mix(y0,y1,v),u),d)
      }
      body.patch(blue,5,8,(u,v)=>point(u,v,.017),s<0)
      body.patch(j%2?0x5188ed:0x0f3199,3,5,(u,v)=>point(mix(.148,v,u),v,.027))
    }
    body.patch(blue,2,36,(u,v)=>skin(mix(-1.023,.927,v),.218+.102*u+.182*v**3,.029))
    body.patch(lime,1,31,(u,v)=>skin(mix(-1.023,.927,v),.244+.022*u+.127*v**3,.035))
    body.patch(blue,2,10,(u,v)=>skin(mix(1.809,2.097,v),.188+u*.331,.015))
    // Hockey-stick LEDs climbing the back window on each side.
    const lightBar=(p:Parts,color:number,w:number,depth:number)=>{
      p.patch(color,3,20,(u,v)=>{
        const t=v*2-1
        const x=.858-.142*Math.abs(t)-.078*v+(u-.5)*w
        const y=.636+.752*v
        const z=2.083-1.14*Math.max(0,y-1.008)
        return [s*x,y,z+depth]
      },s<0)
    }
    lightBar(trim,carbon,.127,.023)
    lightBar(light,red,.085,.031)
    lightBar(light,0xffad91,.018,.035)
    tail(body,blue,.007,s,[[0,.142],[.932,.142]],[[0,.47],[.913,.494]])
    nose(body,blue,.012,s,[[0,.14],[.927,.152]],[[0,.529],[.888,.596]])
    nose(trim,black,.023,s,[[0,.154],[.575,.154]],[[0,.46],[.404,.46]])
    nose(trim,carbon,.029,s,[[.622,.155],[.811,.155]],[[.487,.469],[.723,.524]])
    nose(trim,black,.038,s,[[.658,.17],[.802,.17]],[[.536,.442],[.711,.485]])
    nose(trim,black,.025,s,[[.147,.536],[.755,.557]],[[.224,.654],[.88,.772]])
    nose(light,ice,.036,s,[[.227,.567],[.484,.56],[.756,.596]],
      [[.305,.611],[.493,.607],[.843,.718]])
    nose(light,white,.047,s,[[.399,.598],[.754,.62]],[[.502,.616],[.783,.671]])
    trim.patch(carbon,4,12,(u,v)=>c.surface(s*(.419+.116*u+.031*v),-1.853+.382*v,.014))
    trim.box(blue,[s*.642,1.467,1.709],[.087,.213,.394],.039,[-.235,0,-s*.236])
  }
  body.box(blue,[0,1.566,1.744],[1.438,.071,.399],.026,[-.07,0,0])
  trim.box(black,[0,1.485,1.817],[1.32,.049,.198],.014,[-.062,0,0])
  body.box(lime,[0,1.604,1.769],[.862,.014,.171],.007)
  light.box(red,[0,1.487,1.92],[.483,.022,.014])
}

export function dragon(c:TouringSkin){
  const {body,trim,light,glass,paint,surface}=c
  fittings(c,carbon,gold,gold,.178,.475,.833)
  const nose=fascia(c,false),tail=fascia(c,true)
  // Tall bubble canopy, with a rounded leading edge and a tapered tail.
  const dome=(u:number,v:number,d:number):Point=>{
    const a=(u-.5)*PI,lift=sin(v*PI)**.914
    const z=mix(c.canopy[0],c.canopy[3],v)+.257*sin(a)**2*(1-v)**4
    const x=sin(a)*c.radius*(1-.226*v*v)*(.63+.37*lift)
    const h=Math.max(0,cos(a))**.833*lift
    return [x,mix(c.hood(x,z),c.roof-.115*(v-.38),h)+d,z]
  }
  glass.patch(0x1a1731,32,44,(u,v)=>dome(u,v,0),true)
  body.patch(gold,28,2,(u,v)=>dome(u,v*.009,.013),true)
  diffuser(c,.51,crimson)
  for(const s of sides){
    const skin=door(c,s)
    body.patch(gold,3,49,(u,v)=>dome(.5+s*(.435+.018*u),v,.013),s>0)
    body.patch(paint,9,19,(u,v)=>dome(.5+s*.426*u,.708+.291*v,.012),s>0)
    body.patch(gold,2,24,(u,v)=>surface(s*(.224+.014*u+.182*v),c.nose+v*1.406,.011))
    body.patch(crimson,9,36,(u,v)=>{
      const z=mix(c.nose,-.374,v),x=mix(.448+.246*v,.865,u)
      return surface(s*x,z,.012)
    },s>0)
    // A tapered gold brocade ribbon follows the rear quarters. Dark arcs
    // mark scales; the distant traffic mesh keeps the unbroken ribbon.
    const band=(v:number,u:number,d:number)=>{
      const z=mix(.296,1.953,v)
      const y=.645-.039*sin(PI*v*2.26)+.147*v
      return skin(z,y+(.121*u-.028)*sin(PI*v)**.73,d)
    }
    body.patch(gold,4,54,(u,v)=>band(v,u,.015))
    if(!body.compact){
      for(let j=0;j<17;j++)for(const row of [0,1]){
        trim.patch(carbon,2,7,(u,v)=>{
          const x=(j+.12+row*.455+.342*sin(v*PI)+u*.081)/17
          return band(x,row*.5+v*.5,.022)
        })
      }
    }
    body.patch(crimson,4,23,(u,v)=>skin(mix(-.911,.931,v),.233+.137*u+v**6*.269,.018))
    trim.patch(black,4,17,(u,v)=>skin(mix(-.875,-.096,v),.291+.051*v+u*(.333-.269*v),.029))
    body.patch(crimson,2,17,(u,v)=>skin(mix(-.907,-.095,v),.581+.053*u-.167*v,.034))
    body.patch(crimson,5,29,(u,v)=>skin(mix(-2.247,-.774,v),
      .519+.277*sin(v*PI)+u*.119*(1-v**3),.019))
    nose(trim,black,.023,s,[[0,.141],[.451,.149],[.852,.156]],[[0,.337],[.492,.389],[.897,.588]])
    nose(body,crimson,.034,s,[[.39,.151],[.505,.155],[.815,.146]],
      [[.723,.591],[.842,.666],[.9,.687]])
    nose(trim,black,.048,s,[[.235,.325],[.718,.395]],[[.442,.446],[.895,.662]])
    nose(light,white,.057,s,[[.295,.359],[.596,.392],[.737,.461]],
      [[.42,.401],[.619,.441],[.854,.603]])
    tail(trim,black,.018,s,[[0,.476],[.889,.27]],[[0,.751],[.897,.794]])
    tail(body,crimson,.028,s,[[.541,.525],[.929,.179]],[[.733,.592],[.903,.656]])
    for(const [y,h,depth,color] of [[.623,.069,.044,red],[.653,.02,.051,0xffb0a7]]){
      light.patch(color,24,1,(u,v)=>{
        const x=.86*u
        return [x*s,y+v*h+.165*u**6,c.taper(x,c.rear)+depth]
      },s<0)
    }
    for(let i=0;i<3;i++){
      trim.box(carbon,[s*(.617+.092*i),.249,2.147],[.026,.257,.187],0,[.232,0,0])
    }
    trim.box(carbon,[s*.482,1.047,1.691],[.062,.544,.159],.018,[.447,0,-s*.166])
    body.box(crimson,[s*1.046,1.309,1.844],[.049,.224,.439],.018,[-.437,0,-s*.309])
  }
  trim.box(black,[0,1.283,1.809],[2.115,.067,.289],.027,[-.094,0,0])
  trim.box(carbon,[0,1.331,1.971],[2.104,.054,.082],.017,[-.151,0,0])
  body.box(gold,[0,1.343,2.014],[2.039,.011,.008])
}
