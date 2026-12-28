import assert from 'node:assert/strict'
import test from 'node:test'
import {encodeRoomMessage,createRoomDecoder} from '../src/room-codec.ts'
import {createNetRace,type NetPlayer} from '../src/net-race.ts'
import {getCourse} from '../src/courses.ts'
import {createDrive} from '../src/drive.ts'
import {createLapDriver} from './lapDriver.ts'

function wire(v:unknown){return JSON.parse(JSON.stringify(v))}
function frames(packet:unknown,id:number){
  const parts=encodeRoomMessage(packet,id)
  assert.ok(parts.length>0)
  for(const part of parts){
    assert.ok(part.length<=512)
    assert.equal(Buffer.byteLength(part),part.length)
  }
  return parts
}

test('room packets preserve JSON, Unicode, optional fields and exact numeric values',()=>{
  const small=Number.MIN_VALUE,large=Number.MAX_VALUE
  const values=[null,false,true,'',7,'state','input','🥇逐光环线\ud800',
    {t:'join',name:'雪鸮🌠',car:62,paint:0xabcdef,kit:undefined},
    {t:'lobby',lobby:{players:[{nickname:'⚡海星',ping:62}]}},
    [0,-0,1,-1,-14,127,128,65535,65536,1.5,1.2,1.2,small,large,Math.PI,Math.PI+Number.EPSILON*2],
    JSON.parse('{"__proto__":{"value":1},"t,round":true}'),
    [...Array(130).keys()].map(i=>i+.123456789),
    {t:'input',round:1,data:{frame:9000,words:Array(45).fill(4094)}},
    {t:'state',round:1,data:{serial:700,frame:255,rows:[]},elapsed:1000/60},
    {t:'welcome',data:[0,0,0,7,2]},['汉字'.repeat(900),'\\\n/\t\u0000'],
    Array(1024).fill(0),'x'.repeat(16382)]
  const decode=createRoomDecoder()
  for(const [i,v] of values.entries()){
    const parts=frames(v,i).reverse()
    for(const part of parts.slice(0,-1))assert.equal(decode(part),undefined)
    assert.deepEqual(decode(parts.at(-1)!),wire(v))
    for(const part of parts)assert.equal(decode(part),undefined)
  }
  const last=frames(large,Number.MAX_SAFE_INTEGER)
  assert.equal(decode(last[0]),large)
})

test('out-of-order fragments, simultaneous senders, packet loss and duplicate delivery',()=>{
  const decode=createRoomDecoder(),other=createRoomDecoder()
  const one='雪'.repeat(1100),two='山'.repeat(1400)
  const a=frames(one,67),b=frames(two,68)
  assert.ok(a.length>2&&b.length>2)
  assert.equal(decode(a[0]),undefined)
  assert.equal(decode(a[0]),undefined)
  for(const part of b.slice(1))assert.equal(decode(part),undefined)
  assert.equal(decode(b[0]),two)
  for(const part of a.slice(1,-1))assert.equal(decode(part),undefined)
  assert.equal(decode(a.at(-1)!),one)
  assert.equal(other(frames(true,67)[0]),true)
  assert.equal(decode(frames(true,67)[0]),undefined)
  assert.equal(decode(frames(true,3)[0]),undefined)
  assert.equal(decode(frames(false,69)[0]),false)
})

test('partials expire even with duplicate fragments, and incomplete messages have a hard cap',t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  const decode=createRoomDecoder(),packet='x'.repeat(640)
  const [first,last]=frames(packet,1)
  assert.equal(decode(first),undefined)
  now=2900
  assert.equal(decode(first),undefined)
  now=3001
  assert.equal(decode(last),undefined)
  assert.equal(decode(first),undefined)
  const batch=Array.from({length:9},(_,i)=>frames(packet,i+2))
  for(const [f] of batch)assert.equal(decode(f),undefined)
  assert.equal(decode(batch[0][1]),undefined)
  for(const [,end] of batch.slice(1))assert.equal(decode(end),packet)
  assert.equal(decode(batch[0][0]),undefined)
})

