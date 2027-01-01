import { CompactRun,compactContact } from './compact-road.ts'
import { PLANE_ORIGIN } from './compact-track.ts'
import { vehicles } from './catalog.ts'
import { wallContact } from './wall-contact.ts'
import {onShortcut,type Shortcut} from './tour.ts'

/** Fixed 60 Hz arcade driving model. Units are metres, seconds and radians. */
export type Track = {
  compact?:boolean
  redLine?:boolean
  // Width of a technical practice lane, in metres. Does not specify a
  // turning direction, target angle, waypoint or distance to an obstacle.
  laneWidth?:number
  length: number
  halfWidth: number
  divider?:{start:number,end:number,left:number,right:number}
  shortcut?:Shortcut
  /** Metres along a straight, with a powered takeoff lip and a landing deck. */
  launch?:{start:number,end:number,height:number}
  height?(s:number):number
  sample(s: number,offset?:number): { x: number, z: number, tx: number, tz: number, y?:number,grade?:number }
  glowSide?(s: number): number
}

export type DriveInput = {
  throttle: boolean
  brake: boolean
  steer: number // left -1, right +1
  drift: boolean
  nitro: boolean
  // Drivers without a spray control (the AI) use a single automatic exit boost.
  spray?: boolean
  autoSpray?: boolean
  // Key-down edges are preserved even if both transitions fall between ticks.
  sprayTap?: boolean
  driftTap?: boolean
  nitroTap?: boolean
}
export type Handling = 'assist'|'sport'|'deep'

type HistoricPhysics='R1'|'R2'|'R3'|'R4'|'R5'|'R6'|'R7'|'R8'|'R9'|'R10'|'R11'
type HoldStyle='preview'|'gradual'|'adaptive'
export type HoldTrial=boolean|HoldStyle
type Physics=HistoricPhysics|'holdTrial'|HoldStyle
const DT = 1 / 60
const FIRST = 54, SECOND = 39, GAP = 7
const LINK_OPEN = 9, LINK_CLOSE = 30, LINK_GAP = 12
const REENTRY = 22, OVERLAP = 7 // inclusive 350 ms and 100 ms at 60 Hz
const REGRIP = 69.5 * Math.PI / 180 // first angle displayed as 70° on the HUD
const SWAP = 12 // keep the original Shift held and countersteer for 200 ms
const RETARGET = 8 // a held correction after the initial side-tap interval
const NITRO_CUT = 5 // the nitro press and four later ticks for Shift
const PULL = 3 // 50 ms of deliberate countersteer with Shift still down
const RETURN = 4 // up to 3 neutral ticks between steering presses
const SIDE_TAP = 6 // allow 100 ms to return after an early high-speed feint
const BUFFER = 8
const LAND_TICKS = 27 // 450 ms to reapply throttle after touching down
export const RAMP_RESET = 18
export const LAND_CLEARANCE = 2.3 // keep the rear axle over the deck even in reverse
const AIR_GRAVITY = 52 // exaggerated vertical arc at racing speed, m/s²
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
// Distance under lock, in the same speed-weighted units as carveTicks.
const HOLD_SETTLE=17.3
function noseLoadAt(distance:number){
  const run=clamp((distance-5)/23.5,0,1)
  return run**3*(4-3*run)
}
const SETTLED_LOAD=noseLoadAt(HOLD_SETTLE)
const approach = (a: number, b: number, step: number) => a + clamp(b - a, -step, step)
const neutralDrift = {bite:.5,radiusTrim:0,inertia:1,efficiency:1}

/** Maximum offset of the car centre from the course line before contact. */
export function wallLimit(halfWidth:number, heading:number) {
  // Rounded shoulders: at large angles the flanks no longer contribute
  // their full width. Keep the same clearance head-on and 2.4 m broadside.
  const tilt=Math.abs(Math.sin(heading))
  return halfWidth - 1.1 - (1.7-.4*tilt)*tilt
}

// Signed curvature over a short wheelbase. Right is positive in the XZ plane.
function curvature(track: Track, s: number, offset:number) {
  const a = track.sample(s - 2,offset)
  const b = track.sample(s + 4,offset)
  return Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz) / 6
}

// Measure the approach once at breakaway. This scales sustained lock
// only. No target heading, lane position or correction is fed back.
function bendGain(track:Track,s:number,side:number){
  const a=track.sample(s+20),b=track.sample(s+32)
  const k=side*Math.atan2(a.tx*b.tz-a.tz*b.tx,a.tx*b.tx+a.tz*b.tz)/12
  // A full hold on the gradual curve already turns at roughly R21.
  // Ease off the gain near R6 to round the fastest part of the sweep.
  const x=clamp((k-1/21)/(1/6-1/21),0,1)
  if(!x)return 0
  // A short square corner may have the same local curvature as a U.
  // Fade in only as the return lane faces back towards the approach.
  const start=track.sample(s),end=track.sample(s+18+Math.PI/k)
  const back=clamp(-(start.tx*end.tx+start.tz*end.tz)/.87,0,1)
  return (x-x**6/6)*back*back*(3-2*back)
}

class Drive {
  private readonly track: Track
  // Only R10 recordings bank grip before steering.
  private preloadTicks=0
  private rollingLoad=false
  private pressure=0
  private carveTicks=0
  // Published R11 measured lateral travel against the entry axis. Keep
  // this replay-only field out of active multiplayer checkpoints.
  #entryAxis=0
  // Sampled once per arc for R12. Earlier replays retain their own model.
  private bendLoad=0
  // Leave less grip for throttle and yaw recovery when the inside tyres
  // are loaded. The driver can still pull harder than a plain lift.
  private get remainingGrip(){return 1-.65*this.bendLoad}
  private get gradualHold(){return this.physics==='gradual'||this.physics==='adaptive'}
  private get holdTrial(){return (this.physics==='holdTrial'||this.gradualHold) && this.profile==='deep'}
  private get modernCarve(){return this.holdTrial || (this.physics==='preview' && this.profile==='deep')}
  private get carving(){return this.modernCarve || (this.physics==='R11' && this.profile==='deep')}
  private get progressiveLock(){return this.physics==='R10' && this.profile==='deep'}
  private get pivotWeight(){
    if(this.carving)return this.pressure*(1-this.roadSpan*(1-this.entryReserve)**2)
    if(this.progressiveLock)return this.pressure
    return this.physics==='R9' && this.track.redLine && this.wide ? 1 : 0
  }
  // Fast turn-in scales with approach speed. A slow roll already rotates
  // tightly without the extra initial impulse.
  private get breakaway(){
    const v=this.progressiveLock || this.carving ? clamp((this.entrySpeed*3.6-110)/40,0,1) : 0
    const fast=v*clamp((81-this.entrySpeed)/26,0,1)
    return fast+(1-fast)*this.pivotWeight
  }
  get preload(){
    if(!this.progressiveLock)return 0
    if(this.rollingLoad)return 1
    // A normal digital chord or a short pause between corners is free.
    // The last 350 ms feed in lock smoothly, without snapping to a U-turn.
    const t=clamp((this.preloadTicks-9)/21,0,1)
    const p=t*t*t
    return p*p*(3-2*p)
  }
  get pivotLoad(){return this.slideSide || this.coast ? this.pivotWeight : this.preload}
  get brushing(){return this.grazeTicks>0}
  private travelAngle = 0
  private entrySpeed = 0
  // Yaw swept by the velocity vector in the current drift, in world space.
  // Updated before road projection, so changing the road cannot steer the car.
  private arcTurn = 0
  // Sample the energy of the approach once. A quick entry keeps its
  // turning reserve as the tyres scrub speed, while a slow entry cannot
  // build a U-turn by holding both controls on the spot.
  private get entryReserve(){
    if(this.physics==='R11')return 1
    const t=clamp((this.entrySpeed*3.6-53)/82,0,1)
    return t*t*(3-2*t)
  }
  private get arcLimit(){return Math.PI*(.2+.8*this.entryReserve)}
  private get practiceRoom(){return clamp(((this.track.laneWidth??20)-20)/21,0,1)}
  private get pivotEntry(){
    if(!this.precision)return 0
    const kph=this.entrySpeed*3.6
    // At 105 the cubic has the same value and slope as the low-speed line.
    // Fade gradually to zero so 1 km/h cannot switch off the entire pivot.
    if(this.modernCarve)return this.pivotWeight
    const base=this.variablePivot && kph>105 ? .5*clamp((150-kph)/45,0,1)**3 : clamp((120-kph)/30,0,1)
    return base+(1-base)*this.pivotWeight
  }
  private yawRate = 0
  private slipRate = 0
  private steeringTicks = 0
  private straightening = false
  private entryTicks = 0
  private sideTicks = 0
  private trimming = false
  private angleLoad = 0
  // 0..1 is the normal loaded arc. Reapplying drift on the same lock
  // while still broadside lets the driver wind it further, up to 2.
  private deepLock = 0
  readonly compact?:CompactRun
  private padHeading=0
  private padTravel=0
  private readonly physics:Physics
  private get wide(){return this.profile==='deep' && this.physics!=='R1'}
  private get precision(){return this.wide && this.physics!=='R2'}
  private get fastEntry(){return this.precision && (this.physics==='R4' || this.forwardArc)}
  private get forwardArc(){return this.profile==='deep' && (this.physics==='R5' || this.progressive)}
  private get progressive(){return this.profile==='deep' && (this.physics==='R6' || this.variablePivot)}
  private get currentGrip(){return this.physics==='R8'||this.physics==='R9'||this.physics==='R10'||this.physics==='R11'||this.physics==='preview'||this.physics==='holdTrial'||this.gradualHold}
  private get variablePivot(){return this.physics==='R7' || this.currentGrip}
  // Set the available grip from entry speed. Releasing the throttle in a
  // faster drift cannot suddenly switch it to an ultra-tight hairpin.
  private get tightGrip(){
    if(!this.currentGrip || this.profile!=='deep')return 0
    if(this.modernCarve)return this.pivotWeight
    const t=clamp((90-this.entrySpeed*3.6)/30,0,1)
    const base=t*t*(3-2*t)
    return base+(1-base)*this.pivotWeight
  }
  private coast?: {elapsed:number, duration:number, drift:number, load:number, angle:number, trimmed:boolean}
  private reentryTicks = 0
  private carryTicks = 0
  private carryPair = false
  private pendingDouble = false
  private carryDuration = OVERLAP
  private linking = false
  private rejoining = false
  private wallNormal = 0
  // The inner wall in the port split can be on either side of the vehicle.
  hitSide = 0
  private slideSide = 0
  private charge = 0
  private wasNitro = false
  private wasSpray = false
  private wasDrifting = false
  private lockedDrift = false
  private cutSide = 0
  private cutTicks = 0
  private nitroCut = 0
  private cutPressTicks = 0
  private aligningCut = false
  private grazeTicks = 0
  private counterTicks = 0
  private pullReady = false
  private pullSide = 0
  private reverseHold = 0
  private returnTicks = 0
  private exitSide = 0
  private bufferedSpray = 0
  private bufferedSecond = 0
  private sprayTicks = 0
  private sinceShot = 0
  private cutPulse = 0
  private doubleThrust = false
  private linkFirst = false
  private technical = false
  private reverseDelay = 0
  private bounce = 0
  private rewardPending = false
  private rewardClaimed = false
  private distance = 0 // signed, never wraps when reversing over the line
  private furthest = 0
  private airY = 0
  private verticalSpeed = 0
  private landTicks = 0
  private airBuffer = 0
  private autoJet = false
  airHeight = 0
  airPitch = 0
  airReady = false
  airBoost = 0
  airFlash = 0
  landFlash = 0
  get airborne() { return this.airHeight>0 }
  get landReady() { return this.landTicks>0 }
  get landWindow() { return this.landTicks/LAND_TICKS }

  s = 0
  offset = 0
  speed = 0
  heading = 0 // body angle relative to the track tangent, positive to the right
  steer = 0
  drift = 0
  driftReady = false
  gas = 1
  nitro = 0
  mini = 0
  glow = 0
  boost = 0
  hit = 0
  contact = 0
  wrongWay = false
  elapsed = 0
  lap = 1
  lastLap = 0
  splits: number[] = []
  topSpeed = 0
  miniCount = 0
  shots = 0
  shotIndex = 0
  burstKind: ''|'single'|'double'|'combo' = ''
  burstFlash = 0
  linkJet = false
  cutFlash = 0
  cutExit = false
  driftChain = 0
  bankCount = 0
  switchCount = 0
  switchFlash = 0
  sideCount = 0
  sideFlash = 0

  profile:Handling
  get free(){return this.profile!=='assist'}
  readonly carId:number
  private readonly tune:{speed:number,thrust:number,turn:number,grip:number,drift:typeof neutralDrift}
  private get tires(){return this.profile==='deep'?this.tune.drift:neutralDrift}
  private laneOffset=0
  constructor(track: Track, profile:Handling='assist',carId=7,physics:Physics='adaptive') {
    this.physics=physics
    this.track=track
    if(track.compact){
      this.compact=new CompactRun()
      this.compact.reset(undefined,undefined,track.redLine)
    }
    this.profile=track.compact?'deep':profile
    const car=vehicles.find(v=>v.id===carId)??vehicles[0]
    this.carId=car.id
    // Ratings are relative to car 07. Drift stability and steering shorten
    // the transition into a turn. Fast, heavy cars carry rotation longer.
    // Nitro collection varies, but every car uses the same jet timing.
    const [speed,thrust,turn,grip]=car.stats.map((n,i)=>n-vehicles[0].stats[i])
    const agility=grip+.5*turn
    this.tune={
      speed:speed*.16,thrust:1+thrust*.008,turn:1+turn*.008,grip:1-grip*.012,
      drift:{
        bite:.5+clamp(agility/45,0,.3),
        radiusTrim:agility*.001,
        inertia:1-grip*.006+(speed-turn)*.002,
        efficiency:1+grip*.006
      }
    }
  }

