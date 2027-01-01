// Metres in one fixed plane. X points right, F points down the approach.
// Heading is measured from +F towards +X, including on the return straight.
export const COMPACT={
  startX:10.5,startF:-90,finishF:-45,floorF:-116,
  halfWidth:20.5,capF:13,dividerRadius:.5,
  islandF:16.3,islandHalf:4,islandRadius:4.3,
  gateX:-4.35,gateStart:-4,gateEnd:-24,gateRadius:.65,
  redMaxX:3.5,
  halfLength:2.4,halfCar:1.1,
} as const

const road=COMPACT
const barriers=[
  {wall:'divider',x:0,f:road.floorF/2,half:-road.floorF/2,r:road.dividerRadius,horizontal:false},
  {wall:'island',x:0,f:road.islandF,half:road.islandHalf,r:road.islandRadius,horizontal:true},
  {wall:'gate',x:road.gateX,f:(road.gateStart+road.gateEnd)/2,
    half:(road.gateStart-road.gateEnd)/2,r:road.gateRadius,horizontal:false},
] as const
export type CompactContact={
  nx:number,nf:number,depth:number,wall:typeof barriers[number]['wall']|'edge'|'floor'
}

// Return the deepest overlap and a unit normal pointing back onto the road.
// Resolve again after changing yaw or when touching more than one barrier.
export function compactContact(x:number,f:number,heading:number,out?:CompactContact):CompactContact|null {
  const c=Math.cos(heading),s=Math.sin(heading)
  const w=road.halfCar,l=road.halfLength
  const spanX=w*Math.abs(c)+l*Math.abs(s),spanF=w*Math.abs(s)+l*Math.abs(c)
  let depth=Math.max(0,road.floorF-f+spanF),nx=0,nf=1
  let wall:CompactContact['wall']='floor'

  // The outside boundary is convex. Its farthest point on the body is a corner.
  if(f+spanF<=road.capF){
    const over=Math.abs(x)+spanX-road.halfWidth
    if(over>depth){depth=over;nx=-Math.sign(x);nf=0;wall='edge'}
  }else{
    for(let i=-1;i<=1;i+=2)for(let j=-1;j<=1;j+=2){
      const dx=x+i*w*c+j*l*s
      const df=Math.max(0,f-i*w*s+j*l*c-road.capF)
      const d=Math.sqrt(dx*dx+df*df)
      if(d-road.halfWidth>depth){
        depth=d-road.halfWidth;nx=-dx/d;nf=-df/d;wall='edge'
      }
    }
  }

  for(const b of barriers){
    const dx=x-b.x,df=f-b.f
    if(Math.abs(dx)>spanX+b.r+(b.horizontal?b.half:0) ||
       Math.abs(df)>spanF+b.r+(b.horizontal?0:b.half))continue

    // Sweep a car-sized rectangle along the rail spine. The resulting polygon
    // has three possible pairs of side normals. Include the rail normal even
    // when its rounded end hits the middle of a door or bumper.
    const u=c*dx-s*df,v=s*dx+c*df
    const ax=b.horizontal?c:-s,af=b.horizontal?s:c
    const gapU=Math.abs(u)-w-b.half*Math.abs(ax)
    const gapV=Math.abs(v)-l-b.half*Math.abs(af)
    const gapSide=b.horizontal?Math.abs(df)-spanF:Math.abs(dx)-spanX
    let gap=Math.max(gapSide,gapU,gapV)
    if(gap>=b.r-depth)continue
    let tx=0,tf=0
    if(gap===gapSide){
      if(b.horizontal)tf=df<0?-1:1
      else tx=dx<0?-1:1
    }else if(gap===gapU){
      const side=u<0?-1:1
      tx=c*side;tf=-s*side
    }else{
      const side=v<0?-1:1
      tx=s*side;tf=c*side
    }
    // Beyond a spine endpoint use the distance to the closest point on the
    // whole car. A side projection alone would square off the rounded cap.
    if(gap>0){
      for(let side=-1;side<=1;side+=2){
        const a=u-side*b.half*ax,h=v-side*b.half*af
        const du=a-Math.max(-w,Math.min(w,a)),dv=h-Math.max(-l,Math.min(l,h))
        if(side*(du*ax+dv*af)<0)continue
        const d=Math.sqrt(du*du+dv*dv)
        if(d>0){
          gap=d;tx=(c*du+s*dv)/d;tf=(-s*du+c*dv)/d
        }
        break
      }
    }
    if(b.r-gap>depth){depth=b.r-gap;nx=tx;nf=tf;wall=b.wall}
  }
  if(depth<1e-9)return null
  if(!out)return {nx,nf,depth,wall}
  out.nx=nx;out.nf=nf;out.depth=depth;out.wall=wall
  return out
}

