import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mapRoom} from '../server/gobe-rooms.mjs'
import {exchange} from '../server/makers-store.mjs'
import {domesticBinding} from '../src/link.ts'

const tick=()=>new Promise(resolve=>setImmediate(resolve))
const ids={roomId:'game-cn_a.1234',ownerId:'CN:player-1'}
const code='003456',key='a'.repeat(32)
const host={op:'claim',code,key,...ids},lookup={op:'lookup',code},leave={op:'release',code,key}
const other={...host,key:'b'.repeat(32),ownerId:'player-2',roomId:'room-2'}
const missing={error:'missing'},ok={ok:true}

function memory(){
  const files=new Map(),io=[]
  const client=()=>({
    async set(k,value,options){
      await tick()
      io.push('set')
      assert.equal(options.cacheControl,'private, no-store')
      assert.ok(!options.onlyIfNew)
      files.set(k,value)
    },
    setJSON(k,state,options){return this.set(k,JSON.stringify(state),options)},
    async list(options){
      await tick()
      io.push('list')
      assert.equal(options.consistency,'strong')
      assert.equal(options.paginate,true)
      return {blobs:[...files.keys()].reverse().filter(k=>k.startsWith(options.prefix)).map(key=>({key}))}
    },
    async get(k,options){
      await tick()
      io.push('get')
      assert.deepEqual(options,{consistency:'strong',type:'json'})
      return JSON.parse(files.get(k)??'null')
    },
    async delete(k){await tick();io.push('delete');files.delete(k)}
  })
  return {files,client,io,send:(data,now=0)=>mapRoom(client(),data,now)}
}

test('malformed GOBE registrations and lookups use no storage operations',async()=>{
  const {io,send}=memory()
  for(const data of [undefined,null,[],{...host,code:123456},{...host,code:'0123456'},
    {...host,op:'watch'},{...host,roomId:'bad/id'},{...host,ownerId:'x'.repeat(129)},
    {...host,key:undefined},{...host,ownerId:123},{...host,roomId:''},{...host,key:'x'.repeat(32)},
    {...leave,key:'abc'},{...lookup,code:'../abc'},{...lookup,proof:{kind:'quick'}},
    {...host,proof:{kind:'public'}},{...lookup,proof:{kind:'public',owner:key}},
    {...lookup,proof:null},{...host,proof:{kind:'quick',owner:key}},
    {...lookup,proof:{kind:'quick',match:key}},{...host,proof:{kind:'other'}}]){
    assert.deepEqual(await send(data),{error:'invalid'})
  }
  assert.deepEqual(io,[])
})

const publisher='c'.repeat(32),challenger='d'.repeat(32)
const domesticRoomProof=async(...args)=>(await domesticBinding(...args)).proof
const publicRoom={kind:'public'}
const mismatch={error:'mismatch'}
const publish={op:'publish',code,name:'owner',course:'track',laps:1,count:1}
const directory=(client,token,seq,data)=>exchange(client(),{v:6,token,seq,...data},['track'])

test('public lookups bind a pre-registered room to its current directory publisher, even by invitation',async()=>{
  const {send,client,files,io}=memory()
  const proof=await domesticRoomProof(code,true,publisher,publicRoom)
  const listed={...lookup,proof:await domesticRoomProof(code,false,challenger,publicRoom)}
  assert.deepEqual(listed.proof,publicRoom)
  assert.deepEqual(await send({...host,proof}),ok)
  assert.deepEqual(await send(listed),mismatch)
  assert.ok(!JSON.stringify([...files]).includes(publisher))
  const listing=await directory(client,publisher,1,publish)
  assert.equal(listing.rooms[0].code,code)
  assert.ok(!JSON.stringify(listing).includes(publisher))
  assert.ok(!JSON.stringify(listing).includes(proof.owner))
  io.length=0
  assert.deepEqual(await send(listed),ids)
  assert.deepEqual(io,['list','get','list','get'])
  assert.deepEqual(await send(lookup),ids)
  assert.deepEqual(await send(host),{error:'taken'}) // A renewal cannot drop the binding.
  assert.deepEqual(await send({...host,proof,roomId:'replacement'}),{error:'taken'})
  await directory(client,publisher,2,{op:'leave'})
  await directory(client,challenger,1,publish)
  assert.deepEqual(await send(listed),mismatch)
  assert.deepEqual(await send(lookup),mismatch)
  assert.deepEqual(await send(leave),ok)
  assert.deepEqual(await send(other),ok)
  assert.deepEqual(await send(listed),mismatch) // A private lease cannot masquerade as a listing.
})