  get travelYaw() { return this.travelAngle }
  get driftTurn() { return this.arcTurn }
  get sliding() { return this.slideSide*this.drift>0 }
  get doubleReady() { return this.charge >= .38 || this.pullReady }
  get doubleActive() { return this.mini>0 && this.doubleThrust }
  get slipAngle() { return this.heading-this.travelAngle }
  get coastingDrift() { return !!this.coast }
  get canLinkSpray() { return this.carryTicks>0 }
  get canCarryDouble() { return this.canLinkSpray && this.carryPair }
  // Link is a delayed first press followed by a tight second press. It is
  // independent of carrying an unused jet into the next drift.
  get linkReady() {
    if(this.shots===1)return this.linkFirst && this.sinceShot<=LINK_GAP
    const age=FIRST-this.sprayTicks
    return this.shots===2 && age>=LINK_OPEN && age<=LINK_CLOSE
  }
  get linkWindow() {
    if(!this.linkReady)return 0
    if(this.shotIndex)return (LINK_GAP-this.sinceShot+1)/(LINK_GAP+1)
    return (LINK_CLOSE-(FIRST-this.sprayTicks)+1)/(LINK_CLOSE-LINK_OPEN+1)
  }
  get secondQueued() { return this.pendingDouble || ((this.shots===1 || this.canLinkSpray) && this.shotIndex===1 && this.bufferedSpray>0) }
  get reversingTo() {
    return this.free && this.driftReady && this.reverseHold>=6 && this.reverseHold<SWAP
      && (!this.returnTicks || this.returnTicks===RETURN)
      ? -this.slideSide : 0
  }
  get canCut() { return (this.cutTicks>0 || this.nitroCut>0) && this.counterTicks>0 }
  get sprayWindow() { return this.carryTicks ? this.carryTicks/this.carryDuration : this.sprayTicks / (this.shotIndex ? SECOND : FIRST) }
  get progress() { return Math.max(0, Math.min(1, this.distance / this.track.length)) }
  get raceDistance() { return (this.lap-1)*this.track.length + this.distance }

  reset() { Object.assign(this, new Drive(this.track,this.profile,this.carId,this.physics)) }

  /** The back of the grid is behind the timing line, not at the end of lap one. */
  grid(distance:number, offset:number) {
    this.reset()
    this.distance = Math.min(0, distance)
    this.s = (this.track.length + this.distance) % this.track.length
    this.offset = offset
  }

  /** Drills can begin midway through a lap. Count fresh tire load right
   * from the selected marker without pre-awarding any timing gates. */
  practiceGrid(s:number,kph:number,x=0,preloaded=false) {
    this.grid(s?s-this.track.length:0,x)
    this.compact?.reset(this.offset,this.s-PLANE_ORIGIN,this.track.redLine)
    this.furthest=this.distance
    this.rollingLoad=preloaded && this.progressiveLock
    this.speed=kph/3.6
    this.gas=2
  }

  /** Place the car on the centre line at the same distance. No free progress or gas. */
  respawn() {
    const ramp=this.track.launch
    if(ramp && this.s>=ramp.start && this.s<ramp.end+LAND_CLEARANCE){
      // A reset over the gap must put all four tires back on the ramp,
      // never advance a timing checkpoint or award the landing jet.
      const safe=Math.max(0,ramp.start-RAMP_RESET)
      this.distance-=this.s-safe
      this.s=safe
    }
    this.airHeight=this.airY=this.verticalSpeed=this.airPitch=0
    this.airReady=this.autoJet=false
    this.landTicks=this.airBuffer=this.airBoost=this.airFlash=this.landFlash=0
    const c=this.track.shortcut,short=onShortcut(c,this.s,this.offset)
    this.offset = this.speed = this.travelAngle = this.heading = this.steer = 0
    const fork=this.track.divider
    if(fork && this.s>=fork.start-2.4 && this.s<=fork.end+2.4)this.offset=-3
    if(c && this.s>=c.start-2.4 && this.s<=c.end+2.4)this.offset=short?c.center:-c.side*4
    this.yawRate = this.slipRate = this.wallNormal = this.hitSide = this.steeringTicks = 0
    this.preloadTicks=this.pressure=this.carveTicks=this.grazeTicks=0
    this.#entryAxis=0
    this.rollingLoad=false
    this.angleLoad = this.drift = this.nitro = this.mini = this.boost = this.glow = 0
    this.reverseDelay = this.hit = this.bounce = this.contact = 0
    this.wrongWay = false
    this.dropSlide()
    this.cancelJets()
  }

  private dropSlide(keepAngle=false,keepTurn=false) {
    this.carveTicks=0
    if(!keepAngle)this.deepLock=0
    if(!keepTurn)this.arcTurn=0
    this.coast=undefined
    this.aligningCut=false
    this.slideSide = this.charge = this.entryTicks = this.sideTicks = this.sideFlash = 0
    this.returnTicks=0
    this.trimming=false
    this.rejoining=false
    this.driftReady = this.pullReady = this.rewardPending = false
    this.straightening=false
  }

  private cancelJets() {
    this.airBoost=this.airBuffer=this.airFlash=this.landFlash=0
    this.landTicks=0
    this.airReady=false
    this.linkFirst=this.linkJet=false
    this.pullSide=this.reverseHold=this.exitSide=this.switchFlash=0
    // Braking cancels jets immediately. Leave tire recovery to updateSlip.
    this.reentryTicks=this.carryTicks=this.driftChain=0
    this.cutPulse=0
    this.pendingDouble=this.carryPair=false
    this.linking=false
    this.shots=this.sprayTicks=this.shotIndex=this.sinceShot=this.bufferedSpray=0
    this.bufferedSecond=0
    this.cutTicks=this.nitroCut=this.cutPressTicks=this.cutSide=this.counterTicks=this.burstFlash=this.cutFlash=0
    this.cutExit=false
    this.burstKind=''
    this.lockedDrift=this.doubleThrust=false
  }

  // The wheels can pass through neutral a few frames before the body.
  // Ignore the small steering angle that remains after normal driving.
  private get arcSide(){
    return Math.sign(this.drift) || (Math.abs(this.slipAngle)>.12 ? Math.sign(this.slipAngle) : 0)
  }

  private bankSlide() {
    this.linking=false
    // Settle rewards on release. Tire grip recovers separately, according
    // to the angle actually reached, even if the driver trimmed it earlier.
    const coast=this.free && !this.counterTicks && this.drift*this.slideSide>.18
    if (this.driftReady) {
      // A boosted switch can earn another jet before a queued second pulse
      // has cleared the minimum gap. Keep that pulse separate from this bank.
      if(this.profile==='deep' && this.canLinkSpray && this.shotIndex===1 && this.bufferedSpray){
        this.pendingDouble=true
        this.bufferedSpray=0
      }
      this.linkFirst=this.linkJet=false
      this.bankCount++
      this.switchFlash=0
      this.cutExit=false
      this.carryTicks=0
      this.carryPair=false
      this.shots=this.technical && this.doubleReady ? 2 : 1
      this.shotIndex=0
      this.sprayTicks=FIRST
      this.cutSide=this.slideSide
      this.cutTicks=this.technical ? REENTRY : 0
      this.reentryTicks=this.free?this.cutTicks:0
      if (this.counterTicks) this.counterTicks=this.cutTicks
      if (this.rewardPending) {
        this.glow=1
        this.gas=Math.min(2,this.gas+.1)
      }
    }
    // A short pull cancels coasting, but the loaded axle can still catch
    // the same arc. Only a real cut, swap or recovered grip ends that arc.
    this.dropSlide(coast,this.forwardArc && this.arcSide===this.slideSide)
    if(coast)this.coastFromSlip()
  }

  private coastFromSlip(trimmed=false) {
    // A tap or a nearly aligned exit carries less angular inertia.
    const depth=clamp((Math.abs(this.slipAngle)-.12)/.6,0,1)
    const carry=this.progressive ? 9*clamp((Math.abs(this.slipAngle)-.65)/.57,0,1) : 0
    const duration=(15+22*depth+10*this.pace+carry)*this.tires.inertia
    let angle=this.slipAngle
    if(this.holdTrial && trimmed){
      // How much of the original arc survived the countersteer? Ease the
      // catch as the yaw dies so a single tick cannot restore full slip.
      const rotation=clamp(Math.abs(this.yawRate)/.16,0,1)
      angle*=rotation*(2-rotation)
    }else if(this.holdTrial && this.slipRate*angle<0){
      // Late in a hairpin the rear is already coming back. Continue that
      // motion briefly instead of freezing it when Shift is released.
      const unwind=this.roadSpan*clamp((this.arcTurn-1.9)/.95,0,1)
      angle=approach(angle,0,3*DT*unwind*Math.abs(this.slipRate))
    }
    this.coast={elapsed:0,duration,drift:this.drift,load:this.angleLoad,angle,trimmed}
  }

  private startSlide(side:number, switching=false) {
    this.nitroCut=0
    const catchArc=this.holdTrial && this.coast && !switching && this.coast.drift*side>0 && this.roadSpan && this.yawRate*side>0
    // A tap can still have physical slip even when it earned no jet.
    this.rejoining=this.drift*side>0
    if(switching || (this.arcTurn && this.arcSide!==side))this.arcTurn=0
    if(this.physics==='R11' && !this.arcTurn)this.#entryAxis=Math.round(this.travelAngle/Math.PI)
    // R2 recordings required a second press. Current steering instead
    // inherits the remaining grip without arming a separate range.
    if(this.precision && !switching && !this.aligningCut && this.rejoining){
      this.deepLock=clamp(side*this.slipAngle/1.45,0,1)
    }else if(this.wide && !this.precision && !switching){
      const angle=side*this.slipAngle
      // The body can still be rear-first after the jet window closes, or
      // after a counter tap has already ended the coast. Catch that same
      // slide without bringing back a spent jet, cut or drift chain.
      const sameExit=this.coast || this.cutSide===side
      if(angle>Math.PI/2 && sameExit && !this.aligningCut && !this.hit){
        // Steering can reach neutral a few ticks before the body. Match
        // the loaded axle used by a held-Shift correction across that gap.
        this.angleLoad=1
        this.deepLock=angle*2/Math.PI
      }else if(this.coast)
        this.deepLock=this.coast.elapsed<REENTRY && angle>=REGRIP ? 1+DT : Math.min(1,this.deepLock)
    }
    this.coast=undefined
    if(!this.precision)this.aligningCut=false
    this.straightening=false
    this.linkFirst=false
    // Only a charged exit can link. A second tap without driving another
    // slide cannot extend the chain, bank extra gas or copy an unused shot.
    this.linking=this.reentryTicks>0
    if(!this.linking)this.driftChain=0
    // Another short tap must not cancel or extend an existing overlap.
    // A valid spray can overlap the next corner even after the shorter
    // re-entry bonus has expired. Never extend the underlying jet window.
    if(this.free && this.shots){
      // If the driver already fired on the way out, leave room to steer
      // between presses. Count from the first shot, not from the swap.
      this.carryPair=switching && this.profile==='deep' && this.shots===2
      this.carryDuration=(switching || this.profile==='deep') && this.shotIndex===1
        ? Math.max(OVERLAP,LINK_GAP+1-this.sinceShot) : OVERLAP
      this.carryTicks=Math.min(this.carryDuration,this.sprayTicks)
    }
    if(!this.carryTicks)this.bufferedSpray=0
    this.bufferedSecond=0
    this.slideSide=side
    // Remember entry speed so slowing down mid-hairpin cannot trigger a U-turn.
    this.carveTicks=0
    // Regripping the same slide keeps some lateral load. Dropping it all
    // while the steering is still unwinding would kick the tail back out.
    const regrip=this.modernCarve && this.arcTurn>0 && this.rejoining
    this.pressure=regrip ? this.pressure*.5 : switching?0:this.preload
    if(regrip && catchArc){
      // Resume the load already supported by the moving car. Restarting
      // the clock from zero briefly straightens a held, coasting turn.
      const current=clamp((this.yawRate*side-.25)/Math.max(3.2,this.speed*.192),0,1)
      const residual=Math.sqrt(current)*this.entryReserve
      this.pressure=residual
      this.carveTicks=this.turnInLength*(.21+.73*current**.35)
    }
    this.rollingLoad=false
    this.preloadTicks=0
    if(!this.modernCarve || !this.arcTurn){
      this.entrySpeed=this.speed
      // Re-gripping a live arc retains its original response, even after
      // passing the apex. A change of side starts a fresh measurement.
      this.bendLoad=this.physics==='adaptive' && this.roadSpan && !this.compact &&
        !onShortcut(this.track.shortcut,this.s,this.offset) ? bendGain(this.track,this.s,side) : 0
    }
    this.entryTicks=9
    this.pullSide=this.reverseHold=this.exitSide=this.returnTicks=0
    this.reentryTicks=this.counterTicks=this.cutTicks=this.cutPressTicks=this.shots=this.sprayTicks=0
  }

  private cutSlide() {
    // Arrest the turn now, then rotate the chassis into the velocity vector.
    this.yawRate=this.drift=this.steer=this.angleLoad=this.deepLock=this.arcTurn=0
    this.coast=undefined
    this.straightening=false
    this.linkFirst=false
    this.cutFlash=1
    this.aligningCut=this.free
    this.cutExit=true
    this.lockedDrift=true
    this.pullSide=this.reverseHold=this.exitSide=0
    this.counterTicks=this.cutTicks=this.nitroCut=this.cutPressTicks=0
    this.shots=2-this.shotIndex
    if (!this.shotIndex) this.sprayTicks=FIRST
    else if (this.shots) this.sprayTicks=SECOND-this.sinceShot
  }

