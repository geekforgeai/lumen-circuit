import {homeAction} from './home-menu.mjs'
// Run on the opt-in archive only. The public CI job does not use a vendor ZIP.
// Intercept the entire request path so even the real SDK never gets credentials.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {chromium} from 'playwright-core'

const files=unzipSync(await readFile('dist/lumen-makers.zip'))
const sdk=files['lumen/gobe-sdk.js']
assert.ok(sdk&&files['cloud-functions/lumen/gobe.js'],'Build with LUMEN_GOBE_ZIP and a backup relay')
const root='https://game.invalid'
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--disable-background-networking','--disable-component-update','--enable-unsafe-swiftshader']})
try{
  for(const [width,height,yes] of [[1152,648,true],[844,390,false],[667,320,true]]){
    const mobile=width<1000
    const p=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'})
    p.setDefaultTimeout(12000)
    let downloads=0,auth=0,external=0,errors=0
    p.on('pageerror',()=>errors++)
    await p.routeWebSocket('**/*',ws=>ws.close())
    await p.addInitScript(()=>{window.RTCPeerConnection=window.webkitRTCPeerConnection=undefined})
    await p.route('**/*',async r=>{
      const url=new URL(r.request().url())
      if(url.origin!==root){external++;return r.abort()}
      if(url.pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:Buffer.from(files['index.html'])})
      if(url.pathname.startsWith('/assets/')){
        const asset=files[url.pathname.slice(1)]
        assert.ok(asset,'Missing game asset: '+url.pathname)
        const contentType=url.pathname.endsWith('.mp3')?'audio/mpeg':'image/'+url.pathname.split('.').pop()
        return r.fulfill({contentType,body:Buffer.from(asset)})
      }
      if(url.pathname==='/lumen/gobe-sdk.js'){
        downloads++
        return r.fulfill({contentType:'text/javascript',body:Buffer.from(sdk)})
      }
      if(url.pathname==='/lumen/gobe')auth++
      return r.fulfill({status:503,json:{error:'unavailable'}})
    })
    const press=selector=>mobile?p.tap(selector):p.click(selector)
    await p.goto(root)
    await p.waitForFunction(()=>document.querySelector('#backdrop')?.naturalWidth>0&&
      document.querySelector('#socialMe img')?.naturalWidth===160)
    await homeAction(p,'#friends')
    await p.fill('#roomName','测试车手')
    await press('#roomHost')
    await p.waitForSelector('#roomDomestic[open]')
    assert.deepEqual([downloads,auth],[0,0])
    const fit=await p.locator('#roomDomestic').evaluate(e=>{
      const rect=e.getBoundingClientRect()
      return rect.left>=0&&rect.right<=innerWidth+1&&rect.top>=0&&rect.bottom<=innerHeight+1&&e.scrollWidth<=e.clientWidth+1
    })
    assert.ok(fit,'Consent dialog exceeds '+width+'x'+height)
    await press(yes?'#roomAccept':'#roomDecline')
    await p.waitForSelector('#roomDomestic[open]',{state:'hidden'})
    if(yes)await p.waitForFunction(()=>typeof window.GOBE?.Client==='function')
    assert.equal(await p.evaluate(()=>localStorage.getItem('lumen.gobe.v1')),yes?'yes':'no')
    assert.deepEqual([downloads,auth,external,errors],[Number(yes),Number(yes),0,0])
    console.log(width+'x'+height,yes?'verified SDK global and opt-in':'declined without SDK or token request')
    await p.close()
  }
}finally{await browser.close()}
