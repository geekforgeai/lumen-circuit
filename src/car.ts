import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { shapeCar, type Model } from './car-designs.ts'
import { coachworkFinish, suspension } from './paint-light.ts'
import { raceReflections } from './car-reflections.ts'
import { detailing, projector, spoke, wheelBarrel } from './car-details.ts'
import { createPlumeGeometry } from './wake.ts'

type Point = [number, number, number]
type Profile = (u: number, v: number) => Point
const { sin, cos, PI, abs, max, min, sqrt } = Math
const ivory = 0xfff9ef, cobalt = 0x1047ed, deepBlue = 0x092883, amber = 0xff8507
const ink = 0x10172b, carbon = 0x192035, alloy = 0xa7b5cd, black = 0x080e19
const mix = THREE.MathUtils.lerp
const clamp01 = (v: number) => max(0, min(1, v))
const axle = 1.36, end = 2.103, rw = .371
const sides = [-1, 1]

/** Build painted panels, trim and hardware into one indexed mesh per finish. */
export class Parts {
  readonly compact:boolean
  constructor(compact=false){this.compact=compact}
  private positions: number[] = []
  private normals: number[] = []
  private colors: number[] = []
  private indices: number[] = []

  add(g: THREE.BufferGeometry, paint: number) {
    const start = this.positions.length / 3
    const color = new THREE.Color(paint)
    const p = g.getAttribute('position'), n = g.getAttribute('normal')
    for (let i=0; i<p.count; i++) {
      this.positions.push(p.getX(i),p.getY(i),p.getZ(i))
      this.normals.push(n.getX(i),n.getY(i),n.getZ(i))
      this.colors.push(color.r,color.g,color.b)
    }
    if (g.index) {
      for (let i=0; i<g.index.count; i++) this.indices.push(start+g.index.getX(i))
    } else {
      for (let i=0; i<p.count; i++) this.indices.push(start+i)
    }
    g.dispose()
  }

  box(c: number, pos: Point, size: Point, r=0, rot: Point=[0,0,0]) {
    const g = r>0 && !this.compact ? new RoundedBoxGeometry(...size,1,r) : new THREE.BoxGeometry(...size)
    this.add(g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot))).translate(...pos),c)
  }

  ring(c: number, pos: Point, radius: number, thick: number, wheel=false) {
    const g = new THREE.TorusGeometry(radius,thick,this.compact?3:thick<.02?4:6,this.compact?12:radius<.16?24:28)
    if (wheel) g.rotateY(PI/2)
    this.add(g.translate(...pos),c)
  }

  cyl(c: number, pos: Point, r: number, h: number, wheel=false) {
    const g = new THREE.CylinderGeometry(r,r,h,this.compact?12:r<.033?8:r<.2?22:32)
    if (wheel) g.rotateZ(PI/2)
    else g.rotateX(PI/2)
    this.add(g.translate(...pos),c)
  }

  patch(c: number, n: number, m: number, surface: Profile, reverse=false) {
    if(this.compact){n=Math.ceil(n*.57);m=Math.ceil(m*.48)}
    const g = new THREE.BufferGeometry(), verts:number[]=[], indices:number[]=[]
    for (let j=0;j<=m;j++) for (let i=0;i<=n;i++) {
      verts.push(...surface(i/n,j/m))
      if (i===n || j===m) continue
      const a=j*(n+1)+i, b=a+n+1
      if (reverse) indices.push(a,b,a+1,b,b+1,a+1)
      else indices.push(a,a+1,b,b,a+1,b+1)
    }
    g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3))
    g.setIndex(indices)
    g.computeVertexNormals()
    this.add(g,c)
  }

  bake(palette?:readonly [number,number,number]) {
    if(palette){
      const colors=[ivory,cobalt,amber].map(c=>new THREE.Color(c))
      const custom=palette.map(c=>new THREE.Color(c))
      for(let i=0;i<this.colors.length;i+=3){
        const k=colors.findIndex(c=>c.r===this.colors[i] && c.g===this.colors[i+1] && c.b===this.colors[i+2])
        if(k!==-1)custom[k].toArray(this.colors,i)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3))
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.normals,3))
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3))
    g.setIndex(this.indices)
    return g
  }
}