  private fireSpray(carried:boolean, manual:boolean) {
    this.linkJet=manual && !carried && this.shotIndex===1 && this.linkReady
    this.linkFirst=manual && !carried && !this.shotIndex && this.linkReady
    // On a held reversal, the first press may arrive just after the swap.
    // Only a banked pair can leave a second manual shot, timed from this press.
    if(carried && manual && this.carryPair)this.carryTicks=this.carryDuration=LINK_GAP+1
    else this.carryTicks=0
    this.carryPair=false
    this.shots=carried?0:this.shots-1
    this.shotIndex++
    // Two separate edges just before the exit can spend two earned jets.
    // Carrying a single jet into a fresh slide never carries the second edge.
    this.bufferedSpray=(this.shots || this.carryTicks) && this.bufferedSecond ? GAP+1 : 0
    this.bufferedSecond=0
    this.sprayTicks=this.shots ? SECOND : 0
    if (this.shotIndex===2) this.cutTicks=this.nitroCut=0
    this.emitJet(this.shotIndex===2,manual && !carried)
  }

  private emitJet(second:boolean,manual=false) {
    // Reward a fast first press as grip returns, then a short gap between
    // manual shots. A late edge still fires a normal jet. Never reward a
    // pulse already in flight when the player cuts.
    this.cutPulse=0
    if(this.precision && manual && this.cutExit){
      const timing=second ? clamp((LINK_GAP-this.sinceShot)/3,0,1)
        : clamp((this.cutFlash-.84)*8,0,1)
      this.cutPulse=.5*this.cutFlash*timing
    }
    this.miniCount++
    this.sinceShot=0
    this.doubleThrust=second
    this.mini=this.linkJet ? 1.13 : this.doubleThrust ? .93 : .78
    this.burstKind=this.nitro>0 ? 'combo' : second ? 'double' : 'single'
    this.burstFlash=1
  }

  private airJet(landing:boolean) {
    this.airBuffer=0
    if(landing){
      this.landTicks=0
      this.landFlash=1
    }else{
      this.airReady=false
      this.airFlash=1
    }
    this.airBoost=landing ? .72 : .85
    this.miniCount++
  }

  // Reuse actual spray edges. One tap cannot spend both a drift jet and
  // a launch jet. Holding a key through touchdown is not a second press.
  private flightControls(input:DriveInput,press:boolean,auto:boolean) {
    const lip=this.track.launch!.start
    this.autoJet=auto && !input.brake
    this.airBoost=Math.max(0,this.airBoost-DT)
    this.airFlash=Math.max(0,this.airFlash-DT/.42)
    this.landFlash=Math.max(0,this.landFlash-DT/.42)
    if(this.airBuffer)this.airBuffer--
    if(input.brake){
      this.airBuffer=this.airBoost=this.landTicks=0
      return false
    }
    if(this.airReady && (press || this.autoJet)){
      this.airJet(false)
      return false
    }
    if(this.landTicks){
      if(press || this.autoJet){
        this.airJet(true)
        return false
      }
      this.landTicks--
    }
    const beforeLip=this.s<lip && this.speed>0 && lip-this.s<=this.speed*DT*BUFFER
    const beforeDeck=this.airborne && this.verticalSpeed<0 && this.airHeight<4
    if(press && (beforeDeck || beforeLip && !this.shots && !this.carryTicks && !this.slideSide)){
      this.airBuffer=BUFFER
      return false
    }
    return press
  }

  private fly(ds:number) {
    const ramp=this.track.launch!
    let dt=DT
    if(!this.airborne){
      if(this.s>=ramp.start || this.s+ds<ramp.start || ds<=0)return
      // The launch pad supplies a minimum impulse for a standing restart.
      // The faster the approach, the higher and further the car flies.
      this.speed=Math.max(52,this.speed)
      const height=ramp.height*(1+.25*clamp((this.speed-52)/40,0,1))
      this.verticalSpeed=Math.sqrt(2*AIR_GRAVITY*height)
      this.airY=this.track.height?.(ramp.start)??0
      dt*=clamp((this.s+ds-ramp.start)/ds,.001,1)
      this.airReady=true
      if(this.slideSide)this.bankSlide()
      this.dropSlide()
      this.angleLoad=0
      if(this.autoJet || this.airBuffer)this.airJet(false)
    }
    this.airY+=(this.verticalSpeed-.5*AIR_GRAVITY*dt)*dt
    this.verticalSpeed-=AIR_GRAVITY*dt
    const end=this.s+ds
    this.airHeight=this.airY-(this.track.height?.(end)??0)
    const pitch=clamp(this.verticalSpeed/Math.max(this.speed,20)*.36,-.16,.16)
    this.airPitch=approach(this.airPitch,pitch,.023)
    if(this.airHeight>0)return
    if(end<ramp.end+LAND_CLEARANCE){
      // A sudden pack contact or grazing the far side must not put the
      // chassis below the landing ledge. Keep the remainder of the gap safe.
      this.airHeight=.05
      return
    }
    this.airReady=false
    this.airHeight=this.verticalSpeed=this.airY=0
    if(this.hit)return
    this.landTicks=LAND_TICKS
    if(this.autoJet || this.airBuffer)this.airJet(true)
  }

  private controls(input: DriveInput) {
    this.hit = Math.max(0, this.hit - DT * 2.1)
    this.glow = Math.max(0, this.glow - DT * 1.25)
    this.nitro = Math.max(0, this.nitro - DT)
    this.mini = Math.max(0, this.mini - DT)
    if(!this.mini)this.linkJet=false
    this.burstFlash=Math.max(0,this.burstFlash-DT/.37)
    this.cutFlash=Math.max(0,this.cutFlash-DT/.44)
    this.switchFlash=Math.max(0,this.switchFlash-DT/.38)
    this.sideFlash=Math.max(0,this.sideFlash-DT/.32)
    if (this.cutTicks) this.cutTicks--
    if (this.reentryTicks) this.reentryTicks--
    if (this.carryTicks && --this.carryTicks===0) {
      this.bufferedSpray=0
      this.carryPair=false
    }
    if (this.grazeTicks) this.grazeTicks--
    if (!input.drift) this.cutPressTicks=0
    else if (this.cutPressTicks) this.cutPressTicks--
    if (this.counterTicks) this.counterTicks--
    if (this.bufferedSecond) this.bufferedSecond--
    if (this.bufferedSpray && --this.bufferedSpray===0) {
      this.bufferedSpray=this.bufferedSecond
      this.bufferedSecond=0
    }
    if (this.sprayTicks>0 && --this.sprayTicks===0) this.shots=0
    this.sinceShot++
    this.technical=input.spray!==undefined || input.autoSpray!==undefined
    let press=input.sprayTap || (input.spray && !this.wasSpray)
    const auto=!this.technical || input.autoSpray
    const driftPress=input.driftTap || (input.drift && !this.wasDrifting)
    this.wasSpray=!!input.spray
    this.wasDrifting=input.drift
    if (!input.drift || driftPress) this.lockedDrift=false
    const turn = clamp(input.steer, -1, 1)
    if(this.progressiveLock){
      const blocked=input.brake || this.airborne || this.hit || this.speed<53/3.6
      if(blocked)this.rollingLoad=false
      if(blocked || !input.drift || this.slideSide || this.coast || this.cutTicks || this.lockedDrift)
        this.preloadTicks=0
      else if(!turn)this.preloadTicks=Math.min(30,this.preloadTicks+1)
    }
    const turningIn = this.steer * turn > 0
    const free=this.free
    const response=input.drift || Math.abs(this.drift)>.01 ? 1 : this.tune.turn
    const nudge=turn ? this.jetControl*clamp((this.speed-54)/18,0,1) : 0
    const steerRate=free ? (turningIn?14:21)*(1+.45*nudge) : (turningIn ? 7 : 11)
    this.steer = approach(this.steer, turn, DT * steerRate*response)
    const entry=free ? turn : this.steer

    let spentNitro=false
    if (input.brake) {
      this.nitro = this.mini = 0
    } else if ((input.nitroTap || (input.nitro && !this.wasNitro)) && this.gas >= 1 && this.speed >= 4 && this.hit < .5) {
      this.gas -= 1
      spentNitro=true
      this.nitro += 2.25
      if (this.mini>0) {
        this.burstKind='combo'
        this.burstFlash=1
      }
    }
    this.wasNitro = input.nitro
    if(this.track.launch){
      press=this.flightControls(input,!!press,!!auto)
      if(this.airborne)return
      this.airPitch=approach(this.airPitch,0,.016)
    }

    // In the last ~160 ms of a collision, allow an escape drift away from
    // the wall. The original slowdown and charge lockout still apply.
    const escaping=this.profile==='deep' && this.hit<.35 && this.hitSide*turn<-.15
    if (this.speed < 12 || input.brake || (this.hit>0 && !escaping)) {
      this.dropSlide()
      this.cancelJets()
      if(this.precision && input.brake && Math.abs(this.slipAngle)>.15)this.aligningCut=true
    } else {
      // The physical pull can outlast the cut window. Keep its side until
      // the key lifts so the front wheels regain authority progressively.
      const side=this.slideSide || this.exitSide || (this.cutTicks || this.nitroCut ? this.cutSide : 0)
        || this.pullSide || Math.sign(this.coast?.drift ?? 0)
      const opposite=side*turn<-.15
      // A real nitro press during the pull can lead Shift by a few ticks.
      // Letting go of countersteer immediately cancels that extra time.
      if(!opposite)this.nitroCut=0
      else if(free && spentNitro && !input.drift && this.cutTicks && this.speed>=54)
        this.nitroCut=NITRO_CUT
      else if(this.nitroCut)this.nitroCut--
      // A key change can pass through neutral. Remember a physical pull
      // before cancelling the cut window, without extending either timer.
      const trimmed=this.pullSide*turn>0 || (!this.pullSide && this.straightening && this.counterTicks>0)
      if (opposite) this.counterTicks=Math.max(12,this.cutTicks)
      if (side*turn>.15) this.counterTicks=0
      // Catch a live slide when the wheel returns after a small trim.
      // Only actual remaining rotation can carry the car. A cut, full
      // reversal or settled rear axle cannot restore a drift or a jet.
      if(this.holdTrial && this.roadSpan && !this.slideSide && trimmed && this.drift*turn>.05){
        // Evaluate once on return. A fresh steering input must not create
        // enough yaw on the next tick to revive a slide that already died.
        this.counterTicks=0
        if(this.slipAngle*turn>.1 && this.yawRate*turn>0 && this.arcTurn>0 && !this.aligningCut && !this.hit){
          this.straightening=false
          this.coastFromSlip(true)
        }
      }
      // A tap only unwinds the slip. A deliberate held reversal with the
      // original Shift is distinct from releasing and re-tapping for a cut.
      // A brief neutral key gap pauses a fast pull. Count only frames
      // spent pressing the opposite direction, even after the first jet.
      const pausePull=this.reverseHold>0 && this.returnTicks>1 && input.drift && !driftPress && Math.abs(turn)<=.15
      const correcting=free && this.technical && input.drift && !driftPress && opposite &&
        this.slideSide!==0 && !this.driftReady && this.speed>=60/3.6
      if(opposite && (this.reverseHold || correcting || Math.abs(this.drift)>.12))this.reverseHold++
      else if(!pausePull)this.reverseHold=0
      this.pullSide=free && !input.drift && this.reverseHold ? side : 0
      // A charged short slide can also earn the second jet by pulling the
      // nose back before lifting Shift. A steering correction after release
      // cannot upgrade a banked single. Returning to the turn cancels it.
      if(!this.counterTicks)this.pullReady=false
      else if(this.driftReady && this.technical && input.drift && !driftPress && this.reverseHold>=PULL)
        this.pullReady=true
      if(!input.drift || driftPress || side*turn>.15){
        if(this.returnTicks && side*turn>.15 && !(this.wide && side*this.slipAngle>.12))this.straightening=false
        this.exitSide=this.returnTicks=0
      }else if(!opposite){
        if(this.returnTicks)this.returnTicks--
        if(!this.returnTicks)this.exitSide=0
      }
      const swap=free && this.technical && input.drift && !driftPress &&
        this.reverseHold>=SWAP && (this.driftReady || this.exitSide!==0) && this.speed>=60/3.6
      const transfer=swap ? this.counterLoad : 0
      // Finish a carried double before this corner can replace it. One
      // throttle edge must never also spend the newly earned first jet.
      if(!auto && this.canLinkSpray && this.shotIndex===1){
        if(this.sinceShot>=GAP && (press || (this.profile==='deep' && this.bufferedSpray))){
          this.fireSpray(true,true)
          press=false
        }else if(press && this.profile==='deep'){
          this.bufferedSpray=BUFFER
          press=false
        }
      }
      // A simultaneous throttle tap must not close a short drift before the
      // countersteer can register. Lifting Shift still banks it immediately.
      const startingPull=this.reverseHold>0 && this.reverseHold<PULL && !this.doubleReady
      const pullExit=input.drift && this.counterTicks && this.driftReady && !startingPull && (press || this.bufferedSpray>0)
      if (this.slideSide && (!input.drift || driftPress || pullExit || swap)) {
        const grace=this.returnTicks
        this.bankSlide()
        if (pullExit && !swap) {
          this.lockedDrift=true
          if(opposite || pausePull)this.exitSide=side
          if(pausePull)this.returnTicks=grace
        }
      }
      // Keep a short gap between keys consistent as the car loses speed.
      const pullSpeed=this.profile==='deep' ? 60/3.6 : 54
      if(free && opposite && (this.driftReady || this.exitSide) && this.speed>=pullSpeed && this.reverseHold)
        this.returnTicks=RETURN
      // A chord can span several keyboard scans. Accept Shift slightly before
      // countersteer, but never extend the 350 ms cut window or infer a turn.
      if (driftPress && this.cutTicks && Math.abs(turn)<.15) this.cutPressTicks=OVERLAP
      if(correcting && this.reverseHold>=RETARGET){
        // The driver changed the entry before earning a jet. Let the rear
        // follow the new lock without paying for the abandoned direction.
        this.dropSlide()
        this.startSlide(-side)
        this.drift=-side*.12
      }else if(swap){
        // The boundary tick belongs to both corners. Spend a deliberate
        // first press here so only the remaining jet crosses the boundary.
        if(press && !auto && this.shots===2){
          this.fireSpray(false,true)
          press=false
        }
        this.lockedDrift=false
        this.startSlide(-side,true)
        this.drift=transfer
        this.switchCount++
        this.switchFlash=1
      } else if ((driftPress || this.cutPressTicks) && this.canCut) {
        this.cutSlide()
      } else if (input.drift && !this.lockedDrift && !this.slideSide && !(this.precision && this.aligningCut) &&
                 this.speed >= (this.currentGrip && this.wide ? 53 : 60) / 3.6 && Math.abs(this.cutTicks ? turn : entry) >= .2) {
        // Finish a committed cut before starting a new charge. Otherwise a
        // second release could bank the old chassis angle as a fresh coast.
        // Use the requested direction even if the front wheels are still returning.
        this.startSlide(Math.sign(this.cutTicks ? turn : entry))
      }
      // Resolve the cut before sampling a simultaneous spray. Allow an early
      // press at the exit, but never turn one held key into two shots.
      if (press && (this.driftReady || this.shots || this.carryTicks)) {
        // Two quick edges can precede the third tick that qualifies the pull.
        // fireSpray discards the second edge if the exit earned only one.
        if(this.bufferedSpray && (this.doubleReady || this.shots===2 || (this.profile==='deep' && this.driftReady))){
          // Only the two most recent edges can be spent, each with its own expiry.
          if(this.bufferedSecond)this.bufferedSpray=this.bufferedSecond
          this.bufferedSecond=BUFFER
        }else this.bufferedSpray=BUFFER
      }
      if(this.pendingDouble){
        if(this.sinceShot>=GAP){
          this.pendingDouble=false
          this.emitJet(true)
        }
      }else if(!this.shotIndex || this.sinceShot>=GAP){
        if(this.carryTicks && (this.bufferedSpray || (auto && !this.shotIndex)))this.fireSpray(true,!auto)
        else if(this.shots && (this.bufferedSpray || (auto && (!this.shotIndex || this.sinceShot>=14)))) this.fireSpray(false,!auto)
      }
    }
    if(free){
      this.updateSlip(turn)
      return
    }
    // Countersteer reduces slip while keeping the nose pointed into the turn.
    const slide = this.slideSide * (.65 + .35 * this.slideSide * this.steer)
    this.drift = approach(this.drift, slide, DT * (slide ? 4.4 : 5.5))
  }

