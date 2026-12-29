import assert from 'node:assert/strict'
import {test} from 'node:test'
import {PerspectiveCamera,Vector3} from 'three'
import {finishCamera,gridCamera,gridProgress,recordCaption} from '../src/race-film.ts'
import type {Track} from '../src/drive.ts'

const track:Track={length:1200,halfWidth:10,sample:s=>({x:0,z:-s,tx:0,tz:-1})}
const pose=Object.freeze({s:0,offset:0,heading:0,drift:0,steer:0,boost:0,speed:0})

test('grid preview occupies only the first 1.4 s of the three-second countdown',()=>{
  assert.equal(gridProgress(3),0)
  assert.ok(Math.abs(gridProgress(2.3)!-.5)<.0001)
  for(const t of [4,1.6,1,0,-1,NaN])assert.equal(gridProgress(t),undefined)
})

test('record reveal compares the stored best in visible hundredths, never the ghost',()=>{
  assert.deepEqual(recordCaption(63.76,66.56),{title:'刷新个人纪录',time:'01:03.76',delta:'快了 2.80 秒'})
  assert.deepEqual(recordCaption(64.125,0),{title:'首次完赛',time:'01:04.12',delta:''})
  assert.equal(recordCaption(64.125,64.126),undefined)
  assert.equal(recordCaption(64.129,64.131)?.delta,'快了 0.01 秒')
  assert.equal(recordCaption(64.125,64.125),undefined)
  assert.equal(recordCaption(64.125,58.5),undefined)
  assert.equal(recordCaption(),undefined)
  for(const t of [0,-1,Infinity,NaN])assert.equal(recordCaption(t),undefined)
})

test('launch camera frames the front axle and a record leaves the right third free',()=>{
  for(const aspect of [4/3,16/9,844/390]){
    const camera=new PerspectiveCamera(48,aspect,.12,1350)
    for(const t of [0,.5,1]){
      gridCamera(camera,track,pose,t)
      camera.updateMatrixWorld()
      const axle=new Vector3(.86,.37,-1.36).project(camera)
      assert.ok(Math.abs(axle.x)<.85&&Math.abs(axle.y)<.8&&axle.z<1)
      assert.ok(camera.position.y>.3&&camera.position.y<1)
      for(const side of [1,-1]){
        const player=Object.freeze({...pose,offset:-side*8.6})
        finishCamera(camera,track,{player,others:[],t,side},true)
        camera.updateMatrixWorld()
        assert.ok(Math.abs(camera.position.x)<track.halfWidth-1)
        for(const x of [-1,1])for(const z of [-2.2,2.3]){
          const v=new Vector3(x+player.offset,.7,z).project(camera)
          assert.ok(v.x> -1&&v.x<1/3&&Math.abs(v.y)<.85&&v.z<1)
        }
      }
    }
  }
})
