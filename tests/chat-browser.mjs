// Run against the built game and an isolated loopback directory. Neither
// accounts nor chat histories are seeded. CHAT_SHOTS sets a local prefix.
// CHAT_LAP=1 completes a real assisted lap instead of retiring both racers.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'
import {paceSoftwareFrames} from './ci-render.mjs'
import {homeAction} from './home-menu.mjs'

const site=new URL('http://127.0.0.1'),origins=new Set()
const server=createGameServer({site,origins},await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8'))
server.service.listen(0,'127.0.0.1')
await once(server.service,'listening')
site.port=String(server.service.address().port)
origins.add(site.origin)

const room='#roomDialog[data-screen=room]',chat='#socialDialog[data-page=chat]'
const unread='#socialFriends.sv-unread',dialog='#socialDialog'
const privateLine='来跑星潮大桥吗？',draft='等我一下，我在换车',lobbyLine='都到齐了，出发吧！'
const drivers=[],errors=[],lap=!!process.env.CHAT_LAP
let browser

async function shot(p,label){
  if(!process.env.CHAT_SHOTS)return
  // Wait for short opening transitions only. Finishing longer animations
  // indiscriminately would dismiss the transient rail and helmet previews.
  await p.evaluate(async()=>{
    const opening=document.getAnimations().filter(a=>a.effect?.getComputedTiming().endTime<=500)
    await Promise.allSettled(opening.map(a=>a.finished))
  })
  if(label==='reaction')await p.waitForFunction(()=>{
    const pop=document.querySelector('.room-slot .crew-pop')
    return pop&&Number(getComputedStyle(pop).opacity)>.94
  },null,{timeout:1800})
  await p.screenshot({path:process.env.CHAT_SHOTS+'-'+label+'.jpg',quality:91})
}

async function driver(name,index,touch){
  const p=await browser.newPage({hasTouch:touch,isMobile:touch,deviceScaleFactor:process.env.CI?0.65:1,
    viewport:touch?{width:844,height:390}:{width:1280,height:720}})
  p.setDefaultTimeout(20000)
  await paceSoftwareFrames(p)
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',r=>{
    const u=new URL(r.request().url())
    if(!/^https?:$/.test(u.protocol)||u.origin===site.origin)return r.continue()
    errors.push('unexpected external request')
    return r.abort()
  })
  p.on('websocket',socket=>{
    if(new URL(socket.url()).host!==site.host)errors.push('unexpected external socket')
    socket.on('framesent',({payload})=>{
      if(payload.toString().includes(privateLine))errors.push('direct message leaked into the race relay')
    })
  })
  const click=selector=>touch?p.tap(selector):p.click(selector)
  const act=op=>click(dialog+' [data-act="'+op+'"]')
  const d={p,click,act}
  drivers.push(d)
  await p.goto(site.href)
  if(lap)await homeAction(p,'#assist')
  if(!touch)await click('#nextCar')
  await homeAction(p,'#socialMe')
  await p.locator('#socialId').filter({hasText:/\d{8}/}).waitFor()
  d.uid=(await p.innerText('#socialId')).match(/\d{8}/)[0]
  await act('edit')
  await p.fill('#socialName',name)
  await click('[data-avatar="'+index+'"]')
  await act('save')
  await p.locator('.sv-name bdi').filter({hasText:name}).waitFor()
  await act('back')
  await click('#socialFriends')
  return d
}

async function addFriend(h,g){
  assert.notEqual(h.uid,g.uid)
  await h.act('add')
  await h.p.fill('#socialQuery',g.uid)
  await h.act('find')
  await h.act('request')
  await h.p.waitForSelector('[data-act=request]:disabled')
  await h.act('back')
  await g.click('[data-tab=requests]')
  await g.act('accept')
  await g.p.waitForSelector('[data-act=accept]',{state:'detached'})
  await g.click('[data-tab=friends]')
  for(const {p} of [h,g])await p.waitForSelector('.sv-list [data-act=invite]:enabled')
}

