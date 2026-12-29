import test from 'node:test'
import assert from 'node:assert/strict'
import {dispatch} from '../server/directory.mjs'

const courses=['harbor','skyway','hanami']
const token=id=>id.toString(16).padStart(32,'0')
const room={code:'012345',name:'流星',course:'harbor',count:2,laps:1}

// Cross the same JSON boundary on every request as a persisted directory.
function service(){
  let data={},now=1000
  const sequences=new Map()
  function call(id,op='watch',options={}){
    const seq=(sequences.get(id)??0)+1
    sequences.set(id,seq)
    const response=dispatch(data,{v:6,token:token(id),op,seq,...options},now,courses)
    data=JSON.parse(JSON.stringify(data))
    return JSON.parse(JSON.stringify(response))
  }
  return {
    call,quick:(id,options={})=>call(id,'quick',options),
    tick:ms=>{now+=ms},snapshot:()=>data
  }
}

test('only opted-in, joinable rooms appear in the directory',()=>{
  const {call,snapshot}=service()
  call(1,'live',{...room,name:'private'})
  call(2,'publish',{...room,name:'\u0000 <流\u200e星> ',extra:'secret'})
  assert.deepEqual(call(3),{online:3,waiting:0,rooms:[room]})
  assert.equal(JSON.stringify(snapshot()).includes('private'),false)
  assert.equal(JSON.stringify(snapshot()).includes('secret'),false)
  assert.equal(call(4,'publish',room).error,'taken')
  assert.deepEqual(call(3).rooms,[room])
  const next={...room,laps:3,course:'skyway',count:5}
  assert.deepEqual(call(2,'publish',next).rooms,[next])
  assert.deepEqual(call(2,'publish',{...next,count:6}).rooms,[])
  assert.equal(call(4,'publish',room).error,'taken')
  assert.deepEqual(call(2,'live').rooms,[])
  assert.deepEqual(call(4,'publish',room).rooms,[room])
  call(4,'watch')
  assert.deepEqual(call(3).rooms,[])
})

test('public route hints contain only supported options, never custom endpoints',()=>{
  const {call}=service()
  for(const routes of ['direct+relay','domestic+relay','relay']){
    call(1,'publish',{...room,routes})
    assert.deepEqual(call(2).rooms,[{...room,routes}])
  }
  for(const routes of [undefined,{},'https://other.example.com']){
    call(1,'publish',{...room,routes})
    assert.deepEqual(call(2).rooms,[room])
  }
})

test('stale messages cannot republish a cancelled or expired listing',()=>{
  const {call,tick}=service()
  call(1,'publish',room)
  call(1,'leave')
  assert.equal(call(1,'publish',{...room,seq:1}).error,'stale')
  assert.deepEqual(call(2),{online:1,waiting:0,rooms:[]})
  call(1,'publish',room)
  tick(24999)
  assert.deepEqual(call(2).rooms,[room])
  tick(1)
  assert.deepEqual(call(2),{online:1,waiting:0,rooms:[]})
  assert.equal(call(1,'publish',{...room,seq:4}).error,'stale')
  assert.deepEqual(call(2,'publish',room).rooms,[room])
})

test('matching keeps the first compatible host, and withholds credentials until the room opens',()=>{
  const {call,quick}=service()
  assert.deepEqual(quick(1,{course:'skyway'}),{online:1,waiting:1,rooms:[]})
  assert.equal(quick(2,{course:'harbor'}).match,undefined)
  assert.equal(quick(3).match,undefined)
  const {match}=quick(1,{course:'skyway'})
  assert.ok(match.host)
  assert.equal(match.course,'skyway')
  assert.equal(match.size,2)
  assert.match(match.code,/^\d{6}$/)
  assert.match(match.key,/^[0-9a-f]{32}$/)
  assert.ok(!quick(3,{code:match.code,ready:true}).match)
  quick(1,{course:'skyway',code:'000000',ready:true})
  assert.ok(!quick(3).match)
  const ready={course:'skyway',code:match.code,ready:true}
  assert.deepEqual(quick(1,ready).match,match)
  assert.deepEqual(quick(3).match,{...match,host:false})
  assert.equal(quick(2,{course:'harbor'}).match,undefined)
  assert.deepEqual(call(4),{online:4,waiting:3,rooms:[]})
  assert.equal(call(4,'publish',{...room,code:match.code}).error,'taken')
  assert.deepEqual(quick(1,ready).match,match)
})

test('six players share a group, overflow starts a separate group and new admissions close before launch',()=>{
  const {quick,tick}=service()
  for(let i=1;i<=8;i++)quick(i,{course:'hanami'})
  const a=quick(1).match,b=quick(7).match
  assert.ok(a.host && b.host)
  assert.notEqual(a.code,b.code)
  assert.notEqual(a.key,b.key)
  assert.equal(a.size,6)
  assert.equal(b.size,2)
  quick(1,{code:a.code,ready:true})
  quick(7,{code:b.code,ready:true})
  for(let i=2;i<=6;i++)assert.deepEqual(quick(i).match,{...a,host:false})
  assert.deepEqual(quick(8).match,{...b,host:false})
  tick(3000)
  assert.deepEqual(quick(9).match,{...b,host:false,size:3})
  quick(7,{code:b.code,ready:true})
  tick(2001)
  assert.ok(!quick(10).match)
  assert.equal(quick(8).match.size,3)
})

