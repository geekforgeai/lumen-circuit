// Real local service, real friend creation. No seeded social state or room mocks.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'
import {homeAction} from './home-menu.mjs'

const site=new URL('http://127.0.0.1'),origins=new Set(),errors=[],screens=[]
const server=createGameServer({site,origins},await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8'))
const prefix=process.env.PARK_SHOTS
let browser
async function shot(p,stage){
  if(prefix)await p.screenshot({path:prefix+'-'+stage+'.jpg',quality:94,animations:'disabled'})
}
async function visible(p,selectors){
  const bad=await p.evaluate(qs=>qs.filter(q=>{
    const el=document.querySelector(q)
    if(!el)return true
    const r=el.getBoundingClientRect()
    return r.width<1||r.height<1||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1||
      !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  }),selectors)
  assert.deepEqual(bad,[])
}
async function driver(name,avatar,mobile=false){
  const viewport=mobile?{width:844,height:390}:{width:1280,height:720}
  const p=await browser.newPage({hasTouch:mobile,isMobile:mobile,viewport,reducedMotion:'reduce',serviceWorkers:'block'})
  screens.push(p)
  p.setDefaultTimeout(14000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>{
    const u=new URL(route.request().url())
    if(['blob:','data:'].includes(u.protocol)||u.origin===site.origin)return route.continue()
    errors.push(u.origin)
    return route.abort()
  })
  const click=q=>mobile?p.tap(q):p.click(q)
  const act=op=>click('#socialDialog [data-act="'+op+'"]')
  await p.goto(site.href)
  await p.waitForSelector('#park')
  await visible(p,['#park','#events','#chooseCar','#start'])
  if(avatar<2)await shot(p,mobile?'garage-mobile':'garage')
  for(let i=0;i<avatar;i++)await click('#nextCar')
  await homeAction(p,'#socialMe')
  await p.locator('#socialId').filter({hasText:/\d{8}/}).waitFor()
  const uid=(await p.innerText('#socialId')).match(/\d{8}/)[0]
  await act('edit')
  await p.fill('#socialName',name)
  await p.fill('#socialSignature',mobile?'下一局，我开桌！':'沿着海岸，追一场日落。')
  await click('[data-avatar="'+avatar+'"]')
  await act('save')
  await p.locator('.sv-name bdi').filter({hasText:name}).waitFor()
  if(avatar<2)await shot(p,mobile?'card-mobile':'card')
  await act('back')
  if(mobile)await p.goto(site.href+'#park')
  else await click('#park')
  await p.waitForSelector('#parkHost')
  await visible(p,['#parkFriends','#parkHost','#parkJoin','#parkMe','#roomLeave','#parkPublic'])
  if(mobile){
    for(const [width,height] of [[390,844],[568,320],[844,390]]){
      await p.setViewportSize({width,height})
      await p.waitForFunction(w=>innerWidth===w,width)
      await shot(p,'home-'+width)
      await visible(p,['#parkFriends','#parkHost','#parkJoin','#parkMe','#roomLeave','#parkPublic'])
    }
  }
  await click('#parkFriends')
  await p.locator('.sv-copy').filter({hasText:uid}).waitFor()
  return {p,click,act,uid}
}
try{
  server.service.listen(0,'127.0.0.1')
  await once(server.service,'listening')
  site.port=String(server.service.address().port)
  origins.add(site.origin)
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:[
    '--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-background-timer-throttling',
    '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']})
  const [h,g]=await Promise.all([driver('星野',1),driver('晴川',0,true)])
  const [c,d]=await Promise.all([driver('小满',3),driver('明月',2)])
  for(const guest of [g,c,d]){
    await h.act('add')
    await h.p.fill('#socialQuery',guest.uid)
    await h.act('find')
    await h.act('request')
    await h.p.waitForSelector('[data-act=request]:disabled')
    await h.act('back')
    await guest.click('[data-tab=requests]')
    await guest.act('accept')
    await guest.p.locator('[data-act=accept]').waitFor({state:'detached'})
    await guest.click('[data-tab=friends]')
    await guest.p.waitForSelector('[data-act=invite]')
    await h.p.waitForSelector('[data-act=invite][data-uid="'+guest.uid+'"]')
  }
  await c.act('card')
  await c.p.locator('.sv-signature').filter({hasText:'沿着海岸'}).waitFor()
  await shot(c.p,'friend-card')
  await c.act('back')
  await c.act('close')
  await d.act('close')
  await shot(g.p,'friends-mobile')
  await h.p.waitForSelector('[data-act=invite]')
  await shot(h.p,'friends')
  await h.click('[data-act=card][data-uid="'+g.uid+'"]')
  await h.p.locator('.sv-signature').filter({hasText:'下一局，我开桌！'}).waitFor()
  await h.act('back')
  await h.act('close')
  await g.act('dm')
  await g.p.fill('#dmText','来一局？')
  await g.act('send')
  await g.p.locator('.dm-log').filter({hasText:'来一局？'}).waitFor()
  await g.act('close')
  await h.p.locator('#parkWhisper').filter({hasText:'来一局？'}).waitFor()
  await h.p.locator('#parkFriends').filter({hasText:/3\s*人在线/}).waitFor()
  await h.click('#roomLeave')
  await h.p.waitForSelector('#roomDialog',{state:'detached'})
  await h.click('#park')
  await h.p.locator('#parkWhisper').filter({hasText:'来一局？'}).waitFor({timeout:1200})
  await shot(h.p,'home')
  await h.click('#parkWhisper')
  await h.p.locator('.dm-log').filter({hasText:'来一局？'}).waitFor()
  await h.act('close')
  await h.click('#parkMe')
  await h.p.locator('#socialId').filter({hasText:h.uid}).waitFor()
  await h.act('back')
  await h.click('#parkHost')
  await h.p.waitForSelector('#roomDialog[data-screen=room]')
  const code=await h.p.innerText('#roomCopy strong')
  assert.match(code,/^\d{6}$/)
  await g.click('#parkJoin')
  await g.p.fill('#parkCode','＃'+code)
  assert.equal(await g.p.inputValue('#parkCode'),code)
  await shot(g.p,'join-mobile')
  await g.click('#parkSubmit')
  await g.p.waitForSelector('#roomReady:enabled')
  for(const guest of [c,d]){
    await h.click('#roomFriends')
    await h.click('[data-act=invite][data-uid="'+guest.uid+'"]:enabled')
    await guest.act('join')
    await guest.p.waitForSelector('#roomReady:enabled')
    assert.equal(await guest.p.innerText('#roomCopy strong'),code)
  }
  await g.click('#parkChat')
  await g.p.fill('#crewText','这局一起玩什么？')
  await g.click('#crewSend')
  await h.p.locator('#parkChat').filter({hasText:'这局一起玩什么？'}).waitFor()
  await g.p.keyboard.press('Escape')
  for(const d of [h,g]){
    await d.p.waitForSelector('#roomPlay')
    await d.p.locator('.room-slot:not(.empty) canvas').nth(3).waitFor()
    await visible(d.p,['#roomLeave','#roomFriends','#roomPlay','#roomCopy','#parkChat',d===h?'#roomStart':'#roomReady'])
    await shot(d.p,d===h?'room':'room-mobile')
  }
  await g.click('#roomPlay')
  await g.click('#playMahjong')
  await g.click('#playPropose:enabled')
  await h.p.waitForSelector('#voteYes:enabled')
  await c.click('#voteYes:enabled')
  await h.p.waitForSelector('#voteSeats .agreed:nth-child(3)')
  await shot(h.p,'vote')
  await h.click('#voteNo')
  await g.p.waitForSelector('#voteYes',{state:'hidden'})
  await h.click('#roomPlay')
  await h.click('#playMahjong')
  await shot(h.p,'picker')
  await h.click('#playDismiss')
  await h.click('#parkChat')
  assert.equal(await h.p.locator('#crewLog .crew-line').count(),1)
  await d.click('#roomLeave')
  await d.p.waitForSelector('#parkHost')
  await d.click('#parkPublic')
  await d.p.waitForSelector('#roomQuick:enabled')
  await d.click('#roomLeave')
  await d.p.waitForSelector('#roomDialog',{state:'detached'})
  assert.deepEqual(errors,[])
  console.log('Park, touch rotation, four real profiles, signatures, code join, two invitations, chat, declined vote and retained room passed')
}catch(e){
  await Promise.allSettled(screens.map(async(p,i)=>{
    console.error(i,(await p.innerText('body')).slice(-410))
    await shot(p,'failure'+i)
  }))
  console.error(errors)
  throw e
}finally{
  await browser?.close()
  server.close()
}