// Emulate a landscape keyboard which shrinks the visual viewport only.
async function keyboard(p,selector){
  const rect=await p.locator(selector).evaluate(async field=>{
    const view=window.visualViewport
    field.focus()
    const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    try{
      Object.defineProperty(view,'height',{configurable:true,value:148})
      view.dispatchEvent(new Event('resize'))
      await frame()
      const {top,bottom}=field.getBoundingClientRect()
      return {top,bottom}
    }finally{
      delete view.height
      view.dispatchEvent(new Event('resize'))
      await frame()
      field.blur()
    }
  })
  assert.ok(rect.top>=0&&rect.bottom<=149,selector+' covered by keyboard '+JSON.stringify(rect))
}

async function privateChat(h,g){
  await g.act('dnd')
  await g.p.waitForSelector('[data-act=dnd][aria-pressed=true]')
  await h.p.locator('.sv-list').filter({hasText:'勿扰'}).waitFor()
  assert.equal(await h.p.locator('.sv-list [data-act=invite]:enabled').count(),0)
  await g.act('dnd')
  await g.p.waitForSelector('[data-act=dnd][aria-pressed=false]')
  await h.p.waitForSelector('.sv-list [data-act=invite]:enabled')
  await g.act('close')
  await h.act('dm')
  await h.p.fill('#dmText',privateLine)
  await h.act('send')
  await h.p.locator('.dm-log').filter({hasText:privateLine}).waitFor()
  await g.p.waitForSelector(unread)
  await shot(g.p,'rail')
  await g.click('#socialFriends')
  await g.p.waitForSelector('.sv-dm[data-uid="'+h.uid+'"] i')
  await shot(g.p,'friends')
  await g.act('dm')
  await g.p.locator('.dm-log').filter({hasText:privateLine}).waitFor()
  await g.p.waitForSelector(unread,{state:'detached'})
  await keyboard(g.p,'#dmText')
  // A poll and an incoming sticker must not clear or blur an active draft.
  await h.p.fill('#dmText',draft)
  await g.act('emoji')
  await g.click('[data-sticker="0"]')
  await h.p.waitForSelector('.dm-log .helmet')
  assert.equal(await h.p.inputValue('#dmText'),draft)
  assert.ok(await h.p.locator('#dmText').evaluate(input=>input===document.activeElement))
  await h.p.keyboard.press('Enter')
  await g.p.locator('.dm-log').filter({hasText:draft}).waitFor()
  // Reading older messages should not acknowledge incoming lines below the fold.
  const log=g.p.locator('.dm-log')
  await log.evaluate(el=>{el.style.maxHeight='54px';el.scrollTop=0})
  await h.p.fill('#dmText','换好车了！')
  await h.act('send')
  await log.filter({hasText:'换好车了！'}).waitFor()
  await g.p.waitForSelector(unread,{state:'attached'})
  await log.evaluate(el=>{el.scrollTop=el.scrollHeight})
  await g.p.waitForSelector(unread,{state:'detached'})
  await g.act('back')
  await g.act('close')
  await g.click('#friendRail [data-dm]')
  await g.p.waitForSelector(chat)
  assert.equal(await g.p.locator('.dm-log .helmet').count(),1)
  await g.act('close')
  await g.p.reload()
  await g.p.waitForSelector('#friendRail [data-dm]')
  await h.p.waitForSelector(chat+' [data-act=invite]:enabled')
  assert.equal(await g.p.locator(unread).count(),0)
  assert.equal(await g.p.locator('.rail-preview').count(),0,'seen messages stay read across a reload')
  console.log('Friends, do not disturb, unread badges, private text and sticker, draft and focus passed')
}

