export async function installClock(p){
  // As in tests/browser.mjs, advance only animation timestamps. All inputs,
  // verification requests, server clocks and renderer calls remain real.
  await p.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window),pending=[]
    let clock=0
    window.requestAnimationFrame=fn=>clock?pending.push(fn):raf(fn)
    window.freeze=()=>{clock=performance.now()}
    window.readyToTick=()=>pending.length>0
    window.tick=(ms,step)=>{
      while(ms>0){
        clock+=Math.min(ms,step)
        for(const fn of pending.splice(0))fn(clock)
        ms-=step
      }
    }
    window.resumeFrames=()=>{
      clock=0
      for(const fn of pending.splice(0))raf(fn)
    }
  })
}
