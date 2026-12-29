import {homeAction} from './home-menu.mjs'
// Run after the portable build. Two isolated player profiles talk to the real
// local server. RANK_SHOTS=.review/v18 saves desktop and mobile screenshots.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'
import {freezeAtCountdown,installClock} from './race-clock.mjs'

const site=new URL('http://127.0.0.1'),origins=new Set()
const server=createGameServer({site,origins},await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8'))
server.service.listen(0,'127.0.0.1')
await once(server.service,'listening')
site.port=String(server.service.address().port)
origins.add(site.origin)
const faults=[],players=[]
let browser
const row=uid=>'.rv-row[data-uid="'+uid+'"]'
const screen=page=>'#rankView[open][data-page="'+page+'"]'
const control=op=>'#rankView [data-rank="'+op+'"]'

async function shot(p,label){
  if(process.env.RANK_SHOTS)await p.screenshot({path:process.env.RANK_SHOTS+'-'+label+'.jpg',quality:91,animations:'disabled'})
}

async function player(touch,name,avatar){
  const p=await browser.newPage({hasTouch:touch,isMobile:touch,deviceScaleFactor:process.env.CI?0.5:1,
    viewport:touch?{width:844,height:390}:{width:1280,height:720}})
  p.setDefaultTimeout(25000)
  const click=selector=>touch?p.tap(selector):p.click(selector)
  const driver={p,click,touch,act:op=>click(control(op))}
  players.push(driver)
  p.on('pageerror',e=>faults.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==site.origin)faults.push('unexpected external request')})
  await installClock(p)
  await p.goto(site.href)
  await shot(p,touch?'mobile-garage':'garage')
  await homeAction(p,'#assist')
  await homeAction(p,'#socialMe')
  const id=p.locator('#socialId').filter({hasText:/\d{8}/})
  await id.waitFor()
  driver.uid=(await id.innerText()).match(/\d{8}/)[0]
  await click('#socialDialog [data-act="edit"]')
  await p.fill('#socialName',name)
  await click('[data-avatar="'+avatar+'"]')
  await click('#socialDialog [data-act="save"]')
  await p.locator('.sv-name bdi').filter({hasText:name}).waitFor()
  await click('#socialDialog [data-act="back"]')
  return driver
}

async function board({p,click}){
  await homeAction(p,'#rankings')
  await p.waitForSelector(screen('board'))
  assert.equal(await p.innerText('#rankTitle'),'全服竞速榜')
  assert.equal(await p.inputValue(control('kind')),'assist')
  assert.equal(await p.innerText('.rv-course strong'),'白帆港')
}

const tick=(p,ms,step=250)=>p.evaluate(([duration,frame])=>window.tick(duration,frame),[ms,step])
async function lap({p,click,touch,act},label,{delay=false,target=false,best=false,retry=false}={}){
  await p.waitForSelector('#race.ranked',{timeout:45000})
  await p.evaluate(()=>window.freeze())
  await p.waitForFunction(()=>window.readyToTick(),null,{polling:60})
  assert.ok(!await p.isVisible('#resetCar'))
  // Leave a measurable gap so the next challenger can beat the first lap.
  if(!touch&&!delay)await p.keyboard.down('ArrowUp')
  await tick(p,3350,150)
  if(delay){
    await tick(p,2300)
    await p.keyboard.down('ArrowUp')
  }
  if(touch)await click('#touch [data-key="ArrowRight"]')
  await tick(p,4300)
  assert.ok(Number(await p.innerText('#km'))>30)
  if(target){
    assert.match(await p.textContent('#compare'),/目标/)
    assert.match(await p.textContent('#delta'),/\d+\.\d{2}|并驾齐驱/)
    await shot(p,label+'-ghost')
  }
  for(let i=0;i<35;i++){
    if(await p.isVisible('#skipShot')||await p.isVisible('#overlay')||await p.isVisible(screen('result')))break
    await tick(p,2400)
  }
  if(!touch)await p.keyboard.up('ArrowUp')
  if(await p.isVisible('#skipShot'))await click('#skipShot')
  await p.evaluate(()=>window.resumeFrames())
  await p.waitForSelector(screen('result'))
  if(retry){
    await p.waitForSelector('.rv-error')
    const pending=await p.innerText('.rv-time')
    await act('retry')
    await p.locator('#rankTitle').filter({hasText:'首次上榜'}).waitFor()
    assert.equal(await p.innerText('.rv-time'),pending)
  }
  assert.equal(await p.locator('.rv-error').count(),0)
  assert.equal(await p.innerText('#rankTitle'),best?'刷新个人纪录':'首次上榜')
  if(best)assert.match(await p.innerText('.rv-delta'),/快了/)
  if(target)assert.match(await p.innerText('.rv-compare'),/超越|落后|追平/)
  const time=await p.innerText('.rv-time')
  assert.match(time,/^\d{2}:\d{2}\.\d{2}$/)
  await shot(p,label+'-result')
  console.log(label,time,await p.innerText('#rankTitle'))
  return time
}

