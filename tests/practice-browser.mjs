// Use the portable game, not a dev server. PRACTICE_SHOTS is an optional
// filename prefix, e.g. .review/practice. Each device starts in a new context.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {homeAction} from './home-menu.mjs'

const url=new URL('../dist/逐光环线.html',import.meta.url).href
const dialog='#practiceDialog[open]',board='#gomokuBoard'
const prefix=process.env.PRACTICE_SHOTS
const level=value=>dialog+' button[data-level="'+value+'"]'
const human=value=>dialog+' button[data-human="'+value+'"]'
const turn=(p,ply,status='human')=>p.waitForSelector(dialog+'[data-ply="'+ply+'"][data-status="'+status+'"]')
const choice=(p,difficulty,side)=>p.waitForSelector(dialog+'[data-level="'+difficulty+'"][data-human="'+side+'"]')

async function shot(p,label){
  if(prefix)await p.screenshot({path:prefix+'-'+label+'.jpg',quality:93,animations:'disabled'})
}

async function layout(p,label){
  // Allow the resized canvas and the surrounding controls to settle together.
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  const issues=await p.evaluate(selectors=>{
    const errors=[]
    for(const q of selectors){
      const el=document.querySelector(q)
      if(!el){errors.push(q+' missing');continue}
      const r=el.getBoundingClientRect()
      if(!r.width||!r.height||r.left< -1||r.top< -1||r.right>innerWidth+1||r.bottom>innerHeight+1)
        errors.push(q+' clipped')
      if(!el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))errors.push(q+' covered')
    }
    return errors
  },[board,'#practiceTip','#practiceUndo','#practiceExit','#practiceNew'])
  await shot(p,label)
  assert.deepEqual(issues,[],label+' '+issues.join(', '))
}

async function open(p,portrait=false){
  if(portrait)await p.tap('#portraitPractice')
  else{
    if(prefix){
      await p.click('#events')
      await shot(p,'menu-'+p.viewportSize().width)
      await p.click('#eventsMenu [data-dismiss]')
    }
    await homeAction(p,'#practice')
  }
  await choice(p,'standard','black')
  await turn(p,0)
  await p.waitForSelector(board)
  assert.equal(await p.locator(dialog+' '+board).count(),1)
  assert.equal(await p.locator('#pcComputer .helmet img').count(),1)
  assert.match(await p.innerText('#pcComputer'),/白方 · 后手/)
  assert.ok(await p.isDisabled('#practiceUndo'))
}

async function home(p,portrait=false){
  await p.waitForSelector(dialog,{state:'detached'})
  await p.waitForSelector(portrait?'#portraitPractice':'#events')
  assert.ok(await p.isHidden('#race'),'a practice control started a race')
  assert.ok(await p.isHidden('#roomDialog'),'a practice control opened a network room')
}

async function hint(p,ply,touch=false){
  if(touch)await p.tap('#practiceTip')
  else await p.click('#practiceTip')
  await p.waitForFunction(q=>/^\d+$/.test(document.querySelector(q)?.dataset.tip??''),dialog)
  const cell=Number(await p.getAttribute(dialog,'data-tip'))
  assert.ok(Number.isInteger(cell)&&cell>=0&&cell<225)
  await turn(p,ply)
  return cell
}

async function place(p,cell,touch=false){
  const r=await p.locator(board).boundingBox()
  assert.ok(r&&r.width>0&&Math.abs(r.width-r.height)<2,'expected square board')
  const x=r.x+(cell%15+1)*r.width/16,y=r.y+(Math.floor(cell/15)+1)*r.height/16
  if(touch)await p.touchscreen.tap(x,y)
  else await p.mouse.click(x,y)
}