/** Horizontal sections of the shell. The wheel wells actually cut into the body. */
function waist(z:number) {
  return .9 + .035*Math.exp(-((abs(z)-axle)**2)/.15) - .087*clamp01((abs(z)-1.83)/.28)**2
}
const deck = (x:number,z:number) => .987-.032*x*x - (z<0?.095:.033)*clamp01((abs(z)-1.52)/.59)**2
const well = (z:number) => {
  const d=abs(abs(z)-axle)
  return d>=.423 ? .18 : rw + sqrt(.423**2-d*d)
}
function shell(body:Parts, trim:Parts, glass:Parts,number:number) {
  const top = (u:number,v:number):Point => {
    const z = mix(-end,end,v), w=waist(z), x = u*(w-.115)
    return [x,deck(x,z),z]
  }
  body.patch(ivory,10,80,(u,v)=>top(2*u-1,v),true)
  body.patch(cobalt,3,80,(u,v)=>{
    const z=mix(-end,end,v), x=.105+.248*u
    return [x,deck(x,z)+.002,z]
  },true)
  trim.box(black,[0,.26,0],[1.48,.27,4.13],.055)
  for(const side of sides) {
    // Rounded shoulders and recessed waist.
    body.patch(ivory,8,80,(u,v)=>{
      const z=mix(-end,end,v), w=waist(z), angle=u*PI/2
      return [side*(w-.115+.115*sin(angle)),deck(w-.115,z)-.118*(1-cos(angle)),z]
    },side>0)
    const sideFace=(u:number,z:number):Point=>{
      const w=waist(z), y=mix(deck(w-.115,z)-.118,well(z),u)
      return [side*(w-.10*(max(0,.796-y))**1.5),y,z]
    }
    body.patch(ivory,5,80,(u,v)=>sideFace(u,mix(-end,end,v)),side>0)
    for(const axis of sides){
      const z0=axis*axle
      // Rounded, flared over-fenders with dark rolled lips and six exposed fasteners.
      const arch = (u:number,v:number):Point=>{
        const a=mix(-.395,PI+.395,v)
        const r=.412+.091*u, z=z0+r*cos(a)
        return [side*(1.036-.126*u*u+.006*sin(a)),rw+r*sin(a),z]
      }
      body.patch(ivory,5,36,arch,side>0)
      trim.patch(carbon,1,36,(u,v)=>{
        const [x,y,z]=arch(0,v)
        return [x-side*.298*u,y,z]
      },side<0)
      for(let k=0;k<6;k++){
        const [x,y,z]=arch(.73,.08+k*.168)
        trim.cyl(0x6b758c,[x,y,z],.009,.012,true)
      }
    }
    // Solid lower sill, blue aero blade and tangerine pinstripe.
    body.box(cobalt,[side*.915,.192,0],[.169,.155,1.96],.027)
    body.box(deepBlue,[side*.947,.121,0],[.158,.072,1.96],.017)
    body.box(amber,[side*1.027,.137,.052],[.025,.018,1.704])
    body.patch(amber,1,18,(u,v)=>{
      const z=mix(-.921,.921,v), y=.244+v*.084+u*(.093-.026*v)
      return [side*(waist(z)-.10*(.796-y)**1.5+.005),y,z]
    },side<0)
    for (const dz of [-.767,.673]) {
      trim.patch(0x65718b,1,8,(u,v)=>{
        const z=dz+.007*u+.08*v*v, y=.892-.606*v
        return [side*(waist(z)-.1*(max(0,.796-y))**1.5+.004),y,z]
      },side<0)
    }
    trim.box(carbon,[side*.919,.783,.448],[.018,.032,.132],.008)
    trim.box(ink,[side*.938,.898,-.704],[.205,.028,.047],.01,[0,-side*.26,0])
    body.box(ivory,[side*1.046,.95,-.707],[.213,.113,.136],.05)
    glass.box(0x425a7d,[side*1.046,.95,-.638],[.173,.078,.008],.004)

    // Slanted race number on the doors, mapped directly to the curved body.
    const numberStroke = (a:number,b:number,c:number,d:number,s:number)=>{
      const angle=Math.atan2(d-b,c-a)
      body.patch(0x0e2449,3,6,(u,v)=>{
        const t=(u-.5)*s, y=.436+mix(b,d,v)+t*cos(angle)
        const z=-side*(mix(a,c,v)-t*sin(angle)+.148*(y-.55))
        return [side*(waist(z)-.1*(max(0,.796-y))**1.5+.004),y,z]
      })
    }
    numberStroke(-.136,.028,-.136,.258,.047)
    numberStroke(-.037,.028,-.037,.258,.047)
    numberStroke(-.043,.256,-.13,.256,.05)
    numberStroke(-.13,.03,-.043,.03,.05)
    if(number===7){
      numberStroke(.026,.256,.165,.256,.05)
      numberStroke(.141,.26,.053,.014,.053)
    }else{
      const segments=['','bc','abdeg','abcdg','bcfg','acdfg'][number]||'abcdef'
      const paths=[
        [.028,.257,.161,.257],[.143,.27,.143,.142],[.143,.142,.143,.019],
        [.028,.029,.161,.029],[.047,.025,.047,.142],[.047,.142,.047,.268],[.028,.143,.161,.143]
      ]
      for(const c of segments){
        const [x,y,u,v]=paths[c.charCodeAt(0)-97]
        numberStroke(x,y,u,v,.044)
      }
    }
  }
  for(const face of sides){
    const z=face*end, w=waist(z)
    body.patch(ivory,32,8,(u,v)=>{
      const x=(u*2-1)*w, t=max(0,(abs(x)-w+.115)/.115)
      return [x*(1-.05*(1-v)**3),mix(.18,deck(x,z)-.116*(1-sqrt(max(0,1-t*t))),v),z]
    },face<0)
    body.patch(cobalt,3,1,(u,v)=>{
      const x=.105+.248*u
      return [x,mix(.215,deck(x,z)+.002,v),face*(end+.002)]
    },face<0)
  }
}