async function inspectGhost({p,click}){
  await p.waitForSelector('#race.ranked',{timeout:45000})
  await p.evaluate(()=>window.freeze())
  await p.waitForFunction(()=>window.readyToTick(),null,{polling:60})
  // A late start leaves the challenger ahead of the camera, not hidden
  // inside our car. Check both the projected name and the live split.
  await p.evaluate(()=>{
    for(let i=0;i<24&&document.querySelector('#count').textContent!=='GO!';i++)window.tick(150,150)
  })
  assert.equal(await p.textContent('#count'),'GO!')
  await tick(p,750,150)
  await p.keyboard.down('ArrowUp')
  await tick(p,1300,100)
  assert.match(await p.textContent('#delta'),/落后/)
  assert.match(await p.innerText('#names'),/星澜/)
  await shot(p,'rival')
  await p.keyboard.up('ArrowUp')
  await click('#pauseRace')
  await p.evaluate(()=>window.resumeFrames())
  await freezeAtCountdown(p)
  await p.locator('#choices button').filter({hasText:'重新开始'}).click()
  await p.waitForSelector('#wait',{state:'hidden',timeout:45000})
}

async function weekly({p,click,act}){
  const selection=()=>p.locator('#carBadge,#trackBadge,#assist[aria-pressed="true"]').allTextContents()
  const before=await selection()
  assert.equal(before.length,3)
  await homeAction(p,'#weeklyRace')
  await p.waitForSelector(screen('weekly'))
  await p.locator('.rv-week-best').filter({hasText:'本周尚未挑战'}).waitFor()
  const course=await p.innerText('.rv-event')
  await shot(p,'weekly')
  await act('weekly-board')
  await p.waitForSelector(screen('board'))
  assert.equal(await p.innerText('.rv-course strong'),course)
  await click('#rankView .show-head [data-rank="back"]')
  await p.waitForSelector(screen('weekly'))
  await act('start')
  await p.waitForSelector('#race.ranked',{timeout:45000})
  await click('#pauseRace')
  await p.locator('#heading').filter({hasText:'每周挑战'}).waitFor()
  assert.ok((await p.innerText('#panel')).includes(course))
  await p.locator('#choices button').filter({hasText:'返回榜单'}).click()
  await p.waitForSelector(screen('weekly'))
  await act('back')
  await p.click('#events')
  await p.waitForSelector('#weeklyRace')
  await p.click('#eventsMenu [data-dismiss]')
  assert.deepEqual(await selection(),before)
}

