// Build the Makers ZIP first. The real directory and relay run on loopback.
// Hold one sky request until after launch, then let one racer finish alone.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {chromium} from 'playwright-core'
import {unzipSync,strFromU8} from 'fflate'
import {createGameServer} from '../server/http.mjs'
import {homeAction} from './home-menu.mjs'

const files=unzipSync(await readFile('dist/lumen-makers.zip'))
const sky='assets/'+createHash('sha256').update(await readFile('src/assets/sky.webp')).digest('hex').slice(0,20)+'.webp'
assert.ok(files[sky])
const site=new URL('http://127.0.0.1'),origins=new Set()
const server=createGameServer({site,origins},strFromU8(files['index.html']),'dual')
server.service.listen(0,'127.0.0.1')
await once(server.service,'listening')
site.port=String(server.service.address().port)
origins.add(site.origin)
const room='#roomDialog[data-screen=room]',errors=[]
const handshake=[]
let browser,release,requested=0
const hold=new Promise(resolve=>{release=resolve})
async function driver(touch){
  const p=await browser.newPage({isMobile:touch,hasTouch:touch,deviceScaleFactor:touch&&!process.env.CI?3:.7,
    viewport:touch?{width:844,height:390}:{width:1024,height:576}})
  if(touch)await p.addInitScript(()=>{
    localStorage.setItem('lumen.controls.v1',JSON.stringify({
      southpaw:false,autoSpray:false,
      keys:{throttle:['KeyW','ArrowUp'],brake:['KeyS','ArrowDown'],left:['KeyA','ArrowLeft'],
        right:['KeyD','ArrowRight'],drift:['ShiftLeft','ShiftRight'],nitro:['KeyE','Space'],
        reset:['KeyR',''],pause:['Escape','']},
      layout:{ArrowLeft:{x:.1,y:.593,scale:1},ArrowRight:{x:.35,y:.572,scale:1},
        KeyS:{x:.742,y:.87,scale:1},ShiftLeft:{x:.881,y:.676,scale:1},
        spray:{x:.796,y:.455,scale:1.1},KeyE:{x:.868,y:.228,scale:1.1}}
    }))
  })
  p.on('pageerror',e=>errors.push(e.message))
  p.on('websocket',s=>{
    if(new URL(s.url()).host!==site.host)errors.push('external socket')
    if(!touch||!s.url().endsWith('/lumen/relay'))return
    s.on('framesent',({payload})=>{
      const msg=JSON.parse(payload.toString())
      if(msg.type==='join')handshake.push('relay')
      if(msg.packet?.t==='join')handshake.push('room')
    })
    s.on('framereceived',({payload})=>{
      if(JSON.parse(payload.toString()).type==='ready')handshake.push('ready')
    })
  })
  await p.addInitScript(()=>{
    window.RTCPeerConnection=window.webkitRTCPeerConnection=undefined
    // Approximate the slow fallback route. Leave browser and game clocks real.
    window.WebSocket=class extends WebSocket{
      send(data){
        if(!this.url.endsWith('/lumen/relay'))return super.send(data)
        setTimeout(()=>{if(this.readyState===WebSocket.OPEN)super.send(data)},370)
      }
    }
  })
  await p.route('**/*',async r=>{
    const u=new URL(r.request().url())
    if(u.origin!==site.origin){errors.push('unexpected request');return r.abort()}
    const key=u.pathname.slice(1)
    if(!key.startsWith('assets/'))return r.continue()
    if(touch&&key===sky){requested++;await hold}
    return r.fulfill({contentType:key.endsWith('.mp3')?'audio/mpeg':'image/webp',body:Buffer.from(files[key])})
  })
  await p.goto(site.origin+'/?lan=0')
  await homeAction(p,'#assist')
  await homeAction(p,'#friends')
  await p.waitForSelector('#roomQuick:enabled')
  await p.fill('#roomName',touch?'海风':'白帆')
  return p
}
async function rotate(p){
  const saved=()=>p.evaluate(()=>localStorage.getItem('lumen.controls.v1'))
  const before=await saved()
  await p.setViewportSize({width:390,height:844})
  await p.waitForSelector('#portrait:visible')
  await p.evaluate(()=>{
    const css=document.documentElement.style
    css.setProperty('--safe-left','47px')
    css.setProperty('--safe-right','47px')
    css.setProperty('--safe-bottom','21px')
    document.querySelector('#race').style.width='390px'
  })
  await p.setViewportSize({width:844,height:390})
  await p.waitForSelector('#portrait',{state:'hidden'})
  const driftX=()=>p.locator('#touch [data-key="ShiftLeft"]').evaluate(b=>b.getBoundingClientRect().x)
  await p.waitForFunction(()=>document.querySelector('#touch [data-key="ShiftLeft"]').getBoundingClientRect().x<350)
  assert.ok(await driftX()>230)
  // The containing block settles after the last window and visualViewport
  // events. No further user rotation or window.resize should be necessary.
  await p.evaluate(()=>document.querySelector('#race').style.removeProperty('width'))
  await p.waitForFunction(()=>document.querySelector('#touch [data-key="ShiftLeft"]').getBoundingClientRect().x>550,null,{timeout:3000})
  const buttons=await p.locator('#touch [data-key]').evaluateAll(bs=>bs.map(b=>{
    const {x,y,width:w,height:h}=b.getBoundingClientRect()
    return {key:b.dataset.key,x:x+w/2,y:y+h/2,r:w/2}
  }))
  assert.equal(buttons.length,6)
  for(const b of buttons){
    assert.equal(b.x<422,b.key.startsWith('Arrow'),b.key)
    assert.ok(b.x-b.r>=47&&b.x+b.r<=797&&b.y-b.r>0&&b.y+b.r<=369,b.key)
    for(const other of buttons)if(b!==other)assert.ok(Math.hypot(b.x-other.x,b.y-other.y)>=b.r+other.r)
  }
  assert.equal(await saved(),before)
  console.log('Recovered all six controls without another resize',buttons.map(b=>Math.round(b.x)))
}
try{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,
    args:['--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--disable-renderer-backgrounding',
      '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  const host=await driver(false)
  await host.click('#roomPublic')
  await host.waitForSelector(room)
  const guest=await driver(true),pair=[host,guest]
  const code=await host.innerText('#roomCopy strong')
  await guest.tap('#roomRefresh')
  const join=performance.now()
  await guest.tap('[data-join="'+code+'"]')
  await guest.waitForSelector(room)
  console.log('Joined public room in',Math.round(performance.now()-join),'ms')
  assert.deepEqual(handshake,['relay','room','ready'])
  assert.match(await guest.innerText('.room-lan'),/转发|中转/)
  await guest.locator('.room-slot.mine .room-state small').filter({hasText:/中转|备用/}).waitFor()
  await guest.tap('#roomReady:enabled')
  await Promise.all(pair.map(p=>p.locator('.room-slot:not(.empty) .room-thumb canvas').nth(1).waitFor()))
  await host.waitForSelector('#roomStart:enabled')
  assert.equal(requested,1,'preload starts in the lobby')
  const start=performance.now()
  await host.click('#roomStart')
  await Promise.all(pair.map(p=>p.waitForSelector('#race:visible',{timeout:15000})))
  console.log('Public relay race loaded with sky pending in',Math.round(performance.now()-start),'ms')
  release()
  await rotate(guest)
  await guest.waitForFunction(()=>Number(document.querySelector('#km').textContent)>80)
  await mkdir('.review',{recursive:true})
  await guest.screenshot({path:'.review/touch-relay.jpg',quality:90})
  assert.equal(requested,1)
  // Touch automatic throttle wins. The keyboard driver stays on the grid.
  await guest.locator('#tip').filter({hasText:'可继续驾驶'}).waitFor({timeout:140000})
  const finished=performance.now(),official=await guest.innerText('#time')
  await host.locator('#tip').filter({hasText:'首车已冲线'}).waitFor({timeout:3000})
  const brake=await guest.locator('[data-key="KeyS"]').boundingBox()
  const touch=await guest.context().newCDPSession(guest)
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:brake.x+brake.width/2,y:brake.y+brake.height/2}]})
  await guest.waitForFunction(()=>Number(document.querySelector('#km').textContent)<25,null,{timeout:4000})
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await guest.waitForFunction(()=>Number(document.querySelector('#km').textContent)>55,null,{timeout:4000})
  assert.equal(await guest.innerText('#time'),official)
  await guest.tap('#spectate')
  await guest.locator('#race.spectating #tip.cutoff').filter({hasText:'观战'}).waitFor({timeout:3000})
  assert.match(await guest.innerText('#tip'),/观战.*白帆/)
  assert.equal(await guest.isVisible('#touch [data-key="KeyS"]'),false)
  assert.equal(await guest.innerText('#km'),'0')
  assert.equal(await guest.innerText('#time'),official)
  if(!process.env.CI)await guest.screenshot({path:'.review/touch-spectate.jpg',quality:88})
  await guest.tap('#spectate')
  await guest.waitForSelector('#race:not(.spectating) #touch [data-key="KeyS"]')
  await guest.locator('#tip').filter({hasText:'可继续驾驶'}).waitFor({timeout:3000})
  await guest.waitForFunction(()=>Number(document.querySelector('#km').textContent)>30)
  assert.equal(await guest.locator('#touch [data-key]:visible').count(),6)
  assert.equal(await guest.innerText('#time'),official)
  await Promise.all(pair.map(p=>p.waitForSelector('#resultBack',{state:'attached',timeout:14000})))
  const seconds=(performance.now()-finished)/1000
  assert.ok(seconds>8&&seconds<13,'expected ten seconds, observed '+seconds)
  for(const p of pair)assert.deepEqual(await p.locator('.result-body .result-time').allTextContents(),[official,'未完赛'])
  await host.click('#resultAgain')
  await host.waitForSelector('#roomStart[data-rematch]:enabled')
  await guest.tap('#resultAgain')
  await Promise.all(pair.map(p=>p.waitForSelector('#race:visible',{timeout:15000})))
  assert.equal(await guest.isVisible('#spectate'),false)
  assert.equal(await guest.isVisible('#tip.cutoff'),false)
  assert.equal(requested,1)
  assert.deepEqual(errors,[])
  console.log('Brake and throttle after finish, fixed time',official,'and identical results after',seconds.toFixed(2),'seconds')
}finally{
  release()
  await browser?.close()
  server.close()
}