function canopy(body:Parts, trim:Parts, glass:Parts){
  // A continuous compound curve for the windshield, side windows and roof.
  const dome = (a:number,z:number, offset=0):Point => {
    const peak=.477*(1-(z/1.205)**2)
    const w=.799-.037*z*z
    return [w*sin(a),.962+peak*cos(a)**.48+offset,z+.038]
  }
  glass.patch(0x17294d,32,42,(u,v)=>dome((u-.5)*PI,mix(-1.205,1.205,v)),true)
  body.patch(ivory,26,18,(u,v)=>dome(mix(-1.08,1.08,u),mix(-.477,.501,v),.009),true)
  body.patch(cobalt,5,18,(u,v)=>{
    const z=mix(-.477,.501,v)
    return dome(Math.asin((.105+.248*u)/(.799-.037*z*z)),z,.012)
  },true)
  for(const side of sides){
    body.patch(ivory,4,24,(u,v)=>dome(side*(1.052+.145*u),mix(-1.16,1.16,v),.013),side>0)
    trim.patch(ink,2,12,(u,v)=>dome(side*mix(1.18,1.55,v),.124+.052*u+.014*v,.006),side<0)
    body.patch(ivory,12,10,(u,v)=>dome(side*mix(1.14,1.566,v),mix(.42+.596*v,1.175,u),.015),side<0)
    body.patch(ivory,12,10,(u,v)=>dome(side*mix(1.14,1.566,v),-mix(.566+.57*v,1.175,u),.015),side>0)
    if(!trim.compact){
      // Glazing seals wrap over the compound curve into the A and C pillars.
      trim.patch(ink,1,22,(u,v)=>dome(side*(1.017+.043*u),mix(-1.163,1.163,v),.016),side>0)
      trim.patch(ink,1,22,(u,v)=>dome(side*(1.19+.051*u),mix(-.63,.49,v),.016),side>0)
      trim.patch(ink,24,1,(u,v)=>dome(mix(-1.04,1.04,u),side*(side>0?.501:.477)+side*.022*v,.012),side>0)
    }
    trim.box(ink,[side*.798,.973,.043],[.022,.022,1.66],.01)
  }
}

