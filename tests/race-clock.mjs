// Watch the loading screen before the start click. Even on a software GPU
// the first countdown frame now belongs to the test, including on retries
// where the race screen was already visible.
export async function freezeAtCountdown(p){
  await p.evaluate(()=>{
    const loading=document.querySelector('#wait')
    const watch=new MutationObserver(()=>{
      if(!loading.hidden||document.querySelector('#race').hidden)return
      watch.disconnect()
      window.freeze()
    })
    watch.observe(loading,{attributeFilter:['hidden']})
  })
}

export async function installClock(p){
  // Advance only animation timestamps. All inputs,
  // verification requests, server clocks and renderer calls remain real.
  await p.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window),pending=[]
    let clock=0
    window.requestAnimationFrame=fn=>clock?pending.push(fn):raf(t=>clock?pending.push(fn):fn(t))
    window.freeze=()=>{
      clock=performance.now()
      // A preview callback can already be queued while the first race
      // callback is still with the browser. Drain that native frame before
      // allowing the test to advance time, even on a slow software GPU.
      return new Promise(resolve=>raf(()=>resolve()))
    }
    window.readyToTick=()=>pending.length>0
    window.tick=(ms,step=165)=>{
      while(ms>0){
        clock+=Math.min(ms,step)
        for(const fn of pending.splice(0))fn(clock)
        ms-=step
      }
    }
    window.resumeFrames=()=>{
      clock=0
      for(const fn of pending.splice(0))window.requestAnimationFrame(fn)
    }
  })
}
