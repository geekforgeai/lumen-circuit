import {test} from 'node:test'
import assert from 'node:assert/strict'
import {act,complete,createGame,isView,tileName,view,waits,waitForecast,type Action,type Game,type Meld,type Tile} from '../src/mahjong.ts'
import {bot} from '../src/mahjong-bot.ts'

const seats=[0,1,2,3]
const random=(seed:number)=>()=> (seed=seed*16807%2147483647)/2147483647
const sort=(tiles:Tile[])=>tiles.slice().sort((a,b)=>a-b)
const deck=sort(Array.from({length:108},(_,i)=>i%27))
const scores=(g:Game)=>g.players.map(p=>p.score)
function allTiles(g:Game){
  return sort([...g.wall,...g.players.flatMap(p=>[
    ...p.hand,...p.discards,...p.melds.flatMap(m=>Array(m.type==='pong'?3:4).fill(m.tile))
  ])])
}

function play(g:Game,s:number,a:Action){
  const rev=g.rev
  assert.equal(act(g,s,a),true,'seat '+s+' rejected '+JSON.stringify(a))
  assert.equal(g.rev,rev+1)
}
function reject(g:Game,s:number,...actions:unknown[]){
  const before=structuredClone(g)
  for(const a of actions){
    assert.equal(act(g,s,a),false)
    assert.deepEqual(g,before)
  }
}
function types(g:Game,s:number){return view(g,s).actions.map(a=>a.type)}
function auto(g:Game,s:number){
  const a=bot(view(g,s))
  assert.ok(a)
  play(g,s,a)
}
const discard=(tile:Tile):Action=>({type:'discard',tile})
const kong=(tile:Tile):Action=>({type:'kong',tile})
const hu:Action={type:'hu'},pass:Action={type:'pass'},pong:Action={type:'pong'}

// Small, targeted positions exercise claim resolution independently of luck.
// Full-deck conservation and legal progression are checked in self-play below.
function position(...hands:Tile[][]){
  const g=createGame(random(1))
  g.phase='play';g.turn=0;g.draw=2;g.wall=[19,20,21]
  g.players.forEach((p,s)=>{p.missing=2;p.hand=hands[s]?.slice()??[]})
  return g
}
const waiting=[0,1,3,4,5,6,7,8,9,10,11,13,13]
const other=[0,1,3,4,5,6,7,8,10,11,12,14,14]
const third=[0,1,3,4,5,6,7,8,11,12,13,15,15]

test('Sichuan deals 108 suited tiles, dealer starts with 14, no direction or opponent hand leak',()=>{
  const g=createGame(random(23),2)
  assert.deepEqual(allTiles(g),deck)
  assert.deepEqual(g.players.map(p=>p.hand.length),[13,13,14,13])
  assert.equal(g.wall.length,55)
  assert.throws(()=>createGame(random(1),4))
  assert.throws(()=>view(g,-1))
  assert.deepEqual([0,8,9,17,18,26,-1].map(tileName),['一万','九万','一筒','九筒','一条','九条','暗牌'])
  const v=view(g,1)
  assert.equal(v.exchange,0)
  assert.equal('wall' in v,false)
  assert.equal('hand' in v.players[0],false)
  assert.deepEqual(v.players[0].reveal,[])
  assert.deepEqual(v.hand,g.players[1].hand)
  const before=structuredClone(g)
  v.hand.pop();v.log.push('changed');v.players[2].discards.push(3)
  assert.deepEqual(g,before)
})

test('exchange checks same suit, multiplicity and seat before changing any state',()=>{
  const g=createGame(random(8))
  g.players[0].hand=[0,0,1,2,3,4,5,5,7,7,9,10,14,17]
  const send=(tiles:unknown)=>({type:'exchange',tiles})
  reject(g,0,null,undefined,'exchange',[],false,{},send(null),send('000'),send([0,0]),
    send([-1,0,0]),send([0,0,0]),send([0,0,9]),send([0,0,'1']),send([0,0,1.1]),
    send([0,0,1,2]),send([0,0,NaN]),send([0,0,27]),{type:'ding',suit:1},discard(0))
  for(const seat of [-1,1.5,4,NaN])reject(g,seat,send([0,0,1]))
  const input=[1,0,0]
  play(g,0,{type:'exchange',tiles:input})
  input[0]=7
  assert.deepEqual(g.players[0].sent,[0,0,1])
  assert.equal(view(g,2).players[0].ready,true)
  assert.deepEqual(view(g,0).actions,[])
  reject(g,0,send([3,4,5]))
})

