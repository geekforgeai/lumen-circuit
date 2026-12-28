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
  pitch=0
  motor=0
  cutoff=0
  wind=0
  windHz=0
  tyre=0
  tyreHz=0

  reset(){
    this.gear=-1
    this.shifted=-Infinity
  }
  update(t:number,speed:number,drift:number,boost:number,slip:number,
    wet:boolean,enclosed:boolean,throttle:boolean,airborne:boolean){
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
    const shift=unit(1-(t-this.shifted)/.14)**2
    const drive=throttle?1:jet
    const rev=(v-start[g])/(end[g]-start[g])
    this.pitch=base[g]+span[g]*Math.min(1,rev)+drive*5+jet*6+(this.rising?0:shift*7)
    this.motor=(.04+pace*(.057+.05*drive)+jet*.014)*(this.rising?1-.32*shift:1)
    this.cutoff=300+pace*(115+drive*290)+jet*135

    // Keep the air rush audible after the brief initial nitro burst.
    this.wind=(enclosed?.16:.21)*pace*pace+jet*.065
    this.windHz=290+pace*160+jet*340
    // Slip outlives the drift key. Ignore small steering angles on a straight.
    const scrub=.46*unit(Math.abs(drift))+.54*unit((Math.abs(slip)-.045)/.6)
    this.tyre=airborne?0:((wet?.28:.39)*scrub+(wet?.105*pace:0))*unit(v/23)
    this.tyreHz=(wet?620:820)+pace*240+scrub*(wet?260:550)
    return this
  }
}
