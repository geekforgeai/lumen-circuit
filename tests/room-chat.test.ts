import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRoomChat,phrases,roomChatAccess} from '../src/room-chat.ts'
import {createRoomDecoder,encodeRoomMessage} from '../src/room-codec.ts'
import type {Member} from '../src/net-protocol.ts'

function fixture(){
  const players:Member[]=['星野','海风','小满'].map((name,id)=>({
    id,name,car:7,uid:'1234567'+id,ready:true,online:true,ping:70,profile:'sport'
  }))
  const state={players,self:0,...roomChatAccess('lobby',true),privateRoom:true,round:8}
  const wire:Record<string,unknown>[]=[]
  const blocked=new Set<string>()
  const chat=createRoomChat(()=>state,p=>wire.push(p),uid=>blocked.has(uid))
  return {chat,players,state,wire,blocked}
}

test('trusted link chooses the speaker and only validated content reaches the relay',()=>{
  const {chat,wire}=fixture()
  chat.receive(1,{round:8,id:0,uid:'12345670',name:'冒名',text:'  <冲线>\u202e\n\u2028！',extra:'不要转发'})
  assert.deepEqual([...wire],[{t:'say',round:8,id:1,uid:'12345671',text:'冲线！'}])
  assert.deepEqual(chat.lines,[{id:1,uid:'12345671',name:'海风',mine:false,post:{text:'冲线！'}}])
  chat.receive(2,{round:8,emoji:1})
  assert.equal(wire.length,2)
  assert.equal(wire[1].id,2)
  assert.equal(wire[1].emoji,1)
})

test('uplink and echo jitter do not discard two valid messages inside the nominal interval',t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  const guest=fixture(),host=fixture()
  guest.state.self=1
  assert.equal(guest.chat.send({text:'到啦'}),'')
  now=200
  host.chat.receive(1,guest.wire[0])
  now=360
  guest.chat.receive(1,host.wire[0])
  now=1199
  assert.ok(guest.chat.send({text:'稍快'}))
  now=1250
  assert.equal(guest.chat.send({emoji:1}),'')
  now=1350
  host.chat.receive(1,guest.wire[1])
  assert.equal(host.wire.length,2)
  now=1390
  guest.chat.receive(1,host.wire[1])
  for(const {chat} of [guest,host])assert.deepEqual(chat.lines.map(m=>m.post),[{text:'到啦'},{emoji:1}])
})

test('burst allowance stays per seat and recovers one message per 1.2 seconds',t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  const host=fixture(),guest=fixture()
  guest.state.self=1
  for(let index=0;index<6;index++){
    host.chat.receive(1,{round:8,index})
    guest.chat.receive(1,{round:8,index})
  }
  assert.equal(host.wire.length,2)
  assert.equal(guest.chat.lines.length,4)
  host.chat.receive(2,{round:8,emoji:1})
  assert.equal(host.wire.length,3)
  now=1199
  host.chat.receive(1,{round:8,text:'太快'})
  assert.equal(host.wire.length,3)
  now=1200
  host.chat.receive(1,{round:8,text:'好啦'})
  assert.equal(host.wire.length,4)
  assert.equal(host.wire[3].text,'好啦')
})

test('an old host offers only pre-race numeric phrases and no results chat',()=>{
  const {state,chat,wire}=fixture()
  state.self=1
  Object.assign(state,roomChatAccess('lobby',false))
  assert.ok(chat.send({text:'旧版不识别文字'}))
  assert.ok(chat.send({emoji:0}))
  assert.equal(chat.send({index:3}),'')
  assert.deepEqual(wire,[{t:'say',index:3}])
  chat.receive(0,{round:8,emoji:1})
  chat.receive(1,{id:1,index:3})
  assert.deepEqual(chat.lines.map(m=>m.post),[{index:3}])
  chat.reset()
  Object.assign(state,roomChatAccess('results',false))
  assert.equal(chat.context().active,false)
  assert.ok(chat.send({index:2}))
  chat.receive(0,{index:2})
  assert.equal(chat.lines.length,0)
  assert.equal(wire.length,1)
  Object.assign(state,roomChatAccess('results',true))
  assert.equal(chat.send({emoji:3}),'')
  assert.deepEqual(wire[1],{t:'say',round:8,emoji:3})
})

test('public and quick rooms accept only numeric phrases and helmet reactions',()=>{
  const {chat,state,wire}=fixture()
  state.privateRoom=false
  assert.ok(chat.send({text:'不应发送'}))
  chat.receive(1,{round:8,text:'不应发送'})
  chat.receive(1,{round:8,index:1,text:'混合字段'})
  chat.receive(1,{round:8,emoji:'1'})
  chat.receive(1,{round:8,index:phrases.length})
  chat.receive(1,{round:8,index:-1})
  chat.receive(1,{round:8,emoji:6})
  chat.receive(1,{round:8,emoji:1.2})
  chat.receive(1,{round:8,index:0,emoji:3})
  assert.equal(wire.length,0)
  chat.receive(1,{index:0}) // legacy quick phrase
  chat.receive(2,{round:8,emoji:5})
  assert.equal(wire.length,2)
  assert.deepEqual(chat.lines.map(m=>m.post),[{index:0},{emoji:5}])
})

