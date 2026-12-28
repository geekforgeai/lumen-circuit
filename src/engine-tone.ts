// Audio-only gear bands in m/s. The overlap keeps small speed corrections
// from bouncing between two pitches, especially through linked drifts.
const up=[16,29,43,58,74]
const down=[12,24,37,51,66]
const start=[0,...up],end=[...up,92]
const base=[36,58,70,82,94,106]
const span=[40,31,31,31,31,29]
const unit=(v:number)=>Math.min(1,Math.max(0,v))

/** Reused control values. Web Audio smooths these targets between renders. */
export class EngineTone {
  private gear=-1
  private shifted=-Infinity
  private rising=false
  private loaded?:boolean
  private changed=-Infinity
  pitch=0
  motor=0
  exhaust=0
  cutoff=0
  wind=0
  windHz=0
  tyre=0
  tyreHz=0
  scrape=0
  pressure=0
  pressureHz=0

  reset(){
    this.gear=-1
    this.shifted=-Infinity
    this.loaded=undefined
    this.changed=-Infinity
  }
  update(t:number,speed:number,drift:number,boost:number,slip:number,
    wet:boolean,enclosed:boolean,throttle:boolean,airborne:boolean,nitro=0){
    const v=Math.abs(speed),pace=unit(v/66),jet=unit(boost)
    const prev=this.gear
    let g=Math.max(0,prev)
    while(g<up.length&&v>up[g])g++
    while(g>0&&v<down[g-1])g--
    this.gear=g
    if(prev!==g){
      // A restart, respawn or hard stop can skip several bands in one frame.
      this.shifted=prev>=0&&Math.abs(prev-g)===1&&v>7?t:-Infinity
      this.rising=g>prev
    }
    const shift=unit(1-(t-this.shifted)/.18)**2
    const unload=this.rising?shift:0,blip=this.rising?0:shift
    const drive=throttle?1:jet
    // A lift during a powered jet doesn't interrupt the engine. Ease the
    // intake back in for a fraction of a second when power returns.
    const loaded=throttle||jet>.5
    if(this.loaded!==undefined&&loaded!==this.loaded)this.changed=t
    this.loaded=loaded
    const bite=loaded?unit(1-(t-this.changed)/.16)**2*pace:0
    const rev=Math.min(1,(v-start[g])/(end[g]-start[g]))
    const load=drive*(1-.75*unload)
    this.pitch=base[g]+span[g]*rev+load*5+jet*6+blip*9+bite*3+(airborne?drive*7:0)
    this.motor=(.04+pace*(.057+.04*drive)+jet*.014)*(1-.38*unload+.14*blip)
    // The upper harmonics carry load changes on small phone speakers.
    this.exhaust=.42+load*(.56+.24*unit(rev))+.3*blip+.19*bite
    this.cutoff=275+pace*(140+load*390)+jet*145+blip*205+bite*205

    // Mini jets and air sprays affect wind too. Only a nitro tank sustains
    // the separate pressure band, rolling off over its final quarter second.
    const tank=unit(nitro/.25)
    this.wind=(enclosed?.16:.21)*pace*pace+jet*.04
    this.windHz=290+pace*160+jet*265
    this.pressure=tank*(.09+.08*jet)
    this.pressureHz=610+pace*470+tank*650
    // Low tread noise starts at breakaway. A narrower squeal builds with
    // the actual angle and lingers through a countersteer after Shift lifts.
    const contact=airborne?0:unit(v/23)
    const angle=unit((Math.abs(slip)-.045)/.76)
    const scrub=.46*unit(Math.abs(drift))+.54*angle
    this.scrape=contact*((wet?.12:.16)*scrub+(wet?.085*pace:0))
    this.tyre=contact*((wet?.22:.36)*scrub*(.4+.6*angle)+(wet?.09*pace:0))
    this.tyreHz=(wet?620:820)+pace*210+angle*(wet?290:570)
    return this
  }
}
