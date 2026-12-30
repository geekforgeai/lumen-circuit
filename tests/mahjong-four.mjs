// Four independent browser contexts, including two emulated touch devices.
// Run after npm run build. MJ_LATE=1 adds an attempted fifth arrival.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {createGameServer} from '../server/http.mjs'
import {homeAction} from './home-menu.mjs'

const bundle=new URL('../dist/逐光环线.html',import.meta.url)
const site=new URL('http://127.0.0.1'),origins=new Set()
const table='#mahjongDialog[open]',room='#roomDialog[data-screen=room]'
const hand='.mj-hand button.mj-card',discard='button[data-mj=discard]:enabled'
const prefix=process.env.MJ_SHOTS
const series=process.env.MJ_FINAL==='1',length=series?4:8
const errors=[],open=new Set()
let server
const browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:[
  '--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-renderer-backgrounding',
  '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})

async function driver(label,touch=false){
  const viewport=touch?{width:844,height:390}:{width:1280,height:720}
  const ctx=await browser.newContext({viewport,isMobile:touch,hasTouch:touch,
    serviceWorkers:'block',reducedMotion:'reduce'})
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(['data:','blob:'].includes(url.protocol)||url.origin===site.origin)
      return route.continue()
    errors.push(label+' unexpected request to '+url.origin)
    return route.abort()
  })
  await ctx.routeWebSocket('**/*',ws=>{
    if(new URL(ws.url()).host===site.host)return ws.connectToServer()
    errors.push(label+' unexpected socket')
    return ws.close()
  })
  const p=await ctx.newPage()
  p.on('pageerror',e=>errors.push(label+' '+e.message))
  p.setDefaultTimeout(15000)
  const click=q=>touch?p.tap(q):p.click(q)
  const d={p,click,label,touch,close:async()=>{open.delete(d);await ctx.close()}}
  open.add(d)
  await p.goto(site.href)
  if(series){
    await homeAction(p,'#socialMe')
    await p.locator('#socialId').filter({hasText:/\d{8}/}).waitFor()
    await click('#socialDialog [data-act=edit]')
    await p.fill('#socialName',label)
    await click('[data-avatar="'+['晴川','星野','明月','小满'].indexOf(label)+'"]')
    await click('#socialDialog [data-act=save]')
    await p.locator('.sv-name bdi').filter({hasText:label}).waitFor()
    await click('#socialDialog [data-act=back]')
  }
  await homeAction(p,'#friends')
  await p.waitForSelector('#roomQuick:enabled')
  await p.fill('#roomName',label)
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

