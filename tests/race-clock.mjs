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
  // As in tests/browser.mjs, advance only animation timestamps. All inputs,
  // verification requests, server clocks and renderer calls remain real.
  await p.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window),pending=[]
    let clock=0
    window.requestAnimationFrame=fn=>clock?pending.push(fn):raf(t=>clock?pending.push(fn):fn(t))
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
