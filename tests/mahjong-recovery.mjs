// Exercise the real view across a dropped connection without adding debug
// commands to the distributable game or exposing other players' hands.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'

export async function checkRecovery(browser){
  const root=new URL('../src/',import.meta.url)
  const css=await Promise.all(['style','mahjong','mahjong-art','mahjong-gesture']
    .map(name=>readFile(new URL(name+'.css',root),'utf8')))
  const bundle=await build({bundle:true,write:false,format:'iife',
    loader:{'.png':'dataurl','.webp':'dataurl','.mp3':'dataurl'},
    stdin:{resolveDir:process.cwd(),contents:`
      import {mahjongTable} from './src/mahjong-view'
      import {createGame,act,view,isView} from './src/mahjong'
      const g=createGame(()=>.5)
      Object.assign(g,{turn:1,phase:'play',draw:8,wall:Array.from({length:108},(_,i)=>i%27)})
      function reserve(t){
        const k=g.wall.indexOf(t)
        if(k<0)throw Error('copy limit')
        g.wall.splice(k,1)
      }
      g.players.forEach((p,i)=>{
        p.missing=i===1?2:0
        p.hand=i===1?[0,1,2,3,4,5,6,7,8,9,10,11,12,14]:[13,15,16,17,18,19,20,21,22,23,24,25,26]
        p.hand.forEach(reserve)
      })
      const draws=[0,7,7,7]
      draws.forEach(reserve)
      g.wall.push(...draws)
      window.sent=[]
      const ui=mahjongTable(cmd=>window.sent.push(cmd.action.tile),()=>{})
      window.snapshot=connected=>{
        const v=view(g,1)
        if(!isView(v))throw Error('invalid projection')
        ui.update({view:v,host:false,rounds:4,handNo:1,session:1,bots:Array(4).fill(false),
          names:['东','南','西','北'],totals:[0,0,0,0]},[0,1,2,3],connected)
      }
      window.skipTurn=()=>{
        for(const tile of [0,7,7,7]){
          if(!act(g,g.turn,{type:'discard',tile}))throw Error('unexpected claim')
        }
        window.snapshot(true)
      }
      window.snapshot(true)
    `}})
  const p=await browser.newPage({viewport:{width:1280,height:720},offline:true})
  try{
    await p.setContent('<style>'+css.join('\n')+'</style>')
    await p.addScriptTag({content:bundle.outputFiles[0].text})
    // Verify the shared sprite through the same <use> chain as the live rack.
    const glyphs=await p.locator('.mj-hand .mj-card[data-tile]').evaluateAll(cards=>cards
      .filter(card=>Number(card.dataset.tile)<9)
      .map(card=>{
        const ref=card.querySelector('use').getAttribute('href')
        return document.querySelector(ref).querySelector('use')?.getAttribute('href')
      }))
    assert.deepEqual(glyphs,Array(9).fill('#mj-wan'))
    assert.equal(await p.locator('#mj-wan').count(),1)
    const drawn=p.locator('.mj-hand .mj-drawn')
    assert.equal(await drawn.getAttribute('data-tile'),'8')
    const r=await drawn.boundingBox()
    await p.mouse.move(r.x+r.width/2,r.y+r.height/2)
    await p.mouse.down()
    await p.mouse.move(r.x+r.width/2,r.y-80)
    assert.equal(await p.locator('.mj-armed').count(),1)
    await p.evaluate(()=>window.snapshot(false))
    await p.mouse.up()
    await p.evaluate(()=>window.snapshot(true))
    assert.equal(await p.locator('.mj-drag').count(),0)
    await drawn.click()
    assert.deepEqual(await p.evaluate(()=>window.sent),[])
    assert.equal(await drawn.getAttribute('aria-pressed'),'true')
    // No intermediate packets. Same 14 tiles, same actions, new draw.
    await p.evaluate(()=>window.skipTurn())
    assert.equal(await drawn.getAttribute('data-tile'),'0')
    assert.equal(await drawn.getAttribute('aria-pressed'),'false')
    assert.equal(await p.locator('.mj-call,.mj-fly').count(),0)
    await drawn.click()
    await drawn.click()
    assert.deepEqual(await p.evaluate(()=>window.sent),[0])
    console.log('Interrupted gesture and same-hand reconnect passed')
  }finally{await p.close()}
}