function details(body:Parts, trim:Parts, light:Parts){
  for(const face of sides){
    const y=face>0?.742:.706
    trim.box(carbon,[0,y,face*2.095],[1.678,.33,.096],.046)
    trim.box(black,[0,y,face*2.119],[1.637,.286,.068],.032)
    light.box(amber,[0,y,face*2.16],[.198,.024,.012],.005)
    for(const side of sides){
      for(const x of [.44,.674]){
        if(!trim.compact){
          projector(trim,light,side*x,y,face)
          continue
        }
        const color=face>0?0xff2122:0xfffdea
        trim.cyl(0x303343,[side*x,y,face*2.153],.115,.018)
        trim.cyl(face>0?0x5b0d1b:0x252e41,[side*x,y,face*2.164],.097,.016)
        light.ring(color,[side*x,y,face*2.169],.088,.013)
        light.ring(face>0?0xffad96:0xffffff,[side*x,y,face*2.182],.087,.0046)
        if(face<0) trim.cyl(0x80879a,[side*x,y,-2.175],.044,.013)
      }
      // Front brake intakes and rear diffuser surrounds.
      body.box(cobalt,[side*.797,.267,face*2.038],[.307,.261,.234],.039,[0,0,-side*.316])
      body.box(amber,[side*.692,.32,face*2.164],[.285,.241,.036],.016,[0,0,-side*.101])
      trim.box(black,[side*.657,.285,face*2.17],[.307,.254,.04],.018,[0,0,-side*.101])
      trim.box(ink,[side*.64,.26,face*2.197],[.021,.159,.034])
      body.box(cobalt,[side*.834,.149,face*1.954],[.327,.088,.363],.018)
    }
    body.box(cobalt,[0,.37,face*2.105],[1.265,.224,.102],.029)
    trim.box(black,[0,.272,face*2.145],[1.071,.356,.112],.051)
    body.box(deepBlue,[0,.115,face*2.103],[1.913,.064,.177],.026)
    trim.box(carbon,[0,.081,face*2.118],[1.815,.035,.173],.015)
  }
  if(trim.compact){
    for(let i=-6;i<=6;i++) trim.box(0x2f3747,[i*.074,.278,-2.203],[.009,.26,.009],0,[0,0,-.26])
    for(let i=-2;i<=2;i++) trim.box(carbon,[0,.266+i*.054,-2.204],[.987,.009,.015])
  }
  body.ring(amber,[-.26,.238,-2.233],.058,.012)
  trim.cyl(alloy,[-.26,.31,-2.211],.028,.044)
  for(const side of sides) {
    trim.box(ink,[side*.515,.966,-1.459],[.203,.016,.355],.008,[.044,0,0])
    for(let i=0;i<4;i++) trim.box(0x424a60,[side*.515,.979,-1.572+i*.068],[.176,.014,.023])
    // Brushed stepped exhaust sleeves with a dark, recessed core.
    trim.cyl(0x515f79,[side*.29,.313,2.221],.132,.153)
    trim.cyl(ink,[side*.29,.313,2.299],.115,.008)
    trim.ring(alloy,[side*.29,.313,2.30],.121,.01)
    trim.ring(0x658ca5,[side*.29,.313,2.305],.084,.006)
    for(const dx of [.064,.458]) trim.box(0x354057,[side*dx,.184,2.203],[.028,.169,.142],.012,[.146,0,0])
    // Raked wing stays and orange aerodynamic endplates.
    trim.box(carbon,[side*.56,1.136,1.755],[.053,.407,.152],.016,[.287,0,0])
    trim.box(ink,[side*.56,.968,1.704],[.126,.045,.211],.015)
    body.box(amber,[side*1.02,1.336,1.822],[.039,.194,.366],.018,[-.079,0,0])
  }
  body.box(cobalt,[0,1.333,1.828],[2.038,.075,.296],.032,[-.061,0,0])
  body.box(deepBlue,[0,1.347,1.975],[2.025,.046,.024],.01)
}

