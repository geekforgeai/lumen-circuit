import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard,play,type Board} from '../src/gomoku.ts'
import {chooseMove,type Level} from '../src/gomoku-ai.ts'

const levels:Level[]=['easy','standard','hard']
function position(...moves:number[]){
  const board=parseBoard({id:7,black:5,white:1,status:'playing',moves})
  assert.ok(board)
  return board
}
function place(b:Board,cell:number){
  const ply=b.moves.length
  const next=play(b,ply%2?b.white:b.black,{op:'move',cell,ply})
  assert.ok(next)
  return next
}

test('the coach ignores terminal, pending and malformed positions',()=>{
  for(const status of ['offer','draw','won','resigned'] as const)
    assert.equal(chooseMove({...position(),status},'hard'),undefined)
  for(const moves of [[0,0],[-1],[225],[1.2],[NaN],Array(225).fill(1)])
    assert.equal(chooseMove({...position(),moves},'standard'),undefined)
})

test('the coach opens centrally and has reproducible, varied replies to the centre',()=>{
  const start=position()
  assert.equal(chooseMove(start,'standard'),112)
  assert.equal(chooseMove(start,'hard'),112)
  for(const level of levels){
    const board=position(112)
    const a=chooseMove(board,level,()=>0),b=chooseMove(board,level,()=>.999)
    assert.notEqual(a,b)
    assert.equal(b,chooseMove(board,level,()=>.999))
    for(const move of [a,b]){
      assert.ok(move!==undefined)
      assert.ok(Math.abs(move%15-7)<=1&&Math.abs(Math.floor(move/15)-7)<=1)
      assert.equal(place(board,move).moves.length,2)
    }
  }
})

test('all levels take a win before blocking, regardless of seat or stone colour',()=>{
  const cases=[
    [position(110,95,111,96,113,97,114,98),112],
    [position(0,76,1,77,3,79,4,80,17,81,31),78]
  ] as const
  for(const [b,cell] of cases)for(const level of levels){
    assert.equal(chooseMove(b,level,()=>.99),cell)
    assert.equal(place(b,cell).status,'won')
  }
})

test('unavoidable blocks include gaps, edges, diagonals and both colours',()=>{
  for(const [a,b,c,d,e] of [[0,1,2,3,4],[164,179,194,209,224],[0,16,32,48,64],[210,196,182,168,154]]){
    for(const board of [position(a,91,b,93,d,95,e),position(91,a,93,b,95,d,97,e)])
      for(const level of levels)assert.equal(chooseMove(board,level,()=>.98),c)
  }
})

test('a real open four takes precedence over apparent threats that wrap a row',()=>{
  const board=position(111,12,112,13,113,14,44,15)
  for(const level of levels)assert.ok([110,114].includes(chooseMove(board,level,()=>.99)!))
  for(const level of ['standard','hard'] as const)
    assert.ok([110,114].includes(chooseMove(position(0,111,14,112,210,113),level)!))
})

test('standard and hard recognise both sides of a double open three',()=>{
  const attack=position(111,0,113,14,97,210,127,224)
  const defence=position(0,111,14,113,210,97,224,127)
  for(const board of [attack,defence]){
    for(const level of ['standard','hard'] as const)assert.equal(chooseMove(board,level),112)
    assert.notEqual(chooseMove(board,'easy',()=>.99),112)
  }
})

test('hard looks beyond the first forced reply, without mutating the caller',()=>{
  // H9 forces H10. I9 then forces K11, leaving a horizontal open four.
  let board=position(144,50,96,80,97,109,126,48,157,140,112,146)
  Object.freeze(board.moves)
  Object.freeze(board)
  assert.notEqual(chooseMove(board,'standard'),127)
  for(const [cell,response] of [[127,142],[128,160]]){
    assert.equal(chooseMove(board,'hard'),cell)
    board=place(board,cell)
    assert.equal(chooseMove(board,'standard'),response)
    board=place(board,response)
  }
  assert.ok([125,129].includes(chooseMove(board,'hard')!))
})

test('the last legal point remains selectable on a draw',()=>{
  const colours:number[][]=[[],[]]
  for(let i=0;i<225;i++)colours[(i%15+Math.floor(i/30))%2].push(i)
  const board=position(...Array.from({length:224},(_,i)=>colours[i%2][i>>1]))
  for(const level of levels){
    const cell=chooseMove(board,level,()=>.99)
    assert.equal(cell,colours[0][112])
    assert.equal(place(board,cell).status,'draw')
  }
})
