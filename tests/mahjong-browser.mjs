// Exercise the shipped game with real clicks and taps. MJ_SHOTS is an optional
// screenshot prefix. MJ_FULL=1 continues the room game through settlement.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'
import {checkRecovery} from './mahjong-recovery.mjs'
import {homeAction} from './home-menu.mjs'

const bundle=new URL('../dist/逐光环线.html',import.meta.url)
const site=new URL('http://127.0.0.1'),origins=new Set()
const table='#mahjongDialog[open]',room='#roomDialog[data-screen=room]'
const hand='.mj-hand button.mj-card',discard='button[data-mj=discard]:enabled'
const prefix=process.env.MJ_SHOTS,full=process.env.MJ_FULL==='1'
const errors=[],open=new Set()
let server
const browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:[
  '--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-renderer-backgrounding',
  '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})

async function driver(label,touch,offline,portrait=false){
  const viewport=!touch?{width:1280,height:720}:portrait?{width:390,height:844}:{width:844,height:390}
  const ctx=await browser.newContext({viewport,isMobile:touch,hasTouch:touch,offline,
    serviceWorkers:'block',reducedMotion:'reduce'})
  if(offline){
    await ctx.addInitScript(()=>{
      for(const k of ['RTCPeerConnection','webkitRTCPeerConnection','mozRTCPeerConnection'])
        Object.defineProperty(window,k,{value:undefined,configurable:true})
    })
  }
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(['data:','blob:'].includes(url.protocol)||(offline?url.href===bundle.href:url.origin===site.origin))
      return route.continue()
    errors.push(label+' unexpected request to '+url.origin)
    return route.abort()
  })
  await ctx.routeWebSocket('**/*',ws=>{
    if(!offline&&new URL(ws.url()).host===site.host)return ws.connectToServer()
    errors.push(label+' unexpected socket')
    return ws.close()
  })
  const p=await ctx.newPage()
  p.on('pageerror',e=>errors.push(label+' '+e.message))
  p.setDefaultTimeout(15000)
  const click=q=>touch?p.tap(q):p.click(q)
  const d={p,click,label,touch,close:async()=>{open.delete(d);await ctx.close()}}
  open.add(d)
  await p.goto(offline?bundle.href:site.href)
  if(offline)assert.ok(await p.evaluate(()=>!navigator.onLine&&!window.RTCPeerConnection))
  else{
    await homeAction(p,'#friends')
    await p.waitForSelector('#roomQuick:enabled')
    await p.fill('#roomName',label)
  }
  return d
}

async function shot({p,label},stage){
  if(prefix)await p.screenshot({path:prefix+'-'+label+'-'+stage+'.jpg',quality:93,animations:'disabled'})
}
const phase=(p,name)=>p.waitForSelector(table+'[data-phase="'+name+'"]')
const cards=p=>p.locator(hand).evaluateAll(els=>els.map(el=>Number(el.dataset.tile)))
const suit=n=>Math.floor(n/9)

async function layout(d,label,controls){
  const faults=await d.p.evaluate(async selectors=>{
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
    const errors=[]
    for(const q of selectors){
      const nodes=document.querySelectorAll(q)
      if(!nodes.length)errors.push(q+' missing')
      for(const el of nodes){
        const r=el.getBoundingClientRect()
        if(!r.width||!r.height||r.left< -1||r.top< -1||r.right>innerWidth+1||r.bottom>innerHeight+1)
          errors.push(q+' clipped')
        if(!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))errors.push(q+' covered')
      }
    }
    return errors
  },['#mjExit',hand+':enabled',...controls])
  await shot(d,label)
  assert.deepEqual(faults,[],d.label+' '+label+' '+faults.join(', '))
}

