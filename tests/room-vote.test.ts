import test from 'node:test'
import assert from 'node:assert/strict'
import {createRoomVote} from '../src/room-vote.ts'
import {createRoomDecoder,encodeRoomMessage} from '../src/room-codec.ts'

const ok=()=>true
const seats=(...ids:number[])=>ids.map(id=>({id,online:true}))
const four=seats(0,2,3,5)
const race={op:'propose',choice:{game:'race'}}
const answer=(id:number,yes=true)=>({op:'answer',id,yes})
const delegate=(seat:number)=>({op:'delegate',seat})
function host(roster=four){
  const vote=createRoomVote()
  vote.sync(roster,ok,ok)
  return vote
}

test('an admitted guest may propose eight hands, with exactly one vote per seat and unanimous consent',()=>{
  const v=host(),seq=v.state.seq
  v.request(2,seq,{op:'propose',choice:{game:'mahjong',rounds:8,name:'forged'},by:0,yes:[0,2,5]},100)
  const a=v.state.active!
  assert.deepEqual(a,{id:seq+1,by:2,choice:{game:'mahjong',rounds:8},yes:[2],until:15100})
  for(const seat of [2,1,8])v.request(seat,seq,answer(a.id),101)
  v.request(5,seq,answer(a.id-1),101)
  v.request(5,seq,{...answer(a.id),yes:1},101)
  v.request(0,a.id,delegate(2),101)
  assert.equal(v.state.manager,undefined)
  assert.deepEqual(v.state.active!.yes,[2])
  for(const seat of [0,5,5])assert.equal(v.request(seat,a.id,answer(a.id),102),undefined)
  assert.deepEqual(v.state.active!.yes,[2,0,5])
  assert.deepEqual(v.request(3,a.id,answer(a.id),103),a.choice)
  assert.equal(v.state.active,undefined)
  assert.equal(v.request(3,a.id,answer(a.id),104),undefined)
  v.request(2,seq,race,105)
  assert.equal(v.state.active,undefined)
})

test('any no or withdrawal immediately cancels, stale replies and late approval never launch',()=>{
  const v=host(seats(0,3))
  v.request(0,v.state.seq,race,100)
  const old=v.state.seq
  v.request(3,old,answer(old,false),102)
  assert.equal(v.state.reason,'declined')
  v.request(3,v.state.seq,race,103)
  const id=v.state.seq
  v.request(0,old,answer(old),104)
  assert.equal(v.state.active?.id,id)
  assert.equal(v.expire(15102),false)
  assert.equal(v.request(0,id,answer(id),15103),undefined)
  assert.equal(v.state.reason,'timeout')
  v.request(0,v.state.seq,race,16100)
  assert.ok(v.expire(31100))
  assert.ok(!v.expire(31101))
  v.request(3,v.state.seq,race,32100)
  v.request(3,v.state.seq,answer(v.state.seq,false),32200)
  assert.equal(v.state.reason,'declined')
})

test('one to six seats, mixed clients, results screens, disconnects and seat reuse',()=>{
  const v=host(seats(0))
  v.request(0,v.state.seq,race,0)
  assert.ok(!v.state.active)
  for(const predicates of [[ok,(i:number)=>i!==2],[(i:number)=>i!==5,ok]]){
    v.sync(four,predicates[0],predicates[1])
    v.request(3,v.state.seq,race,1)
    assert.ok(!v.state.eligible&&!v.state.active)
  }
  v.sync(four,ok,ok)
  v.request(3,v.state.seq,race,2)
  v.sync(four.map(s=>({...s,online:s.id!==2})),ok,ok)
  assert.ok(!v.state.active&&!v.state.eligible)
  assert.equal(v.state.reason,'changed')
  v.sync(four,ok,ok)
  v.request(3,v.state.seq,race,3)
  const id=v.state.seq
  v.sync(seats(0,2,3,4),ok,ok)
  v.request(4,id,answer(id),4)
  assert.equal(v.state.reason,'changed')
  assert.ok(v.state.eligible&&!v.state.active)
  v.sync(seats(0,1,2,3,4,5),ok,ok)
  v.request(4,v.state.seq,race,5)
  const next=v.state.seq
  for(const seat of [5,0,3,1])v.request(seat,next,answer(next),6)
  assert.deepEqual(v.request(2,next,answer(next),7),{game:'race'})
})

