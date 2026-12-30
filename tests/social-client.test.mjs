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
  const calls=[],server={},storage=new Map()
  const send=body=>dispatch(server,body,Date.now(),['harbor'])
  const fixtures={
    document,window,location:new URL(origin),localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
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
  return {social,calls,tick,hidden,send,storage}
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

async function pair(t){
  const env=await setup(t)
  const {send,social}=env
  const peer=(action='sync',extra={})=>send({op:'social',key:'b'.repeat(32),action,target:social.state.me.uid,
    profile:{name:'星野',car:12,avatar:1},state:'online',...extra})
  const uid=peer().me.uid
  assert.equal(await social.action('request',uid),'')
  peer('accept')
  assert.equal(await social.action('sync'),'')
  return {...env,peer,uid}
}

test('completed games update local milestones without extra polls, and a reload preserves them',async t=>{
  const {social,calls,peer}=await pair(t)
  const before=calls.length
  assert.ok(await social.edit('晚风',2,'a'.repeat(25)))
  assert.ok(await social.edit('晚风',2,'<b>'))
  assert.equal(social.state.me.card.signature,'')
  social.played('race',false)
  social.played('race',true)
  social.played('gomoku',false)
  social.played('gomoku',true)
  social.played('mahjong',false)
  social.played('mahjong',true)
  assert.equal(calls.length,before)
  const card={signature:'🏁'.repeat(24),race:1,gomoku:1,mahjong:2}
  assert.equal(await social.edit('晚风',2,card.signature),'')
  assert.deepEqual(peer().friends[0].card,card)
  const next=await import(moduleURL+'#after-games')
  assert.deepEqual(next.social.state.me.card,card)
  assert.equal(next.social.state.me.avatar,2)
  assert.equal(next.social.state.me.name,'晚风')
})

test('playing a table game suppresses join requests, then restores the seat without redundant syncs',async t=>{
  const {social,peer,calls,tick}=await pair(t)
  social.screen('room',true)
  await tick()
  assert.equal(peer().friends[0].joinable,true)
  const before=calls.length
  social.activity('mahjong')
  social.activity('mahjong')
  await tick()
  assert.equal(calls.length,before+1)
  assert.equal(peer().friends[0].activity,'mahjong')
  assert.equal(peer().friends[0].joinable,undefined)
  social.activity('gomoku')
  await tick()
  assert.equal(peer().friends[0].activity,'gomoku')
  social.activity(undefined)
  await tick()
  assert.equal(peer().friends[0].activity,undefined)
  assert.equal(peer().friends[0].joinable,true)
})

test('recent players exclude bots, self and blocks and never persist private fields',async t=>{
  const {social,uid,peer,storage}=await pair(t)
  const card={signature:'我只给好友看',race:0,gomoku:2,mahjong:0}
  peer('sync',{state:'room',activity:'gomoku',card})
  await social.action('lookup',uid)
  const roster=[{name:'电脑'},{uid:'bad',name:'误填'},{uid:social.state.me.uid,name:'自己'},
    {uid,name:'星野'},{uid,name:'星野'}]
  social.notePlayers(roster)
  assert.equal(social.state.recent.length,1)
  assert.equal(social.state.recent[0].state,'gomoku')
  assert.deepEqual(social.state.recent[0].card,card)
  assert.ok([...storage.values()].every(v=>!v.includes(card.signature)))
  await social.action('remove',uid)
  assert.equal(social.state.recent[0].card,undefined)
  assert.equal(social.state.found.card,undefined)
  assert.equal(social.state.recent[0].state,'offline')
  await social.action('block',uid)
  social.notePlayers(roster)
  assert.deepEqual(social.state.recent,[])
  social.notePlayers(Array.from({length:18},(_,i)=>({name:'海风'+i,uid:String(20000000+i)})))
  assert.equal(social.state.recent.length,12)
})

test('chat refreshes in the foreground only, backs off in a room and stops while racing',async t=>{
  const {calls,social,tick,uid,peer,hidden}=await pair(t)
  social.conversation(true)
  const before=calls.length
  peer('message',{text:'来跑一圈吗？'})
  await tick(2500)
  assert.equal(calls.length,before+1)
  assert.equal(social.state.messages[0].text,'来跑一圈吗？')
  assert.equal(social.state.messages[0].from,uid)
  hidden(true)
  await tick(14000)
  assert.equal(calls.length,before+1)
  hidden(false)
  await tick()
  social.conversation(false)
  social.focus(false)
  social.screen('room',true)
  await tick()
  assert.equal(peer().friends[0].joinable,true)
  const room=calls.length
  await tick(6000)
  assert.equal(calls.length,room+1)
  await tick(40000)
  const quiet=calls.length
  await tick(6000)
  assert.equal(calls.length,quiet)
  await tick(9000)
  assert.equal(calls.length,quiet+1)
  social.screen('room',false)
  await tick()
  assert.equal(peer().friends[0].joinable,undefined)
  social.screen('racing')
  await tick()
  const racing=calls.length
  await tick(60000)
  assert.equal(calls.length,racing)
  assert.ok(await social.message(uid,'等我一下'))
  assert.equal(calls.length,racing)
})

test('private messages validate content and peers; joining and quick replies preserve invitation consent',async t=>{
  const {social,calls,uid,peer}=await pair(t)
  const before=calls.length
  assert.ok(await social.message(social.state.me.uid,'你好'))
  assert.ok(await social.message(uid,'\u200e'))
  assert.ok(await social.message(uid,'🏁'.repeat(65)))
  assert.equal(calls.length,before)
  assert.equal(await social.message(uid,'  [爱心]  '),'')
  assert.equal(peer().messages[0].text,'[爱心]')
  const waiting={state:'room',joinable:true}
  peer('sync',waiting)
  await social.action('sync')
  assert.equal(await social.askJoin(uid),'')
  const room={code:'147071',course:'harbor',laps:1}
  peer('invite',{...waiting,room})
  await social.action('sync')
  const inv=social.state.invites[0]
  assert.equal(await social.quick(inv,'跑完叫我'),'')
  assert.equal(social.state.invites.length,0)
  assert.equal(await social.quick(inv,'跑完叫我'),'邀请已过期')
  assert.deepEqual(peer().messages.map(m=>m.text),['[爱心]','我想加入你的房间','跑完叫我'])
  assert.equal(await social.dnd(true),'')
  assert.equal(social.state.me.dnd,true)
  assert.equal(await social.dnd(false),'')
  assert.equal(social.state.me.dnd,false)
  assert.equal(await social.action('block',uid),'')
  assert.deepEqual(social.state.messages,[])
})

test('the requester gets a local quiet-mode hint and no request is sent',async t=>{
  const {social,uid,peer,calls}=await pair(t)
  const waiting={state:'room',joinable:true}
  peer('sync',waiting)
  await social.dnd(true)
  assert.equal(social.state.friends[0].joinable,true)
  const before=calls.length
  assert.equal(await social.askJoin(uid),'请先关闭勿扰，再申请加入房间')
  assert.equal(calls.length,before)
  await social.dnd(false)
  assert.equal(await social.askJoin(uid),'')
  assert.equal(peer('sync',waiting).messages.length,1)
})

test('legacy deployments keep friends functional and reject new actions with an upgrade hint',async t=>{
  const {social,uid}=await pair(t)
  const current=globalThis.fetch
  globalThis.fetch=async(...args)=>{
    const raw=await (await current(...args)).json()
    delete raw.messages
    return Response.json(raw)
  }
  assert.equal(await social.action('sync'),'')
  assert.equal(social.state.friends[0].uid,uid)
  assert.match(await social.message(uid,'你好'),/升级/)
  assert.match(await social.dnd(true),/升级/)
  assert.equal(await social.action('like',uid),'')
})

test('the local transcript expires without polling; skewed clocks and invalid inbox entries do not revive messages',async t=>{
  const {social,peer,tick,calls,hidden}=await pair(t)
  peer('message',{text:'弯道见！'})
  const fetch=globalThis.fetch
  globalThis.fetch=async(...args)=>{
    const data=await (await fetch(...args)).json()
    const [m]=data.messages
    data.serverTime+=3_600_000
    m.at+=3_600_000
    data.messages.push(m,{...m,id:'x'},{...m,id:'e'.repeat(32),at:m.at-300000},
      {...m,id:'d'.repeat(32),to:m.from},{...m,id:'c'.repeat(32),text:'<img>'})
    return Response.json(data)
  }
  await tick(3000)
  await social.action('sync')
  assert.equal(social.state.messages.length,1)
  assert.equal(social.state.messages[0].at,Date.now()-3000)
  hidden(true)
  const count=calls.length
  await tick(296999)
  assert.equal(social.state.messages.length,1)
  await tick(1)
  assert.deepEqual(social.state.messages,[])
  assert.equal(calls.length,count)
})
