import type { createDrive, DriveInput } from './drive.ts'

type Drive = ReturnType<typeof createDrive>
export type ReplayRate = .25 | .5 | 1
export type TrainingFrame = Readonly<Pick<Drive,
  's' | 'offset' | 'speed' | 'heading' | 'travelYaw' | 'driftTurn' | 'pivotLoad' | 'slipAngle' | 'steer' | 'drift' |
  'boost' | 'nitro' | 'mini' | 'gas' | 'hit' | 'miniCount' | 'shotIndex' | 'doubleActive' |
  'linkJet' | 'sliding' | 'driftReady' | 'doubleReady' | 'burstKind' | 'burstFlash' |
  'airHeight' | 'airPitch' | 'airFlash' | 'landFlash' | 'cutFlash' | 'contact' | 'glow' | 'free'
> & {
  time: number
  distance: number
  input: Readonly<DriveInput>
  keys: readonly string[]
}>

const HZ = 60
const MAX_FRAMES = HZ * 180 + 1
const MIN_TRAVEL = 5

function wrap(s:number, length:number) {
  const remainder=s%length
  return remainder<0 ? remainder+length : remainder
}

// Hold keys and event flags until their actual physics tick. Only the motion
// needs sub-frame interpolation at quarter speed or when dragging the cursor.
function between(a:TrainingFrame, b:TrainingFrame, t:number, length:number):TrainingFrame {
  if(t<=0)return a
  if(t>=1)return b
  if(a.airHeight && a.distance-b.distance>2.5)return a
  const mix=(x:number,y:number)=>x+(y-x)*t
  const angle=(x:number,y:number)=>x+Math.atan2(Math.sin(y-x),Math.cos(y-x))*t
  const distance=mix(a.distance,b.distance)
  return {
    ...a, time:mix(a.time,b.time), distance, s:wrap(distance,length),
    offset:mix(a.offset,b.offset), speed:mix(a.speed,b.speed),
    heading:angle(a.heading,b.heading), travelYaw:angle(a.travelYaw,b.travelYaw),
    driftTurn:Math.abs(b.driftTurn-a.driftTurn)<.2 ? mix(a.driftTurn,b.driftTurn) : a.driftTurn,
    pivotLoad:mix(a.pivotLoad,b.pivotLoad),
    slipAngle:angle(a.slipAngle,b.slipAngle), steer:mix(a.steer,b.steer),
    airHeight:mix(a.airHeight,b.airHeight),airPitch:mix(a.airPitch,b.airPitch),
    drift:mix(a.drift,b.drift), boost:mix(a.boost,b.boost)
  }
}

/** One rolling practice take and the previous usable take, isolated from
 * race records. The cursor is relative to the retained window. Each frame's
 * own timestamp remains relative to the start of the original take. */
export class TrainingReplay {
  readonly length:number
  private live:TrainingFrame[]=[]
  private reference:TrainingFrame[]=[]
  private arrivals:number[]=[]
  private ticks=0
  private planar=false
  private cursor=0
  private running=false
  private speed:ReplayRate=.5

  constructor(trackLength:number) {
    if(!Number.isFinite(trackLength) || trackLength<=0)throw new RangeError('Invalid practice track length')
    this.length=trackLength
  }

  get frames():readonly TrainingFrame[] { return this.live }
  get baseline():readonly TrainingFrame[] { return this.reference }
  get duration() { return Math.max(0,this.live.length-1)/HZ }
  get time() { return this.cursor }
  get playing() { return this.running }
  get rate() { return this.speed }
  get ready() { return this.live.length>=2 }

