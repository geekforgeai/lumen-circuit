import test from 'node:test'
import assert from 'node:assert/strict'
import { hitTest, moveButton, parseLayout, resolveLayout, touchKeys,
  type TouchGeometry, type TouchLayout, type TouchViewport } from '../src/touch-layout.ts'

const compact={width:568,height:320}
const regular={width:844,height:390}
const wide={width:915,height:412}
const notched={...regular,left:47,right:40,top:5,bottom:21}
const hands=['left','right'] as const

function checkButtons(pads:TouchGeometry, v:TouchViewport) {
  for (const key of touchKeys) {
    const b=pads[key], r=b.size/2
    assert.ok(b.x-r>=(v.left??0) && b.x+r<=v.width-(v.right??0))
    assert.ok(b.y-r>=(v.top??0)+64 && b.y+r<=v.height-(v.bottom??0))
    assert.ok(b.size>=48)
    assert.equal(hitTest(pads,b.x,b.y),key)
    for (const other of touchKeys) {
      if (key===other) continue
      const c=pads[other]
      assert.ok(Math.hypot(c.x-b.x,c.y-b.y)>=r+c.size/2+3.99, key+' too close to '+other)
    }
  }
}

test('phone defaults enlarge every control and keep safe areas and the HUD clear',()=>{
  for (const hand of hands) {
    for (const v of [compact,regular,wide,notched,{width:640,height:272,bottom:20}]) {
      const pads=resolveLayout({},v,hand)
      checkButtons(pads,v)
      assert.ok(pads.ArrowLeft.x<pads.ArrowRight.x)
      assert.equal(pads.ArrowRight.x<v.width/2,hand==='left')
      assert.equal(pads.KeyE.x>v.width/2,hand==='left')
      assert.ok(pads.KeyE.size>=54 && pads.ShiftLeft.size>=56)
      assert.ok(pads.ShiftLeft.y-pads.KeyE.y-(pads.ShiftLeft.size+pads.KeyE.size)/2>=15.99)
    }
  }
  assert.equal(resolveLayout({},compact,'left').ArrowLeft.size,56)
  assert.equal(Math.round(resolveLayout({},regular,'left').ArrowLeft.size),68)
  assert.equal(resolveLayout({},wide,'left').ArrowLeft.size,72)
})

test('off-centre taps land on the intended key in both orientations of the controls',()=>{
  for (const v of [compact,regular,wide]) {
    for (const hand of hands) {
      const pads=resolveLayout({},v,hand)
      for (const key of touchKeys) {
        const {x,y}=pads[key]
        for (const [dx,dy] of [[0,-22],[-18,-18],[18,-18],[0,-28],[0,-34]]) {
          assert.equal(hitTest(pads,x+dx,y+dy),key, key+' at '+dx+', '+dy)
        }
      }
      assert.equal(hitTest(pads,v.width/2,v.height/2),undefined)
    }
  }
})

test('steering slides both ways with hysteresis while action fingers keep their own presses',()=>{
  const pads=resolveLayout({},regular,'left')
  const {ArrowLeft:left,ArrowRight:right,ShiftLeft:drift,KeyE:nitro}=pads
  const seam=(left.x+right.x)/2
  assert.equal(hitTest(pads,seam+2,right.y,'ArrowLeft'),'ArrowLeft')
  assert.equal(hitTest(pads,seam+5,right.y,'ArrowLeft'),'ArrowRight')
  assert.equal(hitTest(pads,seam-2,right.y,'ArrowRight'),'ArrowRight')
  assert.equal(hitTest(pads,seam-5,right.y,'ArrowRight'),'ArrowLeft')
  assert.equal(hitTest(pads,right.x,right.y,'ShiftLeft'),'ShiftLeft')
  assert.equal(hitTest(pads,drift.x,drift.y,'ArrowLeft'),'ArrowLeft')
  assert.equal(hitTest(pads,nitro.x,nitro.y,'ShiftLeft'),'ShiftLeft')
  assert.equal(hitTest(pads,drift.x,drift.y,'spray'),'spray')
})

test('dragging, resizing and mirroring survive storage without mutating the live layout',()=>{
  const initial:TouchLayout={}
  const custom=moveButton(initial,regular,'right','ArrowLeft',570,226,1.2)
  assert.deepEqual(initial,{})
  const saved=parseLayout(JSON.parse(JSON.stringify(custom)))
  assert.deepEqual(saved,custom)
  const restored=resolveLayout(saved,regular,'right')
  assert.ok(Math.abs(restored.ArrowLeft.x-570)<.01)
  assert.ok(Math.abs(restored.ArrowLeft.y-226)<.01)
  assert.equal(restored.ArrowLeft.scale,1.2)
  const flipped=resolveLayout(saved,regular,'left')
  assert.ok(Math.abs(flipped.ArrowRight.x+restored.ArrowLeft.x-regular.width)<.01)
  checkButtons(flipped,regular)
  checkButtons(restored,regular)
})

test('dragging onto a neighbour preserves its position and clips resizing and offscreen drops',()=>{
  const before=resolveLayout({},notched,'left')
  const {x,y}=before.ShiftLeft
  const custom=moveButton({},notched,'left','KeyS',x,y,2)
  const after=resolveLayout(custom,notched,'left')
  assert.equal(after.KeyS.scale,1.4)
  for (const key of touchKeys) if (key!=='KeyS') assert.deepEqual(after[key],before[key])
  checkButtons(after,notched)
  const edge=moveButton(custom,notched,'left','spray',-50,1000,.1)
  assert.equal(resolveLayout(edge,notched,'left').spray.scale,.8)
  for (const v of [notched,compact,regular,wide]) {
    for (const hand of hands) checkButtons(resolveLayout(edge,v,hand),v)
  }
})

test('invalid or obsolete stored entries do not erase valid individual controls',()=>{
  for (const raw of [null,{},[],false,'bad']) assert.deepEqual(parseLayout(raw),{})
  const valid={x:.65,y:.33,scale:1.1}
  assert.deepEqual(parseLayout({
    KeyE:{...valid,scale:NaN}, ArrowLeft:{...valid,x:-1}, ArrowRight:{...valid,y:2},
    ShiftLeft:{...valid,scale:9}, KeyS:{...valid,x:'0.65'}, spray:valid, unknown:valid,
  }),{spray:valid})
  assert.deepEqual(moveButton({},regular,'left','KeyS',NaN,0),{})
})

test('a crowded resize is refused instead of jumping across another button',()=>{
  const initial:TouchLayout={}
  const corner=resolveLayout(initial,compact,'left').ShiftLeft
  assert.equal(moveButton(initial,compact,'left','ShiftLeft',corner.x,corner.y,1.4),initial)
  const moved=moveButton(initial,compact,'left','ShiftLeft',375,170)
  const resized=moveButton(moved,compact,'left','ShiftLeft',375,170,1.4)
  const pads=resolveLayout(resized,compact,'left')
  assert.equal(pads.ShiftLeft.scale,1.4)
  checkButtons(pads,compact)
})