test('three exchange directions settle together and ding choices stay private until everyone chooses',()=>{
  for(const direction of [1,2,3]){
    const g=createGame(random(10+direction),3)
    g.exchange=direction
    for(const s of [0,2,1]){
      auto(g,s)
      assert.deepEqual(view(g,3).received,[])
      assert.equal(view(g,3).exchange,0)
      assert.deepEqual(allTiles(g),deck)
    }
    auto(g,3)
    assert.equal(g.phase,'ding')
    assert.deepEqual(allTiles(g),deck)
    for(const s of seats){
      const v=view(g,s)
      assert.equal(v.exchange,direction)
      assert.deepEqual(v.received,g.players[(s+4-direction)%4].sent)
      assert.deepEqual(v.actions.map(a=>a.type),['ding','ding','ding'])
    }
    reject(g,0,{type:'ding',suit:3},{type:'ding',suit:-1},{type:'ding',suit:'1'})
    play(g,3,{type:'ding',suit:1})
    assert.equal(view(g,3).players[3].missing,1)
    assert.equal(view(g,0).players[3].missing,-1)
    assert.equal(view(g,3).actions.length,0)
    for(const s of [0,1,2])auto(g,s)
    assert.equal(g.phase,'play')
    assert.equal(g.turn,3)
    assert.deepEqual(view(g,2).received,[])
    assert.ok(view(g,0).players.every(p=>p.missing>=0))
  }
})

test('must clear the missing suit, cannot win or claim that suit, no chi',()=>{
  const g=position([0,0,0,0,1,2,3,4,5,6,7,18,18,18],[18,18])
  const allowed=view(g,0).actions
  assert.deepEqual(allowed.filter(a=>a.type==='discard'),[discard(18)])
  reject(g,0,discard(0),discard(17),discard(19),kong(18),hu,pass,pong)
  reject(g,1,discard(18),hu,pass,{type:'chi'})
  play(g,0,discard(18))
  assert.equal(g.phase,'play')
  assert.equal(g.turn,1)
  assert.equal(types(g,1).includes('pong'),false)
  assert.equal(types(g,1).includes('kong'),false)
})

test('winning shapes handle seven pairs, suits, a quad, exposed sets and illegal fifth copies',()=>{
  assert.equal(complete([...waiting,2],0,2),true)
  assert.equal(complete([...waiting,2],0,0),false)
  assert.equal(complete([0,0,0,0,1,1,4,4,6,6,9,9,16,16],0,2),true)
  assert.equal(complete([4,4],4,0),false)
  assert.equal(complete([4,4],4,1),true)
  assert.equal(complete([4,4],3,1),false)
  assert.equal(complete([7,8,9,11,11],3,2),false)
  assert.equal(complete([1,1,1,1,1],3,2),false)
  assert.equal(complete([4,4,4,6,7,8,9,9],2,2),true)
  assert.equal(complete([4,4,4,6,7,9,10,10],2,2),false)
})

test('all winning claims beat an earlier pong and winners no longer play or pay',()=>{
  const g=position([2],waiting,other,[2,2,20])
  play(g,0,discard(2))
  assert.equal(g.phase,'claim')
  assert.deepEqual(types(g,1),['hu','pass'])
  assert.deepEqual(types(g,3),['pong','pass'])
  play(g,3,pong)
  play(g,2,hu)
  reject(g,2,hu,pass)
  assert.equal(g.phase,'claim')
  assert.equal(view(g,0).players[2].won,false)
  play(g,1,hu)
  assert.deepEqual(scores(g),[-2,1,1,0])
  assert.equal(g.turn,3)
  assert.equal(g.players[3].melds.length,0)
  assert.equal(view(g,1).actions.length,0)
  assert.equal(view(g,3).players[2].reveal.length,14)
  assert.ok(g.log.some(l=>l.includes('一炮多响')))
  reject(g,1,discard(1),hu,pass)
  g.players[3].hand=[...third,2]
  play(g,3,hu)
  assert.deepEqual(scores(g),[-4,1,1,2])
  assert.equal(g.phase,'over')
  assert.equal(g.reason,'三家已胡')
  for(const s of seats)assert.deepEqual(types(g,s),[])
})

