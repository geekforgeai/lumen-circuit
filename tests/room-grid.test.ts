import assert from 'node:assert/strict'
import test from 'node:test'
import {gridPosition} from '../src/room-grid.ts'

test('room grid puts each local car up front without shuffling the other drivers',()=>{
  for(let n=1;n<=6;n++){
    const slots=Array.from({length:n},(_,i)=>gridPosition(n,i,0))
    assert.equal(new Set(slots.map(s=>s.join())).size,n)
    for(const [x,baseline,width] of slots){
      assert.ok(x-width/2>=0 && x+width/2<=100)
      assert.ok(baseline<=slots[0][1] && baseline<82)
      assert.ok(width<=slots[0][2])
    }
    for(let self=0;self<n;self++){
      const bays=slots.map((_,i)=>gridPosition(n,i,self))
      assert.deepEqual(bays.splice(self,1),[slots[0]])
      assert.deepEqual(bays,slots.slice(1))
    }
  }
})

test('room grid keeps the server order while the local player is absent',()=>{
  for(let i=0;i<6;i++)assert.deepEqual(gridPosition(6,i,-1),gridPosition(6,i,0))
})