  private get slowPivot() {
    if(!this.slideSide || !this.pivotEntry || this.pulling)return 0
    // Only load the inside tire after breakaway. A short tap still works
    // normally, and boosting out progressively opens the turning radius.
    const load=this.forwardArc ? Math.max(this.arcTurn,this.slideSide*this.slipAngle) : this.slideSide*this.slipAngle
    // Avoid coupling the 31 m/s cruise limit back into tire grip.
    if(this.variablePivot){
      const grip=this.tightGrip
      const wide=clamp((load-(.38-.16*grip))/(.5-.22*grip),0,1)
      const depth=wide+(clamp((load-.08)/.32,0,1)-wide)*this.pivotWeight
      return this.pivotEntry*depth*clamp((58-this.speed)/18,0,1)
    }
    const depth=clamp((load-.5)/.65,0,1)
    return this.pivotEntry*depth*clamp((40-this.speed)/9,0,1)
  }

  // Same input law for both steering directions. Straight-line Shift has
  // no effect. A tap stays shallow, steering gaps bleed the accumulated
  // load, and a change of side always starts a fresh arc.
  private get narrowLane() {
    return clamp((8-(this.track.laneWidth??20))/4.8,0,1)
  }
  private get roadSpan(){return this.modernCarve ? this.roadLoad*(1-this.practiceRoom) : 0}
  private get roadLoad(){return this.carving ? 1-this.narrowLane : 0}
  // Faster approaches load the inner tyres sooner. Start re-grips on
  // the same continuous curve as an uninterrupted press.
  private get windTicks(){return 22.4+2*clamp((240-this.entrySpeed*3.6)/60,-.45,1)}
  private get fastApproach(){return clamp((this.entrySpeed*3.6-180)/60,0,1)}
  private get turnInLength(){return 25.3+.65*(1-this.fastApproach)}

  private holdProgress(span:number){
    const x=clamp((this.carveTicks-HOLD_SETTLE)/span,0,1)
    return x*x*(3-2*x)
  }

  // Rotate the chassis first. Once the rear breaks loose, ease the nose
  // towards a stable slip instead of amplifying the growing tyre load.
  private steerNose(speed:number,turn:number,load:number) {
    const side=this.slideSide
    const slip=this.slipAngle*side
    const remaining=this.arcLimit+.035-this.arcTurn-slip
    const spread=.35+.65*clamp((this.entrySpeed*3.6-53)/92,0,1)
    const settle=this.gradualHold ? (1-this.bendLoad)*this.holdProgress(5) : 0
    const initial=.047+.166*load**1.8
    const held=Math.max(0,.032+(.63-slip)*.16)
    const yaw=(initial+(held-initial)*settle)*speed*DT*spread*Math.abs(turn)*Math.tanh(remaining/(.48-.16*settle))
    return side*(slip+yaw)
  }

  private followNose(speed:number,nose:number,load:number) {
    const reserve=this.entryReserve
    if(this.gradualHold){
      // Soften the knee before squaring the load. Continued lock still
      // tightens the actual path, but over a much longer distance.
      const excess=Math.max(0,load-SETTLED_LOAD)
      const gradual=load-excess+.005*Math.tanh(excess/.005)+.19*this.holdProgress(67)
      load=gradual+this.bendLoad*(load-gradual)
    }
    const grip=.0218+.35*load**2
    const left=Math.max(0,this.arcLimit-this.arcTurn)
    const follow=nose*speed*(grip*reserve+.12*(1-reserve))
    // Re-grip reserves no more than the yaw already supported by the
    // sliding tyres. Do not unload that yaw a second time on a re-press.
    const catchUp=this.rejoining && this.entryTicks && nose*this.yawRate>0
      ? Math.min(Math.abs(this.yawRate),Math.abs(nose)/DT) : 0
    return Math.sign(nose)*Math.max(Math.abs(follow),catchUp)*Math.tanh(left/.045)
  }

  // When Shift lifts, the held wheel carries a curve per metre. Keep
  // moderate loads easy to trim across a long bend. Lighter flicks run
  // wide, and a deep press carries more curvature into a tight exit.
  private coastCurvature(speed:number,load:number) {
    const shallow=clamp((.28-load)/.28,0,1)
    const deep=clamp((load-.53)/.47,0,1)
    const rolling=.0141+.00045*(load-.34)+.0024*clamp((51-speed)/5,0,1)
    return rolling-.0065*shallow**2+.0048*deep*deep*(3-2*deep)
  }

  private loadCarve(turn:number) {
    if(!this.slideSide)return
    const inside=this.slideSide*turn>0 && !this.pulling
    // In the trial, 1 m travelled under lock gives one unit of grip.
    // Bound the response at crawling and extreme boost speeds.
    const wind=this.holdTrial ? clamp(this.speed*DT,.68,1.45) : 1
    this.carveTicks=clamp(this.carveTicks+(inside?wind:-3),0,180)
    if(!inside){
      this.pressure=Math.max(0,this.pressure-.1)
      return
    }
    // A short radius needs earlier grip in a narrow lane. The wider
    // handling pad leaves room for slower, larger circles. This never
    // applies a steering direction or snaps to a point on the road.
    const lane=this.narrowLane
    const room=this.practiceRoom
    const build=clamp((this.carveTicks-9*(1-lane))/(8-1.5*lane),0,1)
    if(this.physics==='R11'){
      // R11 measured the drift across the lane, not just total yaw.
      // Re-gripping after the apex must retain the original straight.
      const speed=clamp((this.entrySpeed-16-16*room)/(6+4*room),0,1)
      const lateral=this.travelAngle-this.#entryAxis*Math.PI
      const across=Math.min(this.arcTurn,this.slideSide*lateral)
      const cross=clamp((across-this.arcTurn*.5-.072)/.16,0,1)
      const sweep=speed*speed*(3-2*speed)*cross*cross*(3-2*cross)
      const target=build*build*(3-2*build)*(lane+(1-lane)*sweep)
      this.pressure=Math.max(this.pressure,Math.min(this.pressure+.087+.16*lane,target))
      return
    }
    const speed=clamp((this.entrySpeed-16-18*room)/(6+10*room),0,1)
    // The open practice pad has extra space for a wider line.
    const cross=clamp((this.arcTurn*.5-.072)/.16,0,1)
    const sweep=speed*speed*(3-2*speed)*cross*cross*(3-2*cross)
    const target=build*build*(3-2*build)*(lane*this.entryReserve+(1-lane)*sweep)
    // Zero initial slope and curvature give short presses a larger trim
    // window. The peak stays independent of the changing road tangent.
    const time=this.holdTrial ? clamp((this.carveTicks-3)/this.windTicks,0,1)
      : clamp((this.carveTicks-11)/(42-6*clamp((this.entrySpeed*3.6-90)/150,0,1)),0,1)
    const gradual=time*time*time*(4-3*time)
    const weight=target+this.roadSpan*(gradual-target)
    this.pressure=Math.max(this.pressure,Math.min(this.pressure+.087+.16*lane-(this.holdTrial ? .009 : .044)*this.roadSpan,weight))
  }

  private get pace() { return clamp((Math.abs(this.speed)-20)/65,0,1) }
  // Fade the extra steering authority over the last 125 ms of an exit jet.
  private get jetControl() { return this.profile==='deep' ? Math.min(1,this.mini*8) : 0 }
  private get pulling() { return this.straightening || this.canCut || !!this.pullSide || !!this.exitSide }

  // Opposite tire load builds while the chassis crosses neutral. It can
  // bend the path, but cannot charge a new drift before the held switch.
  private get counterLoad() {
    if(!this.technical || !this.wasDrifting || !(this.driftReady || this.exitSide))return 0
    const fast=clamp((this.speed-54)/18,0,1)
    // At cruising speed let the tail pass through centre progressively,
    // even when the driver lifts the throttle just before the reversal.
    const load=this.profile==='deep' ? .20+.12*fast : .32*fast
    const u=clamp((this.reverseHold-7)/4,0,1)
    // Start with zero slope, but keep gaining angle into the next slide.
    // Easing to a stop at tick 11 makes the tail hesitate before the swap.
    const transfer=this.profile==='deep' ? u*u*(2-u) : u
    return -(this.slideSide||this.exitSide)*load*transfer
  }

  // Chassis rotation is independent of the velocity vector. Limit angular
  // acceleration on a reversal and start braking before reaching the target
  // so a fresh drift does not kick the tail past full lock.
  private rotateBody(previous:number, target:number, pulling:boolean, trim:boolean) {
    const closing=pulling || this.drift*this.slideSide<0 || (!this.drift && Math.abs(previous)>.06)
    const extra=this.profile==='deep'?clamp((Math.abs(previous)-.82)/.22,0,1):0
    const inertia=this.tires.inertia
    let cap=this.aligningCut ? 12 : closing ? 8+2.5*extra : trim ? 3 : 3.7
    let accel=this.aligningCut ? 360 : (closing ? 225+95*extra : 125)/inertia
    if(this.wide){
      // The first few frames set the amount of correction. A held pull
      // builds authority. The chassis may trail a change of steering side.
      const across=previous*this.slideSide<0 && this.sliding
      if(this.aligningCut){
        cap=7.2
        accel=175/inertia
      }else if((closing && !trim) || across){
        cap=(this.precision ? 4.65-.63*this.pace : 5.25-.65*this.pace)/inertia
        accel=(this.precision ? 61-10*this.pace : 67-10*this.pace)/inertia
        if(this.progressive && !across){
          // Start gently for a tap. A committed switch still needs enough
          // authority to cross centre and start loading the opposite axle.
          const committed=clamp((this.reverseHold-6)/6,0,1)
          cap*=.78+.22*committed
          accel*=.7+.3*committed
          if(this.variablePivot){
            // The smaller lead needs a lighter initial pull. Keep authority
            // for committed switches and for the last few degrees of slip.
            const progress=clamp((this.arcTurn-.9)/.7,0,1)
            const trim=clamp((Math.abs(previous)-.1)/.24,0,1)*Math.max(progress,this.tightGrip)*(1-committed)
            cap*=1-.4*trim
            accel*=1-.47*trim
          }
        }
      }else if(trim){
        cap=(this.precision && !this.coast ? 2.95 : 2.55)/inertia
        accel=(this.precision && this.coast ? 38 : 78)/inertia
        if(this.progressive && !this.coast){
          // Feathering the wheel should meter out the existing slide, even
          // with very little angle left at the end of the bend.
          cap=Math.min(cap,.42+.96*Math.abs(previous))
          accel=32/inertia
        }
      }
    }
    if(this.breakaway && (this.pivotWeight || (target-previous)*this.slideSide>0) && this.sliding && !pulling && !trim){
      cap+=(4.35-cap)*this.breakaway
      accel+=(145-accel)*this.breakaway
    }
    if(this.pivotWeight && (pulling||trim) && this.slipRate*previous>0)accel+=Math.max(0,141-accel)*this.pivotWeight
    if(this.holdTrial && this.roadSpan && pulling && !this.aligningCut && this.slipRate*previous>0){
      // Take the energy out of a still-outward flick. Once the tail
      // starts coming back the normal progressive pull is in control.
      accel+=Math.max(0,105-accel)*clamp(Math.abs(this.slipRate)/2,0,1)
    }
    const step=accel*DT
    const delta=target-previous
    // As a pull finishes, ease the last few degrees of body rotation.
    // Keep the actual steering response and a deliberate switch independent.
    if(this.holdTrial && this.roadSpan && !this.sliding && !this.coast && !this.aligningCut &&
       this.counterTicks && previous*this.slipRate<0 && Math.abs(target)<.04){
      const endSpeed=Math.max(.4,Math.abs(delta)*19)
      cap=Math.min(cap,endSpeed)
    }
    const limit=Math.min(cap,Math.max(step,Math.sqrt(2*accel*Math.abs(delta))-.5*step))
    let rate=approach(this.slipRate,clamp(delta/DT,-limit,limit),step)
    // A new drift can catch an unfinished pull. Spend the remaining
    // rotation up to neutral, without flicking the tail to the wrong side.
    if(this.sliding && !pulling && rate*this.slideSide<0){
      const room=Math.max(0,previous*this.slideSide)
      rate=-this.slideSide*Math.min(Math.abs(rate),room/DT)
    }
    if(rate*delta>=0 && Math.abs(rate*DT)>=Math.abs(delta)){
      this.slipRate=delta/DT
      this.aligningCut=false
      return target
    }
    const next=previous+rate*DT
    if(this.wide && Math.abs(next)>Math.PI){
      this.slipRate=0
      return Math.sign(next)*Math.PI
    }
    this.slipRate=rate
    return next
  }