test('a single discard can end the round with three winners in any response order',()=>{
  const g=position([2],waiting,other,third)
  play(g,0,discard(2))
  for(const s of [3,2,1])play(g,s,hu)
  assert.equal(g.phase,'over')
  assert.equal(g.wall.length,3)
  assert.deepEqual(scores(g),[-3,1,1,1])
  reject(g,0,discard(2),pass,hu)
})

test('a winning response skips a pending pong, a pass allows it without drawing',()=>{
  for(const answer of [hu,pass]){
    const g=position([2],waiting,[2,2,11,18])
    play(g,0,discard(2))
    play(g,1,answer)
    if(answer===hu){
      assert.equal(g.turn,2)
      assert.equal(g.phase,'play')
      assert.equal(g.draw,21)
      reject(g,2,pong)
    }else{
      assert.equal(g.phase,'claim')
      play(g,2,pong)
      assert.equal(g.turn,2)
      assert.deepEqual(g.players[2].melds,[{type:'pong',tile:2}])
      assert.deepEqual(g.players[0].discards,[])
      assert.equal(g.draw,-1)
      assert.deepEqual(view(g,2).actions,[discard(18)])
    }
  }
})

test('exposed and concealed kongs draw a replacement and charge only eligible seats',()=>{
  const g=position([2],[2,2,2,3])
  play(g,0,discard(2))
  assert.deepEqual(types(g,1),['kong','pong','pass'])
  reject(g,1,kong(1),{type:'kong'})
  play(g,1,kong(2))
  assert.deepEqual(scores(g),[-2,2,0,0])
  assert.equal(g.turn,1)
  assert.equal(view(g,0).draw,-1)
  assert.equal(view(g,1).draw,21)
  assert.deepEqual(g.players[0].discards,[])
  assert.deepEqual(g.players[1].melds,[{type:'kong',tile:2}])

  const h=position([7,7,7,7,1])
  h.players[1].won=true
  play(h,0,kong(7))
  assert.deepEqual(scores(h),[4,0,-2,-2])
  assert.deepEqual(view(h,0).players[0].melds,[{type:'hidden',tile:7}])
  assert.deepEqual(view(h,2).players[0].melds,[{type:'hidden',tile:-1}])
  assert.equal(view(h,2).draw,-1)
  assert.equal(h.log.at(-1),'东家暗杠')
  assert.equal(h.draw,21)
  assert.equal(h.turn,0)
  assert.ok(isView(view(h,1)))
})

test('robbed added kong remains a pong, only unopposed additions pay and draw',()=>{
  for(const answer of [hu,pass]){
    const g=position([2,8],waiting)
    g.players[0].melds=[{type:'pong',tile:2}]
    play(g,0,kong(2))
    assert.equal(g.phase,'claim')
    assert.deepEqual(scores(g),[0,0,0,0])
    assert.equal(g.last?.kind,'added')
    play(g,1,answer)
    assert.equal(g.players[0].hand.includes(2),false)
    if(answer===hu){
      assert.equal(g.turn,2)
      assert.equal(g.players[0].melds[0].type,'pong')
      assert.deepEqual(g.players[0].discards,[2])
      assert.match(g.players[1].result,/抢杠胡/)
      assert.deepEqual(scores(g),[-2,2,0,0])
    }else{
      assert.equal(g.turn,0)
      assert.equal(g.players[0].melds[0].type,'added')
      assert.equal(g.draw,21)
      assert.deepEqual(scores(g),[3,-1,-1,-1])
    }
  }
})

test('a passed winning discard is locked through the next equal-value offer until drawing',()=>{
  const g=position([2],[2],waiting)
  g.wall=[19,20,1]
  play(g,0,discard(2))
  play(g,2,pass)
  assert.equal(g.turn,1)
  assert.equal(g.players[2].declined,1)
  play(g,1,discard(2))
  assert.equal(g.phase,'play')
  assert.equal(g.turn,2)
  assert.equal(g.players[2].declined,0)
})

test('seven pairs and pure suit self-draw score is capped and still passes play to the next seat',()=>{
  const g=position([0,0,1,1,2,2,3,3,4,4,5,5,6,6])
  play(g,0,hu)
  assert.equal(g.phase,'play')
  assert.equal(g.turn,1)
  assert.deepEqual(scores(g),[48,-16,-16,-16])
  assert.match(g.players[0].result,/自摸.*清一色.*七对/)
})