test('a host rolling a public code must regenerate its proof and cannot leave the old room joinable',async()=>{
  const {send,client}=memory()
  const next='123456'
  const proof=await domesticRoomProof(code,true,publisher,publicRoom)
  const changed=await domesticRoomProof(next,true,publisher,publicRoom)
  assert.notEqual(proof.owner,changed.owner)
  await directory(client,publisher,1,publish)
  assert.deepEqual(await send({...host,proof}),ok)
  assert.deepEqual(await send({...lookup,proof:publicRoom}),ids)
  await directory(client,publisher,2,{...publish,code:next})
  assert.deepEqual(await send({...lookup,proof:publicRoom}),mismatch)
  const incoming={...lookup,code:next,proof:publicRoom}
  assert.deepEqual(await send({...host,code:next,proof}),ok)
  assert.deepEqual(await send(incoming),mismatch)
  assert.deepEqual(await send({...leave,code:next}),ok)
  assert.deepEqual(await send({...host,code:next,proof:changed}),ok)
  assert.deepEqual(await send(incoming),ids)
})

test('quick registration requires both the assigned host and the current ready group, without storing their keys',async()=>{
  const {send,client,files}=memory()
  const quick={op:'quick',course:'track'}
  await directory(client,publisher,1,quick)
  await directory(client,challenger,1,quick)
  const {match}=await directory(client,publisher,2,quick)
  assert.ok(match.host)
  const scope={kind:'quick',key:match.key}
  const owner=await domesticBinding(match.code,true,publisher,scope)
  const player=await domesticBinding(match.code,false,challenger,scope)
  assert.equal(owner.quickKey,player.quickKey)
  assert.match(player.quickKey,/^[a-f0-9]{64}$/)
  assert.notEqual(player.quickKey,player.proof.match)
  assert.notEqual(player.quickKey,owner.proof.owner)
  const claim={...host,code:match.code,proof:owner.proof}
  const guest={...lookup,code:match.code,proof:player.proof}
  const release={...leave,code:match.code}
  assert.deepEqual(await send(claim),ok)
  assert.deepEqual(await send(guest),mismatch)
  await directory(client,publisher,3,{...quick,ready:true,code:match.code})
  assert.deepEqual(await send(guest),ids)
  assert.deepEqual(await send({...guest,proof:undefined}),mismatch)
  assert.deepEqual(await send({...guest,proof:publicRoom}),mismatch)
  assert.deepEqual(await send({...guest,proof:await domesticRoomProof(match.code,false,challenger,
    {kind:'quick',key:'e'.repeat(32)})}),mismatch)
  const registry=JSON.stringify([...files].filter(([name])=>name.startsWith('gobe-')))
  for(const credential of [publisher,challenger,match.key]){
    assert.ok(!registry.includes(credential))
    assert.ok(!JSON.stringify([claim,guest]).includes(credential))
  }
  assert.deepEqual(await send(release),ok)
  // A guest knowing the current match key still cannot register as the owner.
  assert.deepEqual(await send({...claim,proof:await domesticRoomProof(match.code,true,challenger,scope)}),ok)
  assert.deepEqual(await send(guest),mismatch)
  assert.deepEqual(await send(release),ok)
  assert.deepEqual(await send(claim),ok)
  await directory(client,publisher,4,{op:'leave'})
  assert.deepEqual(await send(guest),mismatch)
})

test('a stale or partial directory snapshot never authorizes a public room',async()=>{
  const {send,client,files}=memory()
  const proof=await domesticRoomProof(code,true,publisher,publicRoom)
  const guest={...lookup,proof:publicRoom}
  assert.deepEqual(await send({...host,proof}),ok)
  files.set('v6/state-0000000000000001-a',JSON.stringify({players:{[publisher]:{until:42,room:publish}}}))
  assert.deepEqual(await send(guest,41),ids)
  assert.deepEqual(await send(guest,42),mismatch)
  const partial=client(),list=partial.list
  partial.list=async options=>({...await list(options),cursor:options.prefix==='v6/state-'?'more':undefined})
  assert.deepEqual(await mapRoom(partial,guest,1),{error:'busy'})
  files.set('v6/state-0000000000000002-b',JSON.stringify({players:{[challenger]:{until:42,room:publish}}}))
  assert.deepEqual(await send(guest,1),mismatch)
  await assert.rejects(domesticRoomProof(code,true,undefined,publicRoom))
  await assert.rejects(domesticRoomProof(code,false,challenger,{kind:'quick',key:''}))
})

test('lookups return only the public IDs, require no writes and honour the 90 s lease',async()=>{
  const {send,files,io}=memory()
  assert.deepEqual(await send(lookup),missing)
  assert.deepEqual(io,['list'])
  assert.deepEqual(await send(host),ok)
  assert.deepEqual(await send(host,30000),ok)
  assert.ok(!JSON.stringify([...files]).includes(key))
  assert.equal(files.size,1)
  io.length=0
  assert.deepEqual(await send(lookup,119999),ids)
  assert.deepEqual(await send(lookup,120000),missing)
  assert.deepEqual(io,['list','get','list','get'])
  assert.deepEqual(await send(other,120000),ok)
  assert.deepEqual(await send(leave,120001),{error:'taken'})
  assert.deepEqual(await send(lookup,120001),{roomId:other.roomId,ownerId:other.ownerId})
})

