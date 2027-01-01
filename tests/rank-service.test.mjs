import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import test from 'node:test'
import {createDirectoryHandler} from '../signal.mjs'
import {dispatch} from '../server/directory.mjs'
import {exchange} from '../server/makers-store.mjs'
import {handle} from '../server/makers.mjs'
import {tracks} from '../src/catalog.ts'
import {createDrive,createLegacyDrive} from '../src/drive.ts'
import {weeklyChallenge} from '../src/rank.ts'
import {createRankRecorder} from '../src/rank-replay.ts'
import {getCourse} from '../src/track-layout.ts'
import {createLapDriver} from './lapDriver.ts'

const courses=tracks.map(t=>t.id)
const start=Date.UTC(2026,11,27,16)
const key=n=>String(n).padStart(32,'0')
const social=(n,action='sync',target)=>({
  op:'social',key:key(n),action,target,state:'online',profile:{name:'车友'+n,avatar:2,car:12}
})
const rank=(n,action='list',extra={})=>({
  op:'rank',key:key(n),action,course:'bridge',kind:'manual',...extra
})

function lap(profile='deep',wait=0,version='R12'){
  const car=62,track=getCourse('bridge')
  const drive=version==='R11'?createLegacyDrive(track,profile,car,'R11'):createDrive(track,profile,car)
  const next=createLapDriver(track)
  const recorder=createRankRecorder()
  for(let tick=0;tick<36000&&drive.lap===1;tick++){
    const input=tick<wait?{throttle:false,brake:false,steer:0,drift:false,nitro:false}:next(drive)
    recorder.capture(input)
    drive.step(input)
  }
  const tape=recorder.finish()
  assert.ok(tape?.startsWith('R12')&&drive.lastLap>0)
  // Both formats use the same commands. Only the simulation selected by
  // the prefix changes for an older client.
  return {car,profile,tape:tape.replace(/^R12/,version),time:drive.lastLap}
}
const fast=lap(),slow=lap('deep',120)
function local(count=2){
  const state={}
  let now=start
  const send=body=>dispatch(state,body,now,courses)
  const ids=Array.from({length:count},(_,i)=>send(social(i+1)).me.uid)
  return {state,send,ids,tick:ms=>now+=ms}
}

test('only replayed laps count, manual variants compete together and removals affect only the caller',()=>{
  const {send,ids:[a,b]}=local()
  assert.equal(send(rank(3)).error,'missing')
  assert.equal(send(rank(1,'submit',{...fast,tape:'R1AAA'})).error,'invalid')
  const first=send(rank(1,'submit',{...slow,uid:b,name:'别人',rank:8,time:.1}))
  assert.equal(first.improved,true)
  assert.deepEqual(first.me,{uid:a,name:'车友1',avatar:2,car:62,profile:'deep',time:slow.time,rank:1,ghost:true})
  const better=send(rank(1,'submit',fast))
  assert.equal(better.improved,true)
  assert.deepEqual(better.previous,first.me)
  const worse=send(rank(1,'submit',slow))
  assert.equal(worse.improved,false)
  assert.equal(worse.me.time,fast.time)
  const other=send(rank(2,'submit',lap('sport')))
  assert.equal(other.rows.length,2)
  assert.deepEqual(other.friends,[other.me])
  for(const item of [fast.tape,slow.tape,key(1),key(2)])assert.ok(!JSON.stringify(other).includes(item))
  assert.deepEqual(send(rank(1,'list',{course:'harbor'})).rows,[])
  const assist=send(rank(1,'submit',{...lap('assist'),kind:'assist'}))
  assert.deepEqual(assist.rows,[assist.me])
  assert.equal(assist.me.profile,'assist')
  assert.deepEqual(send(rank(2,'remove',{target:a})).rows,[better.me])
  assert.deepEqual(send(rank(1,'remove')).rows,[])
  assert.deepEqual(send(rank(1,'list',{kind:'assist'})).rows,[assist.me])
})

