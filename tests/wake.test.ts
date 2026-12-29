import assert from 'node:assert/strict'
import test from 'node:test'
import {BufferAttribute,BufferGeometry,Group, InstancedBufferGeometry, Mesh, MeshBasicMaterial, Scene} from 'three'
import {createEffects} from '../src/effects.ts'
import {colors} from '../src/custom.ts'

const cruise={
  speed:40,drift:0,boost:0,glow:0,burstKind:'',burstFlash:0,cutFlash:0,hit:0,
  contact:0,airHeight:0,airFlash:0,landFlash:0,slipAngle:0,
} as const
const slide={...cruise,speed:58,slipAngle:.8,drift:1}
const burst={...cruise,speed:77,boost:1,burstFlash:1,burstKind:'double'} as const
function rig(){
  const scene=new Scene(),car=new Group(),chassis=new Group(),jets=new Group()
  jets.name='jets'
  jets.position.set(0,.313,2.313)
  scene.add(car)
  car.add(chassis)
  chassis.add(jets)
  const fx=createEffects(scene,car,2)
  const pulse=scene.getObjectByName('jetPulse') as Mesh<BufferGeometry,MeshBasicMaterial>
  const wake=scene.getObjectByName('slipstream') as Mesh
  const prints=scene.getObjectByName('tyrePrints') as Mesh
  const smoke=scene.getObjectByName('tyreMist') as Mesh<InstancedBufferGeometry>
  const sparks=scene.getObjectByName('sparks') as Mesh<InstancedBufferGeometry>
  return {car,fx,wake,pulse,prints,smoke,sparks,jets}
}

test('boost follows workshop exhaust, loses road glow in flight, and clears on reset',()=>{
  const {fx,wake,pulse,jets}=rig()
  fx.update(.05,cruise)
  assert.ok(!wake.visible&&!pulse.visible)
  fx.update(.05,burst)
  assert.ok(wake.visible&&pulse.visible)
  assert.equal(pulse.parent,jets.parent)
  assert.ok(pulse.position.equals(jets.position))
  assert.equal(pulse.material.color.getHex(),colors[2])
  const ground=wake.geometry.drawRange.count
  fx.update(.05,{...burst,airHeight:2})
  assert.ok(wake.geometry.drawRange.count<ground)
  fx.setQuality(.75)
  fx.update(.05,burst)
  assert.ok(wake.geometry.drawRange.count<ground)
  fx.reset()
  assert.ok(!wake.visible&&!pulse.visible)
})

test('drift samples follow lateral axle travel and break at teleports',()=>{
  const {car,fx,prints,smoke}=rig()
  fx.update(.05,slide)
  car.position.x=5
  car.updateMatrix()
  fx.update(.1,slide)
  const marks=prints.geometry.getAttribute('position')
  assert.ok(Math.abs(marks.getX(2)-marks.getX(0)-5)<1e-5)
  const mist=smoke.geometry.getAttribute('centerPoint')
  // Between x=0 and x=5, far enough from both tyres to exclude jitter.
  assert.ok(Array.from({length:smoke.geometry.instanceCount},(_,i)=>mist.getX(i)).some(x=>x>1.3&&x<3.7))
  car.position.x=65
  car.updateMatrix()
  fx.update(.05,slide)
  assert.equal(marks.getX(10),0)
  fx.reset()
  assert.ok(!smoke.visible&&!prints.visible)
})

test('rain and reduced resolution cut spray cost, airborne turns leave no tyre mist',()=>{
  const {fx,smoke}=rig()
  fx.update(.1,slide)
  const dry=smoke.geometry.instanceCount
  fx.reset()
  fx.setQuality(.75)
  fx.update(.1,slide)
  const low=smoke.geometry.instanceCount
  assert.ok(dry>low&&low>0)
  fx.reset()
  fx.setWet(true)
  fx.update(.1,slide)
  assert.ok(smoke.geometry.instanceCount<low)
  fx.reset()
  fx.update(.1,{...slide,airHeight:1})
  assert.ok(!smoke.visible)
})

test('smoke and sparks stop uploading when idle, then wake after another slide',()=>{
  const {fx,smoke,sparks}=rig()
  const turn={...slide,glow:1}
  fx.update(.1,turn)
  assert.ok(smoke.visible&&sparks.visible)
  fx.update(.6,cruise)
  const versions=()=>[smoke,sparks].map(mesh=>{
    const pos=mesh.geometry.getAttribute('centerPoint')
    assert.ok(pos instanceof BufferAttribute)
    return pos.version
  })
  assert.ok(!smoke.geometry.instanceCount&&!sparks.geometry.instanceCount)
  const previous=versions()
  fx.update(.04,cruise)
  assert.deepEqual(versions(),previous)
  fx.update(.1,turn)
  assert.ok(versions().every((v,i)=>v>previous[i]))
})