try{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:[
    '--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-renderer-backgrounding',
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  const a=await player(false,'星野',1)
  // A faster pre-existing solo lap should outrank a slower public PB
  // for recommendations without ever being posted to the leaderboard.
  await a.p.evaluate(()=>localStorage.setItem('lumen.medals.v1.harbor.assist','35'))
  // Drop the first submission before it reaches the server. Retrying must
  // preserve the lap, and looking at the list never publishes a recording.
  let attempts=0
  await a.p.route('**/lumen/directory',route=>{
    const {op,action}=route.request().postDataJSON()
    if(op==='rank'&&action==='submit'&&++attempts===1)return route.abort('internetdisconnected')
    return route.continue()
  })
  await board(a)
  await a.p.locator('.rv-empty').filter({hasText:'还没有车手上榜'}).waitFor()
  await shot(a.p,'empty')
  await a.act('start')
  await a.click('#rankConsent [value="cancel"]')
  await a.p.waitForSelector('#rankView[open]:not([aria-busy])')
  assert.ok(!await a.p.isVisible('#race'))
  assert.equal(attempts,0)
  await a.act('start')
  await freezeAtCountdown(a.p)
  await a.click('#rankAccept')
  const first=await lap(a,'desktop',{delay:true,retry:true})
  assert.equal(attempts,2)
  await a.act('recommend')
  await a.p.waitForSelector('#medalResult[open][data-target=official]')
  assert.match(await a.p.innerText('.mr-best'),/00:35\.00/)
  assert.match(await a.p.innerText('.mr-name'),/白金/)
  await a.click('[data-mr=back]')
  assert.equal(await a.p.innerText('.rv-time'),first)
  await a.act('board')
  assert.equal(await a.p.innerText(row(a.uid)+' .rv-lap'),first)
  await a.act('back')

  const b=await player(true,'星澜',3)
  assert.notEqual(a.uid,b.uid)
  await board(b)
  await b.p.waitForSelector(row(a.uid))
  await b.act('friends')
  await b.p.locator('.rv-empty').filter({hasText:'还没有好友上榜'}).waitFor()
  await b.click('.rv-tabs [data-rank="all"]')
  await b.click(row(a.uid)+' [data-rank="driver"]')
  await b.p.waitForSelector(screen('profile'))
  assert.equal(await b.p.innerText('.rv-time'),first)
  await shot(b.p,'mobile-profile')
  await b.act('friend')
  await b.p.waitForSelector(control('friend')+'[title="已申请"]:disabled')
  await b.act('rival')
  await freezeAtCountdown(b.p)
  await b.click('#rankAccept')
  const second=await lap(b,'mobile',{target:true})
  assert.ok(second<first)
  await b.act('board')
  await b.p.waitForSelector(row(b.uid)+'[data-rank-no="1"]')
  await shot(b.p,'mobile-board')

  await board(a)
  await a.act('refresh')
  await a.p.waitForSelector(row(b.uid)+' [title="同意申请"]')
  await a.click(row(b.uid)+' [data-rank="driver"]')
  await a.act('friend')
  await a.p.waitForSelector(control('friend')+'[title="已是好友"]')
  await a.act('back')
  await a.p.waitForSelector(row(b.uid)+' [title="已是好友"]')
  await a.act('friends')
  await a.p.waitForSelector(row(b.uid))
  await a.act('all')
  await shot(a.p,'board')
  await freezeAtCountdown(a.p)
  await a.act('rival')
  await inspectGhost(a)
  const improved=await lap(a,'personal-best',{target:true,best:true})
  assert.ok(improved<first)
  await a.act('board')
  assert.equal(await a.p.innerText(row(a.uid)+' .rv-lap'),improved)
  await a.act('remove')
  await a.act('cancel')
  assert.ok(await a.p.isVisible(row(a.uid)))
  await a.act('remove')
  await a.act('confirm')
  await a.p.waitForSelector(row(a.uid),{state:'detached'})
  await b.act('refresh')
  await b.p.waitForSelector(row(b.uid))
  assert.equal(await b.p.locator(row(a.uid)).count(),0,'withdrawal must reach the other driver')
  await a.act('back')
  await weekly(a)
  assert.deepEqual(faults,[])
  console.log('Rank consent, three laps, two ghost challenges, friendship, personal best, withdrawal and weekly return passed')
}catch(error){
  for(const [index,{p}] of players.entries()){
    console.error((await p.locator('body').innerText().catch(()=>'')).slice(-500))
    await shot(p,'error'+index).catch(()=>{})
  }
  console.error(faults)
  throw error
}finally{
  await browser?.close()
  server.close()
}