test('the weekly car, course and profile are enforced on the server across Monday in China',()=>{
  const {send,tick}=local(1)
  const weekly={kind:'weekly',week:0}
  tick(-1)
  const prior=weeklyChallenge(start-1)
  assert.equal(send(rank(1,'list',{...prior,kind:'weekly'})).week,-1)
  assert.deepEqual(send(rank(1,'list',weekly)),{error:'expired',serverTime:start-1})
  tick(1)
  for(const change of [{car:12},{course:'harbor'},{profile:'sport'}]){
    assert.equal(send(rank(1,'submit',{...weekly,...fast,...change})).error,'invalid')
  }
  assert.equal(send(rank(1,'submit',{...weekly,...fast})).me.time,fast.time)
  assert.deepEqual(send(rank(1)).rows,[])
  tick(7*86400000)
  assert.equal(send(rank(1,'submit',{...weekly,...fast})).error,'expired')
  assert.deepEqual(send(rank(1,'list',{kind:'weekly',...weeklyChallenge(start+7*86400000)})).rows,[])
})

test('mutual blocks hide entries and ghosts, expiring or recycling an ID invalidates its old lap',()=>{
  const {state,send,ids:[a,b],tick}=local()
  send(rank(1,'submit',fast))
  send(rank(2,'submit',slow))
  assert.equal(send(rank(2,'ghost',{target:a})).tape,fast.tape)
  send(social(1,'block',b))
  assert.deepEqual(send(rank(1)).rows.map(r=>r.uid),[a])
  assert.deepEqual(send(rank(2)).rows.map(r=>r.uid),[b])
  assert.equal(send(rank(2)).me.rank,2)
  assert.equal(send(rank(2)).above,undefined)
  assert.equal(send(rank(2,'ghost',{target:a})).error,'missing')
  assert.equal(send(rank(1,'ghost',{target:b})).error,'missing')
  send(social(1,'unblock',b))
  assert.equal(send(rank(2)).above.uid,a)
  state.social.users[a].born++
  assert.deepEqual(send(rank(1)).rows.map(r=>r.uid),[b])
  tick(90*86400000)
  assert.equal(send(rank(2)).error,'missing')
  send(social(3))
  assert.deepEqual(send(rank(3)).rows,[])
})

test('top 50, nearest faster racer and friends are projected independently, only top 10 retain tapes',()=>{
  const {state,send,ids,tick}=local(53)
  send(social(53,'request',ids[50]))
  send(social(51,'accept',ids[52]))
  for(let n=1;n<=53;n++){
    tick(1)
    const board=send(rank(n,'submit',fast))
    assert.equal(board.me.rank,n)
  }
  const view=send(rank(53))
  assert.equal(view.rows.length,50)
  assert.equal(view.me.rank,53)
  assert.equal(view.above.rank,52)
  assert.deepEqual(view.friends.map(r=>r.rank),[51,53])
  assert.equal(view.rows.filter(r=>r.ghost).length,10)
  assert.equal(Object.values(state.ranks['manual/bridge'].scores).filter(r=>r.tape).length,10)
  assert.equal(send(rank(53,'ghost',{target:ids[10]})).error,'missing')
  send(rank(1,'remove'))
  const restored=send(rank(11,'submit',fast))
  assert.equal(restored.improved,false)
  assert.equal(restored.me.rank,10)
  assert.equal(restored.me.ghost,true)
})

