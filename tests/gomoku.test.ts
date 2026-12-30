import {test} from 'node:test'
import assert from 'node:assert/strict'
import {offer,parseBoard,play,type Board} from '../src/gomoku.ts'

const invited=offer(7,0,5)
const start=play(invited,5,{op:'accept'})!
const move=(cell:number,ply:number)=>({op:'move',cell,ply})
function run(cells:number[]){
  let board=start
  for(const [ply,cell] of cells.entries()){
    const next=play(board,ply%2?5:0,move(cell,ply))
    assert.ok(next,'legal move '+ply)
    board=next
  }
  return board
}

test('only the chosen opponent can answer and only the inviter can cancel',()=>{
  assert.equal(invited.status,'offer')
  assert.deepEqual(start,{id:7,black:0,white:5,moves:[],status:'playing'})
  for(const [seat,op] of [[0,'accept'],[0,'decline'],[5,'close'],[5,'resign'],[5,'rematch'],[3,'accept']] as const)
    assert.equal(play(invited,seat,{op}),undefined)
  assert.equal(play(invited,5,{op:'decline'}),null)
  assert.equal(play(invited,0,{op:'close'}),null)
  assert.equal(play(invited,0,move(0,0)),undefined)
  assert.deepEqual(parseBoard(invited),invited)
  for(const args of [[0,1,2],[1,2,2],[1,6,1],[1,1,-1],[1.5,0,1]])
    assert.throws(()=>offer(args[0],args[1],args[2]),RangeError)
})

test('out-of-turn, stale, duplicate and malformed moves leave earlier snapshots untouched',()=>{
  assert.equal(play(start,5,move(0,0)),undefined)
  for(const action of [null,[],false,'resign',{op:'close'},{op:'accept'},{op:'rematch'},
    move(-1,0),move(225,0),move(2.1,0),move(NaN,0),move(1,1),{op:'move',cell:1,ply:'0'}])
    assert.equal(play(start,0,action),undefined)
  const first=play(start,0,move(224,0))!
  assert.deepEqual(start.moves,[])
  assert.equal(play(first,5,move(224,1)),undefined)
  assert.equal(play(first,0,move(100,1)),undefined)
  const second=play(first,5,move(2,1))!
  assert.deepEqual(first.moves,[224])
  assert.deepEqual(second.moves,[224,2])
  assert.equal(play(second,0,move(112,0)),undefined)
  assert.equal(play(second,3,{...move(112,2),seat:0}),undefined)
  assert.equal(play(second,3,{op:'resign'}),undefined)
})

test('five stones on each axis win at the corners and along the edges',()=>{
  for(const line of [[0,1,2,3,4],[164,179,194,209,224],[160,176,192,208,224],[210,196,182,168,154]]){
    const [a,b,c,d,e]=line
    const board=run([a,91,b,93,d,95,e,97,c])
    assert.equal(board.status,'won')
    assert.equal(board.winner,0)
    assert.deepEqual(board.line,line)
    assert.equal(board.moves.at(-1),c)
    assert.deepEqual(parseBoard({...board,winner:5,line:[20]}),board)
    assert.equal(play(board,5,move(100,9)),undefined)
    assert.equal(play(board,0,{op:'resign'}),undefined)
    assert.equal(play(board,4,{op:'rematch'}),undefined)
    assert.equal(play(board,4,{op:'close'}),undefined)
    assert.equal(play(board,5,{op:'close'}),null)
  }
})

test('overlines count for white and a rematch swaps players and clears the winning line',()=>{
  const board=run([0,76,2,77,4,79,6,80,8,81,10,78])
  assert.equal(board.winner,5)
  assert.deepEqual(board.line,[76,77,78,79,80,81])
  const next=play(board,5,{op:'rematch'})!
  assert.deepEqual(next,{id:8,black:5,white:0,status:'playing',moves:[]})
  assert.equal(play(next,0,move(0,0)),undefined)
  assert.deepEqual(play(next,5,move(0,0))?.moves,[0])
})

test('runs cannot wrap between columns 14 and 0',()=>{
  for(const line of [[12,13,14,15,16],[12,28,44,60,76],[30,44,58,72,86]]){
    const [a,b,c,d,e]=line
    assert.equal(run([a,91,b,93,c,95,d,97,e]).status,'playing')
  }
})

test('either player may resign out of turn, and only a participant can win by resignation',()=>{
  for(const seat of [0,5]){
    const board=play(start,seat,{op:'resign'})!
    assert.equal(board.winner,seat===0?5:0)
    assert.deepEqual(parseBoard(board),board)
    assert.equal(parseBoard({...board,winner:1}),undefined)
    assert.equal(play(board,seat,{op:'close'}),null)
  }
})

function drawnMoves(){
  // Two colour bands alternate every column and every other row.
  const colours:number[][]=[[],[]]
  for(let i=0;i<225;i++)colours[(i%15+Math.floor(i/30))%2].push(i)
  return Array.from({length:225},(_,i)=>colours[i%2][i>>1])
}

test('a full, winless board is drawn and remains valid for a late spectator',()=>{
  const board=run(drawnMoves())
  assert.equal(board.status,'draw')
  assert.equal(board.winner,undefined)
  assert.deepEqual(parseBoard(board),board)
  assert.equal(play(board,0,{op:'rematch'})?.status,'playing')
})

test('a winning stone on the last free intersection takes precedence over a draw',()=>{
  // Swap two pairs in the first row of the draw and fill its gap last.
  const swaps=new Map([[1,6],[6,1],[3,10],[10,3]])
  const moves=drawnMoves().map(cell=>swaps.get(cell)??cell)
  const gap=moves.indexOf(1)
  moves[gap]=moves[224]
  moves[224]=1
  const board=run(moves)
  assert.equal(board.status,'won')
  assert.deepEqual(board.line,[0,1,2,3,4])
  assert.deepEqual(parseBoard(board),board)
})

test('snapshot validation rejects impossible turns, fabricated finishes and play after a win',()=>{
  const win=run([0,15,1,16,2,17,3,18,4])
  for(const raw of [null,false,[],{}, {...start,id:Number.MAX_SAFE_INTEGER+1},{...start,black:5},
    {...start,white:7},{...start,moves:null},{...start,moves:Array(226).fill(1)},{...start,moves:[0,0]},
    {...start,moves:[1,'2']},{...start,moves:[1.5]},{...start,moves:[225]},{...invited,moves:[2]},
    {...start,status:'draw'},{...start,status:'won',winner:0,line:[0,1,2,3,4]},{...start,status:'other'},
    {...win,status:'playing'},{...win,status:'resigned'},{...win,moves:[...win.moves,19]}])
    assert.equal(parseBoard(raw),undefined)
  const raw={...start,moves:[112,111],winner:5,line:[0,1,2,3,4]}
  const clean=parseBoard(raw)
  raw.moves.push(110)
  assert.deepEqual(clean,{...start,moves:[112,111]})
})