  private updateSlip(turn:number) {
    const side=this.slideSide, pace=this.pace
    const inward=side*turn
    // A late countersteer still pulls the nose back after the cut window
    // closes. Keep the wheel damped through recovery without granting a cut.
    if(!side && !this.drift && !this.pullSide)this.straightening=false
    if(!side && turn*this.drift<0)this.straightening=true
    if(this.coast){
      const c=this.coast
      if(this.straightening)this.coast=undefined
      else{
        const same=turn*c.drift>0
        // With the inside wheel held, settle into a steady sideslip.
        // Release both inputs for passive recovery. A pull cancels the
        // coast above. Only physical slip is carried, never the jet bank.
        // The counter tap already reduced the steering input. Use the
        // remaining body slip for a catch so it is not penalised twice.
        const grip=c.trimmed ? clamp(Math.abs(c.angle)/.18,0,1)
          : clamp((Math.abs(c.drift)-.18)/.38,0,1)
        const load=this.holdTrial && same ? this.roadSpan*this.entryReserve*grip*
          clamp((this.arcLimit-this.arcTurn)/.4,0,1) : 0
        c.elapsed+=same ? .85*(1-load*clamp(c.elapsed/(.32*c.duration),0,1)) : 1
        const t=Math.min(1,c.elapsed/c.duration)
        this.drift=c.drift*(1-t*t*(3-2*t))
        this.angleLoad=c.load*(1-t*t)
        if(t===1){
          this.coast=undefined
          this.deepLock=0
        }
        return
      }
    }
    // Time the tap from the initial countersteer, not the first Shift tick.
    // Keep the rear loose through the tap, but require a deliberate return.
    if(inward<-.15 && !this.straightening && this.entryTicks && this.speed>=54 && this.drift*side>0)
      this.sideTicks=SIDE_TAP+1
    if(this.sideTicks && inward>.15){
      this.sideTicks=this.entryTicks=0
      this.sideCount++
      this.sideFlash=1
      this.straightening=false
    }
    if(this.sideTicks)this.sideTicks--
    if(inward<-.15)this.straightening=true
    // During initial breakaway a short opposite tap can flatten the line.
    // Resuming the original direction still needs a held drift key.
    const catchTail=this.wide && side*this.slipAngle>.12 && inward>.15 && this.straightening
    if(catchTail){
      // The wheel can be straight before the car. On reapplication only
      // recover the load still present in the measured chassis angle.
      const angle=side*this.slipAngle
      const residual=clamp(angle/1.45,0,1)
      this.angleLoad=Math.max(this.angleLoad,residual)
      // Recover only the grip represented by the remaining slip.
      this.deepLock=Math.max(this.deepLock,residual,this.precision ? 0 : angle*2/Math.PI)
    }
    if(inward>.15 && (this.drift*side>0 || this.entryTicks>0 || !this.driftReady || catchTail))this.straightening=false
    if(this.entryTicks)this.entryTicks--
    const pulling=this.pulling
    const lock=Math.max(0,this.steer*side)
    // When re-engaging the same drift, the wheels can still be unwinding
    // from a pull. Do not unload the rear again while the wheel catches up.
    const resuming=catchTail || (this.entryTicks>0 && inward>.15 && this.drift*side>0 && (this.rejoining || this.linking))
    const slide=pulling?0:side*(.62+.38*(resuming?1:lock))
    const swapping=side*this.drift<0
    // Let a deliberate tap break traction quickly, without amplifying a
    // one-frame steering correction or a high-speed feint.
    const bite=!resuming && this.entryTicks>=3 && this.entryTicks<=6 && inward>.15 ? 2.25 : 0
    const attack=resuming ? 4.5 : (7.15-1.75*pace+bite)*(this.linking?1.24:1)
    // A direction lift with Shift held trims an ongoing drift.
    const trim=3.25-.5*pace
    if(!slide || swapping)this.trimming=false
    else if(!turn && this.speed>=54 && this.drift*side>.62)this.trimming=true
    const restoring=this.trimming ? 4.25 : attack
    const rate=swapping?16-3*pace:pulling?10.2-2.9*pace:
      !slide?6.2-1.6*pace:Math.abs(slide)<Math.abs(this.drift)?trim:restoring
    const holdTail=this.sideTicks && this.drift*side>.2
    this.drift=approach(this.drift,swapping?0:holdTail?side*.21:slide,DT*rate)
    if(lock===1 && this.drift===side)this.trimming=false
    // Grip breaks quickly. Continued steering then opens the chassis angle
    // over a longer interval, independently of the velocity direction.
    const load=slide && !swapping ? (resuming?Math.max(this.angleLoad,lock):lock) : 0
    this.angleLoad=approach(this.angleLoad,load,DT*(load>this.angleLoad?2:slide?2.9:4.2))
    // Keep a loaded rear axle recoverable through a short steering trim.
    // Starting a fresh deep slide still requires sustained full lock.
    const loaded=this.angleLoad>=.98 || (this.deepLock>.32 && this.angleLoad>.46)
    const deep=this.profile==='deep' && lock>.95 && inward>0 && !pulling && !swapping && loaded
    if(this.deepLock>1 && !pulling && slide && !swapping){
      const winding=inward>.15 && this.wide
      this.deepLock=approach(this.deepLock,winding?2:1,DT*(winding?1.1:.95))
    }else{
      this.deepLock=approach(Math.min(1,this.deepLock),deep?1:0,DT*(deep?2:pulling?9:turn?4:3))
    }
    if(!this.drift)this.angleLoad=0
  }

  // Let a sustained turn shed more speed once the tyres are loaded.
  // Pressure bleeds when steering is released, so point drifts and
  // feathered wide turns retain their entry speed. Never read the road
  // curvature or move the car sideways to shrink a turn.
  private get insideLoad(){
    const u=clamp(this.holdTrial ? this.carveTicks/18 : (this.carveTicks-40)/20,0,1)
    return this.roadSpan*this.pivotWeight*this.entryReserve*u*u*(3-2*u)
  }

  private accelerate(input: DriveInput, curve: number) {
    // Share grip between the engine and a held turn. A lift or a pull
    // immediately frees up the remaining boost, without extending it.
    const loaded=this.sliding && this.slideSide*input.steer>0 && !this.pulling
    const road=this.roadSpan
    const tight=loaded && road ? this.insideLoad : 0
    // Raise both the powertrain target and the threshold for tyre scrub.
    // This only reduces losses. It never forces a slow car up to speed.
    const retained=this.holdTrial && road
      ? road*this.entryReserve*clamp((this.entrySpeed-17)*.125+10.8,0,17) : 0
    // As the arc unwinds, progressively restore throttle and any remaining
    // boost while unloading the rear tyres. Only the driver supplies power.
    const phase=this.holdTrial && loaded ? clamp((this.arcTurn-1.9)/1.1,0,1) : 0
    // The broader sustained arc needs less scrub than the tight trial.
    const relief=loaded && this.gradualHold
      ? .85*this.remainingGrip*this.holdProgress(9) : 0
    const recover=road*(relief+(1-relief)*phase*phase*(3-2*phase))
    if(this.airborne || this.airBoost>0){
      // No tire thrust, braking or drift drag while airborne. A deliberately
      // timed air spray stacks with nitro without extending its duration.
      const target=this.airBoost>0 ? (this.nitro>0?92:78) : this.nitro>0?83:0
      const gain=target>this.speed ? (this.airBoost>0?39:30) : input.brake?5:1.5
      this.speed=approach(this.speed,target,gain*DT)
      if(this.airborne && this.s<this.track.launch!.end+LAND_CLEARANCE)this.speed=Math.max(50,this.speed)
    }else if (input.brake) {
      if (this.speed > 0) {
        this.speed = Math.max(0, this.speed - 31 * DT)
        this.reverseDelay = .24
      } else if (this.reverseDelay > 0) {
        this.reverseDelay -= DT
      } else {
        this.speed = approach(this.speed, -10, 8 * DT)
      }
    } else if (this.nitro > 0 || this.mini > 0) {
      const linked=this.nitro>0 && this.mini>0
      const second=this.doubleActive
      const target=this.technical && linked ? (second?92:88) : this.nitro>0 ? 83 : second ? 76 : 69
      // A timed Link blends the second pulse into the first with a longer
      // push. The maximum speed and cost are the same as an ordinary double.
      // Avoid a sudden second kick while unwinding the wheel on a Link.
      // Crossfade over three ticks, retaining the 13-tick thrust envelope.
      const age=this.sinceShot
      const envelope=this.linkJet && this.profile==='deep'
        ? Math.min((age+1)/3,(13-age)/11) : 1-age/(this.linkJet?13:9)
      const pulse=this.mini>0 ? Math.max(0,envelope)*(this.linkJet?46:34) : 0
      let thrust=30
      // Carry the tail of a nitro boost through a fresh jet instead of
      // slowing towards the lower, unlinked spray target on the press.
      if(this.technical) thrust=this.speed>target ? (pulse>0?0:5) : (linked?53:second?44:34)+pulse
      else if(this.free) thrust=this.speed>target?5:linked?39:30
      // Only the initial pulse benefits. Top speed, Link timing and cost stay fixed.
      if(this.speed<target)thrust+=this.cutPulse*pulse
      // An earned manual jet recovers speed more effectively as the rear
      // regains grip. Keep the pulse length, maximum speed and cost.
      if(this.holdTrial && road && pulse>0 && !this.nitro && !this.sliding &&
         this.technical && !input.autoSpray && input.throttle && this.speed<target){
        const aligned=clamp(1-Math.abs(this.slipAngle)/.26,0,1)
        thrust+=.4*pulse*road*aligned*clamp((65-this.speed)/8,0,1)
      }
      if(road && loaded && this.speed<target){
        const used=Math.sqrt(this.pivotWeight)
        thrust*=1-(road-recover)*(this.holdTrial ? .85+.15*used : used)
      }
      this.speed = approach(this.speed,target,thrust*DT)
    } else if (input.throttle) {
      const grip = Math.min(1, Math.abs(curve) * 80)
      const slip = Math.abs(this.drift)
      const loss = this.free
        ? 4.5*Math.abs(this.steer)+3.5*slip
        : (2 + 8 * grip ** 2) * Math.abs(this.steer) * (1 - .7 * slip) + 6 * slip
      // A brief flick loads the tires before the tail reaches a large angle.
      // Charge for the actual slip across taps, not for each Shift press.
      const shallow=this.precision && (this.coast || this.rejoining) ? clamp(1-Math.abs(this.slipAngle)/1.36,0,1) : 0
      const roll=clamp((this.speed-51)/3,0,1)*clamp(slip*2,0,1)*shallow*shallow*(3-2*shallow)
      const cruise=56+this.tune.speed
      // A long loaded turn costs some drive even without rear-first slip.
      // The extra loss follows the actual bend and disappears with traction.
      const scrub=this.forwardArc ? 2.5*clamp((this.arcTurn-.82)/1.2,0,1)*slip : 0
      const rolling = cruise - scrub - loss*(1+(this.tune.grip-1)*slip)*(1-.72*roll)
      const normal=rolling+(cruise-rolling)*recover
      const pivotSpeed=14+2.4*this.pivotWeight+5.6*road-5*tight+retained
      const target=normal+(pivotSpeed-normal)*this.slowPivot*(1-recover)
      // Above cruise, never prolong a boost by tapping the drift key.
      const decel=13-4*roll*clamp((cruise-this.speed)/3,0,1)
      // The engine can pull out of a slow turn. Deep slip spends more of
      // its thrust moving the rear out, leaving room for a tight U-turn.
      const rollOff=this.precision ? clamp((47-this.speed)/8,0,1)*
        clamp((Math.abs(this.slipAngle)-.5)/.7,0,1)*slip : 0
      const inside=this.pivotWeight && this.sliding && this.slideSide*input.steer>0 && this.speed>19
      const traction=inside ? 1-this.pivotWeight*(1-recover) : 1
      const accel = this.speed > target ? decel : traction*(16 - Math.max(0, this.speed) * .17)*this.tune.thrust*(1-.85*rollOff)
      this.speed = approach(this.speed, target, accel * DT)
    } else {
      const coast=this.free?5+10*this.pace**2:(this.speed>56?15:6)
      this.speed = approach(this.speed, 0, coast * DT)
    }
    // Rear-first sliding scrubs speed even with the accelerator down.
    // The cost follows actual slip, so steering back out recovers grip.
    if(this.wide && !input.brake && !this.airborne && this.speed>0){
      const scrub=clamp(Math.abs(this.slipAngle)*2/Math.PI-1,0,1)
      // At full lock tire scrub balances the engine at a controllable
      // speed. Let go of the accelerator and the car can still slow to rest.
      const drag=this.fastEntry ? 13*clamp((this.speed-32)/26,0,1) :
        this.precision ? 13*clamp((this.speed-16)/34,0,1) : 18
      this.speed=Math.max(0,this.speed-drag*scrub*scrub*DT)
    }
    // On ordinary roads even a boosted slide scrubs excess speed. Keep
    // the narrow drills and historical replays on their original curves.
    if(loaded && this.pivotWeight && !input.brake && !this.airborne && (road || (!this.nitro && !this.mini))){
      const load=clamp((Math.abs(this.drift)-.08)/.82,0,1)
      const scrub=load*load*(3-2*load)
      const over=Math.max(0,this.speed-(17.4+4.6*road-5*tight+retained))
      // The longer arc needs less scrub at sustained lock. Keep quick
      // feathering and the compact pad's tighter line independent of it.
      const relief=road*Math.tanh(14*this.pivotWeight**2)
      let drag=8.6+3.4*this.roadLoad
      if(this.holdTrial){
        // Scrub follows the actual sideways motion. Lock alone should
        // not keep dragging down a car already aligned with the exit.
        const lateral=clamp(Math.abs(this.slipAngle)/.73,.18,1)
        const friction=(this.nitro>0||this.mini>0 ? 3.25 : 1.22+.76*this.fastApproach)*lateral
        drag+=road*(friction-drag)
      }else drag=drag-9.6*relief+4.8*tight
      this.speed-=over*(1-Math.exp(-drag*scrub*this.pivotWeight*(1-recover)*DT))
    }
    const ramp=this.track.launch
    if(ramp && !input.brake && !this.airborne && this.s>=ramp.start-21 && this.s<ramp.start && this.speed>0){
      if(this.speed<60)this.speed=approach(this.speed,60,45*DT)
    }
    this.wrongWay = this.precision ? this.speed*Math.cos(this.travelAngle)<-1 : this.speed < -1
    this.topSpeed = Math.max(this.topSpeed, this.speed)
  }

