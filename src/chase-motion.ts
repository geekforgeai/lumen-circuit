import type { TrainingFrame } from './training-replay.ts'

type Input=Pick<TrainingFrame,'speed'|'drift'|'free'|'heading'|'travelYaw'|'boost'|'burstKind'|'burstFlash'|'airHeight'|'hit'>

export function angleGap(from:number,to:number){
  return Math.atan2(Math.sin(to-from),Math.cos(to-from))
}

// Impact feedback follows the actual speed loss, not the duration of the
// steering penalty. Both a glancing scrape and a heavy strike set hit to 1.
export function impactStrength(before:number,after:number){
  return Math.max(.18,Math.min(1,(Math.abs(before)-Math.abs(after))/10))
}

// The eye follows the direction of travel, with a smaller, separately damped
// contribution from the nose. A countersteer can rotate the car sharply
// without swinging the whole view across the next corner.
export class ChaseMotion {
  private travel=0
  private nose=0
  private started=false
  private speed=0
  private hit=0
  private shock=0
  kick=0
  fov=48
  roll=0
  yaw=0
  back=6.58
  load=0
  boost=0

  reset(){this.started=false}
  update(dt:number,q:Input,tangent:number,slip:number,reduced:boolean){
    // A paused redraw must not behave like a seek. Discontinuous moves
    // explicitly reset the camera before the next update.
    if(!dt&&this.started)return
    const snap=!this.started
    this.started=true
    const ease=(rate:number)=>snap?1:1-Math.exp(-dt*rate)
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
    this.load+=(depth-this.load)*ease(depth>this.load?13:8)
    this.boost+=(q.boost-this.boost)*ease(q.boost>this.boost?15:7)
    const direct=tangent-(q.free?q.travelYaw:0)
    if(snap||!q.free)this.travel=direct
    else this.travel+=angleGap(this.travel,direct)*ease(13+3*this.load)
    const bias=q.free?(.17+.066*this.load)*slip:q.heading*.23
    this.nose+=(bias-this.nose)*ease(q.free?11:9)
    this.yaw=this.travel-this.nose

    const flight=Math.min(1,q.airHeight*.3)
    const surge=q.burstFlash*(q.burstKind==='combo'?2.4:q.burstKind==='double'?1.9:1.35)
    const target=48+flight*4+Math.min(5,speed*.085)+1.45*fast+q.boost*5.7+surge+this.load*2.8
    // A quick attack makes the second spray visible over nitro. Decay is
    // slower to keep the horizon from snapping back between consecutive jets.
    this.fov=reduced?53:this.fov+(target-this.fov)*ease(target>this.fov?12:6)
    this.roll=reduced?0:this.roll+(-q.drift*(.011+.016*this.load)-this.roll)*ease(8)
    this.back=6.58+flight*1.55+(reduced?0:Math.min(60,speed)*.002+this.boost*.18+fast*.17+this.load*.48)
  }
}
