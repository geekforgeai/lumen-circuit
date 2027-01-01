import type { Handling } from './drive.ts'
import type { TrainingFrame } from './training-replay.ts'

type Input=Pick<TrainingFrame,'speed'|'drift'|'free'|'heading'|'travelYaw'|'boost'|'burstKind'|'burstFlash'|'airHeight'|'hit'> & {profile?:Handling}

export function angleGap(from:number,to:number){
  return Math.atan2(Math.sin(to-from),Math.cos(to-from))
}

// Impact feedback follows the actual speed loss, not the duration of the
// steering penalty. Both a glancing scrape and a heavy strike set hit to 1.
export function impactStrength(before:number,after:number){
  return Math.max(.18,Math.min(1,(Math.abs(before)-Math.abs(after))/10))
}

function ease(dt:number,rate:number){
  return 1-Math.exp(-dt*rate)
}

// Metres above the usual chase position. An ordinary slide exposes the
// inside shoulder; an advance press also reveals the adjacent return lane.
// Deliberately independent of course, track tangent and lateral position.
export function cornerLift(slip:number,drift:number,pressure:number,reduced:boolean){
  if(reduced)return 1.45
  const load=Math.min(1,Math.abs(slip)/.8)*Math.min(1,Math.abs(drift)*1.6)
  return Math.max(2.35*load*load*(3-2*load),3.8*pressure)
}

// The eye follows the direction of travel, with a smaller, separately damped
// contribution from the nose. A countersteer can rotate the car sharply
// without swinging the whole view across the next corner.
export class ChaseMotion {
  private travel=0
  private trail=0
  private nose=0
  private started=false
  private speed=0
  private hit=0
  private shock=0
  private pace=0
  kick=0
  fov=48
  roll=0
  yaw=0
  pan=0
  rise=0
  back=6.58
  load=0
  boost=0

  reset(){this.started=false}
  update(dt:number,q:Input,tangent:number,slip:number,reduced:boolean,deep=q.profile==='deep',holdTrial=false){
    // A paused redraw must not behave like a seek. Discontinuous moves
    // explicitly reset the camera before the next update.
    if(!dt&&this.started)return
    const snap=!this.started
    this.started=true
    const time=snap?Infinity:dt
    const speed=Math.abs(q.speed)
    if(snap)this.shock=0
    else if(q.hit>this.hit)this.shock=impactStrength(this.speed,speed)
    this.speed=speed
    this.hit=q.hit
    // One short damped wobble. Its phase is tied to the collision, so a
    // 30 Hz display does not alias a continuous high-frequency vibration.
    this.kick=reduced?0:Math.sin((1-q.hit)*19)*.058*q.hit*q.hit*this.shock
    const high=Math.max(0,Math.min(1,(speed-53)/30))
    const fast=high*high*(3-2*high)
    const depth=q.free?Math.min(1,Math.abs(slip))*Math.min(1,speed/42):0
    this.load+=(depth-this.load)*ease(time,depth>this.load?13:8)
    this.boost+=(q.boost-this.boost)*ease(time,q.boost>this.boost?15:7)
    const direct=tangent-(q.free?q.travelYaw:0)
    const flight=Math.min(1,q.airHeight*.3)
    if(q.free && deep){
      // Use the world-space body axis, including on replay frames where
      // heading and travel may have wrapped independently across ±π.
      const body=tangent-q.heading
      const slipToPath=angleGap(body,direct)
      // In the hold trial, let the eye follow more of the nose from
      // turn-in. Normal slides stay below the knee, avoiding a second
      // sudden camera rotation just as the path starts to tighten.
      const side=(holdTrial ? .57 : .86)*Math.abs(slipToPath)
      const knee=holdTrial ? .46 : .50
      const tail=holdTrial ? .115 : .075
      const visible=side<=knee?side:knee+tail*Math.tanh((side-knee)/tail)
      const orbit=body+Math.sign(slipToPath)*Math.min(visible,Math.PI-Math.abs(slipToPath))
      // Damp small corrections without accumulating a whole corner of
      // tracking delay. Even at 30 Hz, lag stays below two degrees.
      const lag=angleGap(orbit,this.yaw)*Math.exp(-18*time)
      const desired=orbit+.033*Math.tanh(lag/.033)
      this.yaw=snap?desired:this.yaw+angleGap(this.yaw,desired)
      this.travel=this.trail=direct
      this.pan=this.nose=0
    }else{
      // Also ease the assisted camera across arc/straight seams. Keep its
      // shorter time constant so it can still see a tight corner coming.
      if(snap)this.travel=this.trail=direct
      else{
        this.travel+=angleGap(this.travel,direct)*ease(time,q.free?16+3*this.load:24)
        this.trail+=angleGap(this.trail,this.travel)*ease(time,8+8*q.hit)
      }
      // The gap between two filtered travel directions estimates the turn
      // already in progress. Limit the preview to ~7° even in a tight U-turn.
      // Opposite lock can bring the tail around before the path itself turns.
      const preview=q.free && !reduced
        ? .12*Math.tanh(angleGap(this.trail,this.travel)/.11)*(1-flight)
        : 0
      const look=Math.tanh(slip)
      const bias=q.free ? (reduced?0:(.088+.025*this.load)*look) : q.heading*.23
      const reversing=this.nose*bias<0
      this.nose+=(bias-this.nose)*ease(time,q.free?(reversing?8.5:11):9)
      this.yaw=this.travel+preview-this.nose
      // Look into a slide independently of the orbit. This leaves space on
      // the exit side without pulling the car or camera toward the centreline.
      const lead=q.free ? .054*look*this.load : .135*Math.max(-1,Math.min(1,slip))*.48*Math.abs(q.drift)
      this.pan=reduced?0:this.pan+(lead*(1-flight)-this.pan)*ease(time,reversing?6.5:8.5)
    }

    const surge=q.burstFlash*(q.burstKind==='combo'?2.4:q.burstKind==='double'?1.9:1.35)
    // Lower and close the camera as the lens widens. This keeps the car
    // legible on a phone while the sides of the road move past faster.
    const u=Math.max(0,Math.min(1,(speed-14)/46))
    this.pace+=(u*u*(3-2*u)-this.pace)*ease(time,5)
    const target=48+flight*4+Math.min(5,speed*.085)+1.45*fast+q.boost*5.7+surge+this.load*2.8+.55*this.pace
    // A quick attack makes the second spray visible over nitro. Decay is
    // slower to keep the horizon from snapping back between consecutive jets.
    this.fov=reduced?53:this.fov+(target-this.fov)*ease(time,target>this.fov?12:6)
    this.roll=reduced?0:this.roll+(-q.drift*(.011+.016*this.load)-this.roll)*ease(time,8)
    this.back=6.58+flight*1.55+(reduced?0:-.62*this.pace+.4*this.boost+.08*this.load)
    this.rise=reduced?0:-.13*this.pace-.045*this.load
  }
}
