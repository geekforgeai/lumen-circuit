// Three independent browsers on the local directory and relay. Set
// GOMOKU_SHOTS to a file prefix to keep desktop and landscape mobile captures.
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
const prefix=process.env.GOMOKU_SHOTS
// Optional wall-clock race. Three more observers join after seven moves.
const lap=process.env.GOMOKU_LAP==='1'
let browser

async function driver(name,car,touch=false){
  const p=await browser.newPage({
    viewport:touch?{width:844,height:390}:{width:1280,height:720},
    isMobile:touch,hasTouch:touch,deviceScaleFactor:process.env.CI?0.65:1
  })
  p.setDefaultTimeout(20000)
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
  const click=selector=>touch?p.tap(selector):p.click(selector)
  const d={p,touch,click}
  players.push(d)
  await p.goto(site.href)
  if(lap)await homeAction(p,'#assist')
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
async function join({p,click},code){
  await p.fill('#roomCode',code)
  await click('#roomJoin')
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

// Wait for each client to acknowledge the same turn and seat colours before
// moving on. This includes the observer, who never submits a legal move.
async function stage(status,ply,black=0){
  const selector='#playStage[data-status="'+status+'"][data-ply="'+ply+'"]'+
    '[data-black="'+black+'"][data-white="'+(1-black)+'"]'
  await all(async({p},seat)=>{
    const role=seat>=2?'spectator':'player'
    await p.waitForSelector(selector+'[data-role="'+role+'"]')
  })
}
async function move({p,touch},col,row){
  const board=await p.locator('#gomokuBoard').boundingBox()
  assert.ok(board&&board.width>0&&board.height>0,'board missing')
  const viewport=p.viewportSize()
  assert.ok(board.x>=-1&&board.y>=-1&&board.x+board.width<=viewport.width+1&&
    board.y+board.height<=viewport.height+1,'board clipped '+JSON.stringify(board))
  // The 15 intersections on either axis have one grid unit of margin.
  const x=board.x+(col+1)*board.width/16,y=board.y+(row+1)*board.height/16
  if(touch)await p.touchscreen.tap(x,y)
  else await p.mouse.click(x,y)
}

async function invite(host,guest){
  await host.click('#roomPlay')
  await host.p.waitForSelector('#playGomoku')
  await shot(host,'choose')
  if(!lap)await compact(host,'picker',['#playOffer','#playTarget','#playGomoku','#playRace','#playMahjong','#playDismiss','#crewChat'])
  await host.click('#playOffer:enabled')
  await guest.p.waitForSelector('#playAccept:enabled')
  await shot(guest,'invite-mobile')
  await guest.click('#playDecline')
  await guest.p.waitForSelector('#playAccept',{state:'hidden'})
  await host.click('#roomPlay:enabled')
  await host.click('#playOffer:enabled')
  await guest.click('#playAccept')
  await stage('playing',0)
  await all(async({p})=>{
    await p.waitForSelector('#gomokuBoard')
    await settled(p)
  })
  console.log('Invitation, decline, acceptance and spectator seating passed')
}

async function play(host,guest,observer){
  // Illegal taps must not consume Black's turn. A later room message also
  // confirms that the observer can still interact while viewing the board.
  await move(observer,1,1)
  await move(guest,2,2)
  const line='我来观战啦！'
  await observer.p.fill('#crewText',line)
  await observer.p.keyboard.press('Enter')
  await all(({p})=>p.locator('#crewLog [data-speaker="2"]').filter({hasText:line}).waitFor())
  await stage('playing',0)
  const moves=[[7,7],[7,8],[6,7],[8,8],[8,7],[6,8],[5,7],[5,8],[9,7]]
  for(const [i,[col,row]] of moves.entries()){
    if(i===1)await move(guest,7,7) // occupied intersection
    await move(i%2?guest:host,col,row)
    await stage(i===8?'won':'playing',i+1)
    if(i===6){
      await shot(host,'board')
      await shot(guest,'board-mobile')
      if(!lap)await compact(guest,'field',['#gomokuBoard','#crewChat','.five-players','#playResign','.five-turn'])
      await shot(observer,'spectator')
      if(lap){
        const code=await host.p.innerText('#roomCopy strong')
        for(const [idx,name] of ['小鱼','北辰','青柠'].entries()){
          const other=await driver(name,idx+3,idx!==1)
          await other.p.fill('#roomCode',code)
          await other.click('#roomJoin')
          await stage('playing',7)
        }
        await shot(players[3],'late-observer')
        console.log('All late observers recovered seven moves')
      }
    }
  }
  await shot(host,'win')
  await shot(guest,'win-mobile')
  await host.click('#playRematch')
  await stage('won',9)
  await guest.click('#playRematch')
  await stage('playing',0,1)
  await settled(guest.p)
  await move(guest,7,7)
  await stage('playing',1,1)
  await host.click('#playResign')
  await host.click('#playConfirm')
  await stage('resigned',1,1)
  await shot(guest,'resigned-mobile')
  console.log('Observer chat, legal turns, five in a row, colour swap and resignation passed')
}

async function returnToRace(host,guest,observer,code){
  await guest.click('#playReturn')
  await all(async({p})=>{
    await p.waitForSelector('#playStage',{state:'hidden'})
    await p.waitForSelector(room)
    assert.equal(await p.innerText('#roomCopy strong'),code)
    assert.equal(await p.locator('.room-slot:not(.empty)').count(),players.length)
  })
  await Promise.all(players.slice(1).map(d=>d.click('#roomReady')))
  await host.p.waitForSelector('#roomStart:enabled')
  await shot(host,'back')
  if(lap){
    await host.click('#roomStart')
    await all(async({p,touch})=>{
      await p.waitForSelector('#race:visible',{timeout:50000})
      if(!touch)await p.keyboard.down('ArrowUp')
      await p.waitForSelector('#resultBack',{timeout:180000})
      if(!touch)await p.keyboard.up('ArrowUp')
    })
    const results=await all(({p})=>p.locator('.result-body .scoreLine').evaluateAll(rows=>
      rows.map(row=>['.result-place','.driverName','.result-time'].map(q=>row.querySelector(q).firstChild.textContent))))
    assert.equal(results[0].length,6)
    for(const table of results)assert.deepEqual(table,results[0])
    for(const row of results[0])assert.match(row[2],/^\d+:\d\d\.\d\d$/)
    console.log('Six identical standings after Gomoku',results[0])
    await shot(guest,'results')
    await host.click('#resultBack')
    await host.click('#roomPlay')
    await host.p.waitForSelector('#playOffer:disabled')
    await guest.click('#resultBack')
    await host.p.waitForSelector('#playOffer:enabled')
    assert.equal(await host.p.locator('#playTarget option').count(),1)
    await host.click('#playOffer')
    await guest.click('#playAccept')
    await guest.p.waitForSelector('#playStage[data-status="playing"][data-ply="0"]')
    await host.click('#playResign')
    await host.click('#playConfirm')
    await host.click('#playReturn')
    console.log('Only returned players could receive the next invitation')
  }
  await host.click('#roomLeave')
  await host.click('#roomDisband')
  await homeAction(host.p,'#friends')
  await host.click('#roomPublic:enabled')
  await host.p.waitForSelector(room)
  assert.ok(await host.p.isHidden('#roomPlay'),'public room exposes private play')
  await host.click('#roomLeave')
  console.log('Room code, seats, race readiness and public room isolation passed')
}

try{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:[
    '--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-renderer-backgrounding',
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  const host=await driver('星野',1)
  await host.click('#roomHost')
  await host.p.waitForSelector(room)
  const code=await host.p.innerText('#roomCopy strong')
  assert.match(code,/^\d{6}$/)
  const guest=await driver('晴川',0,true)
  await join(guest,code)
  const observer=await driver('小满',2)
  await join(observer,code)
  await all(({p})=>p.locator('.room-slot:not(.empty)').nth(2).waitFor())
  await shot(host,'room')
  await invite(host,guest)
  await play(host,guest,observer)
  await returnToRace(host,guest,observer,code)
  assert.deepEqual(errors,[])
}catch(error){
  for(const [i,d] of players.entries()){
    await shot(d,'error'+i).catch(()=>{})
    console.error((await d.p.innerText('body',{timeout:1500}).catch(()=>'')).slice(-420))
  }
  throw error
}finally{
  await browser?.close()
  server.close()
}
