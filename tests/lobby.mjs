import {homeAction} from './home-menu.mjs'
// Exercise the production HTTP + WebSocket listener via isolated browser contexts.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'

const site=new URL('http://127.0.0.1'),origins=new Set()
const server=createGameServer({site,origins},await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8'))
server.service.listen(0,'127.0.0.1')
await once(server.service,'listening')
site.port=String(server.service.address().port)
origins.add(site.origin)

const room='#roomDialog[data-screen="room"]'
const member='.room-slot:not(.empty)'
const faults=[]
let browser
async function player(name,touch=false){
  const page=await browser.newPage({
    hasTouch:touch,isMobile:touch,deviceScaleFactor:process.env.CI?0.4:0.75,
    viewport:touch?{width:844,height:390}:{width:1280,height:720}
  })
  page.setDefaultTimeout(20000)
  page.on('console',m=>{if(m.type()==='error')faults.push(m.text().slice(0,200))})
  page.on('pageerror',e=>faults.push(e.message))
  page.on('request',req=>{if(req.url().startsWith('http')&&new URL(req.url()).origin!==site.origin)faults.push('unexpected external request')})
  page.on('websocket',ws=>{if(ws.url()!=='ws://'+site.host+'/lumen/relay')faults.push('unexpected WebSocket')})
  await page.addInitScript(()=>{
    window.roomCopies=0
    const draw=CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage=function(source,...rest){
      const result=draw.call(this,source,...rest)
      if(source instanceof HTMLCanvasElement&&source.matches('.room-thumb canvas[data-livery]'))window.roomCopies++
      return result
    }
  })
  await page.goto(site.href)
  await homeAction(page,'#friends')
  await page.waitForSelector('#roomQuick:enabled')
  await page.fill('#roomName',name)
  return page
}

async function grid(p,n){
  await p.waitForSelector(room)
  await p.locator(member).nth(n-1).waitFor()
  assert.equal(await p.locator(member).count(),n)
}
async function reenter(p){
  await p.click('#roomLeave')
  await homeAction(p,'#friends')
  await p.waitForSelector('#roomQuick:enabled')
}
try{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,
    args:['--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--disable-renderer-backgrounding',
      '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  const h=await player('蓝鲸')
  await h.click('#roomHost')
  await grid(h,1)
  const g=await player('小鸥',true)
  assert.equal(await g.locator('[data-join]').count(),0,'a private room may never appear in the list')
  await reenter(h)
  await h.click('#roomPublic')
  await grid(h,1)
  const code=await h.textContent('#roomCopy strong')
  await g.tap('#roomRefresh')
  const listing=g.locator('[data-join="'+code+'"]')
  await listing.waitFor()
  assert.match(await listing.textContent(),/蓝鲸/)
  assert.equal(await g.inputValue('#roomName'),'小鸥')
  await listing.tap()
  await Promise.all([h,g].map(p=>grid(p,2)))
  // Isolate startup/garage rendering from the simultaneous join on CI's
  // shared software GPU. All four players still click Join together.
  const others=[]
  for(const name of ['云','雨','星','雪'])others.push(await player(name))
  await Promise.all(others.map(p=>p.click('[data-join="'+code+'"]')))
  await Promise.all([h,g,...others].map(p=>grid(p,6)))
  await Promise.all([h,g,...others].map(async p=>{
    const cars=p.locator('.room-slot:not(.empty) .room-thumb canvas')
    await cars.nth(5).waitFor()
    const liveries=await cars.evaluateAll(cs=>cs.map(c=>c.dataset.livery))
    assert.ok(liveries.length===6&&liveries.every(Boolean)&&new Set(liveries).size===1)
    assert.ok(await p.evaluate(()=>window.roomCopies>=5),'five identical cars should reuse a mounted preview')
  }))
  await Promise.all(others.map(p=>p.close()))
  await h.click('#roomLeave')
  await h.click('#roomDisband')
  await g.waitForSelector('#roomQuick:enabled')
  await g.waitForSelector('[data-join]',{state:'detached'})
  console.log('Verified private room isolation, published room, six drivers and removal on disband.')

  await homeAction(h,'#friends')
  await h.waitForSelector('#roomQuick:enabled')
  await h.selectOption('#roomQuickCourse','bridge')
  await g.selectOption('#roomQuickCourse','cape')
  await h.click('#roomQuick')
  await g.tap('#roomQuick')
  await g.locator('.match-elapsed span').filter({hasText:/2 人/}).waitFor()
  await g.tap('#roomCancel')
  await h.locator('.match-elapsed span').filter({hasText:/1 人/}).waitFor()
  await h.click('#roomCancel')
  await h.waitForSelector('#roomQuick:enabled')
  await g.selectOption('#roomQuickCourse','any')
  // Lose the host of a three-person grid before the start. The two guests
  // must form a fresh group without re-entering either queue manually.
  const lead=await player('先行者')
  await lead.selectOption('#roomQuickCourse','bridge')
  await lead.click('#roomQuick')
  await lead.locator('.match-elapsed span').filter({hasText:/1 人/}).waitFor()
  await h.click('#roomQuick')
  await g.tap('#roomQuick')
  await Promise.all([lead,h,g].map(p=>grid(p,3)))
  await lead.close()
  await Promise.all([h,g].map(async p=>{
    await p.waitForFunction(()=>document.querySelector('#roomDialog')?.dataset.screen==='room' &&
      document.querySelectorAll('.room-slot:not(.empty)').length===2 &&
      !document.querySelector('.room-grid').textContent.includes('先行者'),null,{timeout:30000})
    await grid(p,2)
    assert.equal(await p.textContent('.room-route h3'),'星潮大桥')
    assert.ok(await p.isHidden('#roomReady'))
    await p.waitForSelector('#race',{timeout:55000})
    await p.locator('#lap').filter({hasText:'快速匹配'}).waitFor()
    await p.locator('#map [data-racer]:visible').waitFor()
  }))
  const exit=async p=>{
    await p.click('#pauseRace')
    await p.locator('#choices button').filter({hasText:'退出比赛'}).click()
  }
  await exit(g)
  await exit(h)
  for(const p of [h,g])await p.locator('#choices button').filter({hasText:'返回大厅'}).waitFor()
  for(const p of [h,g]){
    await p.locator('#choices button').filter({hasText:'返回大厅'}).click()
    await p.waitForSelector('#roomQuick:enabled')
  }
  console.log('Verified track filter, cancellation, automatic grid, synced quick race and return to lobby.')
  assert.deepEqual(faults,[])
}catch(error){
  for(const page of browser?.contexts().flatMap(c=>c.pages())??[]){
    console.error((await page.locator('body').innerText({timeout:1500}).catch(()=>'' )).slice(-300))
  }
  console.error(faults)
  throw error
}finally{
  await browser?.close()
  server.close()
}