test('replacement win and replacement discard win have their own labels and bonuses',()=>{
  const short=[0,1,3,4,5,6,7,8,9,9]
  const g=position([...short,13,13,13,13])
  g.wall=[20,2]
  play(g,0,kong(13))
  play(g,0,hu)
  assert.match(g.players[0].result,/杠上花.*1根/)
  assert.deepEqual(scores(g),[30,-10,-10,-10])
  const h=position([16,16,16,16,2],waiting)
  h.wall=[20,14]
  play(h,0,kong(16))
  play(h,0,discard(2))
  play(h,1,hu)
  assert.match(h.players[1].result,/杠上炮/)
  assert.deepEqual(scores(h),[-2,6,-2,-2])
  assert.ok(h.log.some(l=>l.includes('呼叫转移')))
})

const twoWay=[0,0,0,1,1,1,2,2,2,9,9,9,10]
const dry=[3,4,6,7,8,10,12,13,13,14,15,15,17]

test('wait forecasts distinguish ordinary self draw and cap rare hands without mutating the table',()=>{
  const g=position([...waiting,2])
  assert.deepEqual(waitForecast(view(g,0),2),[{tile:2,left:3,fan:1}])
  const pure=position([0,0,1,1,2,2,2,2,4,4,5,5,8,8])
  const before=structuredClone(pure)
  assert.deepEqual(waitForecast(view(pure,0),8).find(o=>o.tile===8),{tile:8,left:2,fan:4})
  assert.deepEqual(pure,before)
  play(pure,0,hu)
  assert.match(pure.players[0].result,/清一色 · 龙七对/)
  assert.deepEqual(scores(pure),[48,-16,-16,-16])
})

test('smart waits use the selected legal discard and count visible tiles only once',()=>{
  const g=position([...waiting,2])
  const before=structuredClone(g)
  assert.deepEqual(waits(view(g,0)),[])
  assert.deepEqual(waits(view(g,0),2),[{tile:2,left:3}])
  assert.deepEqual(waits(view(g,0),12),[])
  assert.deepEqual(g,before)
  g.players[0].hand=[...waiting,18]
  assert.deepEqual(waits(view(g,0),1),[])
  assert.deepEqual(waits(view(g,0),18),[{tile:2,left:4}])
  g.players[0].hand=waiting.slice()
  g.turn=1
  g.players[1].hand=[2,2,2,2]
  assert.deepEqual(waits(view(g,0)),[{tile:2,left:4}])
  play(g,1,kong(2))
  assert.deepEqual(waits(view(g,0)),[{tile:2,left:4}])
  g.players[1].melds=[{type:'pong',tile:2}]
  g.players[1].hand=[2]
  play(g,1,kong(2))
  assert.deepEqual(waits(view(g,0)),[{tile:2,left:0}])

  const shared=position([2],waiting,other,third)
  play(shared,0,discard(2))
  play(shared,1,hu);play(shared,2,hu);play(shared,3,pass)
  assert.deepEqual(waits(view(shared,1)),[])
  assert.deepEqual(waits(view(shared,3),21),[{tile:2,left:3}])
  const fifth=position([4])
  fifth.players[0].melds=[4,7,10,13].map(tile=>({type:'pong',tile}))
  assert.deepEqual(waits(view(fifth,0)),[])
})

test('passing a small win does not block a higher-value offer before the next draw',()=>{
  const g=position([10],[11],twoWay)
  g.wall=[19,20,12]
  play(g,0,discard(10))
  play(g,2,pass)
  assert.equal(g.players[2].declined,2)
  play(g,1,discard(11))
  play(g,2,hu)
  assert.match(g.players[2].result,/带幺九/)
  assert.deepEqual(scores(g),[0,-4,4,0])
})

test('special shapes use the best legal decomposition, self-draw bonus and four-fan cap',()=>{
  function self(hand:Tile[],label:RegExp,each:number,melds:Meld[]=[]){
    const g=position(hand)
    g.players[0].melds=melds
    play(g,0,hu)
    assert.match(g.players[0].result,label)
    assert.deepEqual(scores(g),[3*each,-each,-each,-each])
  }
  self([1,1,1,4,4,4,7,7,7,10,10,10,13,13],/将对/,16)
  self([0,0,0,0,1,1,4,4,6,6,9,9,16,16],/龙七对.*1根/,16)
  self([0,1,2,6,7,8,9,10,11,15,16,17,17,17],/带幺九/,8)
  self([14,14],/碰碰胡.*金钩钓/,8,[3,6,9,12].map(tile=>({type:'pong',tile})))
  self([14,14],/十八罗汉.*4根/,16,[3,6,9,12].map(tile=>({type:'kong',tile})))
})

