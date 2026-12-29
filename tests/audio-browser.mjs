import {homeAction} from './home-menu.mjs'
// Run after npm run verify. Exercise both the offline data URLs and the
// split-site deployment in Chrome, without exposing the game to the network.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {chromium} from 'playwright-core'
import {freezeAtCountdown,installClock} from './race-clock.mjs'

const standalone=new URL('../dist/逐光环线.html',import.meta.url)
const site='https://race.test/'
const assets=unzipSync(await readFile(new URL('../dist/lumen-makers.zip',import.meta.url)))
const browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,
  args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
const faults=[]

// Passive taps on the two real output gains. Do not replace the decoder,
// scheduling, playback clock or the browser's user activation policy.
function monitor(){
  const outputs=[],tracks=[],levels=new WeakMap(),targets=new WeakMap()
  const setTarget=AudioParam.prototype.setTargetAtTime
  AudioParam.prototype.setTargetAtTime=function(value,...args){
    targets.set(this,value)
    return setTarget.call(this,value,...args)
  }
  const connect=AudioNode.prototype.connect,start=AudioBufferSourceNode.prototype.start
  AudioNode.prototype.connect=function(dest,...args){
    if(dest===this.context.destination){
      const meter=this.context.createAnalyser()
      meter.fftSize=4096
      connect.call(this,meter)
      outputs.push({master:this,meter})
    }
    if(this instanceof AudioBufferSourceNode)levels.set(this,dest)
    return connect.call(this,dest,...args)
  }
  AudioBufferSourceNode.prototype.start=function(...args){
    if(this.loop&&this.buffer.duration>10){
      const item={node:this,ended:false}
      this.addEventListener('ended',()=>item.ended=true)
      tracks.push(item)
    }
    return start.apply(this,args)
  }
  window.mixState=()=>{
    const buses=outputs.map(({master,meter})=>{
      const data=new Float32Array(meter.fftSize)
      meter.getFloatTimeDomainData(data)
      const rms=Math.sqrt(data.reduce((n,x)=>n+x*x,0)/data.length)
      return {rms,gain:master.gain.value,target:targets.get(master.gain)}
    })
    const active=tracks.filter(t=>!t.ended)
    return {buses,audioTime:outputs[0]?.master.context.currentTime,count:tracks.length,live:active.length,
      duration:active.at(-1)?.node.buffer.duration,
      envelope:active.length?levels.get(active.at(-1).node).gain.value:0}
  }
}

