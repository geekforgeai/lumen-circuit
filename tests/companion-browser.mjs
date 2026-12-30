import {homeAction} from './home-menu.mjs'
// A LAN desktop with no WebRTC can host a normal direct guest through a
// paired phone. The guest runs in a second Chrome process on a static origin.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {chromium} from 'playwright-core'
import {WebSocket} from 'ws'
import {attachSignal,createLanDirectory} from '../signal.mjs'
import {paceSoftwareFrames} from './ci-render.mjs'

const html=await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8')
assert.doesNotMatch(html,/<meta name="lumen-(?:server|relay)"/)
const directory=createLanDirectory()
function site(lan){
  return createServer((req,res)=>{
    if(lan&&directory(req,res))return
    if(req.url!==(lan?'/?lan=1':'/?lan=0'))return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
    res.end(html)
  })
}
const local=site(true),remote=site(false),signal=createServer()
const stopLocal=attachSignal(local),stopSignal=attachSignal(signal)
const origin=service=>'http://127.0.0.1:'+service.address().port
const room='#roomDialog[data-screen="room"]'
const member='.room-slot:not(.empty)'
const option=(p,text)=>p.locator('#choices button').filter({hasText:text})
const errors=[]
const browsers=[]
async function chrome(){
  const browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,
    args:['--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--disable-renderer-backgrounding',
      '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  browsers.push(browser)
  return browser
}

async function client(browser,role){
  const mobile=role==='phone'
  const base=origin(role==='guest'?remote:local)
  const page=await browser.newPage({hasTouch:mobile,isMobile:mobile,deviceScaleFactor:process.env.CI?0.3:0.65,
    viewport:mobile?{width:390,height:844}:{width:1152,height:648}})
  page.setDefaultTimeout(20000)
  if(!mobile)await paceSoftwareFrames(page)
  page.on('pageerror',e=>errors.push(role+': '+e.message))
  await page.route('**/*',route=>{
    if(new URL(route.request().url()).origin===base)return route.continue()
    errors.push(role+' made an unexpected external request')
    return route.abort()
  })
  // Only the phone and guest may contact the public signalling service.
  // Mirror that protocol on a separate loopback server, outside the LAN.
  await page.routeWebSocket(/^wss:\/\//,route=>{
    if(role==='desktop'){
      errors.push('The desktop attempted direct signalling')
      return route.close()
    }
    const id=new URL(route.url()).searchParams.get('id')
    const url=origin(signal).replace(/^http/,'ws')+'/lumen/peerjs?key=peerjs&id='+encodeURIComponent(id)
    const socket=new WebSocket(url,{origin:origin(signal)})
    socket.on('message',data=>route.send(data.toString()))
    socket.on('error',e=>errors.push(e.message))
    socket.on('close',()=>route.close().catch(()=>{}))
    route.onMessage(data=>{if(socket.readyState===WebSocket.OPEN)socket.send(data)})
    route.onClose(()=>socket.close())
  })
  await page.addInitScript(role=>{
    if(role==='desktop'){
      window.RTCPeerConnection=window.webkitRTCPeerConnection=undefined
      return
    }
    window.RTCPeerConnection=class extends RTCPeerConnection{
      constructor(config){super({...config,iceServers:[]})}
    }
    // Observe real data channel activity without retaining invitations or packets.
    window.rtcSent=0
    const send=RTCDataChannel.prototype.send
    RTCDataChannel.prototype.send=function(data){
      const result=send.call(this,data)
      window.rtcSent++
      return result
    }
  },role)
  return page
}