test('only the opening dealer hand and uninterrupted first draw qualify for heavenly and earthly wins',()=>{
  const g=position([...waiting,2])
  g.draw=-1
  play(g,0,hu)
  assert.match(g.players[0].result,/天胡/)
  assert.deepEqual(scores(g),[48,-16,-16,-16])
  for(const interrupted of [false,true]){
    const h=position([3],waiting)
    h.wall=[20,2]
    if(interrupted)h.players[0].melds=[{type:'pong',tile:17}]
    play(h,0,discard(3))
    play(h,1,hu)
    assert.equal(h.players[1].result.includes('地胡'),!interrupted)
    assert.equal(h.players[1].score,interrupted?6:48)
  }
})

test('wall checks pay the best structural wait, charge pigs only once and protect projected totals',()=>{
  const pig=[3,4,5,6,7,8,10,11,12,14,15,16,19]
  const g=position([...dry,18],twoWay,pig,waiting)
  g.wall=[]
  assert.equal(view(g,0).players[0].breakdown,undefined)
  play(g,0,discard(18))
  assert.equal(g.phase,'over')
  assert.deepEqual(scores(g),[11,20,-48,17])
  assert.deepEqual(g.players.map(p=>p.result),['无叫','有叫 · 4分','花猪','有叫 · 1分'])
  const v=view(g,0)
  const line=v.players[0].breakdown!
  assert.deepEqual(line,[{name:'查花猪',points:16},{name:'查大叫',points:-5}])
  assert.ok(isView(JSON.parse(JSON.stringify(v))))
  line[0].points++
  assert.equal(isView(v),false)
  assert.equal(view(g,0).players[0].breakdown![0].points,16)
  v.players[0].breakdown=[{name:'胡牌',points:6},{name:'胡牌',points:5}]
  assert.equal(isView(v),false)
  assert.equal(isView({...view(g,0),phase:'play',turn:0}),false)
})

test('an unready kong refunds the original payers even if one has since won',()=>{
  const hand=[0,1,3,4,5,6,7,9,11,12,14,15,17]
  const g=position([16,16,16,16,0,1,3,4,5,6,8,12,14,15],waiting,dry,hand)
  g.wall=[2,17]
  play(g,0,kong(16))
  play(g,0,discard(17))
  play(g,1,hu)
  assert.equal(g.phase,'over')
  assert.deepEqual(scores(g),[-4,12,-4,-4])
  assert.match(g.players[1].result,/自摸.*海底/)
  assert.match(g.players[0].result,/无叫.*退税6分/)
  assert.deepEqual(view(g,0).players[1].breakdown,[
    {name:'胡牌',points:12},{name:'杠分',points:-2},{name:'退税',points:2}
  ])
})

test('chained kongs transfer only the latest fee to each winner, with no double refund',()=>{
  const hand=[0,1,2,3,4,5,6,7,9,11,12,14,15]
  const g=position([16,16,16,16,17,17,17,17,0,4,5,8,12,14],waiting,other,hand)
  g.wall=[2,15]
  play(g,0,kong(16));play(g,0,kong(17))
  play(g,0,discard(2))
  play(g,2,hu);play(g,1,hu)
  assert.equal(g.phase,'over')
  assert.deepEqual(scores(g),[-14,8,8,-2])
  assert.deepEqual(view(g,0).players[0].breakdown,[
    {name:'胡牌',points:-8},{name:'杠分',points:12},
    {name:'呼叫转移',points:-12},{name:'退税',points:-6}
  ])
  assert.match(g.players[1].result,/杠上炮.*海底/)
  assert.ok(g.log.some(s=>s.includes('一炮多响')))
})

test('robbing a supplement after a concealed kong does not transfer the earlier fee',()=>{
  const g=position([16,16,16,16,2],waiting)
  g.players[0].melds=[{type:'pong',tile:2}]
  g.wall=[19,15]
  play(g,0,kong(16));play(g,0,kong(2))
  play(g,1,hu)
  assert.deepEqual(scores(g),[4,0,-2,-2])
  assert.match(g.players[1].result,/抢杠胡/)
  assert.ok(!g.log.some(s=>s.includes('呼叫转移')))
})

