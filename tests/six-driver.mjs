// Full wall-clock race. Six independent browser contexts use the local
// directory and WebSocket relay, with no cloud requests or test race clocks.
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
const names=['海风','赤隼','青柠','潮汐','辉刃','夜航']
const faults=[],players=[]
let browser
async function player(i){
  const touch=i%2===1
  const p=await browser.newPage({
    isMobile:touch,hasTouch:touch,deviceScaleFactor:.65,
    viewport:touch?{width:844,height:390}:{width:1024,height:576}
  })
  p.setDefaultTimeout(30000)
  p.on('pageerror',e=>faults.push(e.message))
  p.on('websocket',s=>{if(new URL(s.url()).host!==site.host)faults.push('Unexpected WebSocket')})
  await p.route('**/*',r=>{
    const url=new URL(r.request().url())
    if(!/^https?:$/.test(url.protocol)||url.origin===site.origin)return r.continue()
    faults.push('Unexpected external request')
    return r.abort()
  })
  await p.goto(site.href)
  await homeAction(p,'#assist')
  const press=s=>touch?p.tap(s):p.click(s)
  for(let n=0;n<i;n++)await press('#nextCar')
  assert.ok((await p.innerText('#carBadge')).includes(names[i]))
  await homeAction(p,'#friends')
  await p.waitForSelector('#roomQuick:enabled')
  await p.fill('#roomName',names[i])
  players.push(p)
  return p
}
const all=fn=>Promise.all(players.map(fn))
const shot=async(p,label)=>{
  if(process.env.SIX_SHOTS)await p.screenshot({path:process.env.SIX_SHOTS+'-'+label+'.jpg',quality:92})
}
try{
  browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args:[
    '--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--disable-renderer-backgrounding',
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']})
  const host=await player(0)
  await host.click('#roomHost')
  await host.waitForSelector('#roomDialog[data-screen=room]')
  const code=await host.innerText('#roomCopy strong')
  for(let i=1;i<6;i++){
    const p=await player(i)
    await p.fill('#roomCode',code)
    await p.click('#roomJoin')
    await p.click('#roomReady')
  }
  await host.waitForSelector('#roomStart:enabled')
  await all(async p=>{
    await p.locator('.room-slot.ready').nth(4).waitFor()
    assert.equal(await p.locator('.room-slot:not(.empty)').count(),6)
    for(const name of names)assert.ok((await p.locator('.room-grid').textContent()).includes(name))
  })
  console.log('Six ready, three keyboards and three touch screens')
  await shot(host,'grid')
  await host.click('#roomStart')
  await all(async(p,i)=>{
    await p.waitForSelector('#race:visible',{timeout:50000})
    if(i%2===0)await p.keyboard.down('ArrowUp')
    await p.waitForFunction(()=>Number(document.querySelector('#km').textContent)>60)
    assert.match(await p.textContent('#position'),/[1-6]\s*\/\s*6/)
    assert.equal(await p.locator('#map [data-racer]:visible').count(),5)
  })
  console.log('All clients driving and tracking five opponents')
  await shot(players[1],'mobile')
  await all(async(p,i)=>{
    await p.waitForSelector('#resultBack',{timeout:180000})
    if(i%2===0)await p.keyboard.up('ArrowUp')
  })
  const tables=await all(p=>p.locator('.result-body .scoreLine').evaluateAll(rows=>rows.map(row=>
    ['.result-place','.driverName','.result-time'].map(s=>row.querySelector(s).firstChild.textContent))))
  console.log('Final standings',tables[0])
  assert.deepEqual(tables[0].map(row=>row[1]).sort(),[...names].sort())
  for(const table of tables){
    assert.deepEqual(table,tables[0])
    assert.equal(table.length,6)
    table.forEach(([place,,time],i)=>{
      assert.equal(place,String(i+1))
      assert.match(time,/^\d+:\d\d\.\d\d$/)
    })
  }
  await shot(host,'finish')
  await all(p=>p.click('#resultBack'))
  await all(p=>p.waitForSelector('#roomDialog[data-screen=room]'))
  assert.ok(await host.isDisabled('#roomStart'))
  assert.deepEqual(faults,[])
  console.log('All six finished, identical results, ready reset, no external traffic')
}catch(error){
  console.error(faults)
  await all(async p=>console.error((await p.innerText('body',{timeout:1200}).catch(()=>'' )).slice(-240)))
  throw error
}finally{
  await browser?.close()
  server.close()
}
