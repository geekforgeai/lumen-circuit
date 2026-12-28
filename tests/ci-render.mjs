// Shared Linux runners draw each race in software. Leave CPU time between
// WebGL frames for the other drivers and the 50 ms network pulse. Preserve
// wall time, browser timestamps, input sampling, sockets and HUD assertions.
export async function paceSoftwareFrames(page){
  if(!process.env.CI)return
  await page.addInitScript(()=>{
    const frame=window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame=callback=>{
      if(document.getElementById('race')?.hidden!==false)return frame(callback)
      return frame(()=>setTimeout(()=>frame(callback),85))
    }
  })
}
