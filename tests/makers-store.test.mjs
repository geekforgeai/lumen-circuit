import assert from 'node:assert/strict'
import {test} from 'node:test'
import {exchange} from '../server/makers-store.mjs'

const tracks=['harbor','bridge']
const driver=(id,seq,op='watch',fields={})=>({
  v:6,token:String(id).padStart(32,'0'),seq,op,...fields
})
const listing={name:'飞鱼',course:'bridge',laps:1,count:1,code:'861234'}
const tick=()=>new Promise(resolve=>setImmediate(resolve))

// Separate clients share only the remote data. Every I/O yields, all reads
// are deep copies, writes overwrite unconditionally, and list order varies.
function memory(){
  const files=new Map()
  const client=()=>({
    async set(key,value,options){
      await tick()
      assert.ok(!options?.onlyIfNew)
      assert.match(options.cacheControl,/no-store/)
      files.set(key,value)
    },
    async setJSON(key,value,options){
      await this.set(key,JSON.stringify(value),options)
    },
    async get(key,options){
      await tick()
      assert.equal(options.consistency,'strong')
      assert.equal(options.type,'json')
      return JSON.parse(files.get(key)??'null')
    },
    async list({prefix,consistency,paginate}){
      await tick()
      assert.equal(consistency,'strong')
      assert.equal(paginate,true)
      return {blobs:[...files.keys()].reverse().filter(k=>k.startsWith(prefix)).map(key=>({key}))}
    },
    async delete(key){
      await tick()
      files.delete(key)
    }
  })
  return {files,client,send:(...args)=>exchange(client(),driver(...args),tracks)}
}

test('six independent Blob clients preserve every seat, readiness, retries and exit',async()=>{
  const {send,files}=memory()
  const ids=[1,2,3,4,5,6]
  const quick=(id,seq,fields={})=>send(id,seq,'quick',{course:'bridge',...fields})
  const replies=await Promise.all(ids.map(i=>quick(i,1)))
  assert.deepEqual(replies.map(r=>r.online).sort(),ids)
  assert.ok(replies.every(r=>!r.error))
  const first=await Promise.all(ids.map(i=>quick(i,2)))
  const host=first.findIndex(r=>r.match?.host)
  assert.equal(first.filter(r=>r.match).length,1)
  const {code}=first[host].match
  const open=await quick(ids[host],3,{code,ready:true})
  assert.equal(open.match.size,6)
  const guests=ids.filter(i=>i!==ids[host])
  const joined=await Promise.all(guests.map(i=>quick(i,3)))
  assert.ok(joined.every(r=>!r.match.host&&r.match.key===open.match.key&&r.match.size===6))
  assert.equal((await quick(guests[0],4,{avoid:code})).match,undefined)
  assert.equal((await send(guests[0],5,'leave')).waiting,5)
  assert.equal((await quick(guests[0],4)).error,'stale')
  assert.equal((await quick(ids[host],4)).match.size,5)
  assert.equal(files.size,1)
})

test('concurrent host announcements cannot claim the same public room',async()=>{
  const {send}=memory()
  const replies=await Promise.all([1,2].map(id=>send(id,1,'publish',listing)))
  assert.equal(replies.filter(r=>r.error==='taken').length,1)
  assert.deepEqual((await send(3,1)).rooms,[listing])
  const host=1+replies.findIndex(r=>!r.error)
  assert.deepEqual((await send(host,2,'live')).rooms,[])
  assert.equal((await send(host,1,'publish',listing)).error,'stale')
  assert.deepEqual((await send(3,2)).rooms,[])
})

test('invalid requests consume no operations and partial lists cannot grant ownership',async()=>{
  const {files,client,send}=memory()
  assert.equal((await send(1,1,'quick',{course:'missing'})).error,'invalid')
  assert.equal(files.size,0)
  const store=client()
  const list=store.list
  store.list=async options=>({...await list(options),cursor:'not-finished'})
  assert.equal((await exchange(store,driver(1,1),tracks)).error,'busy')
  assert.equal(files.size,0)
})

test('a stale writer resuming after another lease cannot clobber the newer snapshot',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000})
  const {files,client,send}=memory()
  await send(1,1)
  const old=client()
  const blocked=Promise.withResolvers(),release=Promise.withResolvers()
  const put=old.setJSON.bind(old)
  old.setJSON=async(...args)=>{
    blocked.resolve()
    await release.promise
    await put(...args)
  }
  const suspended=exchange(old,driver(2,1),tracks)
  await blocked.promise
  t.mock.timers.tick(5000)
  const current=await send(3,1,'publish',listing)
  assert.equal(current.online,2)
  release.resolve()
  assert.equal((await suspended).error,'busy')
  const latest=await send(4,1)
  assert.equal(latest.online,3)
  assert.deepEqual(latest.rooms,[listing])
  assert.equal(files.size,1)
})

test('contenders honour a short grace period past a foreign clock deadline',async t=>{
  const now=1_800_000_000_000
  t.mock.timers.enable({apis:['Date'],now})
  const {files,send}=memory()
  const rival='v6/claim-'+String(now-140).padStart(16,'0')+'-foreign'
  files.set(rival,'1')
  const blocked=send(1,1)
  await tick();await tick();await tick()
  assert.ok(files.has(rival))
  assert.ok(![...files.keys()].some(k=>k.includes('state-')))
  t.mock.timers.tick(550)
  assert.equal((await blocked).online,1)
  assert.ok(!files.has(rival))
})

test('failed writes release the lease without losing a committed directory',async()=>{
  const {send,client,files}=memory()
  await send(1,1,'publish',listing)
  const store=client()
  store.setJSON=async()=>{throw new Error('quota exceeded')}
  await assert.rejects(exchange(store,driver(1,2,'leave'),tracks),/quota exceeded/)
  assert.equal(files.size,1)
  assert.deepEqual((await send(2,1)).rooms,[listing])
})