// Perforations and the swept steel band rotate with the rim. Keep the outer
// face behind the spokes so switching rim styles retains the same brake fit.
function rotor(wheel:Parts) {
  wheel.cyl(0x575968,[.139,0,0],.212,.009,true)
  for(let i=0;i<24;i++){
    const a=i*PI/12
    wheel.patch(0x26334c,1,1,(u,v)=>{
      const r=.17+.02*v,t=a+.059*u+.043*v
      return [.144,r*cos(t),r*sin(t)]
    },true)
  }
  wheel.cyl(0x30394d,[.144,0,0],.119,.003,true)
}

function brakeCaliper() {
  const brake=new Parts()
  // The top of each spoke is at x >= .165. Fit between that and the disc.
  brake.patch(0xf13726,3,12,(u,v)=>{
    const a=(u-.5)*.96,r=.139+.089*v-.018*(2*u-1)**2
    return [.149+.006*sin(PI*v),r*sin(a),r*cos(a)]
  })
  brake.box(0x87132a,[.149,0,.223],[.009,.087,.014])
  brake.box(0xffc68e,[.156,0,.19],[.002,.085,.008])
  return brake.bake()
}

/** Interchangeable wheel assemblies. +X faces out; all variants retain the
 * stock tyre datum so steering, smoke and contact shadows stay aligned. */
export function createRimGeometry(style:number,compact=false) {
  const wheel=new Parts(compact)
  const turbine=style===4,fork=style===2||style===3
  const spokes=style===3?10:turbine?9:style===2||style===5?5:6
  const trim=style===1?0x454e62:style===3?0xf3a937:turbine?ivory:style===6?0x1a253a:0xd7e0ec
  const lip=style===6?0xffde11:style===1?0x818797:trim
  wheel.cyl(0x0e1320,[0,0,0],.366,.244,true)
  if(compact)wheel.ring(0x191e2c,[.102,0,0],.32,.051,true)
  wheel.cyl(0x141828,[.128,0,0],.275,.019,true)
  if(compact)wheel.ring(lip,[.155,0,0],.268,.014,true)
  else{
    wheelBarrel(wheel,lip,alloy)
    rotor(wheel)
  }
  for(let i=0;i<spokes;i++){
    const a=i*PI*2/spokes
    if(turbine){
      wheel.patch(trim,3,7,(u,v)=>{
        const angle=a+.532*(1-v)+(.562-.183*v)*(u-.5),r=.051+.218*v
        return [.155+.033*(1-u)+.009*sin(v*PI),r*cos(angle),r*sin(angle)]
      },true)
    }else if(fork){
      const fine=style===3
      wheel.box(trim,[.159,.096*cos(a),.096*sin(a)],[.027,.111,fine?.018:.045],0,[a,0,0])
      for(const s of sides){
        const t=a+s*(fine?.112:.169)
        wheel.box(trim,[.159,.198*cos(t),.198*sin(t)],[.022,.154,fine?.013:.023],0,[a+s*(fine?.37:.501),0,0])
      }
    }else if(!compact){
      spoke(wheel,a,0,style===6?.131:.072,trim)
    }else{
      wheel.box(trim,[.159,.148*cos(a),.148*sin(a)],[.025,.227,style===6?.113:.06],0,[a,0,0])
    }
  }
  wheel.cyl(trim,[.162,0,0],.078,.044,true)
  wheel.cyl(style===1||style===6?ink:amber,[.181,0,0],.044,.014,true)
  wheel.cyl(style===6?lip:0x5c6067,[.19,0,0],.019,.006,true)
  for(let i=0;!compact&&i<5;i++)
    wheel.cyl(ink,[.187,.059*cos(i*PI*.4),.059*sin(i*PI*.4)],.009,.008,true)
  return wheel.bake()
}

