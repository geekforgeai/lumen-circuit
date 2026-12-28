import test from 'node:test'
import assert from 'node:assert/strict'
import {dispatch} from '../server/directory.mjs'
import {exchange} from '../server/makers-store.mjs'
import {handle} from '../server/makers.mjs'

const courses=['harbor','bridge']
const key=n=>n.toString(16).padStart(32,'0')
const room={code:'147071',course:'bridge',laps:1}
const profile={name:'星野',avatar:1,car:12,best:{course:'bridge',time:51.89}}
const body=(n,action='sync',target,extra={})=>({
  op:'social',key:key(n),action,target,state:'online',profile:{...profile,name:'车手'+n},...extra
})
function players(){
  const state={}
  let now=1000
  const send=(...args)=>dispatch(state,body(...args),now,courses)
  const [a,b,c]=[1,2,3].map(n=>send(n).me.uid)
  return {send,a,b,c,tick:ms=>now+=ms,state,connect(){
    assert.deepEqual(send(1,'request',b).outgoing,[b])
    assert.equal(send(2,'accept',a).friends[0].uid,a)
  }}
}

test('only the device credential selects an identity, presence and list edges are private',()=>{
  const {send,a,b,c,connect,tick,state}=players()
  assert.match(a,/^[1-9]\d{7}$/)
  assert.notEqual(a,b)
  assert.deepEqual(send(4,'sync',undefined,{state:'offline'}),{error:'missing'})
  const own=send(1,'sync',undefined,{profile:{...profile,name:'\u0000星野<>\u200e',uid:b,likes:999},uid:b})
  assert.deepEqual(own.me,{uid:a,...profile,state:'online',likes:0,liked:false})
  assert.equal(own.serverTime,1000)
  assert.equal(send(2,'lookup',a).found.state,'offline')
  assert.equal(send(2,'accept',a).error,'missing')
  assert.equal(send(2,'like',b).error,'invalid')
  assert.equal(send(2,'invite',a,{state:'room',room}).error,'not_friend')
  connect()
  assert.equal(send(2).friends[0].state,'online')
  assert.equal(send(3,'lookup',a).found.state,'offline')
  const stranger=send(3,'sync',undefined,{uid:a,friends:[b],target:a})
  assert.equal(stranger.me.uid,c)
  assert.deepEqual(stranger.friends,[])
  assert.ok(!JSON.stringify(stranger).includes(key(3)))
  assert.deepEqual(dispatch(state,{op:'watch',token:key(5),seq:1,v:6},1000,courses),{online:1,waiting:0,rooms:[]})
  tick(75000)
  assert.equal(send(1).friends[0].state,'offline')
  tick(90*86400_000-75000)
  assert.deepEqual(send(1).friends,[])
  assert.equal(send(1,'lookup',b).error,'missing')
})

test('friend consent is bilateral, deduped and revocable; blocks hide both directions and keep unique likes',()=>{
  const {send,a,b,c,connect}=players()
  send(1,'request',b)
  assert.equal(send(2,'request',a).error,'pending')
  assert.deepEqual(send(2,'reject',a).requests,[])
  assert.deepEqual(send(1).outgoing,[])
  connect()
  assert.equal(send(1,'like',b).friends[0].liked,true)
  send(1,'like',b)
  assert.equal(send(2).me.likes,1)
  assert.equal(send(1,'block',b).blocked[0].state,'offline')
  for(const action of ['like','lookup','request','accept']){
    assert.equal(send(2,action,a).error,'missing')
    assert.equal(send(1,action,b).error,'missing')
  }
  assert.deepEqual(send(2).friends,[])
  assert.deepEqual(send(1,'unblock',b).blocked,[])
  assert.deepEqual(send(1).friends,[])
  connect()
  send(1,'like',b)
  assert.equal(send(2).me.likes,1)
  send(3,'like',b)
  assert.equal(send(2).me.likes,2)
  send(3,'request',b)
  send(2,'block',c)
  assert.deepEqual(send(3).outgoing,[])
  assert.deepEqual(send(1,'remove',b).friends,[])
  assert.deepEqual(send(2).friends,[])
})

test('invitations are private, expire on server time, and are revoked on exit or unfriend',()=>{
  const {send,a,b,connect,tick}=players()
  connect()
  const invite=()=>send(1,'invite',b,{state:'room',room})
  send(2,'sync',undefined,{state:'racing'})
  assert.equal(invite().error,'offline')
  send(2)
  assert.ok(!invite().error)
  const [inv]=send(2).invites
  assert.equal(inv.from.uid,a)
  assert.equal(inv.expires,31000)
  assert.equal(inv.code,room.code)
  assert.equal(inv.course,room.course)
  assert.ok(!JSON.stringify(send(3)).includes(room.code))
  send(3,'dismiss',undefined,{inviteId:inv.id})
  tick(3000)
  invite()
  assert.deepEqual(send(2).invites,[inv])
  send(2,'dismiss',undefined,{inviteId:inv.id})
  assert.deepEqual(send(2).invites,[])
  invite()
  tick(30000)
  assert.deepEqual(send(2).invites,[])
  invite()
  send(1,'sync',undefined,{state:'racing'})
  assert.deepEqual(send(2).invites,[])
  invite()
  send(2,'remove',a)
  assert.deepEqual(send(2).invites,[])
})