  record(d:Drive, input:DriveInput, keys:readonly string[]=[]) {
    // Unwrap in either direction, including a reverse crossing before lap 1.
    const prev=this.live.at(-1)
    if(!prev)this.planar=!!d.compact
    const distance=prev ? d.s+Math.round((prev.distance-d.s)/this.length)*this.length : d.s
    if(this.live.length===MAX_FRAMES)this.live.shift()
    this.live.push({
      time:this.ticks++/HZ, distance, s:d.s, offset:d.offset, speed:d.speed,
      heading:d.heading, travelYaw:d.travelYaw, driftTurn:d.driftTurn, pivotLoad:d.pivotLoad, slipAngle:d.slipAngle, steer:d.steer,
      drift:d.drift, boost:d.boost, nitro:d.nitro, mini:d.mini, gas:d.gas, hit:d.hit,
      miniCount:d.miniCount, shotIndex:d.shotIndex, doubleActive:d.doubleActive,
      linkJet:d.linkJet, sliding:d.sliding, driftReady:d.driftReady, doubleReady:d.doubleReady,
      burstKind:d.burstKind, burstFlash:d.burstFlash, cutFlash:d.cutFlash, contact:d.contact,
      airHeight:d.airHeight,airPitch:d.airPitch,airFlash:d.airFlash,landFlash:d.landFlash,
      glow:d.glow, free:d.free, input:{...input}, keys:[...keys]
    })
    this.running=false
    this.cursor=this.duration
  }

  at(seconds:number):TrainingFrame|undefined {
    if(!this.live.length || !Number.isFinite(seconds))return
    const tick=Math.max(0,Math.min(this.duration,seconds))*HZ
    // A rounded cursor like (31/60)*60 must not lose the key edge at tick 31.
    const rounded=Math.round(tick)
    if(Math.abs(tick-rounded)<1e-8)return this.live[rounded]
    const i=Math.floor(tick)
    return between(this.live[i],this.live[i+1],tick-i,this.length)
  }

  /** Compare first forward arrivals at the same road coordinate. Never
   * extrapolate beyond the previous attempt or draw across a reversing loop. */
  compare(s:number):TrainingFrame|undefined {
    const frames=this.reference
    if(!frames.length || !Number.isFinite(s))return
    const start=frames[0].distance
    const target=start+wrap(s-start,this.length)
    let lo=0, hi=this.arrivals.length-1
    if(target>frames[this.arrivals[hi]].distance)return
    while(lo<hi){
      const mid=(lo+hi)>>>1
      if(frames[this.arrivals[mid]].distance<target)lo=mid+1
      else hi=mid
    }
    const i=this.arrivals[lo]
    if(!i)return frames[0]
    // The preceding physical tick can differ from the last distance record
    // if the driver stopped or backed up before crossing this point.
    const a=frames[i-1], b=frames[i]
    return between(a,b,(target-a.distance)/(b.distance-a.distance),this.length)
  }

  seek(seconds:number) {
    if(Number.isFinite(seconds))this.cursor=Math.max(0,Math.min(seconds,this.duration))
  }

  setRate(rate:ReplayRate) { this.speed=rate }

  play(rate:ReplayRate=this.speed) {
    if(!this.ready)return
    this.speed=rate
    if(this.cursor>=this.duration)this.cursor=0
    this.running=true
  }

  pause() { this.running=false }

  update(dtSeconds:number) {
    if(!this.running || !Number.isFinite(dtSeconds) || dtSeconds<=0)return
    this.cursor+=dtSeconds*this.speed
    if(this.cursor>=this.duration-1e-9){
      this.cursor=this.duration
      this.running=false
    }
  }

  /** Roll a meaningful take into the comparison slot. An accidental restart
   * on the grid preserves the last usable reference. */
  restart() {
    const arrivals:number[]=[]
    let furthest=-Infinity
    for(let i=0;i<this.live.length;i++){
      if(this.live[i].distance<=furthest)continue
      furthest=this.live[i].distance
      arrivals.push(i)
    }
    // On the practice pad the two legs use the same coordinate axis.
    // A tight U-turn can finish well behind the grid without ever gaining
    // five metres along that axis. Use displacement for these runs only.
    const start=this.live[0]
    const saved=this.ready && (this.planar
      ? this.live.some(f=>Math.hypot(f.distance-start.distance,f.offset-start.offset)>=MIN_TRAVEL)
      : furthest-start.distance>=MIN_TRAVEL)
    if(saved){
      this.reference=this.live
      this.arrivals=arrivals
    }
    this.resetTake()
    return saved
  }

  private resetTake() {
    this.live=[]
    this.cursor=this.ticks=0
    this.running=false
  }

  clear() {
    this.reference=[]
    this.arrivals=[]
    this.resetTake()
  }
}