test('malformed fragments and oversize packets do not corrupt subsequent decoding',()=>{
  const decode=createRoomDecoder(),valid=frames({t:'ping',time:140.6},1)[0]
  const wrongId=valid.replace('.1.','.'+Number.MAX_SAFE_INTEGER.toString(36)+'.')
  for(const part of ['',null,{},'L1.0.0.AA','1:1:1:0:',valid+'A',valid+'\n',wrongId,
    valid.slice(0,-5)+'?'+valid.slice(-4),valid.slice(0,-5)+'AAAAA','a'.repeat(513),
    'L1.1.0.A/.','L1.1.0.//AA','L1.1.0.//AAAA','L1.1.0.ACAAAA','L1.1.0.AB'.padEnd(513,'x')]){
    assert.equal(decode(part as string),undefined)
  }
  assert.deepEqual(decode(valid),{t:'ping',time:140.6})
  for(const n of [-1,NaN,1.5,Number.MAX_SAFE_INTEGER+1])assert.deepEqual(encodeRoomMessage(true,n),[])
  const cycle:unknown[]=[]
  cycle.push(cycle)
  for(const v of [cycle,undefined,123n,'x'.repeat(16385),'雪'.repeat(5500),Array(16385).fill(0)]){
    assert.deepEqual(encodeRoomMessage(v,0),[])
  }
})

// Supply a valid checksum so these cases exercise the binary reader.
function forged(bytes:number[]){
  const body=Buffer.from(bytes).toString('base64')
  let a=1,b=0
  for(const c of '0.'+body){a=(a+c.charCodeAt(0))%65521;b=(a+b)%65521}
  return 'L1.0.'+(b*65536+a).toString(36)+'.AB'+body
}
test('bad references, giant zero runs, invalid UTF-8, truncation and trailing data are rejected',()=>{
  const decode=createRoomDecoder()
  for(const data of [[255],[128],[251,0,0,1],[243,0],[242,0],[1,2],[244,255,255],
    [195,245,255],[195,245,0],[240,0,1,255],[240,0,1,123],[240,0,2,55],
    [243,127,240,0,0,0,0,0,0],[...Array(40).fill(193),1],
    [244,63,192,...Array(64).fill([245,255]).flat()]]){
    assert.equal(decode(forged(data)),undefined)
  }
  assert.equal(decode(frames(123,0)[0]),123)
})

test('a six-player lap preserves host checkpoints and digital commands within the message budget',()=>{
  const track=getCourse('harbor')
  const players:NetPlayer[]=[7,23,16,46,62,99].map((car,id)=>({car,id,name:'车手'+id,profile:'assist'}))
  const [host,...guests]=players.map(({id,car,profile})=>{
    const d=createDrive(track,profile,car)
    return {id,d,r:createNetRace(track,players,id,1,d),command:createLapDriver(track)}
  })
  const receive=createRoomDecoder()
  let id=0,small=0,count=0
  function check(p:unknown,limit:number){
    const parts=frames(p,++id)
    assert.ok(parts.length<=limit)
    for(const part of parts.slice(0,-1))assert.equal(receive(part),undefined)
    assert.deepEqual(receive(parts.at(-1)!),wire(p))
    return parts.length
  }
  for(let f=3;f<=8000&&!host.r.done;f+=3){
    const elapsed=f*1000/60
    for(const g of guests){
      g.r.tick(elapsed,()=>g.command(g.d))
      const data=g.r.inputs()
      host.r.receive(g.id,data)
      if(g.id===1)check({t:'input',round:1,data},1)
    }
    host.r.tick(elapsed,()=>host.command(host.d))
    const state=(recipient?:number)=>({t:'state',round:1,data:host.r.snapshot(recipient),elapsed})
    check(state(1),2)
    if(check(state(0),2)===1)small++
    check(state(),3)
    count++
    for(const g of guests)g.r.apply(host.r.snapshot(g.id))
  }
  assert.ok(count>=500&&small/count>.8)
  assert.ok(host.r.done&&host.r.standings().every(p=>p.finish>0&&!p.dnf))
})