test('same private room keeps its local history but rejects delayed posts and stale seats across a new race',()=>{
  const {chat,state,players,blocked,wire}=fixture()
  assert.equal(chat.send({text:'先玩麻将'}),'')
  chat.receive(1,{round:8,text:'换人'})
  chat.receive(2,{round:8,text:'屏蔽'})
  state.active=false
  state.round++
  players[1].uid='23456789'
  blocked.add('12345672')
  chat.nextRound()
  assert.equal(chat.lines.length,1)
  assert.ok(chat.send({text:'竞速中'}))
  state.active=true
  chat.receive(1,{round:8,text:'迟到'})
  chat.receive(1,{round:9,text:'再玩五子棋'})
  assert.deepEqual(chat.lines.map(m=>m.post),[{text:'先玩麻将'},{text:'再玩五子棋'}])
  assert.equal(wire.length,4)
  chat.reset()
  assert.equal(chat.lines.length,0)
})

test('public rooms and rooms hosted by older versions reset the feed at race start',()=>{
  for(const privateRoom of [false,true]){
    const {chat,state}=fixture()
    Object.assign(state,{privateRoom,legacyHost:privateRoom})
    chat.receive(1,{index:2})
    assert.equal(chat.lines.length,1)
    state.round++
    chat.nextRound()
    assert.equal(chat.lines.length,0)
  }
})

test('messages are disabled during a race and cannot leak across rounds, disconnections or room switches',()=>{
  const {chat,state,wire,players}=fixture()
  state.active=false
  chat.receive(1,{round:8,emoji:1})
  assert.ok(chat.send({index:1}))
  state.active=true
  players[2].online=false
  chat.receive(2,{round:8,text:'离线'})
  chat.receive(4,{round:8,text:'不存在'})
  chat.receive(1,{round:7,text:'旧消息'})
  chat.receive(1,{round:9,emoji:2})
  chat.receive(1,{emoji:0})
  assert.equal(chat.lines.length,0)
  assert.equal(chat.send({text:'准备'}),'')
  assert.ok(chat.send({emoji:0}))
  assert.equal(wire.length,1)
  chat.reset()
  assert.equal(chat.lines.length,0)
  assert.equal(chat.send({emoji:0}),'')
  assert.equal(wire.length,2)
})

test('guests reject stale seat identities and hide blocked drivers, including late driver cards',()=>{
  const {chat,state,players,blocked,wire}=fixture()
  state.self=1
  blocked.add('12345670')
  chat.receive(0,{round:8,text:'屏蔽中'})
  chat.receive(2,{round:8,uid:'88888888',text:'已换人'})
  assert.equal(chat.lines.length,0)
  players[2].uid=undefined
  chat.receive(2,{round:8,text:'暂时无名片'})
  assert.equal(chat.lines.length,1)
  blocked.add('12345672')
  players[2].uid='12345672'
  chat.refresh()
  assert.equal(chat.lines.length,0)
  assert.equal(wire.length,0)
})

test('UTF-8 room messages round trip through the domestic packet codec and require a host echo',()=>{
  const {chat,state,wire}=fixture()
  state.self=1
  const text='赛🏁'.repeat(30)
  assert.ok(chat.send({text:' .'.repeat(32)}))
  assert.ok(chat.send({text:'\u200d<>\t '}))
  assert.equal(chat.send({text}),'')
  assert.deepEqual(wire,[{t:'say',round:8,text}])
  assert.equal(chat.lines.length,0)
  const host=fixture()
  const forward=encodeRoomMessage(wire[0],1).map(createRoomDecoder()).at(-1)
  host.chat.receive(1,forward as Record<string,unknown>)
  const echo=encodeRoomMessage(host.wire[0],2).map(createRoomDecoder()).at(-1)
  chat.receive(1,echo as Record<string,unknown>)
  assert.deepEqual(chat.lines.map(m=>m.post),[{text}])
  assert.equal(chat.lines[0].mine,true)
})

test('the session feed remains bounded and a departed seat cannot leave messages under a new name',t=>{
  const {chat,players}=fixture()
  let time=0
  t.mock.method(performance,'now',()=>time)
  for(let i=0;i<30;i++){
    chat.receive(2,{round:8,text:String(i)})
    time+=1200
  }
  assert.equal(chat.lines.length,24)
  assert.deepEqual(chat.lines[0].post,{text:'6'})
  players[2].uid='87654321'
  chat.refresh()
  assert.equal(chat.lines.length,0)
})
