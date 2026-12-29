import {homeAction} from './home-menu.mjs'
// Test the dual-transport build with real Chrome RTCDataChannels and the
// production relay. Keep signalling and ICE on the test machine.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'
import {attachSignal} from '../signal.mjs'
import {paceSoftwareFrames} from './ci-render.mjs'

const site=new URL('http://127.0.0.1'),origins=new Set()
const html=(await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8'))
  .replace(/<meta name="lumen-lobby" content="[^"]+">/,
    '<meta name="lumen-lobby" content="self"><meta name="lumen-host" content="makers">')
assert.ok(html.includes('name="lumen-lobby" content="self"'))
const server=createGameServer({site,origins},html,'dual')
const signal=createServer()
// The test signal server has a separate loopback port. Check the real game
// origin before adapting this one request header for its LAN origin check.
signal.on('upgrade',req=>{
  if(req.headers.origin===site.origin)req.headers.origin='http://'+req.headers.host
})
const stopSignal=attachSignal(signal)
const errors=[]
const room='#roomDialog[data-screen="room"]'
const option=(p,text)=>p.locator('#choices button').filter({hasText:text})
let browser,url

async function player(name,mode,mobile=false,idle=false,slow=false){
  const p=await browser.newPage({hasTouch:mobile,isMobile:mobile,deviceScaleFactor:process.env.CI?0.3:0.65,
    viewport:mobile?{width:844,height:390}:{width:1152,height:648}})
  p.setDefaultTimeout(20000)
  if(!slow&&!idle)await paceSoftwareFrames(p)
  const traffic={signalling:0,host:0,join:0,input:0,state:0,directory:[],social:[]}
  p.on('pageerror',e=>errors.push(e.message))
  p.on('websocket',socket=>{
    if(new URL(socket.url()).pathname==='/lumen/peerjs'){traffic.signalling++;return}
    if(socket.url()!=='ws://'+site.host+'/lumen/relay'){errors.push('Unexpected WebSocket');return}
    socket.on('framesent',({payload})=>{
      const msg=JSON.parse(payload.toString())
      if(msg.type==='host'||msg.type==='join')traffic[msg.type]++
      if(msg.type==='packet'&&['state','input'].includes(msg.packet.t))traffic[msg.packet.t]++
    })
  })
  await p.route('**/*',route=>{
    const req=route.request()
    if(new URL(req.url()).origin!==site.origin){
      errors.push('Unexpected external HTTP request')
      return route.abort()
    }
    if(req.url()===site.origin+'/lumen/directory'){
      const {op,action,state}=req.postDataJSON()
      // The services share one endpoint. Record only the kind of traffic,
      // never a driver's private key or their room credentials.
      if(op==='social')traffic.social.push({action,state})
      else traffic.directory.push(op)
    }
    return route.continue()
  })
  // Keep the relay on native WebSockets. Only rewrite the external PeerJS
  // endpoint. The public relay rejects signalling, giving a real failed
  // handshake for the blocked case.
  await p.addInitScript(({mode,signalHost})=>{
    window.WebSocket=class extends WebSocket{
      constructor(url,...args){
        const u=new URL(url,location.href)
        if(u.protocol==='wss:'){
          const host=mode==='blocked'?location.host:signalHost
          url='ws://'+host+'/lumen/peerjs'+u.search
        }
        super(url,...args)
      }
    }
    if(mode==='off'){
      window.RTCPeerConnection=window.webkitRTCPeerConnection=undefined
      return
    }
    window.RTCPeerConnection=class extends RTCPeerConnection{
      constructor(config){super({...config,iceServers:[]})}
    }
  },{mode,signalHost:'127.0.0.1:'+signal.address().port})
  // Model a slow GPU without delaying network timers or changing wall time.
  // Local prediction alone must not pass the host's rival-movement check.
  if(slow)await p.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window)
    window.slowFrames=0
    window.requestAnimationFrame=callback=>{
      if(document.querySelector('#race')?.hidden!==false)return request(callback)
      return request(()=>setTimeout(()=>{
        window.slowFrames++
        callback(performance.now())
      },700))
    }
  })
  if(idle)await p.clock.install()
  await p.goto(url)
  await homeAction(p,'#friends')
  await p.waitForSelector('#roomQuick:enabled')
  if(name)await p.fill('#roomName',name)
  return {p,traffic}
}

