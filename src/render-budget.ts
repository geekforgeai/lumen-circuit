// Sampling actual frame intervals keeps drawing cost separate from the 60 Hz
// driving simulation. Avoid reacting to a single long frame or a hidden tab.
export class RenderBudget {
  private seconds=0
  private frames=0
  private slow=0
  private stable=0
  scale=1

  resetWindow(){
    this.seconds=this.frames=this.slow=this.stable=0
  }

  sample(dt:number){
    if(dt<=0)return false
    this.seconds+=Math.min(dt,.1)
    this.frames++
    if(dt>.04)this.slow++
    if(this.seconds<1)return false
    const fps=this.frames/this.seconds
    const strained=fps<28||(fps<40&&this.slow>=this.frames*.25)
    const recovered=fps>54&&this.slow<2
    this.frames=this.slow=this.seconds=0
    this.stable=recovered?this.stable+1:0
    const previous=this.scale
    if(strained)this.scale=Math.max(.75,this.scale-.125)
    else if(this.stable>=4){
      this.scale=Math.min(1,this.scale+.0625)
      this.stable=0
    }
    return this.scale!==previous
  }
}
