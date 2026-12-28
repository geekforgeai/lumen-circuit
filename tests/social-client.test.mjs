import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'
import {dispatch} from '../server/directory.mjs'

// Keep the real scheduler, protocol and directory. The harness only provides
// page events and a clock, and replaces the browser-only image loader.
const bundle=await build({entryPoints:['src/social.ts'],format:'esm',bundle:true,write:false,plugins:[{
  name:'no-browser-art',setup(builder){
    builder.onResolve({filter:/^\.\/social-art$/},args=>({path:args.path,namespace:'test'}))
    builder.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export function avatar(){};export function portrait(){}'}))
  }
}]})
const moduleURL='data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64')

async function setup(t){
  const clock=t.mock.timers
  clock.enable({apis:['Date','setTimeout'],now:100000})
  const origin='https://race.example.com'
  const document=Object.assign(new EventTarget(),{
    hidden:false,querySelector:selector=>selector.includes('lumen-lobby')?{content:'self'}:null
  })
  const window=Object.assign(new EventTarget(),{setTimeout,clearTimeout})
  const calls=[],server={}
  const send=body=>dispatch(server,body,Date.now(),['harbor'])
  const fixtures={
    document,window,location:new URL(origin),localStorage:{getItem:()=>null,setItem(){}},
    async fetch(url,opts){
      const body=JSON.parse(opts.body)
      calls.push({url,op:body.op,action:body.action,at:Date.now()})
      return Response.json(send(body))
    }
  }
  for(const [name,value] of Object.entries(fixtures)){
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,name,old):delete globalThis[name])
  }
  async function tick(ms=0){
    clock.tick(ms)
    await new Promise(resolve=>setImmediate(resolve))
  }
  function hidden(value){
    document.hidden=value
    document.dispatchEvent(new Event('visibilitychange'))
  }
  // A new module instance models a fresh browser and its private identity.
  const {social}=await import(moduleURL+'#'+encodeURIComponent(t.name))
  social.init({})
  await tick()
  assert.equal(calls.length,0,'the garage alone must not activate social polling')
  social.focus(true)
  await tick()
  assert.deepEqual(calls,[{url:origin+'/lumen/directory',op:'social',action:'sync',at:Date.now()}])
  assert.ok(social.state.me.uid)
  return {social,calls,tick,hidden,send}
}

test('a 1.4 second background switch restores the pending refresh without a duplicate read',async t=>{
  const {calls,hidden,tick}=await setup(t)
  hidden(true)
  await tick(1400)
  hidden(false)
  await tick()
  assert.equal(calls.length,1)
  await tick(5000)
  assert.equal(calls.length,2,'a recently refreshed foreground tab still needs its next heartbeat')
  hidden(true)
  await tick(60000)
  assert.equal(calls.length,2)
  hidden(false)
  await tick()
  assert.equal(calls.length,3,'a stale tab refreshes immediately on return')
})

for(const side of ['incoming','outgoing']){
  test('a pending '+side+' request refreshes within ten seconds, even without friends',async t=>{
    const {social,calls,tick,send}=await setup(t)
    social.focus(false)
    const peer=(action,target)=>send({op:'social',key:'a'.repeat(32),action,target,
      profile:{name:'晴川',car:7,avatar:1},state:'online'})
    const uid=peer('sync').me.uid
    if(side==='incoming'){
      assert.ok(peer('request',social.state.me.uid).me)
      assert.equal(await social.action('sync'),'')
      assert.equal(social.state.requests[0].uid,uid)
    }else{
      assert.equal(await social.action('request',uid),'')
      assert.deepEqual(social.state.outgoing,[uid])
      assert.ok(peer('accept',social.state.me.uid).me)
    }
    assert.equal(social.state.friends.length,0)
    const before=calls.length
    await tick(10000)
    assert.equal(calls.length,before+1)
    assert.equal(calls.at(-1).action,'sync')
    if(side==='outgoing')assert.equal(social.state.friends[0].uid,uid)
  })
}

test('an open drawer pauses at three idle minutes and wakes on input, even after a recent refresh',async t=>{
  const {calls,tick}=await setup(t)
  for(let i=0;i<35;i++)await tick(5000)
  const active=calls.length
  assert.ok(active>1&&active<=36)
  await tick(5000)
  assert.equal(calls.length,active)
  window.dispatchEvent(new Event('pointerdown'))
  await tick(5000)
  assert.ok(calls.length>active,'input at the idle boundary must rearm polling')
  await tick(180000)
  const paused=calls.length
  await tick(120000)
  assert.equal(calls.length,paused)
  window.dispatchEvent(new Event('keydown'))
  await tick()
  assert.equal(calls.length,paused+1)
})