async function desktop(p){
  await open(p)
  await layout(p,'desktop')
  assert.ok(await p.locator(board).evaluate(c=>c===document.activeElement),'focus belongs on the board, not the exit control')
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('Enter')
  await turn(p,1,'thinking')
  await p.click('#practiceUndo')
  await turn(p,0)
  // Observe beyond the delayed reply. An immediate check alone would pass
  // even if the cancelled computer move was still scheduled.
  await p.waitForTimeout(1000)
  await turn(p,0)
  assert.ok(await p.isDisabled('#practiceUndo'))

  for(let n=0;n<6;n+=2){
    const cell=await hint(p,n)
    await place(p,cell)
    await turn(p,n+2)
    await place(p,cell)
    assert.equal(await p.getAttribute(dialog,'data-ply'),String(n+2),'occupied point consumed a turn')
  }
  await hint(p,6)
  await shot(p,'hint')
  await p.click('#practiceUndo')
  await turn(p,4)
  await p.click(level('easy'))
  await p.waitForSelector('#practiceConfirm')
  await shot(p,'confirm')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#practiceConfirm',{state:'hidden'})
  await choice(p,'standard','black')
  await turn(p,4)
  await p.click('#practiceNew')
  await p.click('#practiceCancel')
  await turn(p,4)
  await p.click(level('easy'))
  await p.click('#practiceConfirm')
  await choice(p,'easy','black')
  await turn(p,0)
  await p.click(human('white'))
  await choice(p,'easy','white')
  assert.match(await p.innerText('#pcComputer'),/黑方 · 先手/)
  await turn(p,1)
  assert.ok(await p.isDisabled('#practiceUndo'),'cannot undo the opening computer stone')
  await shot(p,'white')
  await place(p,await hint(p,1))
  await turn(p,3)
  await p.click(human('black'))
  await p.click('#practiceConfirm')
  await choice(p,'easy','black')
  await turn(p,0)
  await p.click(level('hard'))
  await choice(p,'hard','black')
  await place(p,112)
  await turn(p,2)
  await p.click('#practiceNew')
  await p.click('#practiceConfirm')
  await choice(p,'hard','black')
  await turn(p,0)

  // Play spaced-out black stones while the computer builds a winning line.
  // No forced game state or test timer is injected into the portable file.
  for(let i=0;i<25;i++){
    await place(p,3*(i%5)+45*Math.floor(i/5))
    await p.waitForSelector(dialog+':not([data-status="thinking"])')
    if(await p.getAttribute(dialog,'data-status')==='lost')break
  }
  const total=Number(await p.getAttribute(dialog,'data-ply'))
  assert.equal(await p.getAttribute(dialog,'data-status'),'lost')
  assert.ok(await p.isDisabled('#practiceTip'))
  assert.ok(await p.isVisible('#practiceNew'))
  await shot(p,'lost')
  await p.click('#practiceUndo')
  await turn(p,total-2)
  await hint(p,total-2)
  assert.match(await p.innerText(dialog+' .pc-call'),/连五/)
  await p.click('#practiceNew')
  await p.click('#practiceConfirm')
  await turn(p,0)
  console.log('Completed',total,'plies, undid the winning move, checked the defensive hint and restarted')

  // Close during the computer's opening, then immediately start a fresh game.
  await p.click(human('white'))
  await turn(p,0,'thinking')
  await p.click('#practiceExit')
  await home(p)
  await open(p)
  await p.waitForTimeout(1000)
  await turn(p,0)
  await p.click('#practiceExit')
  await home(p)
  await p.goto(url+'#practice')
  await turn(p,0)
  await p.keyboard.press('Escape')
  await home(p)
}

async function mobile(p){
  await open(p)
  await place(p,112,true)
  await turn(p,2)
  await place(p,112,true)
  await turn(p,2)
  let ply=2
  for(const [width,height] of [[390,844],[568,320],[480,270],[844,390]]){
    await p.setViewportSize({width,height})
    await turn(p,ply)
    await layout(p,'mobile-'+width)
    if(ply<8){
      await place(p,await hint(p,ply,true),true)
      ply+=2
      await turn(p,ply)
    }
  }
  await p.tap('#practiceUndo')
  await turn(p,6)
  await p.tap('#practiceExit')
  await p.tap('#practiceConfirm')
  await home(p)
}

async function portrait(p){
  await p.waitForSelector('#portraitPractice')
  await shot(p,'portrait-entry')
  await open(p,true)
  await place(p,112,true)
  await turn(p,2)
  await hint(p,2,true)
  await layout(p,'portrait')
  await p.tap('#practiceUndo')
  await turn(p,0)
  await p.tap('#practiceExit')
  await home(p,true)
}

async function exercise(browser,scenario,width,height){
  const touch=scenario!==desktop
  const ctx=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,
    offline:true,serviceWorkers:'block',reducedMotion:'reduce'})
  const issues=[]
  await ctx.addInitScript(()=>{
    for(const key of ['RTCPeerConnection','webkitRTCPeerConnection','mozRTCPeerConnection'])
      Object.defineProperty(window,key,{value:undefined,configurable:true})
  })
  await ctx.route('**/*',route=>{
    const req=route.request()
    if(req.url().split('#')[0]===url||/^(data:|blob:)/.test(req.url()))return route.continue()
    issues.push('unexpected '+req.resourceType()+' request to '+new URL(req.url()).origin)
    return route.abort()
  })
  await ctx.routeWebSocket('**/*',ws=>{
    issues.push('unexpected WebSocket')
    return ws.close()
  })
  const p=await ctx.newPage()
  p.setDefaultTimeout(12000)
  p.on('pageerror',e=>issues.push(e.message))
  try{
    await p.goto(url)
    assert.ok(await p.evaluate(()=>!navigator.onLine&&!window.RTCPeerConnection))
    await scenario(p)
    assert.deepEqual(issues,[])
    console.log('Offline practice passed',scenario.name,width,height)
  }catch(e){
    await shot(p,scenario.name+'-error').catch(()=>{})
    console.error(issues,(await p.innerText('body',{timeout:1200}).catch(()=>'')).slice(-320))
    throw e
  }finally{await ctx.close()}
}

const browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,
  args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
try{
  await exercise(browser,desktop,1280,720)
  await exercise(browser,mobile,844,390)
  await exercise(browser,portrait,390,844)
}finally{await browser.close()}