async function invite(h,g){
  await h.act('invite')
  await h.p.waitForSelector(room)
  await g.p.waitForSelector('[data-act=wait]')
  assert.ok(await g.p.isVisible('[data-act=later]'))
  await shot(g.p,'invite')
  await g.act('wait')
  await g.p.waitForSelector(dialog,{state:'hidden'})
  const inbox=h.p.locator('#roomDialog .sv-inbox')
  await inbox.filter({hasText:'稍等一下'}).waitFor()
  await g.click('#socialFriends')
  await g.act('askJoin')
  await g.p.waitForSelector(chat)
  await inbox.filter({hasText:'我想加入你的房间'}).waitFor()
  await h.click('#roomDialog .sv-inbox')
  for(const message of ['稍等一下','我想加入你的房间']){
    await h.p.locator('.dm-log').filter({hasText:message}).waitFor()
  }
  await h.act('invite')
  await g.p.waitForSelector(chat+' [data-act=dmJoin]')
  await shot(g.p,'direct')
  await g.act('dmJoin')
  await g.p.waitForSelector(room)
  assert.equal(await h.p.innerText('#roomCopy strong'),await g.p.innerText('#roomCopy strong'))
  for(const {p} of [h,g]){
    assert.ok(await p.isHidden(dialog))
    assert.equal(await p.locator(unread).count(),0,'opening the chat twice must not restore old badges')
  }
  console.log('Quick reply, join request, reinvitation and joining from an open conversation passed')
}

async function retire({p,click}){
  await click('#pauseRace')
  await p.locator('#choices button').filter({hasText:'退出比赛'}).click()
}

async function race(h,g){
  await h.p.fill('#crewText',lobbyLine)
  await h.p.keyboard.press('Enter')
  await g.p.locator('#crewLog [data-speaker="0"]').filter({hasText:lobbyLine}).waitFor()
  await shot(g.p,'room')
  await keyboard(g.p,'#crewText')
  await g.click('#crewEmoji')
  await shot(g.p,'tray')
  await g.click('[data-helmet="1"]')
  await h.p.waitForSelector('.room-slot .crew-pop .helmet')
  await shot(h.p,'reaction')
  await h.p.waitForSelector('#crewLog [data-speaker="1"] .helmet')
  for(const {p} of [h,g])assert.ok(!(await p.innerText('#crewLog')).includes(privateLine))
  await g.click('#roomReady')
  await h.click('#roomStart:enabled')
  for(const {p} of [h,g]){
    await p.waitForSelector('#race:visible',{timeout:35000})
    for(const s of ['#crewChat','#friendRail',dialog])assert.ok(await p.isHidden(s),s+' visible during race')
  }
  if(lap)await h.p.keyboard.down('ArrowUp')
  await g.p.waitForFunction(()=>Number(document.querySelector('#km').textContent)>35)
  if(!lap){
    await retire(g)
    await retire(h)
  }
  for(const {p} of [h,g]){
    await p.waitForSelector('#resultAgain:visible',{timeout:lap?180000:20000})
    if(lap)assert.equal(await p.locator('.winner').count(),1)
  }
  if(lap)await h.p.keyboard.up('ArrowUp')
  const reply='再来一局？'
  await g.p.fill('#crewText',reply)
  await g.click('#crewSend')
  await h.p.locator('#crewLog [data-speaker="1"]').filter({hasText:reply}).waitFor()
  await shot(h.p,'results')
  await shot(g.p,'mobile-results')
  await h.click('#resultBack')
  await g.click('#resultBack')
  await h.p.waitForSelector(room)
  await h.click('#roomLeave')
  await h.click('#roomDisband')
  await homeAction(h.p,'#friends')
  await h.click('#roomPublic:enabled')
  await h.p.waitForSelector(room)
  assert.equal(await h.p.locator('#crewText,#crewSend').count(),0)
  assert.ok(await h.p.isVisible('#crewEmoji'))
  assert.ok(!(await h.p.textContent('#crewLog')).includes(reply))
  await h.click('#roomLeave')
  console.log('Room chat, reaction bubble, hidden controls at speed, results and fresh public room passed')
}

try{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:[
    '--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-renderer-backgrounding',
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  const h=await driver('星野',1,false),g=await driver('逐光车手',0,true)
  await addFriend(h,g)
  await privateChat(h,g)
  await invite(h,g)
  await race(h,g)
  assert.deepEqual(errors,[])
}catch(error){
  for(const [i,{p}] of drivers.entries()){
    await shot(p,'error'+i).catch(()=>{})
    console.error((await p.locator('body').innerText().catch(()=>'')).slice(-480))
  }
  throw error
}finally{
  await browser?.close()
  server.close()
}