function rims(compact:boolean,id:number) {
  const style=id===28?4:id===35?1:id===53?5:id===81?6:0
  if(style)return createRimGeometry(style,compact)
  const wheel = new Parts(compact)
  const dark=id===12||id===56||id===88||id===99||id===46
  const finish=id===46?0xeaa039:id===99?0xc28137:dark?0x4a526b:ivory
  const spokes=id===46?12:id===16?8:id===62?6:id===23?10:id===31?9:id===39?7:5
  wheel.cyl(0x0e1320,[0,0,0],.366,.244,true)
  if(compact)wheel.ring(0x1b1f2b,[.102,0,0],.320,.051,true)
  wheel.cyl(id===62?0x1745cd:dark||id===39?0x121724:0x4e596c,[.125,0,0],.266,.018,true)
  const lip=id===88?0x12ecff:finish,edge=id===88?0xa5ffff:id===39?0xff5787:alloy
  if(compact){
    wheel.ring(0x384054,[.126,0,0],.245,.022,true)
    wheel.ring(lip,[.142,0,0],.268,id===88?.02:.013,true)
    wheel.ring(edge,[.153,0,0],.281,.005,true)
  }else{
    wheelBarrel(wheel,lip,edge)
    rotor(wheel)
  }
  for(let i=0;i<spokes;i++){
    const a=i*PI*2/spokes
    const rake=id===31?.47:id===56?.22:0
    const size=id===31?.053:id===23||id===56?.04:id===7?.098:id===12?.088:.077
    if(id===46||id===99){
      const fork=id===99
      if(fork)wheel.box(finish,[.155,.098*cos(a),.098*sin(a)],[.026,.119,.037],0,[a,0,0])
      for(const s of sides){
        const r=fork?.203:.148,d=a+s*(fork?.171:.138)
        wheel.box(finish,[.153,r*cos(d),r*sin(d)],[.026,fork?.155:.246,fork?.024:.014],0,
          [a+s*(fork?.523:.378),0,0])
      }
    }else if(id===62){
      wheel.patch(finish,3,10,(u,v)=>{
        const r=.055+.211*v,t=a+.41*v+(.329+.148*v)*(2*u-1)
        return [.167-.014*v+.009*sin(PI*u),r*cos(t),r*sin(t)]
      },true)
    }else if(id===39){
      for(const s of sides){
        const b=a+.161*s
        wheel.box(finish,[.153,.155*cos(b),.155*sin(b)],[.032,.226,.03],0,[a+.259*s,0,0])
      }
    }else if(!compact){
      spoke(wheel,a,.19*rake,size,finish)
    }else{
      wheel.box(finish,[.153,.151*cos(a),.151*sin(a)],[.032,id===7?.219:.226,size],.013,[a+rake,0,0])
    }
    if(id===56)wheel.box(alloy,[.15,.15*cos(a+.29),.15*sin(a+.29)],[.025,.22,.019],.007,[a+.11,0,0])
    if(i<5&&(!compact||id!==39))wheel.cyl(ink,[.18,.054*cos(i*PI*.4),.054*sin(i*PI*.4)],.008,.008,true)
  }
  wheel.cyl(finish,[.156,0,0],.078,.042,true)
  wheel.cyl(ink,[.177,0,0],.036,.022,true)
  wheel.cyl(id===39?0xff5b91:amber,[.189,0,0],.022,.004,true)
  return wheel.bake()
}

/** Procedural footprint and additive lamp falloff, including on offline builds. */
function falloff(shadow=false) {
  const size=64, pixels=new Uint8Array(size*size*4)
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const u=abs((x+.5)/size*2-1),v=abs((y+.5)/size*2-1)
    const r = shadow ? (u**5+v**5)**.2 : sqrt(u*u+v*v)
    const a = shadow ? .83*(1-THREE.MathUtils.smoothstep(r,.5,.99)) : max(0,1-r)**2
    const offset=4*(y*size+x)
    pixels[offset]=pixels[offset+1]=pixels[offset+2]=255
    pixels[offset+3]=Math.round(a*255)
  }
  const t=new THREE.DataTexture(pixels,size,size)
  t.magFilter=t.minFilter=THREE.LinearFilter
  t.needsUpdate=true
  return t
}

