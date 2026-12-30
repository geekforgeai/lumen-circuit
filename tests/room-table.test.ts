import test from 'node:test'
import assert from 'node:assert/strict'
import {createTable,shouldRepair} from '../src/room-table.ts'
import {createRoomDecoder,encodeRoomMessage} from '../src/room-codec.ts'

function game(){
  const t=createTable()
  assert.ok(t.invite(2,0))
  assert.ok(t.act(2,1,{op:'accept'}))
  return t
}

test('a private table expires unanswered offers and cannot reserve multiple opponents',()=>{
  const t=createTable()
  for(const id of [0,3.2,-1,6])assert.ok(!t.invite(id,10))
  assert.ok(t.invite(4,10))
  assert.ok(!t.invite(1,20))
  assert.ok(!t.act(1,1,{op:'accept'}))
  assert.ok(!t.expire(30009))
  assert.ok(t.expire(30010))
  assert.equal(t.state.board,undefined)
  assert.ok(t.invite(4,30011))
  assert.ok(!t.act(4,1,{op:'accept'}))
  assert.ok(t.act(4,3,{op:'decline'}))
})

test('observers cannot play or interrupt, and vacating a player seat clears the table before reuse',()=>{
  const t=game()
  assert.ok(!t.expire(60000))
  assert.ok(!t.leave(1))
  assert.ok(!t.act(1,1,{op:'move',cell:112,ply:0}))
  assert.ok(!t.act(1,1,{op:'resign'}))
  assert.ok(t.leave(2))
  assert.ok(!t.state.board)
  assert.ok(t.invite(2,66000))
  assert.ok(!t.act(2,1,{op:'decline'}))
  t.reset()
  assert.deepEqual(t.state,{seq:0})
})

test('rematch requires both players, swaps colours once and rejects late frames',()=>{
  const t=game()
  assert.ok(t.act(2,1,{op:'resign'}))
  assert.ok(t.act(0,1,{op:'rematch'}))
  assert.equal(t.state.again,0)
  assert.ok(!t.act(0,1,{op:'rematch'}))
  assert.ok(!t.act(5,1,{op:'rematch'}))
  assert.ok(t.act(2,1,{op:'rematch'}))
  assert.equal(t.state.board?.black,2)
  assert.equal(t.state.again,undefined)
  assert.ok(!t.act(2,1,{op:'resign'}))
  assert.ok(t.act(2,2,{op:'move',cell:112,ply:0}))
})

test('a fresh observer can recover the whole board without accepting older or invalid positions',()=>{
  const t=game(),observer=createTable()
  const first=t.state
  assert.ok(t.act(0,1,{op:'move',cell:112,ply:0}))
  assert.ok(t.act(2,1,{op:'move',cell:113,ply:1}))
  const current=JSON.parse(JSON.stringify(t.state))
  assert.ok(!observer.receive({...current,again:0}))
  assert.ok(!observer.receive({...current,board:{...current.board,moves:[112,112]}}))
  assert.ok(observer.receive(current))
  assert.ok(!observer.receive(first))
  assert.deepEqual(observer.state.board?.moves,[112,113])
  assert.ok(t.act(0,1,{op:'resign'}))
  assert.ok(t.act(2,1,{op:'close'}))
  assert.ok(observer.receive(t.state))
  assert.equal(observer.state.board,undefined)
  assert.ok(!observer.receive(current))
})

test('a long table position survives out-of-order room relay fragments',()=>{
  const t=game(),observer=createTable()
  const cells:number[][]=[[],[]]
  for(let i=0;i<225;i++)cells[(i%15+Math.floor(i/30))%2].push(i)
  for(let ply=0;ply<225;ply++)
    assert.ok(t.act(ply%2?2:0,1,{op:'move',ply,cell:cells[ply%2][ply>>1]}))
  const chunks=encodeRoomMessage({t:'table',round:0,state:t.state},39)
  assert.ok(chunks.length>1&&chunks.every(part=>part.length<=512))
  const decode=createRoomDecoder()
  const packet=chunks.reverse().map(decode).find(Boolean) as {state:unknown}
  assert.ok(observer.receive(packet.state))
  assert.equal(observer.state.board?.status,'draw')
  assert.deepEqual(observer.state.board?.moves,t.state.board?.moves)
})

test('a 1700 ms reply crossing the 1600 ms heartbeat still repairs lost moves, with a rate limit',()=>{
  assert.ok(shouldRepair(500,2100,undefined,2200))
  assert.ok(!shouldRepair(500,2100,2200,2300))
  assert.ok(shouldRepair(2100,3700,2200,3800))
  assert.ok(!shouldRepair(500,20100,undefined,20200))
  assert.ok(!shouldRepair(2400,2100,undefined,2450))
})
