import assert from 'node:assert/strict'
import test from 'node:test'
import { COMPACT, compactContact, CompactRun, type CompactContact } from '../src/compact-road.ts'

const close=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} vs ${expected}`)
function check(x:number,f:number,angle:number,wall:CompactContact['wall'],nx:number,nf:number,depth:number){
  const hit=compactContact(x,f,angle)
  assert.ok(hit)
  assert.equal(hit.wall,wall)
  close(hit.depth,depth)
  close(hit.nx,nx)
  close(hit.nf,nf)
}

test('the channel is 3.2 m clear, both sides count and a sideways car cannot squeeze through',()=>{
  close(-COMPACT.dividerRadius-(COMPACT.gateX+COMPACT.gateRadius),3.2)
  for(const angle of [0,Math.PI]){
    for(const x of [-2.6,-2.1,-1.6])assert.equal(compactContact(x,-10,angle),null)
    check(-2.7,-10,angle,'gate',1,0,.1)
    check(-1.5,-10,angle,'divider',-1,0,.1)
    check(-6,-10,angle,'gate',-1,0,.1)
    check(1.5,-10,angle,'divider',1,0,.1)
    assert.ok(compactContact(-2.1,-10,angle+.25))
  }
})

test('round noses hit the middle of bumpers and doors even when all four corners are clear',()=>{
  check(0,2.8,0,'divider',0,1,.1)
  check(-4.35,-1.05,0,'gate',0,1,.1)
  check(-4.35,-2.35,Math.PI/2,'gate',0,1,.1)
  check(-4.35,-27,Math.PI,'gate',0,-1,.05)
  check(0,9.7,0,'island',0,-1,.1)
  check(0,22.9,Math.PI,'island',0,1,.1)
  // Diagonal contacts use the circular cap rather than a box around it.
  check(-2.95,-1.2,0,'gate',.6,.8,.15)
  assert.equal(compactContact(-2.75,-1.1,0),null)
  check(.6,-5,0,'divider',1,0,1)
})

test('angled bodies resolve shallow rail contacts along the nearest face',()=>{
  const scratch:CompactContact={nx:0,nf:0,depth:0,wall:'floor'}
  for(let i=-35;i<=35;i++){
    const theta=i*Math.PI/180,nx=Math.sin(theta),nf=Math.cos(theta)
    const x=nx*2.8,f=nf*2.8
    const hit=compactContact(x,f,theta,scratch)
    assert.equal(hit,scratch)
    close(hit.nx,nx);close(hit.nf,nf);close(hit.depth,.1)
    assert.equal(compactContact(x+nx*hit.depth,f+nf*hit.depth,theta),null)
  }
})

test('the approach is closed behind the start and the top arc bounds every corner',()=>{
  for(const side of [-1,1]){
    check(side*10.5,-114,0,'floor',0,1,.4)
    check(side*19.5,-112,0,'edge',-side,0,.1)
    check(side*18.3,-74,Math.PI/2,'edge',-side,0,.2)
    // Corner (±12.6, 29.8) has length 21 from the circle centre (0,13).
    check(side*11.5,27.4,0,'edge',-.6*side,-.8,.5)
  }
})

test('both branches can be traced with a car-sized footprint without contact',()=>{
  for(const outer of [true,false]){
    const run=new CompactRun()
    const r=outer?15.5:6.8,cx=outer?0:4.7,start=outer?13:0
    const move=(x:number,f:number,heading:number)=>{
      assert.equal(compactContact(x,f,heading),null)
      run.step(x,f)
    }
    for(let f=-90;f<start;f++)move(cx+r,f,0)
    for(let i=0;i<=180;i++){
      const a=i*Math.PI/180
      move(cx+r*Math.cos(a),start+r*Math.sin(a),-a)
    }
    for(let f=start;f>=-45;f--){
      move(cx-r,f,-Math.PI)
      if(f===-10)assert.equal(run.state,outer?'exit':'narrow')
      if(f===-30)assert.equal(run.state,'exit')
    }
    assert.equal(run.route,outer?'outer':'inner')
    assert.ok(run.finished && run.clean)
  }
})

test('bypassing the narrow gate cannot complete an inside run, even on a later crossing',()=>{
  const run=new CompactRun()
  run.step(10,3)
  run.step(-2,3)
  assert.equal(run.route,'inner')
  assert.equal(run.step(-10,-4),'missed')
  assert.equal(run.step(-2,-45),'missed')
  assert.equal(run.finished,false)
  run.reset()
  assert.equal(run.state,'approach')
  assert.equal(run.route,'pending')
  run.step(5,8)
  run.step(-2,7)
  assert.equal(run.step(-2.2,-5),'narrow')
  assert.equal(run.step(-2.2,-3),'wrong')
  assert.equal(run.step(-2.2,-46),'wrong')
})

test('backtracking and illegal median crossings cannot skip the hairpin',()=>{
  const run=new CompactRun()
  for(const f of [-80,-1,16.3,34]){
    run.reset()
    run.step(5,f)
    assert.equal(run.step(-5,f),'wrong')
  }
  run.reset()
  run.step(10,5)
  assert.equal(run.step(10,-2),'wrong')
  run.reset()
  run.step(10,25)
  run.step(-10,25)
  assert.equal(run.step(10,25),'wrong')
  assert.equal(run.finished,false)
})

test('wall contact is counted once per brush and the attempt freezes at the exit',()=>{
  const run=new CompactRun()
  run.step(10,22,true)
  run.step(10,24,true)
  assert.equal(run.hits,1)
  run.step(-10,24)
  run.step(-10,4,true)
  run.step(-10,-44)
  assert.equal(run.finished,false)
  assert.equal(run.step(-10,-45),'finished')
  assert.equal(run.step(10,-46,true),'finished')
  assert.equal(run.hits,2)
  assert.equal(run.clean,false)
  run.reset()
  assert.equal(run.hits,0)
  assert.equal(run.clean,true)
})

test('red line can pass the wall on a tangent arc from both starts with the full car footprint',()=>{
  for(const fromCorner of [false,true]){
    const run=new CompactRun()
    run.reset(-2.1,fromCorner?4.4:-90,true)
    assert.equal(run.red,true)
    assert.equal(run.route,'red')
    assert.equal(run.state,fromCorner?'turn':'approach')
    const move=(x:number,f:number,heading:number)=>{
      assert.equal(compactContact(x,f,heading),null)
      return run.step(x,f)
    }
    if(!fromCorner){
      for(let f=-90;f<=4;f++){
        const state=move(-2.1,f,0)
        assert.equal(state,f<-24?'approach':f<-4?'narrow':'turn')
      }
    }
    for(let i=0;i<=180;i++){
      const a=i*Math.PI/180
      move(-2.1*Math.cos(a),4.4+2.1*Math.sin(a),a)
    }
    for(let f=4;f>=-45;f--)assert.equal(move(2.1,f,Math.PI),f===-45?'finished':'exit')
    assert.ok(run.finished && run.clean)
    assert.equal(run.route,'red')
  }
})

test('red line validates both ends of the inbound channel and cannot credit the left finish',()=>{
  const run=new CompactRun()
  for(const x of [-2.6,-1.6]){
    run.reset(x,-50,true)
    assert.equal(run.step(x,-45),'approach')
    assert.equal(run.step(x,-24),'narrow')
    assert.equal(run.step(x,-4),'turn')
    assert.equal(run.finished,false)
    assert.equal(run.step(0,6),'exit')
    assert.equal(run.step(2.1,4),'exit')
    assert.equal(run.step(2.1,-45),'finished')
  }
  run.reset(-2.1,-40,true)
  assert.equal(run.step(-7,-26),'approach')
  assert.equal(run.step(-7,1),'missed')
  assert.equal(run.step(2,5),'missed')
  assert.equal(run.step(2,-45),'missed')
  run.reset(-2.1,-30,true)
  assert.equal(run.step(-2.1,-9),'narrow')
  assert.equal(run.step(-3,-3),'missed')
})

test('red return must stay close to the divider throughout the marked 20 metres',()=>{
  const run=new CompactRun()
  for(const x of [1.6,3.5]){
    run.reset(-2.1,4.4,true)
    assert.equal(run.step(x,6),'exit')
    assert.equal(run.step(x,-4),'exit')
    assert.equal(run.step(x,-24),'exit')
    assert.equal(run.step(9,-45),'finished') // free to open the line past the gate
  }
  for(const x of [1.599,3.501]){
    run.reset(-2.1,4.4,true)
    run.step(2.1,6)
    run.step(2.1,-4)
    assert.equal(run.step(x,-12),'wide')
    assert.equal(run.step(2.1,-45),'wide')
    assert.equal(run.finished,false)
  }
  run.reset(-2.1,4.4,true)
  run.step(5,-3)
  assert.equal(run.step(3.4,-6),'wide') // already too wide crossing F=-4
  run.reset(-2.1,4.4,true)
  run.step(2.1,6)
  run.step(3.4,-23)
  assert.equal(run.step(4,-25),'wide') // left the line before F=-24
})

test('red line rejects reversing, crossing the divider, taking the outside or looping back',()=>{
  const run=new CompactRun()
  run.reset(-2.1,-60,true)
  assert.equal(run.step(-2.1,-70),'wrong')
  run.reset(-2.1,-60,true)
  assert.equal(run.step(-2.1,-10),'narrow')
  assert.equal(run.step(-2.1,-11),'wrong')
  for(const f of [-1,0,.5,12,25]){
    run.reset(-2.1,4.4,true)
    run.step(-2.1,f)
    assert.equal(run.step(2.1,f),'wrong')
    assert.equal(run.step(2.1,-45),'wrong')
  }
  run.reset(-2.1,4.4,true)
  assert.equal(run.step(0,6),'exit')
  assert.equal(run.step(-1,6),'wrong')
  run.reset(-2.1,4.4,true)
  run.step(2.1,6)
  run.step(2.1,-15)
  assert.equal(run.step(2.1,-14),'wrong')
  assert.equal(run.step(2.1,-45),'wrong')
})

test('red contacts count once per brush and reset restores the standard drill',()=>{
  const run=new CompactRun()
  run.reset(-2.1,4.4,true)
  run.step(2,6,true)
  run.step(2,-5,true)
  assert.equal(run.step(2,-45),'finished')
  assert.equal(run.hits,1)
  assert.equal(run.clean,false)
  run.reset()
  assert.equal(run.red,false)
  assert.equal(run.clean,true)
  assert.equal(run.route,'pending')
  run.step(10,25)
  run.step(-10,25)
  assert.equal(run.step(-10,-45),'finished')
  assert.equal(run.route,'outer')
})