  // Integrate yaw and displacement in the world frame. Track samples below are
  // only a coordinate transform for the lap counters and collision solver.
  private freeTurn(turn:number) {
    const v=Math.abs(this.speed)
    const transfer=this.counterLoad
    // Neutral steering unloads the front tires. The tail keeps its angle
    // through a short key gap without tightening the path on its own.
    const slip=Math.abs(this.drift+(turn ? transfer : 0))
    // Drift carries more steering authority under nitro. A straight car still
    // runs wide at speed; neither curvature nor lane position sets its yaw.
    const fast=clamp((v-54)/18,0,1)
    // Let a partial slide turn sooner. A sustained drift tightens the line
    // as a boost tails off; at full boost the greater inertia still matters.
    const tires=this.tires
    const grip=slip+tires.bite*fast*slip*(1-slip)
    // Spread the change of radius over the boost run-out. A few ticks of
    // coasting should not suddenly open the line under a held drift.
    // After half a second at lock, ease the peak front grip as the boost
    // runs out. Lifting or crossing centre resets the steering load.
    const sustained=this.precision ? clamp((this.steeringTicks-30)/18,0,1) : 0
    const cornering=clamp((v-53)/8,0,1)*clamp((86-v)/22,0,1)*
      (1-(this.fastEntry ? .90 : .32)*sustained*clamp((76-v)/10,0,1))
    const baseRadius=93-(13+(1.5+16*cornering)*this.angleLoad)*grip+
      Math.max(0,v-53)*(.60-.88*grip)
    const pulling=this.pulling
    // Keep the entry progressive. Sustained grip can carve a hairpin even as
    // speed falls below boost pace. A pull immediately gives the driver priority.
    const full=clamp((this.deepLock-.32)/.68,0,1)
    const tighten=pulling?0:full*full*(3-2*full)*grip
    // Ease the car-specific steering advantage as the rear reaches full
    // load. Sustained hairpins stay within a narrow range across the grid.
    const radius=baseRadius-.5*tighten*Math.max(0,baseRadius-56-6*fast)
    const pivot=clamp(this.deepLock-1,0,1)
    const biteMore=clamp(pivot*3,0,1)
    // Feed the *measured* angle into the path. Slow pivots take less
    // space. A fast car carries a wider arc until tire scrub brings it down.
    const depth=this.forwardArc ? clamp((this.arcTurn-.46)/.64,0,1)
      : clamp((this.slipAngle*this.slideSide-1.85)/(Math.PI-1.85),0,1)
    const carve=depth*depth*(3-2*depth)
    const low=this.fastEntry ? clamp((49.4-v)/27.4,0,1) : clamp((48-v)/26,0,1)
    // Faster turn-in needs room to coast through the second half of a
    // high-speed bend. The entry speed carries into the exit as well.
    const carry=this.fastEntry ? clamp((this.entrySpeed-54)/10,0,1) : 0
    const tuck=this.precision
      ? (3-fast)*(1-.82*carry)*carve + low*(39+7*carve)
      : (7.5-2*fast)*biteMore*biteMore*(3-2*biteMore)
    const turnRadius=(radius-tuck*tighten)*(1-tires.radiusTrim*grip*(1-.35*tighten))
    // In deep mode, restore steering with the opposite tire load at
    // tick seven. Short counter taps trim slip before committing the line.
    const t=turn ? clamp((this.reverseHold-(this.wide?7:5))/9,0,1) : 0
    const bite=.24+(this.wasDrifting ? .10*fast : 0)
    let wheel=pulling && (slip>.12 || this.reverseHold>0 || !turn)
      ? this.steer*(bite+(1-bite)*t*t*(3-2*t)) : this.steer
    // A digital wheel takes several ticks to cross centre. Unload the
    // old steering force as soon as the driver pulls against the slide.
    if(this.pullSide && wheel*turn<0)wheel*=1-.85*fast
    const pace=this.pace
    // After a lift, damp residual rotation toward zero. Countersteering
    // settles it faster. Both act on yaw rate, never on the heading itself.
    let response=pulling ? .54-.14*pace+.22*fast :
      slip>.1 ? .42-.12*pace+(turn ? 0 : .16*fast) : .49-.23*pace
    // Bleed off the old turn over several frames at boost speed.
    if(turn && pulling && this.wasDrifting && this.reverseHold===1)response-=.17*fast*slip
    this.steeringTicks=turn*this.steer>0 ? this.steeringTicks+1 : 0
    // With Shift held, a short gap between direction presses bleeds yaw
    // gradually. A countersteer or a full lift retains its own response.
    if(this.precision && !turn && this.sliding && !pulling){
      // A loaded rear axle keeps the line for a few ticks across a key gap.
      // This acts on yaw rate only. An active countersteer bypasses it.
      if(this.forwardArc && !this.entryTicks)
        response=1/(1/response+4*clamp(Math.abs(this.slipAngle)-.45,0,1))
      else response*=1-.42*clamp((v-50)/3,0,1)*clamp((76-v)/14,0,1)
    }
    let lock=wheel
    if(!this.slideSide && !pulling && v>50){
      // Small taps move the front wheels promptly without a large swing
      // after release. After 10 ticks, ramp back to full lock over 300 ms.
      const speedMix=clamp((v-50)/18,0,1)
      const tap=clamp((28-this.steeringTicks)/18,0,1)
      lock*=1-(.30-.25*this.jetControl)*speedMix*tap
      response+=speedMix*((turn ? .50 : .54)-response)
    }
    // The rear breaks loose before the front tires are fully loaded. Let the
    // body open faster than the path tightens, especially on short taps.
    const loadLoss=this.slideSide && !pulling ? .03*slip*(1-this.angleLoad) : 0
    // With a jet still pushing, the front tires can bite sooner on the next
    // bend. Blend out as the rear loads so full-lock radius stays unchanged.
    // A deliberate feint catches the entry earlier as the wheel comes
    // back through centre. No added steering on an ordinary point drift.
    const feint=this.profile==='deep' && this.slideSide*turn>0 ? this.sideFlash : 0
    const entryGrip=1+(.25*this.jetControl+.36*feint)*(1-grip)*fast
    let targetRate=lock*entryGrip*(1-loadLoss)*this.speed/turnRadius
    if(this.fastEntry && turn*this.slideSide>0 && !pulling){
      // Steer the actual path as the rear loads. Ease back onto the
      // sustained radius before full lock and leave slow pivots independent.
      const sweep=clamp((this.slipAngle*this.slideSide-.5)/1.4,0,1)
      const entry=this.forwardArc ? clamp((.66-this.arcTurn)/.38,0,1) : 1
      if(this.progressive){
        // Put the front tires to work as the rear breaks loose, then
        // spread the remaining turn over the loaded part of the arc.
        const early=this.variablePivot
        const bite=early ? clamp((this.slipAngle*this.slideSide-.36)/.34,0,1) : clamp((this.slipAngle*this.slideSide-.39)/.41,0,1)
        const phase=clamp((this.arcTurn-.22)/.52,0,1)
        const carry=early ? clamp((this.entrySpeed-31)/10,0,1) : 0
        // The faster breakaway has already applied some of this steering.
        const biteScale=this.progressiveLock || this.carving ? 1-.09*this.breakaway*(1-this.pivotWeight) : 1
        const attack=(early?.72-.1*carry:.45)*bite*(1-phase)*(1-phase)*biteScale
        const settle=(early?.12+.05*carry:.08)*4*phase*(1-phase)
        targetRate*=1+(attack-settle)*(1-.76*fast)*(1-this.pivotEntry)
      }else targetRate*=1+.18*4*sweep*(1-sweep)*(1-.65*fast)*(1-this.pivotEntry)*entry
    }
    if((this.physics==='R9'||this.physics==='R10'||this.carving) && this.wide && this.pivotWeight<1 && !pulling && turn*this.slideSide>0){
      // On full-size tracks build lateral force at sustained lock instead
      // of winding the nose farther away from the path. Taps, slow pivots
      // and the first instant of a direction change retain their response.
      const loaded=clamp((this.arcTurn-2.26)/.52,0,1)
      const paceGrip=clamp((this.entrySpeed-42)/6,0,1)
      targetRate*=1+.018*loaded*(2-loaded)*paceGrip*grip*(1-this.pivotWeight)
    }
    const pivotGrip=this.slideSide*turn>0 ? this.slowPivot : 0
    const freeRate=targetRate
    if(pivotGrip){
      // Blend curvature, not heading. Only the driver's steering can turn
      // the velocity vector, even on a completely straight road.
      // The tires open the arc again under boost. The same controls work
      // on a featureless plane, without waypoints, walls or a target yaw.
      const fastExit=clamp((v-20)/10,0,1)
      const roadRadius=5.75-3.86*this.tightGrip*(1-fastExit*fastExit*(3-2*fastExit))
      const pivotRadius=1.67+.26*this.roadLoad+.0008*Math.max(0,v-17)**2
      const radius=roadRadius+(pivotRadius-roadRadius)*this.pivotWeight
      const friction=1/(1+.0345*Math.max(0,v-19)*this.pivotWeight)
      targetRate+=friction*pivotGrip*(lock*entryGrip*(1-loadLoss)*this.speed/radius-targetRate)
    }
    // A slow pivot trades speed for front grip. Unload that extra
    // curvature as the tail settles, so a short pull can trim the exit
    // by fractions of a degree. No target heading or road data is used.
    if(this.variablePivot && pivotGrip && this.arcTurn>2){
      const grip=clamp((Math.abs(this.slipAngle)-.08)/0.12,0,1)
      const recovery=clamp((this.pivotEntry-.3)/.45,0,1)*clamp((this.arcTurn-2)/.45,0,1)
      // Ease the last few degrees of a tight turn. Sustained lock still
      // rotates the path past the exit, and countersteer can stop it early.
      const natural=(.88+.07*this.tightGrip)*recovery*(1-grip*grip*(3-2*grip))
      if(this.pivotWeight){
        // Unload after a long, continuous carve. Use the signed sweep
        // of this slide, independent of world heading or gate position.
        // R11 also feathers angular velocity at the end of the sweep.
        const settle=clamp((this.arcTurn-2.224)/.88,0,1)
        targetRate*=1-(natural*(1-this.pivotWeight)+(.976-.028*this.roadLoad)*settle*settle*(3-2*settle)*this.pivotWeight)
      }else targetRate*=1-natural
    }
    let nose:number|undefined
    if(this.roadSpan && this.slideSide*turn>0 && !pulling && (this.pressure || this.holdTrial)){
      if(this.holdTrial){
        // Nose is a signed angle relative to the start-of-tick velocity.
        const load=noseLoadAt(this.carveTicks)
        nose=this.steerNose(v,turn,load)
        const follow=this.followNose(v,nose,load)
        targetRate+=this.roadSpan*(follow-targetRate)
        response=.54
      }else{
        const reserve=this.entryReserve
        const grip=Math.tanh(v/8)
        const entry=clamp((this.entrySpeed-50)/35,0,1)
        const sustainedGrip=this.insideLoad
        const arcBoost=1+.12*sustainedGrip*Math.sin(this.arcTurn)**2
        const peak=(.4+.75*reserve)*grip*(1+.25*fast+.012*entry)*arcBoost
        const finish=Math.tanh(Math.max(0,this.arcLimit-this.arcTurn)/(.07+.02*reserve+.029*sustainedGrip))
        const force=freeRate+(lock*(1.3+5.85*reserve)*Math.tanh(v/9)-freeRate)*this.pressure
        const load=Math.abs(force)/Math.max(.001,peak)
        const curve=force*finish/(1+load**16)**(1/16)
        targetRate+=this.roadSpan*(curve-targetRate)
      }
    }
    // Tire force takes time to unwind. A larger sideslip prolongs the
    // existing turn, but cannot start a turn on its own. Keep the extra
    // distance bounded at boost speeds and let countersteer take priority.
    if(this.coast){
      const depth=clamp(Math.abs(this.slipAngle)/.8,0,1)
      // At high speed reduce the initial inward sweep, then let the
      // remaining yaw decay along the same long, unassisted arc.
      const elapsed=this.coast.elapsed
      // Compensate for the higher peak rotation only when lifting from
      // a tight carve. A gentle drift keeps its original coast response.
      const release=this.holdTrial ? 1+1.75*clamp((Math.abs(this.yawRate)-1)/4,0,1) : 1
      // A high curvature exit has much more angular momentum. Let it
      // coast without spending the entire remaining turn after a lift.
      const carry=this.carving ? 1-(.43+.14*this.roadLoad)*this.pivotWeight : 1
      const tail=(11-5*fast)*tires.inertia*carry*depth*(1-.5*fast*Math.max(0,1-elapsed/6))
      // A tight drift stores more rotation than a normal slide. Release
      // it progressively, even if the original wheel is still held. Only
      // a pull should shed that momentum faster than neutral steering.
      const tight=this.tightGrip
      if(!turn)response=1/(1/response+tail*(1-.26*tight)/release)
      else {
        if(tight && this.coast.angle*turn>0 && !pulling)
          response=1/(1/response+tail*tight*.83)
        targetRate*=1-(.16+.18*fast*Math.max(0,1-elapsed/9))*depth
        if(this.precision && this.coast.angle*turn>0 && !pulling){
          // On a tighter full-lock exit the tyres slow more than the body.
          // Carry a little more rotation when the wheel stays turned.
          const carryOver=this.roadSpan*this.pivotWeight*clamp((22-v)/5,0,1)
          if(carryOver)response=1/(1/response+1.6*carryOver)
          // As the rear hooks up, holding the wheel into the turn trades
          // some remaining slip for rotation of the travel vector.
          const t=clamp(elapsed/this.coast.duration,0,1)
          const catchUp=this.forwardArc ? clamp((Math.abs(this.coast.angle)-.48)/.94,0,1)
            : clamp((Math.abs(this.coast.angle)-.9)/2,0,1)
          // Keep the wider exit of a fast entry even after tire scrub.
          const momentum=this.fastEntry ? Math.max(pace,clamp((this.entrySpeed-20)/65,0,1)) : pace
          if(this.progressive){
            // A throttle-on lift restores lateral grip without spending the
            // whole body angle as steering. Bound the extra yaw by tire speed.
            const amount=Math.min(.18,Math.abs(this.coast.angle)*.13)
            const extra=Math.min(.36,amount*6*t*(1-t)/(this.coast.duration*DT))
            targetRate+=turn*catchUp*extra*(1-.34*momentum)
            if(this.holdTrial && this.roadSpan){
              const sustain=this.roadSpan*this.entryReserve*clamp(Math.abs(this.drift)*(this.coast.trimmed ? 3 : 2.6),0,1)
              const load=this.pivotWeight
              const wheelRate=v*this.coastCurvature(v,load)
              const settle=Math.tanh(Math.max(0,this.arcLimit-this.arcTurn)/.28)
              targetRate+=sustain*(turn*wheelRate*settle-targetRate)
              // Shed excess yaw sooner on a loaded release. The driver
              // can still open the line, countersteer or reapply Shift.
              const unload=clamp((load-.36)/.12,0,1)
              response=1/(1/response+sustain*(3+2*load)*(1-.96*unload)/release)
            }
          }else{
            const transferGain=this.forwardArc ? .95-.36*momentum : .46-.27*momentum
            targetRate+=this.coast.angle*catchUp*6*t*(1-t)*transferGain*
              Math.abs(turn)/(this.coast.duration*DT)
          }
        }
      }
    }
    // Compress the loaded peak rather than clipping mid-turn corrections.
    if(this.roadLoad && (this.physics==='R11' || this.practiceRoom) && this.slideSide*targetRate>0 && this.pressure>0)
      targetRate+=this.roadLoad*this.pressure*(10.4*Math.tanh(targetRate/10.4)-targetRate)
    if(this.modernCarve && !this.roadSpan && this.slideSide*targetRate>0 && !pulling){
      // Unload low-energy slides gradually, leaving quick taps untouched.
      const reserve=this.entryReserve
      const peak=1.3+6.7*reserve
      targetRate+= (1-reserve)*(peak*Math.tanh(targetRate/peak)-targetRate)
    }
    // A digital lift or reversal can remove half a loaded turn's yaw in
    // one step. Soften large changes of angular velocity while keeping the
    // normal build-up and small corrections intact. Pulls still unload faster.
    // Cap the change in curvature per metre. At higher speeds the same
    // bend needs proportionally more yaw and less time to build it.
    const turnAccel=this.holdTrial ? clamp(1.29*(v*DT)**2,.52,2.25) : 0
    if(this.holdTrial && this.roadSpan){
      // A lift at peak yaw should still leave room for a correction.
      // Unload progressively, reserving the strongest response for a pull.
      const rate=Math.abs(this.yawRate)
      if(pulling)response=Math.max(response,.64*clamp((rate-2)/4,0,1))
      else if(this.coast)response=Math.max(response,.42*clamp((rate-2.3)/8,0,1))
    }
    let change=(targetRate-this.yawRate)*response
    if(this.roadSpan && (this.slideSide || this.coast || pulling)){
      const excess=Math.abs(change)-(nose===undefined ? .44 : turnAccel-.076)
      if(excess>0){
        const spin=this.holdTrial ? Math.max(0,Math.abs(this.yawRate)-2.5)*this.remainingGrip : 0
        const unwind=this.holdTrial ? .077+(this.coast ? .45*spin : 0) : .22
        const margin=pulling ? .48+.78*spin : unwind
        change+=this.roadSpan*Math.sign(change)*(margin*Math.tanh(excess/margin)-excess)
      }
    }
    this.yawRate+=change
    // Taper angular velocity, never the world heading. The last few
    // degrees unwind smoothly, even if the player keeps both keys down.
    // Opposite steering can always interrupt the arc.
    if(this.carving && (this.slideSide || this.coast)){
      const side=this.slideSide || this.arcSide
      if(this.yawRate*side>0){
        const left=Math.max(0,this.arcLimit-this.arcTurn)
        if(this.holdTrial && this.roadSpan){
          // Blend into the unwind limit before it crosses the current
          // rate to avoid a perceptible kick at peak rotation.
          const limit=Math.sqrt(2*turnAccel*left/DT+turnAccel**2)-turnAccel
          const speed=side*this.yawRate
          const blend=Math.min(speed,limit)*.22
          const overlap=blend>0 ? clamp(1-Math.abs(speed-limit)/blend,0,1) : 0
          this.yawRate=side*(Math.min(speed,limit)-.25*blend*overlap**2)
        }else{
          const settle=7+17*this.entryReserve
          this.yawRate=side*Math.min(side*this.yawRate,left*(left<.00001 ? 1/DT : settle))
        }
      }
    }
    const yaw=this.yawRate*DT
    const a=this.travelAngle+yaw*.5
    const previousSlip=this.slipAngle
    this.travelAngle+=yaw
    if(this.forwardArc){
      const side=this.slideSide || (this.arcTurn ? this.arcSide : 0)
      this.arcTurn=side ? clamp(this.arcTurn+side*yaw,0,4) : 0
    }
    // Ease into deep lock. A brief tap still has controllable slip, while a
    // sustained input opens the body across the velocity vector.
    const load=this.angleLoad*this.angleLoad*(3-2*this.angleLoad)
    const extension=full*full*(3-2*full)
    const open=this.wide ? .61 : .27
    let targetSlip=(this.drift+transfer)*(.37-.12*pace)+this.drift*(.48+open*extension)*load+
      this.steer*.03*Math.min(1,v/15)
    if(this.precision){
      const side=this.slideSide
      const angle=side*previousSlip
      if(this.aligningCut){
        // A committed cut or brake must finish rotating away the old
        // angle. Re-pressing before alignment starts a fresh drift.
        targetSlip=0
      }else if(this.coast){
        const t=this.coast.elapsed/this.coast.duration
        targetSlip=this.coast.angle*(1-t*t*(3-2*t))
      }else if(nose!==undefined && angle>=0){
        // Spend the part already turned by the velocity vector only once.
        targetSlip=nose-yaw
      }else if(!pulling && this.sliding && angle>0){
        if(side*turn>.15){
          // Keep a point drift small. Once the rear breaks loose the
          // fastest rotation is early, easing off as it approaches full lock.
          let rate:number
          if(this.fastEntry){
            const sweep=(4.75-.68*pace-(3.86-.56*pace)*(angle/Math.PI)**1.14)*tires.inertia
            rate=1.1+(sweep-1.1)*clamp((angle-.375)/.105,0,1)
          }else rate=(1.14-.13*pace+.8*(angle/Math.PI)**2)*tires.inertia
          const limit=this.forwardArc ? this.slipLimit() : Math.PI
          if(this.forwardArc)rate*=clamp((limit-angle)/.58,0,1)
          const opening=angle+rate*DT*clamp(angle/.45,0,1)
          const entry=this.drift*side*(.37-.12*pace+.48*load)+side*this.steer*.03
          targetSlip=side*Math.min(limit,Math.max(entry,opening,this.breakaway*Math.abs(this.drift)*(.5+.32*this.pivotWeight)))
        }else{
          // Keeping Shift but releasing the wheel meters out the angle.
          targetSlip=side*Math.min(angle,.16)
        }
      }
    }else if(pivot){
      const extra=Math.PI-(.37-.12*pace+.48+open+.03)
      targetSlip+=this.drift*extra*pivot*load
      // Returning to the original lock arrests the pull before the tires
      // reload. Keep angular inertia, but don't force the tail down to the
      // transient wheel angle. Neutral and reverse steering still unwind it.
      const side=this.slideSide
      if(side*turn>.15 && side*previousSlip>REGRIP && side*(targetSlip-previousSlip)<0)
        targetSlip=previousSlip+.5*Math.min(0,side*this.slipRate)*DT*side
    }
    // Once the tail has crossed centre, a brief gap between direction keys
    // should not pull it back. If the driver abandons the switch, unwind the
    // small residual angle over several ticks. Keep the initial pull and cut fast.
    const fromSide=this.slideSide || this.pullSide || this.cutSide
    // At the exit there may be less slip left than the old wheel load
    // requests. A countersteer must unload that tail, not kick it out again.
    if(this.forwardArc && pulling && previousSlip*fromSide>0 && targetSlip*fromSide>0)
      targetSlip=0
    if(this.profile==='deep' && pulling && !this.drift && !this.aligningCut &&
      previousSlip*fromSide<0 && Math.abs(targetSlip)<Math.abs(previousSlip)){
      targetSlip=transfer ? previousSlip : approach(previousSlip,targetSlip,1.3*DT)
    }
    const feather=this.wide && !turn && this.slideSide*previousSlip>0
    const trim=feather || ((this.coastingDrift || this.sliding && !turn) && !pulling && previousSlip*this.drift>0)
    this.heading=this.travelAngle+this.rotateBody(previousSlip,targetSlip,pulling,trim)
    return this.displace(a)
  }

