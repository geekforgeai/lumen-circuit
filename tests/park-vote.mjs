// Four independent browsers on the local directory and relay. Optional
// PARK_VOTE_SHOTS prefix and PARK_MANAGER_RACE=1 for delegated start.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'
import {homeAction} from './home-menu.mjs'

const site=new URL('http://127.0.0.1'),origins=new Set()
const server=createGameServer({site,origins},await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8'))
server.service.listen(0,'127.0.0.1')
await once(server.service,'listening')
site.port=String(server.service.address().port)
origins.add(site.origin)

const players=[],errors=[]
const all=fn=>Promise.all(players.map(fn))
const room='#roomDialog[data-screen=room]'
const prefix=process.env.PARK_VOTE_SHOTS
let browser

async function driver(name,car,touch=false,park=false){
  const p=await browser.newPage({
    viewport:touch?{width:844,height:390}:{width:1280,height:720},
    isMobile:touch,hasTouch:touch,deviceScaleFactor:process.env.CI?0.65:1
  })
  p.setDefaultTimeout(16000)
  p.on('pageerror',e=>errors.push(name+' '+e.message))
  p.on('websocket',socket=>{
    if(new URL(socket.url()).host!==site.host)errors.push('unexpected external socket')
  })
  await p.route('**/*',r=>{
    const url=new URL(r.request().url())
    if(!/^https?:$/.test(url.protocol)||url.origin===site.origin)return r.continue()
    errors.push('unexpected external request')
    return r.abort()
  })
  const click=(selector,options)=>touch?p.tap(selector,options):p.click(selector,options)
  const d={p,touch,click,park,name}
  players.push(d)
  await p.goto(site.href+(park?'#park':''))
  if(park){
    await p.waitForSelector('#parkJoin')
    return d
  }
  for(let i=0;i<car;i++)await click('#nextCar')
  await homeAction(p,'#friends')
  await p.waitForSelector('#roomQuick:enabled')
  await p.fill('#roomName',name)
  return d
}

async function settled(p){
  await p.evaluate(async()=>{
    const short=document.getAnimations().filter(a=>a.effect?.getComputedTiming().endTime<=500)
    await Promise.allSettled(short.map(a=>a.finished))
  })
}
async function shot({p},label){
  if(!prefix)return
  await settled(p)
  await p.screenshot({path:prefix+'-'+label+'.jpg',quality:93})
}
async function join({p,click,park,name},code){
  if(park){
    await click('#parkJoin')
    await p.fill('#parkName',name)
    await p.fill('#parkCode',code)
    await click('#parkSubmit')
  }else{
    await p.fill('#roomCode',code)
    await click('#roomJoin')
  }
  await p.waitForSelector('#roomReady:enabled')
  assert.equal(await p.innerText('#roomCopy strong'),code)
}

// Exercise a compact landscape screen and restore the playing size before
// continuing. The field, primary controls and composer must remain reachable.
async function compact(d,part,selectors){
  const {p}=d,original=p.viewportSize()
  try{
    for(const [width,height] of [[568,320],[480,270],[1024,768]]){
      await p.setViewportSize({width,height})
      await settled(p)
      const issues=await p.evaluate(selectors=>{
        const boxes=selectors.map(q=>[q,document.querySelector(q).getBoundingClientRect()])
        const errors=[]
        for(const [i,[q,b]] of boxes.entries()){
          if(!b.width||!b.height||b.top< -1||b.bottom>innerHeight+1||b.left< -1||b.right>innerWidth+1)errors.push(q+' off screen')
          for(const [r,c] of boxes.slice(i+1))
            if(Math.min(b.right,c.right)-Math.max(b.left,c.left)>2&&Math.min(b.bottom,c.bottom)-Math.max(b.top,c.top)>2)
              errors.push(q+' overlaps '+r)
        }
        return errors
      },selectors)
      await shot(d,part+width)
      assert.deepEqual(issues,[],part+' '+width+' '+issues.join(', '))
    }
  }finally{await p.setViewportSize(original);await settled(p)}
}


const waitAll=q=>all(({p})=>p.waitForSelector(q))
const hidden=q=>all(({p})=>p.waitForSelector(q,{state:'hidden'}))
const screen=async(d,q)=>{await d.click('#roomPlay');await d.click(q)}
const finish=async d=>{
  await d.click('#mjExit')
  await d.p.locator('#mjSheet[open]').getByRole('button',{name:'确认退出',exact:true}).click()
  await hidden('#mahjongDialog[open]')
}
const propose=async(d,q,rounds)=>{
  await screen(d,q)
  if(rounds)await d.click('#mjRoom'+rounds)
  await d.click('#playPropose')
  await waitAll('#voteCard')
}
const vote=async(d,yes=true)=>d.click(yes?'#voteYes:enabled':'#voteNo')
// Hold the real reconnect welcome until a newer host vote has reached the
// guest. This forces the same-round reorder that used to lose the seat after
// 20 seconds, even while the driver was receiving fresh snapshots.
async function reorderWelcome(p){
  let interrupt,hold=false,delayed,replayed=false
  await p.routeWebSocket('**/lumen/relay',ws=>{
    const relay=ws.connectToServer()
    interrupt=async()=>{
      hold=true
      await relay.close()
      await ws.close()
    }
    relay.onMessage(data=>{
      const packet=JSON.parse(data).packet
      if(hold&&packet?.t==='welcome'){
        delayed=data
        return
      }
      ws.send(data)
      if(delayed&&packet?.t==='lobby'&&packet.vote?.active){
        assert.ok(packet.vote.seq>JSON.parse(delayed).packet.vote.seq)
        ws.send(delayed)
        delayed=undefined
        hold=false
        replayed=true
      }
    })
  })
  return {
    interrupt:()=>interrupt(),
    held:()=>!!delayed,
    replayed:()=>replayed
  }
}
const start=async()=>{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:[
    '--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-renderer-backgrounding',
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  const host=await driver('星野',1)
  await host.click('#roomHost')
  await host.p.waitForSelector(room)
  const code=await host.p.innerText('#roomCopy strong')
  assert.match(code,/^\d{6}$/)
  const guest=await driver('晴川',0,true,true)
  await join(guest,code)
  const observer=await driver('小满',2)
  const network=await reorderWelcome(observer.p)
  await join(observer,code)
  const fourth=await driver('飞羽',3,true)
  await join(fourth,code)
  await all(({p})=>p.locator('.room-slot:not(.empty)').nth(3).waitFor())
  await shot(host,'room')
  await screen(host,'#playManage')
  await host.p.selectOption('#playManager','1')
  await shot(host,'delegate')
  await host.click('#playAssign')
  await guest.p.waitForSelector('#roomNext:visible')
  await shot(guest,'manager')
  const course=await host.p.innerText('.room-route h3')
  await guest.click('#roomNext')
  await all(({p})=>p.waitForFunction((before)=>document.querySelector('.room-route h3').textContent!==before,course))
  await guest.click('[data-room-laps="2"]')
  await host.p.waitForSelector('[data-room-laps="2"][aria-pressed="true"]')
  await guest.click('#roomReady')
  await guest.click('#roomUnready')
  console.log('Four seats, manager, course, laps and readiness passed')
  await propose(host,'#playRace')
  assert.equal(await guest.p.locator('#roomNext').evaluate(el=>el.hidden),true)
  assert.equal(await guest.p.locator('#roomStart').evaluate(el=>el.hidden),true)
  const dropped=Date.now()
  await network.interrupt()
  await host.p.waitForSelector('#voteCard',{state:'hidden'})
  await guest.p.waitForSelector('#voteCard',{state:'hidden'})
  for(let i=0;i<100&&!network.held();i++)await new Promise(resolve=>setTimeout(resolve,100))
  assert.ok(network.held())
  await propose(host,'#playRace')
  assert.ok(network.replayed())
  await all(({p})=>p.waitForSelector('#voteCard',{state:'hidden',timeout:19000}))
  // Let the reconnect watchdog fire before asserting that all seats survived.
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,dropped+21000-Date.now())))
  await all(async({p})=>{
    assert.ok(await p.isVisible(room))
    assert.equal(await p.innerText('#roomCopy strong'),code)
    assert.equal(await p.locator('.room-slot:not(.empty)').count(),4)
  })
  assert.equal(await guest.p.innerText('#roomTitle'),'好友休闲房')
  await guest.p.waitForSelector('#roomNext:visible')
  console.log('Disconnect cancellation, delayed welcome, timeout and retained room passed')
  await propose(guest,'#playMahjong',8)
  await vote(observer)
  await waitAll('#voteSeats .agreed:nth-child(3)')
  await shot(host,'ballot')
  await shot(fourth,'mobile')
  await compact(host,'ballot',['#voteYes','#voteNo','#voteSeats','#playDismiss','#crewChat'])
  await vote(fourth,false)
  await hidden('#voteCard')
  console.log('Proposal, mobile ballot and decline passed')
  await screen(guest,'#playMahjong')
  await shot(guest,'tiles-mobile')
  await guest.click('#playTiles:enabled')
  await waitAll('#mahjongDialog[open][data-phase="exchange"]')
  await finish(host)
  await screen(host,'#playManage')
  await host.p.selectOption('#playManager','0')
  await host.click('#playAssign')
  await guest.p.waitForSelector('#roomNext',{state:'hidden'})
  console.log('Manager may open mahjong, only host can close and revoke delegation')
  await propose(guest,'#playMahjong',8)
  await Promise.all([vote(host),vote(observer),vote(fourth)])
  await waitAll('#mahjongDialog[open][data-phase="exchange"]')
  for(const d of players)assert.equal(await d.p.innerText('#mjRound'),'1/8')
  await shot(host,'tiles-8')
  await finish(host)
  console.log('Guest-proposed eight-hand table passed')
  await propose(guest,'#playGomoku')
  await shot(observer,'back')
  await Promise.all([vote(host),vote(observer),vote(fourth)])
  await waitAll('#playStage[data-status="playing"][data-black="0"][data-white="1"]')
  for(const d of [observer,fourth])assert.equal(await d.p.getAttribute('#playStage','data-role'),'spectator')
  await host.click('#playResign')
  await host.click('#playConfirm')
  await host.click('#playReturn')
  await hidden('#playStage')
  console.log('Gomoku unanimous consent and spectators passed')
  // The last tap can finish only after all four WebGL views start rendering
  // on software GPU runners. Bound input and the four race views together.
  const raceWait={timeout:50000}
  const launchRace=(drivers,selector)=>Promise.all([
    ...drivers.map(d=>d.click(selector,raceWait)),
    all(({p})=>p.waitForSelector('#race:visible',raceWait))
  ])
  if(process.env.PARK_MANAGER_RACE==='1'){
    await screen(host,'#playManage')
    await host.p.selectOption('#playManager','1')
    await host.click('#playAssign')
    await guest.p.waitForSelector('#roomNext:visible')
    await Promise.all([guest,observer,fourth].map(d=>d.click('#roomReady')))
    await launchRace([guest],'#roomStart:enabled')
  }else{
    await propose(observer,'#playRace')
    await launchRace([host,guest,fourth],'#voteYes:enabled')
  }
  await shot(guest,'race')
  console.log('All four drivers reached the race')
  await guest.click('#pauseRace')
  for(const label of ['离开房间','确认离开'])await guest.p.locator('#choices button').filter({hasText:label}).click()
  await guest.p.waitForSelector('#parkHost')
  console.log('Leaving a running race returned the guest to the park')
  assert.deepEqual(errors,[])
}
try{await start()}catch(err){
  for(const [i,d] of players.entries()){
    await shot(d,'error'+i).catch(()=>{})
    console.error((await d.p.innerText('body',{timeout:1500}).catch(()=>'')).slice(-360))
  }
  throw err
}finally{await browser?.close();server.close()}