test('ID guesses count against the same lookup budget as genuine matches, with bounded registrations',()=>{
  const {send,b,tick}=players()
  for(let i=0;i<30;i++)assert.equal(send(1,'lookup',b).found.uid,b)
  assert.equal(send(1,'lookup',b).error,'rate')
  tick(60000)
  assert.equal(send(1,'lookup',b).found.uid,b)
  for(let i=4;i<68;i++)assert.ok(send(i).me)
  assert.equal(send(68).error,'busy')
  assert.equal(send(2).me.uid,b)
})

// Emulate independent Makers HTTP requests sharing strongly consistent
// blobs. No SDK credentials or requests to a public service are needed.
function cloud(){
  const files=new Map(),ops=[]
  const store={
    async set(k,v,opts){assert.match(opts.cacheControl,/no-store/);ops.push('set');files.set(k,v)},
    async setJSON(k,v,opts){await this.set(k,JSON.stringify(v),opts)},
    async get(k,{type,consistency}){
      assert.equal(type,'json')
      assert.equal(consistency,'strong')
      ops.push('get')
      return JSON.parse(files.get(k)??'null')
    },
    async list({prefix,consistency,paginate}){
      assert.equal(consistency,'strong')
      assert.equal(paginate,true)
      ops.push('list')
      return {blobs:[...files.keys()].filter(k=>k.startsWith(prefix)).reverse().map(key=>({key}))}
    },
    async delete(k){ops.push('delete');files.delete(k)}
  }
  const send=async(...args)=>{
    const origin='https://lumen.test'
    const req=new Request(origin+'/lumen/directory',{method:'POST',body:JSON.stringify(body(...args)),headers:{Origin:origin}})
    const result=await handle(req,()=>({...store}))
    assert.equal(result.status,200)
    return result.json()
  }
  return {ops,files,store,send}
}

test('invalid social input spends no blob operations, and registration cannot recover from credentials made of public IDs',async()=>{
  const {ops,send}=cloud()
  const bad=[{action:'all'},{state:'active'},{key:'0'.repeat(31)},{action:'lookup',target:'__proto__'},
    {action:'block',target:12345678},{action:'invite',target:'12345678',state:'room',room:{...room,code:'<code>'}},
    {action:'dismiss',inviteId:'123'},{action:'invite',target:'12345678',room},
    ...[{car:42},{avatar:-1},{name:'\u0000<>'},{best:{course:'wrong',time:1}},{best:{course:'bridge',time:0}}]
      .map(p=>({profile:{...profile,...p}}))]
  for(const fields of bad)assert.equal((await send(1,'sync',undefined,fields)).error,'invalid')
  assert.deepEqual(ops,[])
  const {me}=await send(1)
  const next=await send(2,'sync',undefined,{key:me.uid.repeat(4),profile:{...profile,uid:me.uid}})
  assert.notEqual(next.me.uid,me.uid)
})

test('concurrent cloud writers preserve relationships, directory data stays isolated and warm polls avoid writes',async()=>{
  const {ops,files,store,send}=cloud()
  const [first,second,third,lobby]=await Promise.all([
    send(1),send(2),send(3),exchange(store,{op:'watch',v:6,token:key(8),seq:1},courses)
  ])
  assert.equal(lobby.online,1)
  assert.equal(files.size,2)
  const a=first.me.uid,b=second.me.uid,c=third.me.uid
  await Promise.all([send(2,'request',a),send(3,'request',a)])
  assert.deepEqual((await send(1)).requests.map(i=>i.uid).sort(),[b,c].sort())
  await Promise.all([send(1,'accept',b),send(1,'accept',c)])
  assert.deepEqual((await send(1)).friends.map(i=>i.uid).sort(),[b,c].sort())
  const persisted=[...files].find(([path])=>path.startsWith('social-v1/state-'))[1]
  for(const n of [1,2,3,8])assert.ok(!persisted.includes(key(n)))
  ops.length=0
  assert.equal((await send(2)).me.uid,b)
  assert.deepEqual(ops,['list','get'])
  await send(2,'sync',undefined,{state:'offline'})
  assert.equal((await send(1)).friends.find(i=>i.uid===b).state,'offline')
  ops.length=0
  await send(2,'sync',undefined,{state:'offline'})
  assert.deepEqual(ops,['list','get'])
  await send(1,'block',b)
  for(let i=0;i<30;i++)assert.equal((await send(2,'lookup',a)).error,'missing')
  assert.equal((await send(2,'lookup',c)).error,'rate')
})