async function deal(d,me,bots){
  const {p,click}=d
  await phase(p,'exchange')
  assert.equal(await p.getAttribute(table,'data-me'),String(me))
  assert.equal(await p.getAttribute(table,'data-bots'),String(bots))
  const own=await cards(p)
  assert.equal(own.length,me===0?14:13)
  assert.ok(own.every(t=>Number.isInteger(t)&&t>=0&&t<27))
  assert.equal(await p.locator('.mj-rack .mj-tile:not(.mj-back)').count(),0,'opponent hand visible')
  assert.equal(await p.locator('.mj-rack .mj-back').count(),53-own.length)
  await click('#mjHint')
  await p.waitForSelector('#mjExchange:enabled')
  const selected=await p.locator(hand+'[aria-pressed="true"]').evaluateAll(els=>els.map(el=>Number(el.dataset.tile)))
  assert.equal(selected.length,3)
  assert.equal(new Set(selected.map(suit)).size,1)
  await layout(d,'exchange',['#mjHint','#mjExchange'])
  return own
}

async function chooseMissing(d){
  const {p}=d
  await phase(p,'ding')
  const own=await cards(p)
  const counts=[0,1,2].map(s=>own.filter(t=>suit(t)===s).length)
  assert.equal(await p.locator('.mj-hand .mj-in').count(),3)
  assert.equal(await p.locator('button[data-mj=ding]:enabled').count(),3)
  await shot(d,'ding')
  // Choose a suit with several tiles so a normal shuffled deal always tests
  // the missing-suit rule, including during the first several human turns.
  d.missing=counts.indexOf(Math.max(...counts))
  await d.click('button[data-mj=ding][data-suit="'+d.missing+'"]')
}

async function playTile(d){
  const {p,click}=d
  const before=Number(await p.getAttribute(table,'data-rev'))
  const allowed=await p.locator(hand+':enabled').evaluateAll(els=>els.map(el=>Number(el.dataset.tile)))
  const own=await cards(p),required=own.filter(t=>suit(t)===d.missing)
  assert.deepEqual(allowed,required.length?required:own,'incorrect legal discards')
  await click(hand+':enabled')
  await click(discard)
  await p.waitForSelector(table+':not([data-rev="'+before+'"])')
}

// Use real pointer capture. A drag reversed before release must leave the
// exact same rack; a second, committed drag must discard only that tile.
async function slide(d){
  const {p,touch}=d
  const ref=await cards(p)
  const rev=await p.getAttribute(table,'data-rev')
  const allowed=p.locator(hand+':enabled')
  const card=allowed.nth(Math.floor(await allowed.count()/2))
  const tile=await card.getAttribute('data-tile')
  const rect=await card.boundingBox()
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2
  const cdp=touch?await p.context().newCDPSession(p):null
  const send=(type,rise=0)=>cdp.send('Input.dispatchTouchEvent',{
    type:'touch'+type,touchPoints:type==='End'?[]:[{x,y:y-rise,id:1}]})
  const move=rise=>touch?send('Move',rise):p.mouse.move(x,y-rise)
  for(const cancel of [true,false]){
    if(touch)await send('Start')
    else{await p.mouse.move(x,y);await p.mouse.down()}
    await move(rect.height*1.63)
    await p.waitForSelector('.mj-drag.mj-armed .mj-ghost')
    assert.equal(await p.getAttribute('.mj-lifted','data-tile'),tile)
    if(cancel){
      await shot(d,'drag')
      await move(0)
      await p.waitForSelector('.mj-drag:not(.mj-armed)')
    }
    if(touch)await send('End')
    else await p.mouse.up()
    await p.waitForSelector('.mj-drag',{state:'detached'})
    if(cancel){
      assert.deepEqual(await cards(p),ref)
      assert.equal(await p.getAttribute(table,'data-rev'),rev)
      assert.equal(await p.locator(hand+'[aria-pressed=true]').count(),0)
    }
  }
  await cdp?.detach()
  await p.waitForSelector('.mj-river.mj-pos0 .mj-flat[data-tile="'+tile+'"]')
  assert.equal(await p.locator('.mj-river.mj-pos0 .mj-flat').count(),1)
}

