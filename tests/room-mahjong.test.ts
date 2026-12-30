import test,{type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {createMahjongGuest,createMahjongTable,createSolo,mahjongReason,type MahjongState} from '../src/room-mahjong.ts'
import {createRoomDecoder,encodeRoomMessage} from '../src/room-codec.ts'
import {bot} from '../src/mahjong-bot.ts'

const member=(id:number)=>({id,name:'车手'+id,online:true,supported:true,inRoom:true})
const four=[0,2,4,5].map(member)
const table=()=>createMahjongTable(()=>{})
const guest=createMahjongGuest
function seed(ctx:TestContext){
  let n=20270104
  ctx.mock.method(Math,'random',()=>((n=Math.imul(1664525,n)+1013904223)>>>0)/4294967296)
}

test('mahjong allows a solo owner but blocks extra, offline, outdated and unreturned guests',()=>{
  assert.match(mahjongReason([]),/好友房/)
  assert.equal(mahjongReason([member(0)]),'')
  assert.equal(mahjongReason(four),'')
  assert.match(mahjongReason([...four,member(1)]),/4/)
  assert.match(mahjongReason([member(0),{...member(2),online:false}]),/重连/)
  assert.match(mahjongReason([member(0),{...member(3),supported:false}]),/刷新/)
  assert.match(mahjongReason([member(0),{...member(3),inRoom:false}]),/返回/)
  const t=table()
  assert.equal(t.start([member(0),member(0)]),false)
  assert.equal(t.start([member(0),member(6)]),false)
  assert.equal(t.start(four,7 as 4),false)
  assert.equal(t.start(four),true)
  assert.equal(t.start(four),false)
})

test('projections map sparse room IDs to private hands without exposing other hands or the wall',()=>{
  const t=table()
  t.start(four)
  assert.equal(t.frame(3).seat,undefined)
  for(const [i,p] of four.entries()){
    const seat=t.frame(p.id).seat!
    assert.equal(seat.view.me,i)
    assert.equal(seat.names[i],p.name)
    assert.equal(seat.view.hand.length,i?13:14)
    assert.equal(seat.view.left,55)
    assert.ok(!JSON.stringify(seat).includes('"wall"'))
    for(const player of seat.view.players){
      assert.equal('hand' in player,false)
      assert.equal('sent' in player,false)
      assert.equal('received' in player,false)
      assert.deepEqual(player.reveal,[])
    }
  }
})

test('one decision survives simultaneous exchanges, dropped replies, and reordered views only once',()=>{
  const t=table(),g=guest()
  t.start(four)
  const initial=t.frame(5)
  assert.ok(g.receive(initial))
  const action=initial.seat!.view.actions[0]
  const packet=g.submit(action)!
  assert.ok(g.state('').pending)
  assert.equal(g.submit({type:'exchange',tiles:[]}),undefined)
  assert.deepEqual(g.retry(),packet)
  assert.deepEqual(g.retry(),packet)
  assert.equal(g.retry(),undefined)
  assert.equal(g.waiting,false)
  assert.ok(!t.move(0,packet))
  assert.ok(!t.move(1,packet))
  assert.ok(!t.move(5,{...packet,session:0}))
  assert.ok(!t.move(5,{...packet,token:0}))
  assert.ok(!t.move(5,{...packet,action:{type:'exchange',tiles:[0,9,18]}}))
  assert.ok(!t.move(5,{...packet,action:{type:'close'}}))
  t.command({op:'action',action:t.state().view!.actions[0]})
  assert.ok(g.receive(t.frame(5)))
  assert.deepEqual(g.submit(action),packet)
  assert.ok(t.move(5,{...packet,id:0,seat:0}))
  assert.ok(t.frame(5).seat!.view.players[3].ready)
  assert.ok(!t.move(5,packet))
  assert.ok(g.receive(t.frame(5)))
  assert.equal(g.retry(),undefined)
  assert.equal(g.submit(action),undefined)
  assert.ok(!g.receive(initial))
  t.command({op:'close'})
  assert.ok(g.receive(t.frame(5)))
  assert.equal(g.active,false)
  assert.ok(!g.receive(initial))
  t.start(four)
  assert.ok(g.receive(t.frame(5)))
  assert.ok(!t.move(5,packet))
})

test('a guest rejects invalid frames without committing their sequence',()=>{
  const t=table(),g=guest()
  t.start(four)
  const good=t.frame(2),seat=good.seat!
  for(const bad of [null,{},t.frame(0),{...good,session:999},
    {...good,seat:{...seat,token:0}},
    {...good,seat:{...seat,names:['<img>','a','b','c']}},
    {...good,seat:{...seat,bots:[false,true,false,false]}},
    {...good,seat:{...seat,liked:0,likes:[0,0,0,0]}},
    {...good,seat:{...seat,ids:[0,2,2,5]}},
    {...good,seat:{...seat,ids:[0,-1,4,5]}},
    {...good,seat:{...seat,ids:[0,6,4,5]}},
    {...good,seat:{...seat,totals:[0,1,1,1]}},
    {...good,seat:{...seat,totals:[0,-1,1,0]}},
    {...good,seat:{...seat,totals:[0,-257,257,0]}},
    {...good,seat:{...seat,totals:[0,-1.1,1.1,0]}},
    {...good,seat:{...seat,handNo:0}},
    {...good,seat:{...seat,handNo:2}},
    {...good,seat:{...seat,rounds:5}},
    {...good,seat:{...seat,view:{...seat.view,hand:[-1]}}}]){
    assert.ok(!g.receive(bad))
  }
  assert.ok(!g.receive(good,4))
  assert.equal(g.seq,0)
  assert.ok(g.receive(good,2))
  assert.equal(g.state('').view?.me,1)
})

test('a disconnected player is covered by the CPU and can retake their seat without old inputs',ctx=>{
  ctx.mock.timers.enable({apis:['setTimeout']})
  const t=table(),g=guest()
  t.start(four)
  g.receive(t.frame(2))
  const offer=g.submit(g.state('').view!.actions[0])!
  t.online(2,false)
  assert.ok(!t.move(2,offer))
  assert.ok(t.state().bots[1])
  t.online(2,true)
  ctx.mock.timers.tick(1000)
  assert.ok(!t.state().view!.players[1].ready)
  assert.ok(!t.move(2,offer))
  t.online(2,false)
  ctx.mock.timers.tick(1000)
  assert.ok(t.state().view!.players[1].ready)
  t.online(2,true)
  assert.ok(g.receive(t.frame(2)))
  assert.equal(g.retry(),undefined)
  assert.equal(g.state('').bots[1],false)
  assert.equal(g.state('').view!.players[1].ready,true)
})

test('the solo CPU exchanges in parallel, finishes a full game and stops when disposed',ctx=>{
  seed(ctx)
  ctx.mock.timers.enable({apis:['setTimeout']})
  const states:MahjongState[]=[]
  const solo=createSolo('我',s=>states.push(s))
  const current=()=>states.at(-1)!
  solo.command({op:'start'})
  assert.equal(current().host,true)
  assert.deepEqual(current().ids,[0,-1,-1,-1])
  assert.equal(current().rounds,4)
  assert.equal(current().handNo,1)
  assert.deepEqual(current().bots,[false,true,true,true])
  const first=current()
  ctx.mock.timers.tick(200)
  solo.command({op:'rounds',rounds:8})
  assert.deepEqual(current(),{...first,rounds:8})
  ctx.mock.timers.tick(200)
  assert.ok(current().view!.players.slice(1).every(p=>p.ready))
  for(let i=0;i<220&&current().view!.phase!=='over';i++){
    const action=bot(current().view!)
    if(action)solo.command({op:'action',action})
    else ctx.mock.timers.tick(800)
  }
  assert.equal(current().view!.phase,'over')
  const scores=current().view!.players.map(p=>p.score)
  assert.deepEqual(current().totals,scores)
  const count=states.length
  solo.command({op:'like',seat:1})
  assert.equal(states.length,count)
  solo.command({op:'again'})
  assert.equal(current().session,2)
  assert.equal(current().handNo,2)
  solo.command({op:'rounds',rounds:4})
  assert.equal(current().rounds,8)
  assert.deepEqual(current().totals,scores)
  assert.equal(current().view!.dealer,1)
  solo.dispose()
  const n=states.length
  solo.command({op:'start'})
  ctx.mock.timers.tick(2000)
  assert.equal(states.length,n)
})

test('eight hands rotate the dealer, preserve all scores over recovery and reset only on a new series',ctx=>{
  seed(ctx)
  const t=table()
  assert.ok(t.start(four,8))
  let sums=[0,0,0,0]
  for(let h=1;h<=8;h++){
    const first=t.state()
    assert.equal(first.rounds,8)
    assert.equal(first.handNo,h)
    assert.equal(first.view!.dealer,(h-1)%4)
    assert.deepEqual(first.totals,sums)
    assert.deepEqual(first.ids,[0,2,4,5])
    const before=t.frame(5).seat!
    const oldMove={session:first.session,token:before.token,action:before.view.actions[0]}
    for(let n=0;n<256&&t.state().view!.phase!=='over';n++){
      const rev=t.seq
      for(const {id} of four){
        const {seat,session}=t.frame(id)
        if(!seat?.token)continue
        const action=bot(seat.view)!
        if(id===0)t.command({op:'action',action})
        else assert.ok(t.move(id,{session,token:seat.token,action}))
        break
      }
      assert.ok(t.seq>rev)
    }
    const final=t.state().view!
    assert.equal(final.phase,'over')
    sums=final.players.map((p,i)=>sums[i]+p.score)
    assert.equal(sums.reduce((a,b)=>a+b,0),0)
    // Reconnecting must not add the same scores a second time.
    t.online(2,false)
    t.online(2,true)
    assert.deepEqual(t.state().totals,sums)
    for(const {id} of four.slice(1)){
      const g=guest(),frame=t.frame(id)
      assert.ok(g.receive(frame))
      assert.deepEqual(g.state('').totals,sums)
      assert.equal(g.state('').handNo,h)
      const players=frame.seat!.view.players.map(p=>({...p,breakdown:Array.from({length:8},()=>({name:'杠上开花',points:16}))}))
      const packet={t:'mahjong',round:0,frame:{...frame,seat:{...frame.seat,view:{...frame.seat!.view,players}}}}
      const parts=encodeRoomMessage(packet,frame.seq)
      assert.ok(parts.length>1&&parts.every(p=>p.length<=512))
      assert.deepEqual(parts.map(createRoomDecoder()).find(Boolean),JSON.parse(JSON.stringify(packet)))
    }
    t.command({op:'again',rounds:4})
    assert.ok(!t.move(5,oldMove))
    assert.equal(t.state().session,h+1)
  }
  const reset=t.state()
  assert.equal(reset.rounds,4)
  assert.equal(reset.handNo,1)
  assert.equal(reset.view!.dealer,0)
  assert.deepEqual(reset.totals,[0,0,0,0])
})

test('result likes use human seats, survive retries and reconnects, and clear at the next deal',ctx=>{
  seed(ctx)
  ctx.mock.timers.enable({apis:['setTimeout']})
  const t=table(),g=guest()
  const players=four.slice(0,3)
  t.start(players)
  assert.ok(g.receive(t.frame(4),4))
  assert.equal(g.like(0),undefined)
  assert.ok(!t.move(4,{session:1,like:0}))
  for(let n=0;n<256&&t.state().view!.phase!=='over';n++){
    for(const {id} of players){
      const {seat,session}=t.frame(id)
      if(!seat?.token)continue
      const action=bot(seat.view)!
      if(!id)t.command({op:'action',action})
      else assert.ok(t.move(id,{session,token:seat.token,action}))
    }
    ctx.mock.timers.tick(800)
  }
  const {session,totals,view}=t.state(),end=t.frame(4)
  assert.equal(view!.phase,'over')
  for(const bad of [{liked:4},{liked:16},{liked:1},{likes:[2,0,0,0]},{likes:[0,0,0,1]},{likes:[0]}]){
    assert.ok(!g.receive({...end,seat:{...end.seat,...bad}},4))
  }
  assert.ok(g.receive(end,4))
  for(const to of [-1,2,3,4,0.5,32]){
    assert.equal(g.like(to),undefined)
    assert.ok(!t.move(4,{session,like:to}))
  }
  const first=g.like(1)!,second=g.like(0)!
  assert.equal(g.like(1),undefined)
  assert.ok(t.move(4,{...second,id:2,from:0}))
  assert.ok(g.receive(t.frame(4),4))
  assert.deepEqual(g.retry(),first)
  assert.ok(t.move(4,first))
  const seq=t.seq
  assert.ok(!t.move(4,first))
  assert.equal(t.seq,seq)
  t.command({op:'like',seat:1})
  t.command({op:'like',seat:1})
  assert.deepEqual(t.state().likes,[1,2,0,0])
  assert.deepEqual(t.state().liked,[false,true,false,false])
  t.online(4,false)
  assert.ok(!t.move(2,{session,like:2}))
  assert.ok(!t.move(4,first))
  assert.ok(guest().receive(t.frame(2),2))
  t.online(4,true)
  assert.ok(g.receive(t.frame(4),4))
  assert.ok(!g.waiting)
  assert.equal(g.like(0),undefined)
  assert.deepEqual(g.state('').liked,[true,true,false,false])
  assert.deepEqual(g.state('').likes,[1,2,0,0])
  assert.deepEqual(g.state('').totals,totals)
  assert.equal(t.state().view!.rev,view!.rev)
  t.command({op:'again'})
  assert.ok(!t.move(4,first))
  assert.ok(g.receive(t.frame(4),4))
  assert.deepEqual(g.state('').likes,[0,0,0,0])
  assert.ok(!g.state('').liked.some(Boolean))
})

test('four seats stay synchronized through a full game with fragmented relay packets',ctx=>{
  seed(ctx)
  const t=table()
  const guests=four.slice(1).map(({id})=>({id,client:guest(),decode:createRoomDecoder()}))
  t.start(four)
  for(let i=0;i<220;i++){
    const v=t.state().view!
    const replies=guests.map(({id,client,decode})=>{
      const frame=t.frame(id)
      const fragments=encodeRoomMessage({t:'mahjong',round:0,frame},frame.seq)
      assert.ok(fragments.length>1&&fragments.every(p=>p.length<=512))
      const data=fragments.reverse().map(decode).find(Boolean) as {frame:unknown}
      assert.ok(client.receive(data.frame))
      const received=client.state('').view!
      assert.equal(received.rev,v.rev)
      assert.equal(received.phase,v.phase)
      assert.deepEqual(received,frame.seat!.view)
      const choice=bot(received)
      return {id,move:choice&&client.submit(choice)}
    })
    if(v.phase==='over')break
    const choice=bot(v)
    if(choice)t.command({op:'action',action:choice})
    for(const {id,move} of replies)if(move){
      // A win can close the window before an optional pong reply arrives.
      if(t.frame(id).seat!.token===move.token)assert.ok(t.move(id,move))
      else assert.ok(!t.move(id,move))
    }
    assert.ok(t.state().view!.rev>v.rev)
  }
  assert.equal(t.state().view!.phase,'over')
  t.command({op:'close'})
  assert.equal(t.active,false)
  for(const {id,client} of guests){
    assert.ok(client.receive(t.frame(id)))
    assert.equal(client.active,false)
  }
})

test('solo fast finish only advances other CPUs after the local player wins',ctx=>{
  seed(ctx)
  ctx.mock.timers.enable({apis:['setTimeout']})
  const states:MahjongState[]=[]
  const solo=createSolo('我',s=>states.push(s))
  solo.command({op:'start'})
  solo.command({op:'finish'})
  assert.equal(states.length,1)
  for(let n=0;n<2000;n++){
    const v=states.at(-1)!.view!
    if(v.phase==='over'){solo.command({op:'again'});continue}
    if(v.players[v.me].won){
      solo.command({op:'finish'})
      const final=states.at(-1)!.view!
      assert.equal(final.phase,'over')
      assert.equal(final.players.reduce((sum,p)=>sum+p.score,0),0)
      assert.deepEqual(final.players[v.me].reveal,v.players[v.me].reveal)
      const total=states.length
      ctx.mock.timers.tick(2500)
      assert.equal(states.length,total)
      solo.dispose()
      return
    }
    const a=bot(v)
    if(a)solo.command({op:'action',action:a})
    else ctx.mock.timers.tick(800)
  }
  assert.fail('expected a solo win with live opponents')
})