function effects(root: THREE.Group, body: THREE.Group, compact:boolean, model:Model) {
  const shadow=new THREE.Mesh(new THREE.PlaneGeometry(3.18,5.73),new THREE.MeshBasicMaterial({
    color:0x080e24, map:falloff(true), transparent:true,depthWrite:false,
  }))
  shadow.name='shadow'
  shadow.rotation.x=-PI/2
  shadow.position.y=.018
  root.add(shadow)
  const glow=falloff()
  const spriteMaterial=(color:number,opacity:number)=>new THREE.SpriteMaterial({
    color,map:glow,transparent:true,opacity,blending:THREE.AdditiveBlending,depthWrite:false,
  })
  const rear=spriteMaterial(0xff2715,model.id===7?.19:.45), blue=spriteMaterial(0x00eeff,.04)
  const jets=new THREE.Group()
  jets.name='jets'
  jets.position.set(0,.313,2.313)
  body.add(jets)
  for(const side of sides){
    for(const x of compact?[]:model.tailLights){
      const light=new THREE.Sprite(rear)
      // The apex of the 53's crescent curves below its outer light tips.
      light.position.set(x*side,model.id===53?.614:model.tailHeight,model.id===7?2.202:2.147)
      light.scale.setScalar(.49)
      body.add(light)
    }
    const halo=new THREE.Sprite(blue)
    halo.name='jetHalo'
    halo.position.set(side*.29,.313,2.36)
    halo.scale.setScalar(.64)
    body.add(halo)
  }
  const tubes=createPlumeGeometry(compact)
  const plume=new THREE.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  })
  jets.add(new THREE.Mesh(tubes,plume))
  return (time:number, speed:number, boost:number)=>{
    const cruise=clamp01(speed/32)
    jets.visible=boost>0 || speed>1
    jets.scale.z=(.04+.32*cruise+boost*2.79)*(1+.068*sin(time*84)+.044*cos(time*58))
    // Let the recessed tips read in daylight. Retain full nitro intensity.
    plume.opacity=.04*cruise+.96*boost
    blue.opacity=.02+.045*cruise+1.435*boost
  }
}

/** Local origin is at road height midway between the axles. Forward is -Z. */
export function createCar(palette?:readonly [number,number,number], ghost=false,number=7) {
  return assemble(shapeCar(7),!!palette||ghost,ghost,undefined,palette,number)
}

/** Preview, player and traffic models use the same authored silhouette. */
export function createRaceCar(id=7,color?:number,compact=false,ghost:boolean|'official'=false,mode:'race'|'showroom'='race') {
  const model=shapeCar(id)
  const palette:readonly[number,number,number]|undefined=model.id===7&&color!==undefined?[color,cobalt,amber]:undefined
  return assemble(model,compact||!!ghost,ghost,color,palette,7,mode==='race')
}

// A Fresnel rim and subtle screen-space scan lines distinguish the official
// demonstration even on bright tracks. No extra model or postprocessing pass.
function hologram(){
  return new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      varying float rim;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.0);
        vec3 n=normalize(normalMatrix*normal);
        float edge=1.0-clamp(abs(dot(n,normalize(-p.xyz))),0.0,1.0);
        rim=edge*edge;
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader:`
      varying float rim;
      void main(){
        float scan=0.06*step(3.0,mod(gl_FragCoord.y,4.0));
        vec3 color=mix(vec3(0.0,0.35,0.85),vec3(0.35,1.0,1.0),rim);
        gl_FragColor=vec4(color+scan,0.27+0.59*rim+scan);
        #include <colorspace_fragment>
      }
    `
  })
}