test('only a valid opponent can be selected and five people cannot open a four-seat table',()=>{
  const v=host()
  for(const choice of [null,{},[],{game:'other'},...['4',-1,6,0].map(rounds=>({game:'mahjong',rounds})),
    ...[0,1,6,'3',3.5].map(seat=>({game:'gomoku',seat}))]){
    v.request(2,v.state.seq,{op:'propose',choice},0)
    assert.ok(!v.state.active)
  }
  v.sync(seats(0,1,2,3,4),ok,ok)
  v.request(2,v.state.seq,{op:'propose',choice:{game:'mahjong',rounds:4}},1)
  assert.ok(!v.state.active)
  v.request(4,v.state.seq,{op:'propose',choice:{game:'gomoku',seat:1}},2)
  const id=v.state.seq
  for(const p of [1,2,3])assert.equal(v.request(p,id,answer(id),3),undefined)
  assert.deepEqual(v.request(0,id,answer(id),4),{game:'gomoku',seat:1})
})

test('management is revocable, bound to an online seat, and excludes gomoku or arbitrary configuration',()=>{
  const v=host(),initial=v.state.seq
  v.request(2,initial,delegate(2),0)
  v.request(0,initial,delegate(4),0)
  assert.equal(v.state.manager,undefined)
  v.request(0,initial,delegate(2),1)
  const rev=v.state.seq
  assert.equal(v.state.manager,2)
  for(const op of ['invite','delegate','close','accept','ready'])assert.equal(v.managed(2,rev,{op,seat:3}),undefined)
  const config={op:'config',course:'harbor',laps:3}
  for(const invalid of [{...config,laps:9},{...config,course:'road'},{op:'tiles',rounds:7}]){
    assert.equal(v.managed(2,rev,invalid),undefined)
  }
  for(const cmd of [config,{op:'start'},{op:'tiles',rounds:4}]){
    assert.equal(v.managed(3,rev,cmd),undefined)
    assert.equal(v.managed(2,initial,cmd),undefined)
    assert.deepEqual(v.managed(2,rev,{...cmd,extra:'bad'}),cmd)
  }
  v.request(0,rev,delegate(0),2)
  assert.equal(v.managed(2,v.state.seq,config),undefined)
  v.request(0,v.state.seq,delegate(5),3)
  v.request(3,v.state.seq,race,4)
  assert.equal(v.managed(5,v.state.seq,config),undefined)
  v.sync(four.map(p=>({...p,online:p.id!==5})),ok,ok)
  v.sync(four,ok,ok)
  assert.equal(v.state.manager,undefined)
})

test('a missed update is repaired from the next heartbeat without replaying old votes or extending the timer',()=>{
  const v=host(),guest=createRoomVote()
  v.request(0,v.state.seq,delegate(2),1)
  v.request(5,v.state.seq,race,2)
  const frame=v.frame(1002)
  assert.ok(guest.receive(frame,four,601))
  assert.equal(guest.state.manager,2)
  assert.equal(guest.state.active?.until,14601)
  v.request(0,v.state.seq,answer(frame.seq),1100)
  const later=v.frame(2002)
  assert.ok(guest.receive(later,four,1900))
  assert.equal(guest.state.active?.until,14601)
  assert.ok(!guest.receive(frame,four,2000)&&guest.stale(frame))
  const badSeq={...later,seq:9000}
  for(const invalid of [{...badSeq,manager:4},{...badSeq,reason:'bad'},...[
    {yes:[5,5]},{yes:[0]},{yes:[5,0,2,3]},{by:4},{until:15001},{choice:{game:'bad'}}
  ].map(fields=>({...badSeq,active:{...later.active,...fields}}))]){
    assert.equal(guest.receive(invalid,four,2010),false)
  }
  const packets=encodeRoomMessage({t:'lobby',vote:later},1)!
  const decode=createRoomDecoder()
  let parsed:unknown
  for(const data of packets)parsed=decode(data)
  assert.deepEqual(parsed,JSON.parse(JSON.stringify({t:'lobby',vote:later})))
  v.expire(15002)
  assert.ok(guest.receive(v.frame(15005),four,14700))
  assert.equal(guest.state.active,undefined)
  guest.reset()
  assert.equal(guest.state.manager,undefined)
})
