import {homeAction} from './home-menu.mjs'
// Two isolated browsers, no seeded accounts or intercepted API calls.
// Optional SOCIAL_LAP=1 drives a complete wall-clock lap through normal controls.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'
import {paceSoftwareFrames} from './ci-render.mjs'

const site=new URL('http://127.0.0.1'),origins=new Set()
const server=createGameServer({site,origins},await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8'))
server.service.listen(0,'127.0.0.1')
await once(server.service,'listening')
site.port=String(server.service.address().port)
origins.add(site.origin)
const faults=[],drivers=[]
let browser
async function player(touch){
  const p=await browser.newPage({hasTouch:touch,isMobile:touch,deviceScaleFactor:process.env.CI?0.5:1,
    viewport:touch?{width:844,height:390}:{width:1280,height:720}})
  p.setDefaultTimeout(19000)
  await paceSoftwareFrames(p)
  p.on('pageerror',e=>faults.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==site.origin)faults.push('unexpected external request')})
  const click=selector=>touch?p.tap(selector):p.click(selector)
  await p.goto(site.href)
  const who={p,click,act:op=>click('#socialDialog [data-act="'+op+'"]')}
  drivers.push(who)
  return who
}
async function shot(p,label){
  if(process.env.SOCIAL_SHOTS)await p.screenshot({path:process.env.SOCIAL_SHOTS+'-'+label+'.jpg',quality:90,animations:'disabled'})
}
async function profile({p,click,act},name,id){
  await homeAction(p,'#assist')
  await homeAction(p,'#socialMe')
  await p.locator('#socialId').filter({hasText:/\d{8}/}).waitFor()
  const uid=(await p.innerText('#socialId')).match(/\d{8}/)[0]
  await act('edit')
  await p.fill('#socialName',name)
  await click('[data-avatar="'+id+'"]')
  await act('save')
  await p.locator('.sv-name bdi').filter({hasText:name}).waitFor()
  await shot(p,'card'+id)
  await act('back')
  await p.reload()
  await click('#preferences')
  await p.locator('#socialMe bdi').filter({hasText:name}).waitFor()
  await click('#settingsMenu [data-dismiss]')
  await click('#socialFriends')
  await p.locator('.sv-copy').filter({hasText:uid}).waitFor()
  return uid
}
async function retire({p,click}){
  await click('#pauseRace')
  await p.locator('#choices button').filter({hasText:'退出比赛'}).click()
}
const room='#roomDialog[data-screen=room]'
try{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:['--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  const h=await player(false),g=await player(true)
  const a=await profile(h,'星野',1),b=await profile(g,'逐光车手',0)
  assert.notEqual(a,b)
  await h.act('add')
  await h.p.fill('#socialQuery',b)
  await h.act('find')
  await h.act('request')
  await h.p.locator('[data-act=request]:disabled').waitFor()
  await h.act('back')
  await g.click('[data-tab=requests]')
  await g.act('accept')
  await g.p.locator('[data-act=accept]').waitFor({state:'detached'})
  await g.click('[data-tab=friends]')
  await g.p.locator('[data-act=invite]').waitFor()
  await g.act('close')
  await h.p.locator('[data-act=invite]').waitFor()
  await shot(h.p,'friends')
  await h.act('invite')
  await h.p.waitForSelector(room)
  await g.p.waitForSelector('[data-act=join]')
  await shot(g.p,'invite')
  await g.act('decline')
  await g.p.waitForSelector('#socialDialog',{state:'hidden'})
  await h.click('#roomFriends')
  await h.act('invite')
  await g.act('join')
  await g.p.waitForSelector(room)
  assert.equal(await h.p.innerText('#roomCopy strong'),await g.p.innerText('#roomCopy strong'))
  // A third driver joins by code without being a friend. The results page
  // must let the two strangers opt in separately, including simultaneous requests.
  const other=await player(false)
  const c=await profile(other,'阿澈',2)
  await other.act('close')
  await homeAction(other.p,'#friends')
  await other.p.fill('#roomCode',await h.p.innerText('#roomCopy strong'))
  await other.click('#roomJoin')
  await other.click('#roomReady')
  await g.click('#roomChat')
  await g.click('[data-phrase="1"]')
  await h.p.locator('#roomBubble').filter({hasText:'准备好了'}).waitFor()
  await shot(g.p,'room')
  console.log('Card edits, persistence, friend request, approval, decline, reinvite, touch join and quick chat passed')
  await g.click('#roomReady')
  await h.click('#roomStart:enabled')
  for(const {p} of drivers)await p.waitForSelector('#race',{timeout:35000})
  for(const d of [h,other])await d.p.keyboard.down('ArrowUp')
  for(const {p} of drivers)await p.waitForFunction(()=>parseFloat(document.querySelector('#km').textContent)>35,null,{timeout:30000})
  await shot(g.p,'race')
  if(!process.env.SOCIAL_LAP){
    await retire(other)
    await retire(g)
    await retire(h)
  }else{
    await h.p.waitForSelector('#skipShot',{timeout:180000})
    await h.p.keyboard.press('Escape')
    assert.ok(await h.p.isVisible('#resultAgain'),'Escape skips only the finish camera')
    await shot(g.p,'photo')
  }
  for(const {p} of drivers)await p.waitForSelector('#resultAgain',{timeout:process.env.SOCIAL_LAP?180000:20000})
  for(const d of [h,other])await d.p.keyboard.up('ArrowUp')
  if(process.env.SOCIAL_LAP)assert.ok(await h.p.locator('.winner').count(),'a real finishing time is required')
  await h.click('[data-like="'+b+'"]')
  await g.click('[data-like="'+a+'"]')
  for(const {p} of [h,g]){
    await p.waitForSelector('[data-like][aria-pressed=true]:disabled')
    assert.equal(await p.getAttribute('[data-friend="'+(p===h.p?b:a)+'"]','title'),'已是好友')
  }
  await g.click('[data-friend="'+c+'"]')
  await g.p.waitForSelector('[data-friend="'+c+'"][title="已申请"]')
  const sender='[data-friend="'+b+'"]'
  if(await other.p.getAttribute(sender,'title')==='加好友')await other.click(sender)
  if(await other.p.getAttribute(sender,'title')!=='已是好友'){
    const consent=other.p.locator(sender+'[title="同意申请"]')
    await consent.or(other.p.locator(sender+'[title="已是好友"]')).waitFor()
    if(await consent.isVisible())await consent.click()
  }
  await other.p.waitForSelector(sender+'[title="已是好友"]')
  await shot(h.p,'results')
  await shot(g.p,'mobile-results')
  await g.click('#resultAgain')
  await other.click('#resultAgain')
  await g.p.waitForSelector('#roomReady[aria-pressed=true]')
  await h.click('#resultBack')
  await h.p.waitForSelector('#roomStart:enabled')
  await h.click('#roomLeave')
  await h.click('#roomDisband')
  await h.click('#socialFriends')
  await h.click('[data-tab=recent]')
  await h.p.locator('.sv-person').filter({hasText:'逐光车手'}).waitFor()
  assert.deepEqual(faults,[])
  console.log('Race, mutual likes, friendship, guest rematch, consent and recent drivers passed')
}catch(err){
  for(const [i,{p}] of drivers.entries()){
    console.error((await p.locator('body').innerText().catch(()=>'' )).slice(-400))
    await shot(p,'error'+i).catch(()=>{})
  }
  console.error(faults)
  throw err
}finally{
  await browser?.close()
  server.close()
}
