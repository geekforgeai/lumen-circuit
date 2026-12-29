import test from 'node:test'
import assert from 'node:assert/strict'
import {MobileFrames,RenderBudget} from '../src/render-budget.ts'

test('mobile render cost can fall below the smooth cap only under sustained pressure',()=>{
  const b=new RenderBudget()
  const drive=(seconds:number,hz:number)=>{
    for(let i=0;i<seconds*hz;i++)b.sample(1/hz,true)
  }
  b.sample(.5,true)
  drive(3,60)
  assert.equal(b.effectiveScale(false),1)
  assert.equal(b.effectiveScale(true),.75)
  b.resetWindow()
  drive(6,30)
  assert.equal(b.scale,1)
  b.resetWindow()
  drive(2,20)
  assert.equal(b.scale,.75)
  drive(4,20)
  assert.equal(b.effectiveScale(true),.625)
  assert.equal(b.effectiveScale(false),.625)
  b.resetWindow()
  drive(3,60)
  assert.equal(b.scale,.625)
  drive(1,60)
  assert.equal(b.scale,.6875)
  drive(24,60)
  assert.equal(b.effectiveScale(false),1)
  assert.equal(b.effectiveScale(true),.75)
})

test('mobile rendering keeps each new 60 Hz pose and all camera time on a high refresh display',()=>{
  for(const hz of [30,60,90,120,144]){
    const frames=new MobileFrames()
    let count=0,time=0
    frames.draw(0,0)
    for(let i=1;i<=hz;i++){
      const step=Math.floor(i*60/hz)
      const delta=frames.draw(1/hz,step/60)
      if(delta===undefined)continue
      count++
      time+=delta
    }
    assert.equal(count,Math.min(hz,60))
    assert.ok(Math.abs(time-1)<1e-9)
  }
})

test('unchanged countdown poses keep scenery animated and resizing always draws immediately',()=>{
  const frames=new MobileFrames()
  frames.draw(0,0)
  let count=0
  for(let i=0;i<120;i++)if(frames.draw(1/120,0)!==undefined)count++
  assert.equal(count,30)
  assert.equal(frames.draw(1/120,0),undefined)
  assert.equal(frames.draw(0,0),0)
  frames.reset()
  assert.equal(frames.draw(1/120,0),1/120)
  assert.equal(frames.draw(1/120,1/60),1/120)
})

test('repeated missed phone refreshes cost resolution, steady 30 Hz and desktop do not',()=>{
  for(const mobile of [true,false]){
    const b=new RenderBudget()
    for(let i=0;i<180;i++)b.sample((i%2?1:2)/60,mobile)
    assert.equal(b.scale,mobile ? .75 : 1)
    b.resetWindow()
    for(let i=0;i<8*60;i++)b.sample(1/60,mobile)
    assert.equal(b.scale,mobile ? .875 : 1)
  }
  const regular=new RenderBudget()
  for(let i=0;i<150;i++)regular.sample(1/30+(i%2 ? .002 : -.002),true)
  assert.equal(regular.scale,1)
})