async function exit(d,confirm){
  await d.click('#mjExit')
  const button=d.p.locator('#mjSheet[open]').getByRole('button',{name:confirm?'确认退出':'继续',exact:true})
  if(d.touch)await button.tap()
  else await button.click()
  await d.p.waitForSelector('#mjSheet[open]',{state:'hidden'})
  if(!confirm)await d.p.waitForSelector(table)
}

async function solo(label,touch,portrait=false){
  const d=await driver(label,touch,true,portrait),{p,click}=d
  if(portrait)await click('#portraitMahjong')
  else await homeAction(p,'#mahjong')
  const own=await deal(d,0,3)
  const chosen=()=>p.locator(hand+'[aria-pressed=true]').evaluateAll(els=>els.map(el=>el.dataset.tile))
  const beforeSwitch=await chosen()
  await click('#mjSolo8')
  assert.equal(await p.innerText('#mjRound'),'1/8')
  assert.deepEqual(await cards(p),own,'series length must not redeal the first hand')
  assert.deepEqual(await chosen(),beforeSwitch)
  await click('#mjSolo4')
  assert.equal(await p.innerText('#mjRound'),'1/4')
  await click('#mjVoice')
  assert.equal(await p.getAttribute('#mjVoice','aria-pressed'),'false')
  await click('#mjVoice')
  assert.equal(await p.getAttribute('#mjVoice','aria-pressed'),'true')
  if(touch&&!portrait){
    for(const [width,height] of [[390,844],[568,320],[844,390]]){
      await p.setViewportSize({width,height})
      await layout(d,'rotate-'+width,['#mjExchange:enabled','#mjHint'])
      assert.deepEqual(await cards(p),own)
    }
  }
  await click('#mjExchange')
  await chooseMissing(d)
  await phase(p,'play')
  const before=await cards(p)
  await exit(d,false)
  assert.deepEqual(await cards(p),before)
  await layout(d,'play',['#mjHint'])
  await slide(d)
  await p.waitForFunction(()=>document.querySelectorAll('.mj-hand .mj-card').length===13)
  await exit(d,true)
  await p.waitForSelector(table,{state:'hidden'})
  await p.waitForSelector(portrait?'#portraitMahjong':'#events')
  assert.ok(await p.isHidden('#roomDialog')&&await p.isHidden('#race'))
  await d.close()
  console.log('Offline deal, exchange, missing suit, discard and exit passed',label)
}

// Compare public data in absolute seat order. Each client sees their own
// seat at the bottom and opponents rotated by one, two and three positions.
async function read(d){
  return d.p.locator(table).evaluate(el=>{
    const {phase,rev,me,turn}=el.dataset
    const rivers=Array.from({length:4},(_,i)=>{
      const q='.mj-river.mj-pos'+((i+4-Number(me))%4)+' .mj-tile'
      return Array.from(el.querySelectorAll(q),t=>t.getAttribute('aria-label'))
    })
    return {phase,rev,turn,wall:el.querySelector('.mj-wall b').textContent,rivers,
      pass:!!el.querySelector('button[data-mj=pass]:enabled')}
  })
}
async function sharedPlay(players){
  const played=[0,0]
  let settled=false
  const limit=Date.now()+(full?180000:60000)
  while(Date.now()<limit){
    const [a,b]=await Promise.all(players.map(read))
    if(a.rev===b.rev&&a.phase===b.phase){
      assert.equal(a.turn,b.turn)
      assert.equal(a.wall,b.wall)
      assert.deepEqual(a.rivers,b.rivers)
      if(a.phase==='over'){
        await Promise.all(players.map(async d=>{
          await d.p.waitForSelector('#mjResult')
          await shot(d,'result')
        }))
        settled=true
        break
      }
      if(a.phase==='play'&&Number(a.turn)<2){
        const i=Number(a.turn)
        if(played[i]===2)await shot(players[i],'turn')
        await playTile(players[i])
        played[i]++
        if(!full&&played.every(n=>n>=3))break
        continue
      }
      if(a.phase==='claim'&&(a.pass||b.pass)){
        await Promise.all(players.filter((_,i)=>i?b.pass:a.pass).map(d=>d.click('button[data-mj=pass]:enabled')))
      }
    }
    // If a peer is behind, wait for that one. If both agree, the next
    // computer choice or response must advance the authoritative revision.
    const i=Number(a.rev)<=Number(b.rev)?0:1
    await players[i].p.waitForSelector(table+':not([data-rev="'+(i?b.rev:a.rev)+'"])')
  }
  assert.ok(played.every(n=>n>=3),'too few turns '+played)
  if(full)assert.ok(settled,'game did not finish')
  return settled
}