async function deal(d,me,round){
  const {p,click}=d
  await phase(p,'exchange')
  assert.equal(await p.getAttribute(table,'data-me'),String(me))
  assert.equal(await p.getAttribute(table,'data-bots'),'0')
  assert.equal(await p.innerText('#mjRound'),round+'/'+length)
  assert.ok(await p.isHidden('#mjSolo4'))
  const own=await cards(p)
  assert.equal(own.length,me===round-1?14:13)
  assert.ok(own.every(t=>Number.isInteger(t)&&t>=0&&t<27))
  assert.equal(await p.locator('.mj-rack .mj-tile:not(.mj-back)').count(),0,'opponent hand visible')
  assert.equal(await p.locator('.mj-rack .mj-back').count(),53-own.length)
  await click('#mjHint')
  await p.waitForSelector('#mjExchange:enabled')
  const selected=await p.locator(hand+'[aria-pressed="true"]').evaluateAll(els=>els.map(el=>Number(el.dataset.tile)))
  assert.equal(selected.length,3)
  assert.equal(new Set(selected.map(suit)).size,1)
  await layout(d,'exchange-'+round,['#mjHint','#mjExchange','#mjChatToggle','#mjVoice'])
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

async function exit(d,confirm){
  await d.click('#mjExit')
  const button=d.p.locator('#mjSheet[open]').getByRole('button',{name:confirm?'确认退出':'继续',exact:true})
  if(d.touch)await button.tap()
  else await button.click()
  await d.p.waitForSelector('#mjSheet[open]',{state:'hidden'})
  if(!confirm)await d.p.waitForSelector(table)
}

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

const players=[]
const each=fn=>Promise.all(players.map(fn))
async function nextTurn(){
  for(let k=0;k<40;k++){
    const frames=await each(read),f=frames[0]
    const revs=frames.map(x=>+x.rev),lag=revs.indexOf(Math.min(...revs))
    if(Math.min(...revs)===Math.max(...revs)){
      for(const b of frames.slice(1)){
        assert.equal(b.phase,f.phase)
        assert.equal(b.turn,f.turn)
        assert.equal(b.wall,f.wall)
        assert.deepEqual(b.rivers,f.rivers)
      }
      if(f.phase==='over'||f.phase==='play'&&Number(f.turn)<players.length)return f
      if(f.phase==='claim')await each((d,i)=>frames[i].pass?d.click('button[data-mj=pass]:enabled'):null)
      else assert.equal(f.phase,'play')
    }
    await players[lag].p.waitForSelector(table+':not([data-rev="'+revs[lag]+'"])')
  }
  throw Error('No human turn')
}

async function play(i){
  const f=await nextTurn()
  assert.equal(Number(f.turn),i)
  await playTile(players[i])
}

const greeting='慢慢打，莫慌！'
async function tableChat(first){
  await each(d=>d.click('#mjChatToggle'))
  if(first){
    // Distinct senders exercise guest -> host -> other guests and the
    // built-in rate limit without timing-dependent sleeps.
    const [,south,west,north]=players
    await south.p.fill('#mjChatInput',greeting)
    await south.click('#mjChatSend')
    await each(({p})=>p.locator('#mjChatLog').getByText(greeting,{exact:true}).waitFor())
    await west.click('button[data-panda="0"]')
    await each(({p},i)=>p.waitForSelector('.mj-player.mj-pos'+((6-i)%4)+' .mj-pop img[alt="[熊猫点赞]"]'))
    await north.click('button[data-mj-say]')
  }
  await each(async d=>{
    const log=d.p.locator('#mjChatLog')
    await log.getByText('要得！',{exact:true}).waitFor()
    assert.equal(await log.getByText(greeting,{exact:true}).count(),1)
    assert.equal(await log.locator('img[alt="[熊猫点赞]"]').count(),1)
    if(first)await shot(d,'chat')
    else assert.equal(await log.getByText('下一局继续吧！',{exact:true}).count(),1)
    await d.click('#mjChatClose')
    await d.p.waitForSelector('#mjChat',{state:'hidden'})
    assert.equal(await d.p.locator(hand+'[aria-pressed="true"]').count(),3)
  })
  console.log(first?'All four seats received text, panda and quick phrase':'Next hand retained chat without duplicates')
}

async function openHand(round){
  const hands=await each((d,i)=>deal(d,i,round)),deck=hands.flat().sort((x,y)=>x-y)
  assert.ok(deck.every(t=>deck.filter(x=>x===t).length<=4))
  await tableChat(round===1)
  await each(d=>d.click('#mjExchange:enabled'))
  await each(d=>phase(d.p,'ding'))
  const exchanged=await each(d=>cards(d.p))
  assert.deepEqual(exchanged.flat().sort((x,y)=>x-y),deck)
  await each(chooseMissing)
  await each(d=>phase(d.p,'play'))
}

async function finishHand(round=1){
  // All four seats decline claims, so a shuffled deal always reaches wall
  // exhaustion. Use only the buttons a human can see, never game internals.
  let finished=false
  for(let i=0;i<60;i++){
    const frame=await nextTurn()
    if(frame.phase==='over'){
      assert.equal(Number(frame.wall),0)
      finished=true
      break
    }
    await playTile(players[Number(frame.turn)])
  }
  assert.ok(finished,'hand did not reach settlement')
  const summaries=await each(async(d,i)=>{
    const {p,click}=d
    await p.waitForSelector('#mjResult')
    assert.equal(await p.isVisible('#mjAgain'),i===0)
    const rows=await p.locator('.mj-score').evaluateAll(all=>all.map(r=>({
      // The final leaderboard shows the full nickname in place of the seat.
      seat:'东南西北'[Number(r.querySelector('[data-applause]').dataset.applause)],rank:Number(r.dataset.rank),
      outcome:r.querySelector('.mj-identity span').textContent,score:Number(r.querySelector('strong').textContent),
      total:Number(r.querySelector(':scope > b').textContent),
      hand:Array.from(r.querySelectorAll('.mj-tile'),t=>t.getAttribute('aria-label'))
    })))
    assert.equal(rows.length,4)
    assert.equal(new Set(rows.map(r=>r.seat)).size,4)
    assert.equal(rows.reduce((sum,r)=>sum+r.total,0),0)
    for(const row of rows){
      if(round===1)assert.equal(row.total,row.score)
      assert.equal(row.hand.length,13)
    }
    await shot(d,'result')
    await click('#mjDetails')
    const details=await p.locator('#mjSheet[open] .mj-detail').evaluateAll(all=>all.map(r=>({
      seat:r.querySelector('b').textContent[0],charges:r.querySelector('div').textContent,
      hand:Array.from(r.querySelectorAll('.mj-tile'),t=>t.getAttribute('aria-label'))
    })))
    assert.equal(details.length,4)
    for(const entry of details){
      const row=rows.find(r=>r.seat===entry.seat)
      assert.deepEqual(row.hand,entry.hand)
      const signed=entry.charges.match(/[+-]\d+/g)??[]
      assert.equal(signed.reduce((sum,n)=>sum+Number(n),0),row.score)
    }
    await click('#mjSheet[open] header button')
    return {rows,details}
  })
  for(const other of summaries.slice(1))assert.deepEqual(other,summaries[0])
  console.log('Four clients agreed on settlement, revealed tiles, per-seat fees and totals')
}

try{
  server=createGameServer({site,origins},await readFile(bundle,'utf8'))
  server.service.listen(0,'127.0.0.1')
  await once(server.service,'listening')
  site.port=String(server.service.address().port)
  origins.add(site.origin)
  const host=await driver('星野')
  await host.click('#roomHost')
  await host.p.waitForSelector(room)
  const code=await host.p.innerText('#roomCopy strong')
  assert.match(code,/^\d{6}$/)

  players.push(host)
  const guests=await Promise.all(['晴川','小满','明月'].map((name,i)=>driver(name,i!==1)))
  for(const d of guests){
    players.push(d)
    await d.p.fill('#roomCode',code)
    await d.click('#roomJoin')
    await d.p.waitForSelector('#roomReady:enabled')
    await host.p.locator('.room-slot:not(.empty)').nth(players.length-1).waitFor()
  }
  await host.click('#roomPlay')
  await host.click('#playMahjong')
  await host.click('#mjRoom'+length)
  assert.equal(await host.p.getAttribute('#mjRoom'+length,'aria-pressed'),'true')
  await host.click('#playTiles:enabled')
  await each(d=>phase(d.p,'exchange'))
  await players[3].p.setViewportSize({width:390,height:844})
  await openHand(1)
  for(const i of [0,1,2,3])await play(i)
  const round=await nextTurn()
  assert.equal(+round.turn,0)
  assert.deepEqual(round.rivers.map(r=>r.length),[1,1,1,1])
  console.log('Four humans, no computers: private hands, tile conservation, simultaneous exchange and suit choices, one full round passed')
  await each(d=>shot(d,'four'))
  await finishHand()
  for(const [from,to] of [[0,1],[1,0]]){
    const d=players[from],like=`[data-like="${to}"]`
    assert.equal(await d.p.locator(`[data-like="${from}"]`).count(),0)
    await d.click(like)
    await d.p.waitForSelector(like+'[aria-pressed="true"]:disabled')
    await each(({p})=>p.locator(`[data-applause="${to}"] small`).getByText('1',{exact:true}).waitFor())
  }
  await each(d=>shot(d,'likes'))
  console.log('Reciprocal desktop and mobile likes confirmed on all four clients')
  // A guest can ask for a rematch without closing the board or dealing.
  await players[3].click('#mjAskAgain')
  await each(async({p,click},i)=>{
    if(i!==3)await click('#mjResultChat')
    await p.locator('#mjChatLog').getByText('下一局继续吧！',{exact:true}).waitFor()
    assert.ok(await p.isVisible('#mjResult'))
    await click('#mjChatClose')
  })
  await host.click('#mjAgain')
  await openHand(2)
  await each(async({p})=>assert.equal(await p.locator('#mjResult').isVisible(),false))
  if(series){
    for(let n=2;n<=length;n++){
      if(n>2){await host.click('#mjAgain');await openHand(n)}
      await finishHand(n)
    }
    await players[1].click('[data-like="0"]')
    await each(async d=>{
      await d.p.locator('[data-applause="0"] small').getByText('1',{exact:true}).waitFor()
      await d.p.waitForSelector('#mjSwitch')
      await shot(d,'final')
    })
    await host.click('#mjSwitch')
    await host.p.waitForSelector('#playGomoku')
    await each(async({p})=>{
      await p.waitForSelector(table,{state:'hidden'})
      assert.equal(await p.innerText('#roomCopy strong'),code)
    })
    await host.click('#playDismiss')
    await host.click('.room-slot.mine .room-avatar')
    await host.p.locator('.sv-totals').filter({hasText:/4\s*局/}).waitFor()
    await shot(host,'milestone')
    assert.deepEqual(errors,[])
    console.log('Four full hands, final applause, same-room switch and four credited hands passed')
  }else{
    // South is now dealer. Keep North's turn open while leaving the room.
    for(const i of [1,2])await play(i)
    const before=await nextTurn()
    assert.equal(+before.turn,3)
    const away=players.pop()
    await exit(away,true)
    await away.p.waitForSelector(table,{state:'hidden'})
    await away.p.setViewportSize({width:844,height:390})
    await away.p.waitForSelector('#events')
    await each(d=>d.p.waitForSelector(table+'[data-bots="1"]'))
    const resumed=await nextTurn()
    assert.equal(+resumed.turn,0)
    assert.ok(+resumed.rev>+before.rev)
    assert.equal(resumed.rivers[3].length,before.rivers[3].length+1)
    console.log('North leaves on turn, computer discards the next tile, all three peers converge')
    await each(d=>shot(d,'takeover'))
    if(process.env.MJ_LATE==='1'){
      const late=await driver('晚到',true)
      await late.p.fill('#roomCode',code)
      await late.click('#roomJoin')
      await late.p.getByText('好友正在打麻将，等牌局结束后再加入',{exact:true}).waitFor()
      assert.ok(await late.p.isHidden(table))
      console.log('Blocked new arrival while a hand is in progress')
      await late.close()
    }
    const played=new Set()
    for(let k=0;k<16&&played.size<3;k++){
      const f=await nextTurn()
      await playTile(players[+f.turn])
      played.add(+f.turn)
    }
    assert.equal(played.size,3)
    const after=await nextTurn()
    assert.ok(+after.rev>+resumed.rev)
    await exit(host,true)
    await each(async({p})=>{
      await p.waitForSelector(table,{state:'hidden'})
      await p.waitForSelector(room)
      assert.equal(await p.innerText('#roomCopy strong'),code)
      assert.equal(await p.locator('.room-slot:not(.empty)').count(),3)
    })
    await Promise.all(players.slice(1).map(d=>d.click('#roomReady')))
    await host.p.waitForSelector('#roomStart:enabled')
    assert.deepEqual(errors,[])
    console.log('All three humans played another turn, returned to the same room, and enabled racing')
  }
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
