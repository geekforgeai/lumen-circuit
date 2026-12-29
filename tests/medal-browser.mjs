import {homeAction} from './home-menu.mjs'
// Run against the built game. MEDAL_SHOTS=.review/v181 saves review images.
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'
import {createDrive} from '../src/drive.ts'
import {getCourse} from '../src/track-layout.ts'
import {createRankRecorder} from '../src/rank-replay.ts'
import {officialRuns} from '../src/medal-runs.ts'
import {medalTime} from '../src/medal.ts'
import {createLapDriver} from './lapDriver.ts'
import {freezeAtCountdown,installClock} from './race-clock.mjs'

const site=new URL('http://127.0.0.1'),origins=new Set()
const server=createGameServer({site,origins},await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8'))
server.service.listen(0,'127.0.0.1')
await once(server.service,'listening')
site.port=String(server.service.address().port)
origins.add(site.origin)
const faults=[],requests=[]
let browser,p
const shot=async label=>{
  if(process.env.MEDAL_SHOTS)await p.screenshot({path:process.env.MEDAL_SHOTS+'-'+label+'.jpg',quality:92,animations:'disabled'})
}

// A separate local driver earns a verified public lap. Repeat those inputs
// with the game's normal keyboard bindings a second later in a private run.
async function rival(){
  const key=randomBytes(16).toString('hex')
  async function send(body){
    const res=await fetch(site.origin+'/lumen/directory',{method:'POST',
      headers:{Origin:site.origin,'X-Lumen-Origin':site.origin,'Content-Type':'text/plain'},
      body:JSON.stringify({...body,key})})
    assert.equal(res.status,200)
    const value=await res.json()
    assert.ok(!value.error,value.error)
    return value
  }
  const track=getCourse('harbor'),d=createDrive(track,'deep',7),driver=createLapDriver(track)
  const rec=createRankRecorder(),blocks=[]
  let prev={}
  for(let i=0;i<60*90&&d.lap===1;i++){
    const input=driver(d)
    const frame={...input,driftTap:input.drift&&!prev.drift,nitroTap:input.nitro&&!prev.nitro,
      sprayTap:input.spray||i===0,spray:false}
    rec.capture(frame)
    d.step(frame)
    const keys=[input.steer<0?'ArrowLeft':input.steer>0?'ArrowRight':'',input.drift?'ShiftLeft':'',input.nitro?'KeyE':''].filter(Boolean)
    const last=blocks.at(-1)
    if(last&&last.frames<12&&String(keys)===String(last.keys)&&!input.spray)last.frames++
    else blocks.push({keys,frames:1,spray:input.spray})
    prev=input
  }
  assert.equal(d.lap,2)
  await send({op:'social',action:'sync',state:'online',profile:{name:'夜航星',avatar:5,car:7}})
  const board=await send({op:'rank',action:'submit',course:'harbor',kind:'manual',car:7,profile:'deep',tape:rec.finish()})
  assert.ok(board.me.ghost)
  return {blocks,time:board.me.time}
}
async function open(touch){
  p=await browser.newPage({hasTouch:touch,isMobile:touch,deviceScaleFactor:process.env.CI?0.5:1,
    viewport:touch?{width:844,height:390}:{width:1280,height:720}})
  p.setDefaultTimeout(18000)
  p.on('pageerror',e=>faults.push(e.message))
  p.on('console',msg=>{if(/Shader Error|VALIDATE_STATUS|GL_INVALID/.test(msg.text()))faults.push(msg.text())})
  p.on('request',r=>{
    if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==site.origin)faults.push('unexpected external request')
    if(r.url().endsWith('/lumen/directory')){
      const body=r.postDataJSON()
      if(body.op==='rank')requests.push(body.action)
    }
  })
  await installClock(p)
  await p.goto(site.href)
  await shot(touch?'mobile-garage':'garage')
  await homeAction(p,'#medals')
  await p.waitForSelector('#medalView[open][data-page=collection]')
  assert.equal(await p.locator('[data-medal=track]').count(),14)
}
async function freeze(){
  await p.waitForSelector('#race.ranked',{timeout:45000})
  await p.evaluate(()=>window.freeze())
  await p.waitForFunction(()=>window.readyToTick(),null,{polling:60})
  assert.ok(!await p.isVisible('#resetCar'))
  await p.evaluate(()=>{
    for(let i=0;i<24&&document.querySelector('#count').textContent!=='GO!';i++)window.tick(160,160)
  })
  assert.equal(await p.textContent('#count'),'GO!')
}
async function lap(blocks,official){
  await freeze()
  assert.equal(await p.getAttribute('#race','data-medal'),official?'2':null)
  if(official)assert.match(await p.innerText('#position'),/金牌/)
  await p.evaluate(()=>window.tick(1000.1,200))
  await p.keyboard.down('ArrowUp')
  let held=[],total=0,seen=false
  for(const {keys,frames,spray} of blocks){
    for(const code of held)if(!keys.includes(code))await p.keyboard.up(code)
    for(const code of keys)if(!held.includes(code))await p.keyboard.down(code)
    if(spray)await p.keyboard.press('KeyW')
    held=keys
    await p.evaluate(n=>window.tick(n*1000/60,220),frames)
    total+=frames
    if(total>=84&&!seen){
      assert.match(await p.textContent('#delta'),/落后/)
      assert.match(await p.innerText('#names'),official?/官方幽灵/:/夜航星/)
      await shot(official?'race':'rival')
      seen=true
    }
  }
  for(const code of [...held,'ArrowUp'])await p.keyboard.up(code)
  if(await p.isVisible('#skipShot'))await p.click('#skipShot')
  await p.evaluate(()=>window.resumeFrames())
  await p.waitForSelector('#medalResult[open][data-page=result]')
}
async function desktop({blocks,time}){
  await open(false)
  const act=a=>p.click('[data-medal='+a+']'),result=a=>p.click('[data-mr='+a+']')
  await shot('collection')
  await act('goals')
  await p.click('[data-medal=tier][data-tier="2"]')
  await shot('goals')
  await act('ghost')
  assert.equal(await p.innerText('.mv-target'),medalTime(officialRuns('harbor','manual')[2].time))
  await shot('preview')
  await freezeAtCountdown(p)
  await act('start')
  await lap(blocks,true)
  assert.equal(await p.innerText('#medalResultTitle'),'首获金牌')
  assert.equal((await p.innerText('.mr-time')).trim(),medalTime(time+1))
  assert.deepEqual(requests,[],'official challenge should never require the leaderboard')
  await shot('gold')
  await result('recommend')
  await p.waitForSelector('#medalResult[data-target=player]')
  assert.equal(await p.innerText('.mr-name'),'夜航星')
  assert.match(await p.innerText('.mr-course'),/本机挑战/)
  assert.match(await p.innerText('.mr-gap'),/1\.00/)
  await shot('player')
  await result('next')
  assert.match(await p.innerText('.mr-name'),/官方幽灵.*白金/)
  await result('next')
  await freezeAtCountdown(p)
  await result('start')
  await lap(blocks,false)
  assert.match(await p.textContent('.mr-rival'),/落后\s*夜航星\s*1\.00/)
  assert.deepEqual(requests,['list','ghost'])
  await result('back')
  await p.waitForSelector('#medalView[open][data-page=goals]')
  await p.reload()
  assert.equal(await p.innerText('#medalCount'),'1 / 14')
  await homeAction(p,'#medals')
  await act('goals')
  assert.equal(await p.locator('[data-medal=tier][data-won=true]').count(),3)
  await p.selectOption('[data-medal=kind]','assist')
  assert.equal(await p.locator('[data-medal=tier][data-won=true]').count(),0)
  console.log('Gold, persistence, group isolation, verified rival and official fallback passed',medalTime(time+1))
  await p.close()
}