async function idleLobby(){
  const {p,traffic}=await player('','off',false,true)
  assert.equal(await p.locator('[data-join]').count(),0)
  await p.clock.fastForward(120000)
  await p.locator('.room-mode').filter({hasText:'大厅已暂停'}).waitFor()
  assert.ok(await p.isEnabled('#roomRefresh'))
  const before=traffic.directory.length
  await p.clock.fastForward(120000)
  assert.equal(traffic.directory.length,before)
  await p.click('#roomRefresh')
  await p.waitForSelector('#roomQuick:enabled')
  assert.equal(traffic.directory.length,before+1)
  await p.context().close()
  console.log('Empty lobby slept, stopped polling and woke on refresh.')
}

async function coldQuickMatch(){
  const {p,traffic}=await player('','off',false,true)
  const probes=[]
  await p.routeWebSocket('ws://'+site.host+'/lumen/relay',ws=>{
    ws.onMessage(data=>{
      if(JSON.parse(data.toString()).type==='probe')probes.push(ws)
    })
  })
  for(const attempt of [1,2]){
    await p.click('#roomQuick')
    await p.waitForSelector('#roomCancel:visible')
    await p.clock.fastForward(20000)
    assert.equal(probes.length,attempt)
    assert.ok(!traffic.directory.includes('quick'),'never reserve a room while waking the relay')
    if(attempt===2){
      const joined=p.waitForRequest(req=>req.url()===site.origin+'/lumen/directory'&&req.postDataJSON().op==='quick')
      probes[1].send('{"type":"available"}')
      await joined
    }
    await p.click('#roomCancel')
    await p.waitForSelector('#roomQuick:enabled')
  }
  await p.context().close()
  console.log('Relay-only matching waits through cold start and supports cancellation.')
}

async function driving(p){
  const rival=p.locator('#map [data-racer]:visible')
  const start=await rival.evaluate(d=>[d.cx.baseVal.value,d.cy.baseVal.value])
  await p.waitForFunction(([x,y])=>{
    const d=Array.from(document.querySelectorAll('#map [data-racer]')).find(el=>el.getClientRects().length)
    return d&&Math.hypot(d.cx.baseVal.value-x,d.cy.baseVal.value-y)>1&&
      Number(document.querySelector('#km').textContent)>35
  },start,{timeout:30000,polling:100})
  assert.equal(await rival.count(),1)
}