test('host failure hands the next attempt to another driver, using a fresh room and key',()=>{
  const {quick,call}=service()
  quick(1)
  quick(2)
  const first=quick(1).match
  assert.ok(!quick(1,{avoid:first.code}).match)
  const second=quick(2).match
  assert.ok(second.host)
  assert.notEqual(second.code,first.code)
  assert.notEqual(second.key,first.key)
  quick(2,{ready:true,code:second.code})
  assert.deepEqual(quick(1,{avoid:first.code}).match,{...second,host:false})
  assert.equal(call(2,'watch').waiting,1)
  assert.ok(!quick(1).match)
  quick(3)
  const third=quick(1).match
  assert.ok(third.host)
  assert.notEqual(third.key,second.key)
  call(3,'leave')
  assert.ok(!quick(1).match)
  assert.equal(call(3,'quick',{seq:1}).error,'stale')
  assert.equal(call(1,'live').waiting,0)
})

test('a failed pair can try the reverse host before giving up',()=>{
  const {quick}=service()
  quick(1)
  quick(2)
  const first=quick(1).match
  quick(1,{code:first.code,ready:true})
  assert.equal(quick(2).match.host,false)
  const second=quick(2,{avoid:first.code}).match
  assert.equal(second.host,true)
  assert.notEqual(second.code,first.code)
  assert.equal(quick(1).match,undefined)
  quick(2,{code:second.code,ready:true})
  assert.equal(quick(1).match.host,false)
})

test('a guest avoiding a failed room does not dissolve the other drivers’ match',()=>{
  const {quick}=service()
  quick(1)
  quick(2)
  quick(3)
  const {code,key}=quick(1).match
  quick(1,{ready:true,code})
  assert.equal(quick(3).match.size,3)
  assert.ok(!quick(3,{avoid:code}).match)
  assert.equal(quick(2).match.size,2)
  assert.equal(quick(2).match.key,key)
  quick(4)
  assert.ok(!quick(3).match)
  assert.equal(quick(4).match.code,code)
})

test('the first publisher after a quiet period can reuse a timed-out match number',()=>{
  const {quick,tick,call}=service()
  quick(1)
  quick(2)
  const listing={...room,code:quick(1).match.code}
  tick(8999)
  assert.equal(call(3,'publish',listing).error,'taken')
  tick(1)
  assert.deepEqual(call(3,'publish',listing),{online:1,waiting:0,rooms:[listing]})
})

test('a vanished host expires, a stalled host rotates, and no absent member consumes a seat',()=>{
  const {quick,tick,call}=service()
  quick(1)
  quick(2)
  const first=quick(1).match
  tick(6000)
  quick(2)
  tick(3000)
  assert.deepEqual(quick(2),{online:1,waiting:1,rooms:[]})
  assert.equal(quick(1,{seq:2}).error,'stale')
  quick(3)
  const next=quick(2).match
  assert.notEqual(first.key,next.key)
  for(let i=0;i<3;i++){
    tick(5100)
    quick(2)
    quick(3)
  }
  const replacement=quick(3).match
  assert.ok(replacement.host)
  assert.notEqual(replacement.key,next.key)
  assert.equal(call(2,'live').waiting,1)
  assert.equal(call(3,'live').waiting,0)
})

test('invalid protocol, player, room, and matching input never allocate a session',()=>{
  const {call,snapshot}=service()
  assert.equal(call(1,'watch',{v:5}).error,'version')
  for(const payload of [{token:'__proto__'},{token:token(1).toUpperCase()+'!'},{seq:-1},{seq:.5},{op:'rooms'}]){
    assert.equal(call(1,'watch',payload).error,'invalid')
  }
  for(const item of [{code:123456},{code:'12345'},{count:0},{count:7},{count:2.5},{name:'<>'},{course:'any'},{laps:4}]){
    assert.equal(call(1,'publish',{...room,...item}).error,'invalid')
  }
  for(const item of [{course:'secret'},{avoid:'xyz'},{ready:'false'},{ready:true,code:123456}]){
    assert.equal(call(1,'quick',item).error,'invalid')
  }
  assert.deepEqual(snapshot(),{})
})

test('directory capacity is bounded and a full directory can still accept leave and heartbeat',()=>{
  const {call}=service()
  for(let id=1;id<=256;id++)assert.equal(call(id).online,id)
  assert.equal(call(257).error,'busy')
  assert.equal(call(1).online,256)
  assert.equal(call(2,'leave').online,255)
  assert.deepEqual(call(257),{online:256,waiting:0,rooms:[]})
})
