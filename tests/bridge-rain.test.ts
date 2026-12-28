import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { getCourse } from '../src/courses.ts'
import { createBridgeRain } from '../src/bridge-rain.ts'

test('bridge rain follows the rear axle, scales down and leaves the dry material intact',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(),car=new T.Group()
  const deck=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial())
  deck.name='road-surface'
  scene.add(deck)
  const track={...getCourse('bridge'),update:()=>{}}
  const dry=deck.material.onBeforeCompile
  const p=track.sample(320)
  car.position.set(p.x,0,p.z)
  car.rotation.y=Math.atan2(-p.tx,-p.tz)
  const rain=createBridgeRain(scene,camera,track,car)
  const drops=scene.getObjectByName('bridge-shower')
  assert.ok(drops instanceof T.Mesh&&drops.geometry instanceof T.InstancedBufferGeometry)
  assert.equal(scene.children.length,2)
  const uniforms=drops.material.uniforms
  rain.update(.05,50,1)
  const full=drops.geometry.instanceCount
  const tail:T.Vector4=uniforms.rainAxle.value
  assert.ok(Math.hypot(tail.x-p.x+p.tx*2,tail.y-p.z+p.tz*2)<1e-6)
  assert.equal(uniforms.flow.value,1)
  rain.update(.05,0,.75)
  assert.ok(drops.geometry.instanceCount>0&&drops.geometry.instanceCount<full)
  assert.equal(uniforms.flow.value,0)
  assert.equal(uniforms.rainClock.value,.1)
  rain.reset()
  assert.equal(uniforms.rainClock.value,0)
  let freed=0
  drops.geometry.addEventListener('dispose',()=>freed++)
  drops.material.addEventListener('dispose',()=>freed++)
  rain.dispose()
  assert.equal(freed,2)
  assert.equal(deck.material.onBeforeCompile,dry)
  assert.deepEqual(scene.children,[deck])
  assert.deepEqual(track.sample(320),p)
})
