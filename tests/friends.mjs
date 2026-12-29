import {homeAction} from './home-menu.mjs'
// Real LAN WebSocket and WebRTC races. No public signalling or clock overrides.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {chromium} from 'playwright-core'
import {attachSignal,createLanDirectory} from '../signal.mjs'
import {paceSoftwareFrames} from './ci-render.mjs'

const html=await readFile(new URL('../dist/逐光环线.html',import.meta.url))
const directory=createLanDirectory()
const service=createServer((req,res)=>{
  if(directory(req,res))return
  if(!['/?lan=1','/?lan=rtc'].includes(req.url))return res.writeHead(404).end()
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
  res.end(html)
})
const stop=attachSignal(service)
service.listen(0,'127.0.0.1')
await once(service,'listening')
let url
const faults=[]
let browser
async function driver(mobile){
  const page=await browser.newPage({
    viewport:mobile?{width:844,height:390}:{width:1152,height:648},
    deviceScaleFactor:process.env.CI?0.3:1,hasTouch:mobile,isMobile:mobile,
  })
  page.setDefaultTimeout(18000)
  await paceSoftwareFrames(page)
  await page.addInitScript(()=>{
    const getContext=HTMLCanvasElement.prototype.getContext
    window.raceContexts=0
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      if(this.id==='world'&&type==='webgl2')window.raceContexts++
      return getContext.call(this,type,...args)
    }
  })
  // Observe the guest's real data channel so we can force one interrupted
  // stream without taking down the signalling server or replacing the clock.
  if(url.endsWith('lan=1'))await page.addInitScript(()=>{
    window.RTCPeerConnection=undefined
    window.WebSocket=class extends WebSocket{
      constructor(...args){super(...args);window.friendChannel=this}
    }
  })
  else if(mobile)await page.addInitScript(()=>{
    const original=RTCPeerConnection.prototype.createDataChannel
    RTCPeerConnection.prototype.createDataChannel=function(...args){
      window.friendChannel=original.apply(this,args)
      return window.friendChannel
    }
  })
  page.on('console',m=>{if(m.type()==='error')faults.push(m.text().slice(0,300))})
  page.on('pageerror',e=>faults.push(e.message))
  page.on('websocket',s=>{if(new URL(s.url()).host!==new URL(url).host)faults.push('non-local signalling')})
  return page
}
const room='#roomDialog[data-screen="room"]'
const member='.room-slot:not(.empty)'
const rival='#map [data-racer]:visible'
const match=(p,s,re)=>p.locator(s).filter({hasText:re}).waitFor()
const option=(p,text)=>p.locator('#choices button').filter({hasText:text})

async function invitation(page){
  const code=await page.textContent('#roomCopy strong')
  assert.match(code,/^\d{6}$/)
  await page.click('#roomQR')
  await page.waitForFunction(()=>document.querySelector('#roomScan[open] img')?.naturalWidth>0)
  await page.click('#roomScanClose')
  // Exercise the copy fallback without needing access to the system clipboard.
  await page.context().grantPermissions([],{origin:new URL(url).origin})
  await page.click('#roomInvite')
  const field=page.locator('.room-prompt input')
  await field.waitFor()
  const link=await field.inputValue()
  assert.equal(link,url+'#room='+code)
  await page.click('#roomKeep')
  return {code,link}
}

async function makeRoom(h,g){
  await h.goto(url)
  await homeAction(h,'#friends')
  await h.fill('#roomName','蓝鲸')
  await h.click('#roomHost')
  await h.waitForSelector(room)
  assert.ok(await h.isDisabled('#roomStart'),'no solo start')
  const {code,link}=await invitation(h)
  await g.goto(link)
  await g.waitForSelector('#roomCode')
  await g.tap('#roomLeave')
  await g.waitForSelector('#turntable.displayed')
  await g.goto(link)
  await g.waitForSelector('#roomCode')
  assert.equal(await g.inputValue('#roomCode'),code)
  await g.fill('#roomName','海星')
  await g.tap('#roomJoin')
  await g.waitForSelector(room)
  for(const p of [h,g]){
    await match(p,member,'蓝鲸')
    await match(p,member,'海星')
    assert.equal(await p.locator(member).count(),2)
    assert.equal(await p.textContent('#roomCopy strong'),code)
  }
  assert.ok(await g.isHidden('#roomStart'))
  assert.ok(await h.isDisabled('#roomStart'),'guest is not ready')
  await g.tap('#roomCar')
  await g.tap('#showFleet')
  await g.tap('[data-car="35"]')
  await g.tap('#customize')
  await g.tap('[data-choice="3"]')
  await g.tap('#kitSave')
  await match(h,member,'岩熊 35')
  await g.tap('#roomReady')
  await h.waitForSelector('#roomStart:enabled')
  const course=await h.textContent('.room-route h3')
  const relay=url.endsWith('lan=1')
  if(relay)for(let i=0;i<3;i++)await h.click('#roomPrev')
  else await h.click('#roomNext')
  const next=await h.textContent('.room-route h3')
  assert.notEqual(course,next)
  assert.equal(next,relay?'云海天梯':'风机岬')
  await match(g,'.room-route h3',next)
  await g.waitForSelector('#roomReady[aria-pressed="false"]')
  assert.ok(await h.isDisabled('#roomStart'),'track change cancels readiness')
  await h.click('[data-room-laps="1"]')
  await match(g,'.room-guest-laps',/1\s*圈/)
}