export type CompactRoute='pending'|'inner'|'outer'|'red'
export type CompactState='approach'|'turn'|'narrow'|'exit'|'missed'|'wrong'|'wide'|'finished'

// Clip a step to the 20 m gate. Testing both ends protects the entry and exit
// even when the next tick is beyond the marker, in either travel direction.
function inGate(px:number,pf:number,x:number,f:number,left:number,right:number){
  const low=Math.max(road.gateEnd,Math.min(pf,f))
  const high=Math.min(road.gateStart,Math.max(pf,f))
  if(low>high)return true
  const slope=f===pf?0:(x-px)/(f-pf)
  const a=f===pf?px:px+(low-pf)*slope
  const b=f===pf?x:px+(high-pf)*slope
  return Math.min(a,b)>=left-1e-9 && Math.max(a,b)<=right+1e-9
}
const nearWall=road.dividerRadius+road.halfCar

// Sample the centre after each collision solve. Lock the route as it crosses
// the median and require both ends of the 20 m channel on the inside line.
export class CompactRun {
  route:CompactRoute='pending'
  state:CompactState='approach'
  red=false
  hits=0
  private touching=false
  private x:number=road.startX
  private f:number=road.startF

  get clean(){return this.hits===0}
  get finished(){return this.state==='finished'}

  reset(x:number=road.startX,f:number=road.startF,red=false){
    this.x=x;this.f=f
    this.red=red
    this.route=red?'red':'pending'
    this.state=red && f>=0?'turn':'approach'
    this.hits=0;this.touching=false
  }

  // The red drill starts on the left. Only the corner start skips the gate.
  // A rightward crossing below the island unlocks the opposite finish line.
  private redStep(px:number,pf:number,x:number,f:number):CompactState {
    if(this.state==='approach'||this.state==='narrow'){
      if(f<pf-1e-9 || (x>=0 && f<=road.gateStart))return 'wrong'
      if(f<road.gateEnd)return 'approach'
      if(!inGate(px,pf,x,f,road.gateX+road.gateRadius+road.halfCar,-nearWall))return 'missed'
      if(f<road.gateStart)return 'narrow'
    }
    if(this.state!=='exit'){
      if(px>=0)return 'wrong'
      if(x<0)return f<road.gateStart || (pf>=0 && f<0)?'wrong':'turn'
      const crossing=pf+(f-pf)*px/(px-x)
      if(crossing<=road.dividerRadius || crossing>=road.islandF-road.islandRadius)return 'wrong'
      // The inbound gate can still be at the start of this sample. Only
      // validate the right-hand strip as the car returns towards it.
      if(f>road.gateStart)return 'exit'
    }else if(x<0 || (pf<=road.gateStart && f>pf+1e-9))return 'wrong'
    if(!inGate(px,pf,x,f,nearWall,road.redMaxX))return 'wide'
    return f<=road.finishF?'finished':'exit'
  }

  step(x:number,f:number,touching=false):CompactState {
    if(this.state==='finished'||this.state==='wrong'||this.state==='missed'||this.state==='wide')return this.state
    if(touching&&!this.touching)this.hits++
    this.touching=touching
    const px=this.x,pf=this.f
    this.x=x;this.f=f
    if(this.red)return this.state=this.redStep(px,pf,x,f)
    if(this.route==='pending'){
      if(x>0){
        if(f>=0)this.state='turn'
        else if(this.state==='turn')this.state='wrong'
        return this.state
      }
      if(px<=0)return this.state='wrong'
      const crossing=pf+(f-pf)*px/(px-x)
      if(crossing>road.dividerRadius && crossing<road.islandF-road.islandRadius)this.route='inner'
      else if(crossing>road.islandF+road.islandRadius && crossing<road.capF+road.halfWidth)this.route='outer'
      else return this.state='wrong'
      this.state='turn'
    }else if(x>0)return this.state='wrong'

    if(this.route==='inner'){
      if(this.state==='turn'&&f<=road.gateStart){
        const entry=px+(x-px)*(pf-road.gateStart)/(pf-f)
        if(entry<=road.gateX+road.gateRadius||entry>=-road.dividerRadius)return this.state='missed'
        this.state='narrow'
      }
      if(this.state==='narrow'){
        if(f>road.gateStart)return this.state='wrong'
        if(x<=road.gateX+road.gateRadius||x>=-road.dividerRadius)return this.state='missed'
        if(f<=road.gateEnd)this.state='exit'
      }else if(this.state==='exit'&&f>road.gateEnd)return this.state='wrong'
    }else if(f<=road.gateStart)this.state='exit'
    else if(this.state==='exit')return this.state='wrong'
    if(f<=road.finishF&&this.state==='exit')this.state='finished'
    return this.state
  }
}