async function pair(h,phone){
  await h.goto(origin(local)+'/?lan=1#lobby')
  assert.equal(await h.evaluate(()=>typeof RTCPeerConnection),'undefined')
  await h.click('#roomPair')
  const anchor=h.locator('#companionLink[href*="#companion="]')
  await anchor.waitFor({state:'attached'})
  await h.waitForFunction(()=>document.querySelector('#companionLink img')?.naturalWidth>0)
  const link=new URL(await anchor.evaluate(a=>a.href))
  assert.equal(link.origin,origin(local))
  assert.equal(link.pathname+link.search,'/?lan=1')
  assert.ok(/^#companion=[a-f0-9]{32}$/.test(link.hash),'expected a one-time pairing link')
  await phone.goto(link.href)
  await phone.waitForSelector('#companionConfirm:enabled')
  assert.ok(await phone.evaluate(()=>location.hash===''),'the pairing key must be cleared from phone history')
  assert.equal(await h.locator('#pairStatus').filter({hasText:'已连接'}).count(),0)
  await phone.tap('#companionConfirm')
  await h.locator('#pairStatus').filter({hasText:'已连接'}).waitFor()
  assert.equal(await anchor.count(),0,'the desktop must discard a used pairing link')
  await h.click('#pairClose')
  await h.waitForSelector('#roomHost:enabled')
  assert.ok(await h.isDisabled('#roomQuick')&&await h.isDisabled('#roomPublic'))
}

async function gridPosition(p){
  await p.waitForSelector('#race',{timeout:45000})
  await p.locator('#position').filter({hasText:/[12]\s*\/\s*2/}).waitFor()
  const rival=p.locator('#map [data-racer]:visible')
  return rival.evaluate(d=>[d.cx.baseVal.value,d.cy.baseVal.value])
}

async function driving(...players){
  // Wait for both initial positions. Releasing the first driver's key as
  // soon as its own check passes can strand the other at a static marker.
  const starts=await Promise.all(players.map(gridPosition))
  try{
    await Promise.all(players.map(p=>p.keyboard.down('ArrowUp')))
    await Promise.all(players.map((p,i)=>p.waitForFunction(([x,y])=>{
      const d=Array.from(document.querySelectorAll('#map [data-racer]')).find(el=>el.getClientRects().length)
      return d&&Math.hypot(d.cx.baseVal.value-x,d.cy.baseVal.value-y)>1&&
        Number(document.querySelector('#km').textContent)>35
    },starts[i],{timeout:30000,polling:100})))
  }finally{await Promise.all(players.map(p=>p.keyboard.up('ArrowUp')))}
  for(const p of players)assert.equal(await p.locator('#map [data-racer]:visible').count(),1)
}

async function race(h,phone,g){
  await h.fill('#roomName','蓝鲸')
  await h.click('#roomHost')
  await h.waitForSelector(room)
  await h.locator(member).filter({hasText:'蓝鲸'}).waitFor()
  assert.equal(await h.locator(member).count(),1,'the paired phone must not take a seat')
  assert.ok(await h.isDisabled('#roomStart'))
  const code=await h.textContent('#roomCopy strong')
  assert.match(code,/^\d{6}$/)
  await g.goto(origin(remote)+'/?lan=0')
  await homeAction(g,'#friends')
  await g.fill('#roomName','海星')
  assert.ok(await g.isHidden('#roomPair'))
  await g.fill('#roomCode',code)
  await g.click('#roomJoin')
  for(const p of [h,g]){
    await p.waitForSelector(room)
    for(const name of ['蓝鲸','海星'])await p.locator(member).filter({hasText:name}).waitFor()
    assert.equal(await p.locator(member).count(),2)
    assert.match(await p.locator(member+':not(.owner) .room-state small').innerText(),/直连/)
  }
  assert.ok(await h.isDisabled('#roomStart'))
  await g.click('#roomReady')
  const sent=()=>Promise.all([phone,g].map(p=>p.evaluate(()=>window.rtcSent)))
  const before=await sent()
  await h.click('#roomStart:enabled')
  await driving(h,g)
  assert.ok((await sent()).every((n,i)=>n>before[i]),'both RTC endpoints must send during the race')
  assert.ok(await phone.isHidden('#race'))
  assert.ok(await phone.isVisible('#phoneAssist[open]'))
  for(const p of [g,h]){
    await p.click('#pauseRace')
    await option(p,'退出比赛').click()
  }
  for(const p of [h,g]){
    await option(p,'返回房间').waitFor()
    const result=await p.innerText('#content')
    assert.ok(result.includes('蓝鲸')&&result.includes('海星'))
  }
}

try{
  for(const service of [local,remote,signal]){
    service.listen(0,'127.0.0.1')
    await once(service,'listening')
  }
  const browser=await chrome()
  const h=await client(browser,'desktop'),phone=await client(browser,'phone')
  await pair(h,phone)
  const g=await client(await chrome(),'guest')
  await race(h,phone,g)
  assert.deepEqual(errors,[])
  console.log('Verified a non-RTC desktop host, paired phone, direct remote guest, two racers and results.')
}catch(error){
  for(const browser of browsers)for(const context of browser.contexts())for(const page of context.pages()){
    console.error(await page.evaluate(()=>({
      screen:document.querySelector('#roomDialog')?.dataset.screen,
      status:document.querySelector('.device-state')?.textContent,
      sent:window.rtcSent,
      view:document.body.innerText.replace(/[a-f0-9]{32}/gi,'…').slice(-96)
    })).catch(()=>null))
  }
  console.error(errors)
  throw error
}finally{
  await Promise.all(browsers.map(b=>b.close()))
  stopLocal()
  stopSignal()
  for(const service of [local,remote,signal])service.close()
}