async function friends(){
  server=createGameServer({site,origins},await readFile(bundle,'utf8'))
  server.service.listen(0,'127.0.0.1')
  await once(server.service,'listening')
  site.port=String(server.service.address().port)
  origins.add(site.origin)
  const host=await driver('星野',false,false)
  await host.click('#roomHost')
  await host.p.waitForSelector(room)
  const code=await host.p.innerText('#roomCopy strong')
  assert.match(code,/^\d{6}$/)
  const guest=await driver('晴川',true,false)
  await guest.p.fill('#roomCode',code)
  await guest.click('#roomJoin')
  await guest.p.waitForSelector('#roomReady:enabled')
  await host.p.locator('.room-slot:not(.empty)').nth(1).waitFor()
  await host.click('#roomPlay')
  await host.click('#playMahjong')
  await host.p.waitForSelector('#playTiles:enabled')
  await shot(host,'picker')
  await host.click('#playTiles')
  const players=[host,guest]
  const both=fn=>Promise.all(players.map(fn))
  const hands=await both((d,i)=>deal(d,i,2))
  const all=hands.flat()
  assert.ok(all.every(t=>all.filter(v=>v===t).length<=4),'impossible shared deck')
  await both(d=>d.click('#mjExchange'))
  await both(chooseMissing)
  await both(d=>phase(d.p,'play'))
  if(await sharedPlay(players)){
    const [a,b]=await both(({p})=>p.locator('.mj-score').evaluateAll(rows=>rows.map(row=>({
      seat:row.querySelector('bdi').textContent[0],score:Number(row.querySelector('strong').textContent),
      outcome:row.querySelector('span').textContent,
      hand:Array.from(row.querySelectorAll('.mj-tile'),t=>t.getAttribute('aria-label'))
    }))))
    assert.equal(a.length,4)
    assert.equal(a.reduce((sum,row)=>sum+row.score,0),0)
    assert.deepEqual(a,b)
    await host.click('#mjAgain')
    await both(async({p},i)=>{
      await phase(p,'exchange')
      assert.equal((await cards(p)).length,i===1?14:13,'dealer did not rotate')
      assert.equal(await p.locator('.mj-river .mj-tile').count(),0)
      assert.ok(await p.isHidden('#mjResult'))
    })
    console.log('Matching settlement and dealer rotation passed')
  }
  await exit(host,true)
  await both(async({p})=>{
    await p.waitForSelector(table,{state:'hidden'})
    await p.waitForSelector(room)
    assert.equal(await p.innerText('#roomCopy strong'),code)
    assert.equal(await p.locator('.room-slot:not(.empty)').count(),2)
  })
  await guest.click('#roomReady')
  await host.p.waitForSelector('#roomStart:enabled')
  console.log('Two friends and two computers passed private deals, synchronized discards and return to racing')
}

try{
  await checkRecovery(browser)
  await solo('desktop',false)
  await solo('mobile',true)
  await solo('portrait',true,true)
  await friends()
  assert.deepEqual(errors,[])
}catch(e){
  for(const d of open){
    await shot(d,'error').catch(()=>{})
    console.error(d.label,await d.p.isVisible(table)?await read(d).catch(()=>null):'table not open')
  }
  console.error(errors)
  throw e
}finally{
  await browser.close()
  server?.close()
}