async function race(host,guest,listed=false){
  const {p:h,traffic:a}=await player('蓝鲸',host)
  const slow=host==='off'&&guest==='off'
  const {p:g,traffic:b}=await player('海星',guest,true,false,slow)
  const direct=host==='on'&&guest==='on'
  if(host==='off'&&guest==='off'){
    await g.tap('#roomNetwork')
    await g.locator('#netRelay').filter({hasText:/可用 · \d+ ms/}).waitFor()
    assert.equal(await g.textContent('#netDirect'),'接口不可用')
    await g.tap('#roomUnderstood')
    assert.equal(b.join,0)
    // A static build without a relay must not queue an unreachable player.
    await h.locator('meta[name=lumen-relay]').evaluate(el=>el.remove())
    await h.click('#roomQuick')
    await h.waitForSelector('#roomGuide[open]')
    assert.equal(await h.textContent('#netRelay'),'此入口未配置')
    assert.equal(await h.getAttribute('#roomGuide a','href'),'/lumen-lan.zip')
    assert.ok(!a.directory.includes('quick'))
    await h.click('#roomUnderstood')
    await h.evaluate(()=>{
      const tag=document.createElement('meta')
      tag.name='lumen-relay';tag.content='self';document.head.append(tag)
    })
  }
  await h.click(listed?'#roomPublic':'#roomHost')
  await h.waitForSelector(room)
  if(host==='on')await h.locator('.room-lan').filter({hasText:'双通道'}).waitFor()
  const code=await h.textContent('#roomCopy strong')
  assert.match(code,/^\d{6}$/)
  if(listed){
    await h.locator('.room-slot.mine .room-thumb canvas').waitFor()
    await g.tap('#roomRefresh')
    await g.tap('[data-join="'+code+'"]')
  }else{
    await g.fill('#roomCode',code)
    await g.tap('#roomJoin')
  }
  for(const p of [h,g]){
    await p.waitForSelector(room)
    await p.locator('.room-slot:not(.empty)').nth(1).waitFor()
    assert.equal(await p.locator('.room-slot:not(.empty)').count(),2)
    await p.locator('.room-lan').filter({hasText:direct?'玩家直连':'服务器中转'}).waitFor()
  }
  assert.equal(a.signalling>0,host!=='off')
  assert.equal(b.signalling>0,guest!=='off'&&(!listed||host!=='off'))
  assert.ok(a.host>0,'host must register the relay even with working RTC')
  assert.equal(b.join>0,!direct)
  assert.ok(await h.isDisabled('#roomStart'))
  await g.tap('#roomReady')
  await h.click('#roomStart:enabled')
  await Promise.all([h,g].map(p=>p.waitForSelector('#race',{timeout:45000})))
  await h.bringToFront()
  await h.keyboard.down('ArrowUp')
  await Promise.all([driving(h),driving(g)])
  await h.keyboard.up('ArrowUp')
  if(slow)assert.ok(await g.evaluate(()=>window.slowFrames>=2))
  assert.equal(a.state>0,!direct)
  assert.equal(b.input>0,!direct)
  await g.tap('#pauseRace')
  await option(g,'退出比赛').tap()
  await h.click('#pauseRace')
  await option(h,'退出比赛').click()
  for(const p of [h,g]){
    await option(p,'返回房间').waitFor()
    const result=await p.innerText('#content')
    assert.ok(result.includes('蓝鲸')&&result.includes('海星'))
  }
  // Loading must withdraw once. Racing and results need no lobby updates.
  for(const {directory,social} of [a,b]){
    assert.ok(directory.includes('leave'))
    assert.deepEqual(directory.slice(directory.indexOf('leave')),['leave'])
    assert.deepEqual(social.filter(s=>s.state==='racing'),[{action:'sync',state:'racing'}],
      'each driver announces racing once without a social heartbeat')
  }
  await option(h,'返回房间').click()
  await option(g,'返回房间').tap()
  await Promise.all([h,g].map(p=>p.waitForSelector(room)))
  assert.ok(await h.isDisabled('#roomStart'))
  await Promise.all([h,g].map(p=>p.context().close()))
  console.log('RTC host='+host+', guest='+guest+' verified '+(direct?'direct':'relay')+' driving and results.')
}

try{
  for(const service of [server.service,signal]){
    service.listen(0,'127.0.0.1')
    await once(service,'listening')
  }
  site.port=String(server.service.address().port)
  origins.add(site.origin)
  url=site.origin+'/?lan=0'
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,
    args:['--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--disable-renderer-backgrounding',
      '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  await idleLobby()
  await coldQuickMatch()
  await race('off','off')
  await race('on','off')
  await race('off','on')
  await race('off','on',true)
  await race('blocked','blocked')
  await race('on','on')
  assert.deepEqual(errors,[])
}catch(error){
  for(const page of browser?.contexts().flatMap(c=>c.pages())??[])
    console.error((await page.locator('body').innerText({timeout:1500}).catch(()=>'')).slice(-300))
  console.error(errors)
  throw error
}finally{
  await browser?.close()
  stopSignal()
  signal.close()
  server.close()
}