  // The nose leads the path at entry. As the car travels around the apex,
  // spend this lead on turning the velocity vector, not on a second spin.
  // Round both transitions so the driver can interrupt anywhere along the arc.
  private slipLimit(){
    // Taper lead more slowly than the velocity vector rotates so that
    // the nose keeps moving through the apex. Entry speed determines the
    // available sideslip without a sudden change as the tires scrub.
    if(this.progressive){
      const speed=clamp((this.entrySpeed-32)/45,0,1)
      const wide=this.variablePivot ? 1.04-.18*speed-(this.modernCarve ? 0 : .53*this.tightGrip) : 1.39-.22*speed
      const lead=(wide+(.765-wide)*this.pivotWeight)*(this.modernCarve ? .35+.65*clamp((this.entrySpeed*3.6-53)/92,0,1) : 1)
      const arc=this.modernCarve ? this.arcTurn*(Math.PI/this.arcLimit) : this.arcTurn
      const phase=clamp((arc-.59-.39*this.pivotWeight)/(2.69-.69*this.pivotWeight),0,1)
      return lead-(lead-.08)*phase*phase*(3-2*phase)
    }
    const turn=clamp((this.arcTurn-.87)/2.45,0,1)
    return 1.53-1.45*turn*turn*(3-2*turn)
  }

  private glide() {
    // Aerodynamic corrections are much gentler than steering on asphalt.
    // Preserve takeoff momentum, damp spin and let the driver trim the nose.
    this.yawRate=approach(this.yawRate,.15*this.steer,.11)
    const yaw=this.yawRate*DT
    const a=this.travelAngle+.5*yaw
    const slip=this.slipAngle
    this.travelAngle+=yaw
    this.drift=approach(this.drift,0,DT*3)
    this.heading=this.travelAngle+this.rotateBody(slip,.095*this.steer,false,true)
    return this.displace(a)
  }

  private displace(a:number) {
    const along=this.speed*DT*Math.cos(a)
    const across=this.offset+this.speed*DT*Math.sin(a)
    if(this.compact){
      this.offset=across
      return along
    }
    // The short road is the straight chord between two parallel tangents.
    // No yaw correction from the outside bends can act on a car in this lane.
    if(onShortcut(this.track.shortcut,this.s,this.laneOffset)){
      this.offset=across
      return this.boundOffset(along)
    }
    const f=this.track.sample(this.s)
    const x=f.x+f.tx*along-f.tz*across, z=f.z+f.tz*along+f.tx*across
    let ds=along
    let g=this.track.sample(this.s+ds,across)
    // The local normal may turn between the two samples, especially on the
    // inside of a corner. Refine the projection without changing world yaw.
    for(let i=0;i<3;i++){
      const err=(x-g.x)*g.tx+(z-g.z)*g.tz
      if(Math.abs(err)<1e-7)break
      ds+=err
      g=this.track.sample(this.s+ds,across)
    }
    this.offset=(z-g.z)*g.tx-(x-g.x)*g.tz
    return this.boundOffset(ds)
  }