test('only the winning host can renew or release a concurrently claimed code',async()=>{
  const {send,files}=memory()
  const claims=[host,other]
  const results=await Promise.all(claims.map(data=>send(data)))
  const winner=results.findIndex(r=>r.ok)
  assert.ok(winner>=0)
  assert.deepEqual(results[1-winner],{error:'taken'})
  const {roomId,ownerId}=claims[winner]
  assert.deepEqual(await send(lookup),{roomId,ownerId})
  assert.deepEqual(await send({...leave,key:claims[1-winner].key}),{error:'taken'})
  assert.deepEqual(await send({...leave,key:claims[winner].key}),ok)
  assert.deepEqual(await send(lookup),missing)
  assert.deepEqual(await send(leave),missing)
  assert.deepEqual(await send(claims[1-winner]),ok)
  assert.equal(files.size,1)
})

test('shared-bucket writers preserve neighbours, pruning expired mappings on the next write',async()=>{
  const {send,files}=memory()
  const next='003488'
  assert.deepEqual(await Promise.all([send(host),send({...other,code:next})]),[ok,ok])
  assert.deepEqual(await send({...other,code:next},60000),ok)
  assert.deepEqual(await send({...other,code:next},90000),ok)
  assert.equal(files.size,1)
  assert.deepEqual(Object.keys(JSON.parse([...files.values()][0])),[next])
  assert.deepEqual(await send(lookup,90000),missing)
  assert.deepEqual(await send({...lookup,code:next},90000),{roomId:other.roomId,ownerId:other.ownerId})
})

test('different codes leave bounded idle snapshots and support parallel independent claims',async()=>{
  const {send,files}=memory()
  for(let batch=0;batch<3;batch++){
    const claims=Array.from({length:32},(_,i)=>({...host,code:String(400000+32*batch+i)}))
    const results=await Promise.all(claims.map(h=>send(h,batch*90000)))
    assert.ok(results.every(r=>r.ok))
    assert.equal(files.size,32)
    for(const value of files.values())assert.equal(Object.keys(JSON.parse(value)).length,1)
  }
})

test('a full bucket still permits renewal and reclaims expired slots',async()=>{
  const {send}=memory()
  const claim=i=>({...host,code:String(100000+32*i)})
  for(let i=0;i<64;i++)assert.deepEqual(await send(claim(i)),ok)
  assert.deepEqual(await send(claim(64)),{error:'busy'})
  assert.deepEqual(await send(claim(0),30000),ok)
  assert.deepEqual(await send(claim(0),29000),ok)
  assert.deepEqual(await send(claim(64),90000),ok)
  assert.deepEqual(await send({op:'lookup',code:claim(0).code},119999),ids)
})

test('a partial list cannot grant a lease or hide an existing registration',async()=>{
  const {client,files,send}=memory()
  await send(host)
  const incomplete=client()
  const list=incomplete.list
  incomplete.list=async options=>({...await list(options),cursor:'more'})
  for(const data of [host,lookup,leave])assert.deepEqual(await mapRoom(incomplete,data,1),{error:'busy'})
  assert.deepEqual(await send(lookup),ids)
  assert.equal(files.size,1)
})

test('a lookup retries if the snapshot is retired between its list and get',async()=>{
  const {send,client}=memory()
  await send(host)
  const reader=client()
  const get=reader.get
  reader.get=async(k,options)=>{
    reader.get=get
    await send(leave)
    return get(k,options)
  }
  assert.deepEqual(await mapRoom(reader,lookup,5),missing)
})

test('a stalled renewal cannot restore an explicitly released room',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000})
  const {send,client,files}=memory()
  await send(host)
  const slow=client(),blocked=Promise.withResolvers(),resume=Promise.withResolvers()
  const put=slow.setJSON.bind(slow)
  slow.setJSON=async(...args)=>{blocked.resolve();await resume.promise;await put(...args)}
  const renewal=mapRoom(slow,host,30000)
  await blocked.promise
  t.mock.timers.tick(5000)
  assert.deepEqual(await send(leave,35000),ok)
  resume.resolve()
  assert.deepEqual(await renewal,{error:'busy'})
  assert.deepEqual(await send(lookup,36000),missing)
  assert.deepEqual(await send(other,36000),ok)
  assert.equal(files.size,1)
})

test('a failed write leaves the previous registration usable and unlocks the bucket',async()=>{
  const {send,client,files}=memory()
  await send(host)
  const failed=client()
  failed.setJSON=async()=>{throw Error('write failed')}
  await assert.rejects(mapRoom(failed,leave,1),/write failed/)
  assert.equal(files.size,1)
  assert.deepEqual(await send(lookup,1),ids)
  assert.deepEqual(await send(leave,2),ok)
})
