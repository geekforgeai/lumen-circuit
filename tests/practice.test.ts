import test from 'node:test'
import assert from 'node:assert/strict'
import {computer,explain,firstBoard,humanSeat,point,put,turn,undo,undoAt,type Side} from '../src/practice.ts'
import {chooseMove} from '../src/gomoku-ai.ts'

function position(side:Side,...moves:number[]){
  let board=firstBoard(side,1)
  for(const m of moves){
    const next=put(board,turn(board)!,m)
    assert.notEqual(next,board)
    board=next
  }
  return board
}

test('both colours can undo before or after a reply and preserve the computer opening',()=>{
  for(const side of ['white','black'] as const){
    const start=position(side,...(side==='white'?[112]:[]))
    assert.equal(turn(start),humanSeat)
    assert.equal(undoAt(start),-1)
    assert.equal(undo(start),start)
    const next=put(start,humanSeat,113)
    assert.equal(turn(next),computer)
    assert.equal(put(next,humanSeat,114),next)
    assert.equal(put(next,computer,113),next)
    for(const b of [next,put(next,computer,114)]){
      const rewound=undo(b)
      assert.deepEqual(rewound.moves,start.moves)
      assert.notEqual(rewound.id,b.id)
      assert.equal(turn(rewound),humanSeat)
    }
  }
})

test('undo after a win removes only the last turn and clears the result line',()=>{
  for(const side of ['white','black'] as const){
    const result=position(side,110,95,111,96,113,97,114,98,112)
    assert.equal(result.status,'won')
    assert.equal(turn(result),undefined)
    assert.equal(put(result,humanSeat,0),result)
    const b=undo(result)
    assert.equal(b.status,'playing')
    assert.equal(turn(b),humanSeat)
    assert.equal(b.moves.length,side==='black'?8:7)
    assert.equal(b.winner,undefined)
    assert.equal(b.line,undefined)
  }
})

test('explanations match the recommended cell, including gaps, diagonals and the board edge',()=>{
  assert.equal(point(0),'A1')
  assert.equal(point(112),'H8')
  assert.equal(point(224),'O15')
  const cases=[
    [firstBoard('black',1),112,/天元/],
    [position('black',0,94,16,96,48,98,64,100),32,/连成五子/],
    [position('white',210,0,211,16,213,32,214),212,/堵住/]
  ] as const
  for(const [b,cell,re] of cases){
    assert.equal(chooseMove(b,'hard'),cell)
    assert.match(explain(b,cell),re)
  }
  assert.doesNotMatch(explain(position('black',12,100,13,102,14,104,15,106),16),/连成五子/)
})

test('full-board undo restores a playable position and the correct colour',()=>{
  const bins:number[][]=[[],[]]
  for(let i=0;i<225;i++)bins[(i%15+Math.floor(i/30))%2].push(i)
  const b=position('white',...Array.from({length:225},(_,i)=>bins[i%2][i>>1]))
  assert.equal(b.status,'draw')
  assert.equal(undo(b).moves.length,223)
  assert.equal(turn(undo(b)),humanSeat)
})