  private boundOffset(ds:number){
    const edge=wallLimit(this.track.halfWidth,this.heading)
    if(Math.abs(this.offset)>edge){
      this.wallNormal=Math.sign(this.offset)
      this.offset=this.wallNormal*edge
    }
    return ds
  }

  private orientAfterMove(ds:number) {
    const a=this.track.sample(this.s,this.laneOffset),b=this.track.sample(this.s+ds,this.offset)
    const change=Math.atan2(a.tx*b.tz-a.tz*b.tx,a.tx*b.tx+a.tz*b.tz)
    this.travelAngle-=change
    this.heading-=change
    if(!this.wallNormal)return
    const sign=this.wallNormal*Math.sign(this.speed||1)
    const impact=sign*Math.sin(this.travelAngle)
    // There is no railing across the open gap. Keep the landing reachable
    // without registering a collision or clearing the driver's air spray.
    if(this.airborne && (this.airHeight>1 || this.s<this.track.launch!.end)){
      if(impact>0){
        this.heading-=this.travelAngle
        this.travelAngle=0
        if(this.yawRate*sign>0)this.yawRate=0
      }
      this.wallNormal=0
      return
    }
    if(impact>0){
      const touch=wallContact(impact,this.speed>0 && !this.hit && !this.grazeTicks)
      if(this.hit<.5)this.speed*=touch.retained
      const before=this.travelAngle, nose=this.heading
      const residual=this.slipAngle*touch.slip
      // On the return leg of a U-turn the nearest rail tangent points
      // backwards. A brush must not spin the car around to race direction.
      if(this.precision && Math.cos(this.travelAngle)<0)
        this.travelAngle=Math.round(this.travelAngle/Math.PI)*Math.PI+sign*touch.rebound
      else this.travelAngle=-sign*touch.rebound
      this.heading=this.travelAngle+residual
      if((this.physics==='R9' || this.physics==='R10' || this.carving) && this.wide){
        // Take the short path across ±π and bound both changes, even
        // when a glancing impact projects a loaded drift onto the rail.
        const delta=this.travelAngle-before
        const angle=Math.atan2(Math.sin(delta),Math.cos(delta))
        this.travelAngle=before+clamp(angle,-.32,.32)
        const body=nose+clamp(this.travelAngle+residual-nose,-.20,.20)
        this.heading=this.travelAngle+clamp(body-this.travelAngle,-1.08,1.08)
      }
      if(touch.brush){
        // Only an isolated brush keeps the stored spray and drift.
        this.grazeTicks=18
        if(this.profile==='deep' && this.yawRate*sign>0)this.yawRate*=.18
      }else{
        this.hitSide=this.wallNormal
        if(this.hit<.5)this.hit=1
        this.yawRate=this.slipRate=this.angleLoad=this.drift=this.mini=this.nitro=0
        this.dropSlide()
        this.cancelJets()
      }
    }
    this.wallNormal=0
  }

  private turn(curve: number) {
    const v = Math.abs(this.speed)
    const slip = Math.abs(this.drift)
    const side = Math.sign(curve)
    const corner = Math.min(1, Math.abs(curve) * 100)
    const pull = clamp(curve * (6 + .26 * v), -.36, .36)
    const wheel = this.steer * (.255 + .03 * slip)
    let aim = wheel - pull
    if (this.speed > 0 && this.steer * side > 0) {
      // Digital steering gets a wider sweet spot in a bend. Early/late turn-in,
      // speed and countersteer still change the line. Releasing the key runs wide.
      const line = .027 + .067 * slip - Math.max(0, v - 55) * .0028
      const assist = corner * Math.abs(this.steer) * .85
      aim += (side * line - aim) * assist
      if (side * aim > 0) {
        const room = this.track.halfWidth - 2.45 - side * this.offset
        aim *= clamp(room / 3.4, 0, 1)
      }
    }
    this.travelAngle += (clamp(aim, -.43, .43) - this.travelAngle) * (slip ? .14 : .2)
    if (this.hit > .47) this.travelAngle = this.bounce * this.hit
    this.heading = this.travelAngle + this.drift * .38 + this.steer * .045 * Math.min(1, v / 18)

    // Convert velocity into Frenet coordinates. The inside line has less actual
    // distance per metre of centre-line progress than the outside line.
    const ds = this.speed * Math.cos(this.travelAngle) * DT / Math.max(.65, 1 - curve * this.offset)
    this.offset += this.speed * Math.sin(this.travelAngle) * DT
    const edge = wallLimit(this.track.halfWidth, this.heading)
    if (Math.abs(this.offset) > edge) {
      const wall = Math.sign(this.offset)
      this.offset = wall * edge
      if (this.hit <= .47) {
        this.hit = 1
        this.speed *= clamp(.8 - Math.abs(this.travelAngle), .49, .78)
        this.bounce = -.16 * wall * Math.sign(this.speed)
        this.dropSlide()
        this.cancelJets()
        this.nitro = this.mini = 0
      }
    }
    return ds
  }

  private collect() {
    if(this.airborne)return
    const c=this.track.shortcut
    const stripe = onShortcut(c,this.s,this.offset)?0:this.track.glowSide?.(this.s) ?? 0
    if (!stripe) this.rewardClaimed = false
    const scraping = Math.abs(this.offset) > this.track.halfWidth - 1.95
    if (!this.slideSide || this.speed < 15 || this.hit || scraping || this.distance <= this.furthest) return
    if (this.free && this.drift*this.slideSide<.12) return
    if (stripe * this.offset >= this.track.halfWidth - 3.5 && !this.rewardClaimed && stripe === this.slideSide) {
      this.rewardPending = this.rewardClaimed = true
    }
    // Do not bank new charge from a switch while still sliding backwards.
    // Ordinary reversals retain their original double-spray timing.
    if(this.wide && this.slipAngle*this.slideSide < -Math.PI/2)return
    const force = Math.abs(this.drift) * Math.max(0, this.steer * this.slideSide)
    this.charge += force * DT
    const minimum=this.free ? (this.linking?.12:.14) : .18
    if (!this.driftReady && this.charge >= minimum) {
      this.driftReady=true
      this.driftChain++
    }
    this.gas = Math.min(2, this.gas + .39 * force * Math.min(1.25, this.speed / 50) * DT * this.tires.efficiency)
  }

  private advanceCourse(ds: number) {
    const length = this.track.length
    this.distance += ds
    this.elapsed += DT
    this.collect()
    this.furthest = Math.max(this.furthest, this.distance)
    // Interpolate each timing gate inside the tick, preserving the fractional
    // time after crossing. A reverse crossing cannot grant a split or a lap.
    const gate = length * (this.splits.length + 1) / 3
    if (ds > 0 && this.distance >= gate) {
      const overshoot = DT * (this.distance - gate) / ds
      if (this.splits.length < 2) {
        this.splits.push(this.elapsed - overshoot)
      } else {
        this.lastLap = this.elapsed - overshoot
        this.elapsed = overshoot
        this.lap++
        this.splits = []
        this.distance -= length
        this.furthest = this.distance
      }
    }
    this.s = ((this.distance % length) + length) % length
  }

  // In a pack, solve contacts on all proposed moves before awarding any gates.
  prepareStep(input: DriveInput) {
    this.laneOffset=this.offset
    if(this.compact){this.padHeading=this.heading;this.padTravel=this.travelAngle}
    const free=this.free
    const c=this.track.shortcut
    const inside=onShortcut(c,this.s,this.offset)
    const curve = free||inside?0:curvature(this.track, this.s,this.offset)
    this.contact = Math.max(0, this.contact - 4*DT)
    this.controls(input)
    if(this.carving)this.loadCarve(input.steer)
    this.accelerate(input, curve)
    const ds=this.airborne?this.glide():free?this.freeTurn(input.steer):this.turn(curve)
    const ramp=this.track.launch
    if(ramp && !this.airborne && ds<0 && this.s>=ramp.end && this.s+ds<ramp.end+LAND_CLEARANCE){
      // Do not reverse off the lip into the void.
      this.speed=0
      return 0
    }
    if(!c)return ds
    if(!inside){
      if(!onShortcut(c,this.s+ds,this.offset))return ds
      const over=this.s+ds-(ds>0?c.start:c.end)
      return ds+over*(1/c.ratio-1)
    }
    // Rescale only the travel on the chord, including reverse crossings.
    const remain=(ds>0?c.end-this.s:this.s-c.start)*c.ratio
    return ds+Math.sign(ds)*Math.min(Math.abs(ds),remain)*(1/c.ratio-1)
  }

  // Enforce the same physical split after pack contacts as in solo runs.
  // Choose a side on entry and never switch sides through the median.
  private separateLanes(ds:number) {
    const fork=this.track.divider
    if(!fork || this.s+ds<fork.start-2.2 || this.s+ds>fork.end+2.2)return
    const inside=this.s>=fork.start-2.2 && this.s<=fork.end+2.2
    const side=(inside?this.laneOffset:this.offset)>(fork.left+fork.right)*.5?1:-1
    const width=-wallLimit(0,this.heading)
    const bound=side>0?fork.right+width:fork.left-width
    if(side*(this.offset-bound)>=0)return
    this.offset=bound
    if(!inside && !this.hit){
      this.hitSide=-side
      this.speed*=.6
      this.hit=1
      this.dropSlide()
      this.cancelJets()
      this.nitro=this.mini=0
    }
    if(this.free)this.wallNormal=-side
    else if(this.hit<=.47){
      this.speed*=.8
      this.bounce=.1*side*Math.sign(this.speed)
      this.hit=1
      this.dropSlide()
      this.cancelJets()
      this.nitro=this.mini=0
    }
  }

  // On the pad, s is a fixed world coordinate, not distance down a spline.
  // Resolve the actual oriented car. Never snap it onto either racing line.
  private advancePad(ds:number,run:CompactRun) {
    let f=this.s-PLANE_ORIGIN+ds
    let touched=false
    for(let i=0;i<6;i++){
      const wall=compactContact(this.offset,f,this.heading)
      if(!wall)break
      const {nx,nf,depth}=wall
      this.offset+=nx*(depth+.00001)
      f+=nf*(depth+.00001)
      touched=true
      const a=this.travelAngle, vx=Math.sin(a),vf=Math.cos(a)
      const dot=vx*nx+vf*nf
      if(dot*this.speed>=0 || i>=3)continue
      // Remove the incoming normal component. A head-on impact has no
      // tangent to follow: stop instead of pointing the car backwards.
      // A glancing impact can peel away, with bounded rotation per step.
      const side=vx*nf-vf*nx
      const tangent=Math.abs(side)
      if(tangent<.025){
        // At a square stop let a deliberate steering input dislodge the
        // bumper. Without a steering command the heading stays put.
        this.speed=0
        this.travelAngle=this.padTravel+this.steer*.035
      }
      else{
        const deflect=Math.atan2(dot*Math.sign(side),tangent)
        this.travelAngle=this.padTravel+clamp(a-this.padTravel+deflect*1.06,-.22,.22)
        this.speed*=Math.min(tangent,1-Math.abs(dot)*.68)
      }
      this.hitSide=Math.sign(nf*vx-nx*vf)
      this.hit=1
      this.dropSlide()
      this.cancelJets()
      this.nitro=this.mini=this.yawRate=this.slipRate=0
      this.heading=this.padHeading+clamp(this.travelAngle-this.padHeading,-.21,.21)
    }
    // A sideways car cannot fit between the gate and the divider. If
    // alternating pushes fail, reject the rotation and restore the last
    // valid pose. Leave the player free to steer out on the next tick.
    // Resolving a rotating corner must not push the whole car tail-first.
    // A deliberate reverse with the brake held remains possible.
    const alongBody=(f-(this.s-PLANE_ORIGIN))*Math.cos(this.heading)+(this.offset-this.laneOffset)*Math.sin(this.heading)
    if(touched && ((this.speed>=0 && alongBody<-.002) || compactContact(this.offset,f,this.heading))){
      f=this.s-PLANE_ORIGIN
      this.offset=this.laneOffset
      this.heading=this.padHeading
      this.travelAngle=this.padTravel
      this.hit=1
      this.speed*=.55
      this.dropSlide()
      this.cancelJets()
      this.nitro=this.mini=this.yawRate=this.slipRate=0
    }
    this.distance+=Math.hypot(f-(this.s-PLANE_ORIGIN),this.offset-this.laneOffset)
    this.s=f+PLANE_ORIGIN
    this.wrongWay=false
    this.elapsed+=DT
    this.collect()
    this.furthest=Math.max(this.furthest,this.distance)
    run.step(this.offset,f,touched)
  }

  commitStep(ds:number) {
    if(this.compact)this.advancePad(ds,this.compact)
    else {
      if(this.track.divider)this.separateLanes(ds)
      if(this.free || this.airborne)this.orientAfterMove(ds)
      if(this.track.launch)this.fly(ds)
      this.advanceCourse(ds)
    }
    this.boost = approach(this.boost, this.nitro > 0 || this.airBoost>0 ? 1 : this.mini > 0 ? .72 : 0, DT * 9)
  }

  step(input: DriveInput) {
    this.commitStep(this.prepareStep(input))
  }
}

export function createDrive(track: Track, profile:Handling='assist',carId=7,holdTrial:HoldTrial=false) {
  // The original enclosed drills have their own planar collision model.
  const physics=typeof holdTrial==='string'?holdTrial:holdTrial?'holdTrial':track.compact?'preview':'adaptive'
  return new Drive(track,profile,carId,physics)
}

/** Replay historical ranked inputs, including the original medal ghosts. */
export function createLegacyDrive(track: Track, profile:Handling,carId:number,physics:HistoricPhysics='R1') {
  return new Drive(track,profile,carId,physics)
}