async function check(mobile){
  const p=await browser.newPage({viewport:mobile?{width:844,height:390}:{width:1280,height:720},
    deviceScaleFactor:process.env.CI?.5:1,isMobile:mobile,hasTouch:mobile})
  p.on('pageerror',e=>faults.push(e.message))
  p.setDefaultTimeout(15000)
  const tracks=[]
  await p.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.protocol==='file:'||url.protocol==='data:')return route.continue()
    if(mobile&&url.origin+'/'===site){
      const name=url.pathname.slice(1)||'index.html',body=assets[name]
      if(body){
        const ext=name.split('.').pop()
        if(ext==='mp3')tracks.push(name)
        return route.fulfill({contentType:ext==='mp3'?'audio/mpeg':ext==='html'?'text/html; charset=utf-8':'image/'+ext,body:Buffer.from(body)})
      }
    }
    faults.push(url.pathname)
    return route.abort()
  })
  await p.addInitScript(monitor)
  await installClock(p)
  const click=q=>mobile?p.tap(q):p.click(q)
  const state=()=>p.evaluate(()=>window.mixState())
  const wait=fn=>p.waitForFunction(fn,null,{polling:50})
  // The animation clock is accelerated, but Web Audio runs in real time.
  // Sample the engine on distinct audio frames so a 180 ms upshift cannot
  // leave the final control sample frozen at its quietest point.
  const advanceAudio=async ms=>{
    const target=(await state()).audioTime+ms/1000
    await p.waitForFunction(t=>window.mixState().audioTime>=t,target,{polling:20})
    await p.evaluate(n=>window.tick(n,n),ms)
  }
  const toggle=key=>click('[data-audio='+key+']')
  const on=key=>p.getAttribute('[data-audio='+key+']','aria-checked')
  const photo=async name=>{
    if(process.env.AUDIO_SHOTS)await p.screenshot({path:process.env.AUDIO_SHOTS+'-'+name+'.jpg',quality:92})
  }
  try{
    await p.goto(mobile?site:standalone.href)
    await p.waitForSelector('#audio')
    assert.equal((await state()).buses.length,0)
    if(mobile){
      await p.evaluate(()=>localStorage.setItem('lumen.harbor.options.v2',JSON.stringify({muted:true})))
      await p.reload()
    }
    await click('#audio')
    assert.equal(await on('music'),mobile?'false':'true')
    if(mobile){
      assert.deepEqual(tracks,[])
      await toggle('music')
      assert.equal(await on('effects'),'false')
      await toggle('effects')
    }
    await wait(()=>window.mixState().buses[1]?.rms>.005)
    assert.ok(Math.abs((await state()).duration-30)<.001)
    await photo(mobile?'touch':'desktop')
    // Test a real swipe over the range and keyboard navigation on desktop.
    const slider=p.locator('#musicVolume')
    if(mobile){
      const box=await slider.boundingBox(),cdp=await p.context().newCDPSession(p)
      const drag=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x:box.x+box.width*x,y:box.y+box.height/2}]:[]})
      await drag('touchStart',.4)
      await drag('touchMove',.55)
      await drag('touchEnd')
    }else{
      await slider.press('Home')
      await wait(()=>window.mixState().buses[1].rms<.0001)
      await slider.press('End')
      await slider.press('ArrowLeft')
      assert.equal(await slider.inputValue(),'99')
      await slider.fill('44')
    }
    const level=Number(await slider.inputValue())
    if(mobile)assert.ok(level>=50&&level<65,'swiping must change the 40% default')
    else assert.equal(level,44)
    await p.locator('#effectsVolume').fill('73')
    await toggle('effects')
    assert.equal(await on('music'),'true')
    await wait(()=>window.mixState().buses[0].rms<.0001&&window.mixState().buses[1].rms>.005)
    await toggle('done')
    await p.reload()
    await click('#audio')
    assert.equal(await on('effects'),'false')
    assert.equal(await slider.inputValue(),String(level))
    assert.equal(await p.locator('#effectsVolume').inputValue(),'73')
    await toggle('effects')
    // A silent bus can stop rendering before its last gain ramp completes.
    assert.ok(Math.abs((await state()).buses[0].target-.4015)<1e-5)
    await toggle('music')
    await wait(()=>window.mixState().buses[1].rms<.0001&&window.mixState().buses[1].target===0)
    assert.ok((await state()).buses[0].target>.39)
    await toggle('music')
    // Restore the factory mix for the on-track measurements.
    await slider.fill('40')
    await p.locator('#effectsVolume').fill('100')
    if(mobile)await toggle('done')
    else await p.keyboard.press('Escape')
    await wait(()=>window.mixState().live===1&&window.mixState().buses[1].rms>.005)
    const before=(await state()).count
    await click('#chooseCar')
    await click('#carConfirm')
    assert.equal((await state()).count,before,'garage must not restart the music')
    await homeAction(p,'#assist')
    await freezeAtCountdown(p)
    await click('#start')
    await p.waitForSelector('#race:visible',{timeout:45000})
    await p.evaluate(()=>window.freeze())
    await wait(()=>window.readyToTick())
    await wait(()=>Math.abs(window.mixState().duration-38.4)<.001&&window.mixState().live===1)
    if(!mobile)await p.keyboard.down('ArrowUp')
    await p.evaluate(()=>window.tick(6600,165))
    await wait(()=>window.mixState().envelope>.18&&window.mixState().buses[0].rms>.003)
    await p.evaluate(()=>window.tick(980,165))
    for(let i=0;i<5;i++)await advanceAudio(80)
    await wait(()=>window.mixState().buses[0].rms>.014&&window.mixState().buses[1].rms>.001)
    const running=await state()
    assert.ok(Math.abs(running.buses[0].gain-.55)<.001)
    let touch
    if(mobile){
      touch=await p.context().newCDPSession(p)
      const points=[]
      for(const key of ['ArrowRight','ShiftLeft']){
        const b=await p.locator('[data-key="'+key+'"]').boundingBox()
        points.push({id:points.length+1,x:b.x+b.width/2,y:b.y+b.height/2})
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points})
      }
    }else{
      await p.keyboard.down('ArrowRight')
      await p.keyboard.down('Shift')
    }
    await p.evaluate(()=>window.tick(1330,165))
    assert.match(await p.textContent('#pop'),/保持漂移/)
    await wait(()=>window.mixState().envelope<.125)
    await advanceAudio(40)
    await wait(()=>window.mixState().buses[0].rms>.018)
    const sliding=await state()
    assert.ok(sliding.buses[0].rms>sliding.buses[1].rms,'tyres and engine must stay above the music')
    console.log('Drift',sliding)
    if(touch)await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    else for(const key of ['Shift','ArrowRight','ArrowUp'])await p.keyboard.up(key)
    await click('#pauseRace')
    await p.evaluate(()=>window.resumeFrames())
    await wait(()=>window.mixState().live===0)
    await p.locator('#choices button').filter({hasText:'声音设置'}).click()
    await wait(()=>Math.abs(window.mixState().duration-38.4)<.001)
    await photo(mobile?'touch-paused':'paused')
    await toggle('close')
    await p.locator('#choices button').filter({hasText:'回大厅'}).click()
    await wait(()=>Math.abs(window.mixState().duration-30)<.001&&window.mixState().live===1)
    await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
    await wait(()=>window.mixState().live===0&&window.mixState().buses[1].rms<.0001)
    await p.evaluate(()=>window.dispatchEvent(new Event('pageshow')))
    await wait(()=>window.mixState().buses[1].rms>.005)
    assert.equal(tracks.length,mobile?3:0,'expected one lobby load per visit and one race load')
    console.log(mobile?'Makers touch':'Offline keyboard','lobby, garage, race and pause passed',running)
  }catch(error){
    console.error(await state().catch(()=>null),faults.slice(0,4))
    await photo(mobile?'touch-error':'error').catch(()=>{})
    throw error
  }finally{await p.close()}
}
try{
  await check(false)
  await check(true)
  assert.deepEqual(faults,[])
}finally{await browser.close()}
