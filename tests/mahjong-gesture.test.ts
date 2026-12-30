import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {swipeIntent} from '../src/mahjong-gesture.ts'

test('麻将轻触和短滑保留选牌，横向、下滑不出牌',()=>{
  assert.equal(swipeIntent(3,-5,52),'tap')
  assert.equal(swipeIntent(-2,14,52),'select')
  assert.equal(swipeIntent(-44,9,52),'cancel')
  assert.equal(swipeIntent(2,-55,52),'cancel')
  assert.equal(swipeIntent(85,50,52),'cancel')
})

test('麻将上滑阈值适配手牌高度，极小和极大屏幕限制所需距离',()=>{
  assert.equal(swipeIntent(15,35,52),'discard')
  assert.equal(swipeIntent(-15,35,70),'select')
  assert.equal(swipeIntent(-15,46,70),'discard')
  assert.equal(swipeIntent(0,27,28),'select')
  assert.equal(swipeIntent(0,28,28),'discard')
  assert.equal(swipeIntent(0,74,160),'discard')
})