async function mobile(){
  await open(true)
  const act=a=>p.tap('[data-medal='+a+']')
  await p.tap('[data-medal=track][data-course=bridge]')
  await p.selectOption('[data-medal=kind]','assist')
  await shot('mobile-list')
  await act('goals')
  await p.tap('[data-medal=tier][data-tier="2"]')
  await shot('mobile-goals')
  await act('ghost')
  await act('prev')
  assert.equal(await p.innerText('.mv-target'),medalTime(officialRuns('bridge','assist')[1].time))
  await act('next')
  await shot('mobile-preview')
  await freezeAtCountdown(p)
  await act('start')
  await freeze()
  await p.evaluate(()=>window.tick(4200,200))
  assert.ok(Number(await p.innerText('#km'))>30)
  await shot('mobile-race')
  await p.tap('#pauseRace')
  await p.evaluate(()=>window.resumeFrames())
  await p.locator('#choices button').filter({hasText:'返回奖牌'}).tap()
  await p.waitForSelector('#medalView[open][data-page=ghost]')
  await act('home')
  await homeAction(p,'#rankings')
  await p.selectOption('[data-rank=kind]','assist')
  await p.tap('[data-rank=practice]')
  await p.waitForSelector('#medalView[open][data-page=ghost]')
  assert.equal(await p.inputValue('[data-medal=kind]'),'assist')
  // Finish an assisted touch lap on the empty board, then lose network
  // access. A failed lookup must still offer a playable official target.
  await freezeAtCountdown(p)
  await act('start')
  await freeze()
  for(let i=0;i<33&&!await p.isVisible('#skipShot');i++)await p.evaluate(()=>window.tick(2400,200))
  if(await p.isVisible('#skipShot'))await p.tap('#skipShot')
  await p.evaluate(()=>window.resumeFrames())
  await p.waitForSelector('#medalResult[open][data-page=result]')
  await shot('mobile-result')
  await p.context().setOffline(true)
  await p.clock.setFixedTime(Date.now()+31000) // expire the 30 s board cache
  const before=requests.length
  await p.tap('[data-mr=recommend]')
  await p.waitForSelector('#medalResult[data-target=official]')
  assert.deepEqual(requests.slice(before),['list'])
  await shot('mobile-official')
  await p.tap('[data-mr=start]')
  await p.waitForSelector('#race.ranked[data-medal="0"]')
  assert.ok(!requests.includes('submit'))
  console.log('Mobile course and tier selection, ghost race, pause, empty board practice passed')
}
try{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:[
    '--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-renderer-backgrounding',
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  await desktop(await rival())
  await mobile()
  assert.deepEqual(faults,[])
}catch(error){
  if(p&&!p.isClosed()){
    console.error((await p.locator('body').innerText().catch(()=>'')).slice(-420))
    await shot('error').catch(()=>{})
  }
  console.error(faults)
  throw error
}finally{
  await browser?.close()
  server.close()
}