test('bot protects seven pairs against destructive kongs and pongs and favours real unseen outs',()=>{
  const quad=position([0,0,0,0,2,2,4,4,6,6,11,11,15,16])
  assert.ok(types(quad,0).includes('kong'))
  auto(quad,0)
  assert.equal(quad.players[0].melds.length,0)
  assert.equal(waits(view(quad,0))[0].left,3)
  const pairs=position([0],[0,0,1,1,2,2,5,5,8,8,11,11,14])
  play(pairs,0,discard(0))
  assert.deepEqual(types(pairs,1),['pong','pass'])
  assert.deepEqual(bot(view(pairs,1)),pass)

  const wide=position([0,1,2,3,4,5,6,7,8,9,10,11,12,14])
  assert.deepEqual(bot(view(wide,0)),discard(14))
  wide.players[1].hand=[9,9,9,12,12,12]
  assert.deepEqual(bot(view(wide,0)),discard(14))
  wide.players[1].hand=[]
  wide.players[1].discards=[9,9,9,12,12,12]
  auto(wide,0)
  assert.deepEqual(waits(view(wide,0)),[{tile:14,left:3}])
})

test('final discard may be won but never ponged or konged, then the wall ends play',()=>{
  for(const answer of [pass,hu]){
    const triplet=[2,2,2,0,1,4,5,6,7,9,11,12,14]
    const g=position([2,16,16,16,16,0,1,3,5,6,9,11,12,14],waiting,triplet,dry)
    g.wall=[]
    reject(g,0,kong(16))
    play(g,0,discard(2))
    assert.deepEqual(types(g,2),[])
    play(g,1,answer)
    assert.equal(g.phase,'over')
    assert.equal(g.reason,'牌墙摸尽')
    assert.equal(g.turn,-1)
    assert.deepEqual(scores(g),answer===hu?[-2,2,0,0]:[-1,3,-1,-1])
    assert.deepEqual(view(g,0).players[2].reveal,triplet)
  }
})

test('projections reject malformed and oversized payloads before the board can use them',()=>{
  const v=view(createGame(random(3)),0)
  assert.equal(isView(JSON.parse(JSON.stringify(v))),true)
  for(const change of [{me:4},{phase:'bogus'},{turn:0},{draw:27},{hand:[1,2]},
    {rev:NaN},{left:56},{log:['<script>']},{log:Array(9).fill('东家')},
    {players:Array(4)},{hand:Array(14)},{actions:Array(2)},
    {players:[null,...v.players.slice(1)]},{actions:[{type:'exchange',tiles:[0,0,28]}]},
    {actions:[{type:'ding',suit:4}]},{actions:[{type:'chi'}]},{actions:[null]},
    {last:{kind:'bogus',seat:0,tile:8}},{last:{kind:'discard',seat:-1,tile:8}}])
    assert.equal(isView({...v,...change}),false)
  for(const bad of [null,false,0,'',[],{}])assert.equal(isView(bad),false)
})

test('seeded bot rounds terminate, conserve the full deck and keep projected states legal',()=>{
  const rng=random(372)
  const kinds=new Set<string>()
  let wins=0
  for(let i=0;i<64;i++){
    const g=createGame(rng,i%4)
    while(g.phase!=='over'){
      assert.ok(g.rev<210,'no progress')
      let acted=false
      for(let k=0;k<4;k++){
        const s=(i+k+g.rev)%4
        const v=view(g,s)
        assert.ok(isView(v))
        const a=bot(v)
        if(!a){assert.equal(v.actions.length,0);continue}
        kinds.add(a.type)
        play(g,s,a)
        assert.deepEqual(allTiles(g),deck)
        assert.equal(scores(g).reduce((a,b)=>a+b),0)
        acted=true
        break
      }
      assert.ok(acted,'a nonterminal table should always have an eligible seat')
    }
    assert.ok(!g.wall.length||g.players.filter(p=>p.won).length===3)
    for(const s of seats){
      const v=view(g,s)
      assert.ok(isView(v))
      assert.equal(bot(v),undefined)
      assert.equal(v.players[s].breakdown!.reduce((sum,b)=>sum+b.points,0),g.players[s].score)
      if(g.players[s].won)wins++
    }
  }
  assert.ok(wins>=64)
  assert.deepEqual(kinds,new Set(['exchange','ding','discard','pass','pong','kong','hu']))
})