function assemble(model:Model, compact:boolean, ghost:boolean|'official', color?:number,
                  palette?:readonly[number,number,number], number=7, driver=true) {
  const root=new THREE.Group(), chassis=new THREE.Group()
  root.name=model.name
  chassis.name='chassis'
  // Deck or stock aero attachment plane, in chassis space [y,z,span].
  const mounts:Record<number,[number,number,number]>={
    7:[1.363,1.828,2.04],12:[1.356,1.872,2.01],23:[1.651,1.833,1.75],
    31:[.981,2.016,1.62],39:[1.267,1.94,2.17],56:[1.26,1.872,2.01],
    88:[1.445,1.872,2.124],16:[.801,1.948,1.57],46:[1.316,1.909,1.899],
    62:[1.592,1.744,1.44],99:[1.315,1.809,2.115],28:[1.625,1.475,1.46],
    53:[1.052,2.142,1.8],81:[.72,1.734,1.968],35:[1.02,1.896,1.892],
  }
  const [y,z,width]=mounts[model.id]
  chassis.userData.wingMount={y,z,width}
  root.add(chassis)
  const paint=new Parts(compact),blackwork=new Parts(compact),windows=new Parts(compact),lighting=new Parts(compact)
  if(model.build)model.build(paint,blackwork,windows,lighting,color,driver)
  else {
    shell(paint,blackwork,windows,number)
    canopy(paint,blackwork,windows)
    details(paint,blackwork,lighting)
  }
  if(!compact)detailing(model.id,blackwork,lighting)
  const finish=(roughness:number,metalness:number)=>new THREE.MeshStandardMaterial({
    vertexColors:true,roughness,metalness,side:THREE.DoubleSide,
  })
  const bare=finish(.51,.16)
  const glass=finish(compact?.155:.095,compact?.38:.48)
  if(model.id===16||model.id===28||model.id===35||model.id===53){
    glass.transparent=true
    glass.opacity=model.id===16?.42:.81
    glass.depthWrite=model.id!==16
  }
  const coat=coachworkFinish(model.id,compact)
  chassis.add(
    new THREE.Mesh(paint.bake(palette),coat),
    new THREE.Mesh(blackwork.bake(),bare),
    new THREE.Mesh(windows.bake(),glass),
    new THREE.Mesh(lighting.bake(),new THREE.MeshBasicMaterial({vertexColors:true})),
  )
  chassis.children.forEach((mesh,i)=>mesh.name=['paint','trim','glass','lamps'][i])
  const wheels:THREE.Mesh[]=[]
  const wheelGeo=rims(compact,model.id)
  const caliper=compact?undefined:brakeCaliper()
  const wheelMaterial=compact?bare:finish(.35,.31)
  for(const axis of sides)for(const side of sides) {
    const wheel=new THREE.Mesh(wheelGeo,wheelMaterial)
    wheel.name='wheel'
    wheel.position.set(side*.862,rw,axis>0?axle:model.frontAxle)
    wheel.rotation.order='YXZ'
    wheel.scale.x=side
    if(caliper){
      const fixed=new THREE.Mesh(caliper,bare)
      fixed.name='caliper'
      wheel.add(fixed)
    }
    wheels.push(wheel)
    root.add(wheel)
  }
  const flames=ghost?()=>{}:effects(root,chassis,compact,model)
  if(ghost){
    const shell=ghost==='official'?hologram():new THREE.MeshBasicMaterial({color:0x29e2ff,transparent:true,depthWrite:false,opacity:.32})
    const ghostGlass=new THREE.MeshBasicMaterial({color:0xd7ffff,transparent:true,depthWrite:false,opacity:.24})
    const lamps=ghost==='official'?new THREE.MeshBasicMaterial({color:0xcbffff,transparent:true,depthWrite:false,opacity:.8}):ghostGlass
    const surfaces=chassis.children.slice()
    root.traverse(obj=>{
      if(obj instanceof THREE.Mesh){
        obj.material=surfaces[0]===obj||surfaces[1]===obj?shell:surfaces[3]===obj?lamps:ghostGlass
      }
    })
  }
  const pose=suspension()
  let time=0,spin=0
  function update(dt:number,speed:number,steer:number,boost:number,drift:number,slip?:number){
    time+=dt
    spin=(spin-speed*dt/rw)%(2*PI)
    const {steering,roll,pitch,heave}=pose(dt,speed,steer,boost,drift,slip)
    for(const wheel of wheels){
      wheel.rotation.x=spin
      const front=wheel.position.z<0
      if(front)wheel.rotation.y=steering
      // Counter-rotate only the caliper. It still follows the steering knuckle.
      if(caliper)wheel.children[0].rotation.x=(front?0:PI)-spin
    }
    chassis.rotation.z=roll
    chassis.rotation.x=pitch
    chassis.position.y=heave
    flames(time,speed,boost)
  }
  update(0,0,0,0,0)
  const reflections=!compact&&driver?raceReflections(coat,glass):undefined
  return {root,update,
    setEnvironment:reflections?.setEnvironment??(()=>{}),
    setQuality:reflections?.setQuality??(()=>{}),
  }
}