function cloud(){
  const files=new Map(),ops=[]
  const yieldIO=()=>new Promise(resolve=>setImmediate(resolve))
  const store={
    async set(key,value,options){
      await yieldIO()
      assert.match(options.cacheControl,/no-store/)
      ops.push('set')
      files.set(key,value)
    },
    async setJSON(key,value,options){await this.set(key,JSON.stringify(value),options)},
    async list({prefix,consistency}){
      await yieldIO()
      ops.push('list')
      assert.equal(consistency,'strong')
      return {blobs:[...files.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}
    },
    async get(key,{consistency}){
      await yieldIO()
      ops.push('get')
      assert.equal(consistency,'strong')
      return JSON.parse(files.get(key)??'null')
    },
    async delete(key){ops.push('delete');files.delete(key)}
  }
  return {files,ops,store,send:body=>exchange(store,body,courses)}
}

test('Makers keeps R11 and R12 times and ghost inputs on the same board',async()=>{
  const {send}=cloud()
  const a=(await send(social(1))).me.uid
  const b=(await send(social(2))).me.uid
  const legacy=lap('deep',0,'R11')
  assert.equal((await send(rank(1,'submit',{...legacy,time:1}))).me.time,legacy.time)
  const board=await send(rank(2,'submit',{...fast,time:1}))
  assert.equal(board.rows.length,2)
  assert.equal(board.me.time,fast.time)
  assert.equal((await send(rank(2,'ghost',{target:a}))).tape,legacy.tape)
  assert.equal((await send(rank(1,'ghost',{target:b}))).tape,fast.tape)
})

test('invalid uploads use no Blob operations, and replay throttling never disables list or remove',async()=>{
  const {ops,send}=cloud()
  for(const change of [{key:null},{kind:'assist'},{profile:'assist'},{car:0},{course:'../other'},
    {tape:'R1'+'A'.repeat(12000)},{tape:'R1+-0'},{tape:null},{tape:''},{action:'ghost',target:12345678}]){
    assert.equal((await send(rank(1,'submit',{...fast,...change}))).error,'invalid')
  }
  assert.deepEqual(ops,[])
  await send(social(1))
  ops.length=0
  const bad=rank(1,'submit',{...fast,tape:'R1AAA'})
  for(let i=0;i<8;i++)assert.equal((await send(bad)).error,'invalid')
  assert.equal((await send(bad)).error,'rate')
  assert.deepEqual((await send(rank(1))).rows,[])
  assert.deepEqual((await send(rank(1,'remove'))).rows,[])
  assert.ok(!ops.includes('set'))
})

test('concurrent Blob writers keep each best lap and read-only operations skip even the lease',async()=>{
  const {files,ops,send}=cloud()
  const a=(await send(social(1))).me.uid
  const b=(await send(social(2))).me.uid
  const writes=await Promise.all([send(rank(1,'submit',slow)),send(rank(2,'submit',slow)),send(rank(1,'submit',fast))])
  for(const result of writes)assert.ok(!result.error,result.error)
  assert.equal(files.size,2)
  const storage=JSON.stringify([...files])
  for(const credential of [key(1),key(2)])assert.ok(!storage.includes(credential))
  ops.length=0
  const board=await send(rank(2))
  assert.deepEqual(board.rows.map(r=>r.uid),[a,b])
  assert.equal(board.above.time,fast.time)
  assert.equal((await send(rank(1,'submit',slow))).improved,false)
  assert.equal((await send(rank(2,'ghost',{target:a}))).tape,fast.tape)
  assert.ok(ops.every(op=>op==='list'||op==='get'))
  await send(social(1,'block',b))
  assert.equal((await send(rank(2,'ghost',{target:a}))).error,'missing')
  await send(rank(1,'remove'))
  assert.equal((await send(rank(2))).me.rank,1)
})

test('only rank submissions receive the larger byte budget on Node and Makers',async t=>{
  const service=createServer(createDirectoryHandler(()=>true))
  service.listen(0,'127.0.0.1')
  await once(service,'listening')
  t.after(()=>service.close())
  const {store}=cloud()
  const url='http://127.0.0.1:'+service.address().port+'/lumen/directory'
  const origin='https://race.example.com'
  for(const body of [social(1),rank(1),rank(1,'remove'),rank(1,'submit',{...fast,tape:'R1'+'A'.repeat(11997)}),
    rank(1,'submit',{...fast,tape:'R10'+'A'.repeat(11997)}),rank(1,'submit',{...fast,tape:'R11'+'A'.repeat(11997)}),
    rank(1,'submit',{...fast,tape:'R12'+'A'.repeat(11997)}),
    rank(1,'submit',{...fast,tape:'R1'+'A'.repeat(13000)})]){
    const input={method:'POST',body:JSON.stringify({...body,padding:'x'.repeat(body.action==='submit'?0:2048)}),headers:{Origin:origin}}
    const status=body.action==='submit'&&body.tape.length<=12000?200:413
    const node=await fetch(url,input)
    const makers=await handle(new Request(origin+'/lumen/directory',input),()=>store)
    assert.equal(node.status,status)
    assert.equal(makers.status,status)
    if(status===200)for(const response of [node,makers])assert.equal((await response.json()).error,'missing')
  }
})