async function start(h,g){
  await g.tap('#roomReady')
  // The countdown is on the host's clock. Two software WebGL contexts can
  // block Playwright's visible-element polling longer than the countdown.
  // Observe both HUDs before starting and retain evidence for this round only.
  await Promise.all([h,g].map(p=>p.evaluate(()=>{
    const count=document.querySelector('#count')
    window.startDigit=''
    const observer=new MutationObserver(()=>{
      if(document.querySelector('#race').hidden || !/^[123]$/.test(count.textContent))return
      window.startDigit=count.textContent
      observer.disconnect()
    })
    observer.observe(count,{childList:true,subtree:true,characterData:true})
  })))
  await h.click('#roomStart')
  await Promise.all([h,g].map(async p=>{
    await p.waitForSelector('#race',{timeout:35000})
    assert.match(await p.evaluate(()=>window.startDigit),/^[123]$/)
    await match(p,'#position',/[12]\s*\/\s*2/)
    await match(p,'#lap',/1\s*\/\s*1/)
    await p.locator(rival).waitFor()
  }))
}

async function drive(h,g){
  await h.bringToFront()
  await h.keyboard.down('ArrowUp')
  // Drive both cars long enough for the *opponent* to move on each minimap.
  const moving=async p=>{
    const dot=p.locator(rival)
    const start=await dot.evaluate(d=>[d.cx.baseVal.value,d.cy.baseVal.value])
    await p.waitForFunction(([x,y])=>{
      const d=Array.from(document.querySelectorAll('#map [data-racer]')).find(el=>el.getClientRects().length)
      return d && Math.hypot(d.cx.baseVal.value-x,d.cy.baseVal.value-y)>1 &&
        Number(document.querySelector('#km').textContent)>35
    },start,{timeout:30000,polling:100})
    assert.equal(await p.locator(rival).count(),1)
  }
  try{
    await Promise.all([moving(h),moving(g)])
  }catch(error){
    for(const p of [h,g])console.error(p===h?'host':'guest',await p.evaluate(()=>({
      hidden:document.hidden, hud:['time','km','compare','count','position','tip'].map(k=>document.getElementById(k)?.textContent),
      dots:Array.from(document.querySelectorAll('#map [data-racer]')).filter(el=>el.getClientRects().length)
        .map(el=>[el.cx.baseVal.value,el.cy.baseVal.value])
    })),faults)
    throw error
  }
  await h.keyboard.up('ArrowUp')
  await h.click('#pauseRace')
  await option(h,'继续比赛').waitFor()
  const previous=await g.textContent('#time')
  await g.waitForFunction(last=>document.querySelector('#time').textContent!==last,previous)
  assert.ok(await g.isHidden('#overlay'),'the guest must keep driving while the host opens the menu')
  await option(h,'继续比赛').click()
  await g.evaluate(()=>{window.lostChannel=window.friendChannel;window.lostChannel.close()})
  await g.waitForFunction(()=>window.lostChannel!==window.friendChannel && ['open',1].includes(window.friendChannel.readyState) &&
    document.querySelector('#compare').textContent.includes('ms'))
  await h.locator(rival).waitFor()
  await g.waitForFunction(()=>Number(document.querySelector('#km').textContent)>35)
}

async function retire(h,g,dropAtFinish=false){
  await g.tap('#pauseRace')
  await option(g,'退出比赛').tap()
  await h.click('#pauseRace')
  if(dropAtFinish){
    await g.getByText(/已退赛 · 等待结算/).waitFor({state:'attached'})
    await g.evaluate(()=>window.friendChannel.close())
    await match(h,'#compare','车手掉线')
  }
  await option(h,'退出比赛').click()
  for(const p of [h,g]){
    await option(p,'返回房间').waitFor()
    await match(p,'#content','蓝鲸')
    await match(p,'#content','海星')
  }
  await option(h,'返回房间').click()
  await option(g,'返回房间').tap()
  await Promise.all([h,g].map(p=>p.waitForSelector(room)))
  assert.ok(await h.isDisabled('#roomStart'),'a rematch needs fresh consent')
}

try{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,
    args:['--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--disable-renderer-backgrounding',
      '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  for(const mode of ['1','rtc']){
    url='http://127.0.0.1:'+service.address().port+'/?lan='+mode
    const h=await driver(false),g=await driver(true)
    console.log('Opening two drivers via '+(mode==='1'?'LAN relay':'WebRTC'))
    await makeRoom(h,g)
    await start(h,g)
    await drive(h,g)
    await retire(h,g)
    await start(h,g)
    for(const p of [h,g])assert.equal(await p.evaluate(()=>window.raceContexts),1,'same grid reuses the scene')
    await retire(h,g,true)
    await h.click('#roomLeave')
    await h.click('#roomDisband')
    await Promise.all([h,g].map(p=>p.waitForSelector(room,{state:'hidden'})))
    // The invitation entered the room before the first lobby frame.
    // The selected car must render even if the room is detached on exit.
    if(await g.isVisible('#roomLeave'))await g.tap('#roomLeave')
    await g.waitForSelector('#turntable.displayed')
    assert.match(await g.innerText('#carBadge'),/岩熊 35/)
    assert.ok(await g.locator('#lobbyCar').evaluate(c=>c.width>300))
    assert.deepEqual(faults,[])
    await Promise.all([h.close(),g.close()])
    console.log('friends verified via '+(mode==='1'?'relay':'WebRTC')+': desktop + touch, QR, invite, lobby, live race, reconnection, results, rematch and disband')
  }
}finally{
  await browser?.close()
  stop()
  service.close()
}
