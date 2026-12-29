// Sampling actual frame intervals keeps drawing cost separate from the 60 Hz
// driving simulation. Avoid reacting to a single long frame or a hidden tab.
export class RenderBudget {
  private seconds=0
  private frames=0
  private slow=0
  private short=0
  private missed=0
  private stable=0
  scale=1

  resetWindow(){
    this.seconds=this.frames=this.slow=this.short=this.missed=this.stable=0
  }

  // The manual "smooth" option sets a ceiling. A phone that is already
  // struggling there should still be able to reduce the GPU workload.
  effectiveScale(economy:boolean){
    return economy?Math.min(.75,this.scale):this.scale
  }

  sample(dt:number,mobile=false){
    if(!(dt>0 && Number.isFinite(dt)))return false
    this.seconds+=Math.min(dt,.1)
    this.frames++
    if(dt>.04)this.slow++
    if(dt<.022)this.short++
    else if(dt>.029)this.missed++
    if(this.seconds<1)return false
    const fps=this.frames/this.seconds
    // Alternating 16 / 33 ms refreshes can miss every third vsync
    // without a single 40 ms stall. Require both bands so a phone
    // intentionally locked to 30 Hz keeps its full resolution.
    const uneven=mobile&&fps<41&&this.short>=this.frames*.2&&this.missed>=this.frames*.4
    const strained=uneven||fps<28||(fps<40&&this.slow>=this.frames*.25)
    const recovered=fps>54&&this.slow<2
    this.frames=this.slow=this.short=this.missed=this.seconds=0
    this.stable=recovered?this.stable+1:0
    const previous=this.scale
    // Only go below the old floor on sustained sub-24 fps mobile runs.
    // An isolated slow frame and steady 30 Hz displays never trigger this.
    if(strained){
      const floor=mobile&&fps<24?.625:.75
      if(this.scale>floor)this.scale=Math.max(floor,this.scale-.125)
    }
    else if(this.stable>=4){
      this.scale=Math.min(1,this.scale+.0625)
      this.stable=0
    }
    return this.scale!==previous
  }
}

// Mobile displays can refresh twice per physics step. Advance the camera
// and particles by all elapsed time, but only submit each new pose once.
// During the start lights keep the animated scenery alive at 30 Hz.
export class MobileFrames {
  private elapsed?:number
  private pending=0
  reset(){
    this.elapsed=undefined
    this.pending=0
  }
  draw(dt:number,elapsed:number):number|undefined{
    if(dt===0)this.reset()
    this.pending+=dt
    if(this.elapsed===elapsed&&this.pending<1/30-1e-6)return
    const delta=this.pending
    this.pending=0
    this.elapsed=elapsed
    return delta
  }
}
