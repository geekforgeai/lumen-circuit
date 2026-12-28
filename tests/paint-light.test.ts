import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Mesh,MeshPhysicalMaterial,MeshStandardMaterial,Vector3} from 'three'
import {createRaceCar,createRimGeometry} from '../src/car.ts'
import {suspension} from '../src/paint-light.ts'

test('the near car and garage share a clear layer, compact cars skip it',()=>{
  for(const mode of ['race','showroom'] as const){
    const car=createRaceCar(12,0xff2244,false,false,mode)
    const paint=car.root.getObjectByName('paint') as Mesh
    assert.ok(paint.material instanceof MeshPhysicalMaterial)
    assert.ok(paint.material.clearcoat>0 && paint.material.clearcoatRoughness<paint.material.roughness)
    assert.ok(paint.material.vertexColors)
  }
  const compact=createRaceCar(12,undefined,true)
  const paint=compact.root.getObjectByName('paint') as Mesh
  assert.ok(paint.material instanceof MeshStandardMaterial)
  assert.ok(!(paint.material instanceof MeshPhysicalMaterial))
  assert.equal(compact.root.getObjectByName('caliper'),undefined)
  assert.equal(createRaceCar(12,undefined,true,true).root.getObjectByName('jets'),undefined)
})

test('a rim swap leaves the calipers fixed on the steered axle throughout wheel spin',()=>{
  const car=createRaceCar(62)
  const wheels=car.root.children.filter(c=>c.name==='wheel') as Mesh[]
  const kit=createRimGeometry(2)
  wheels[0].geometry.dispose()
  for(const wheel of wheels)wheel.geometry=kit
  for(let i=0;i<45;i++){
    car.update(1/60,50,-1,1,.75,.92)
    for(const wheel of wheels){
      const fixed=wheel.getObjectByName('caliper')!
      const point=fixed.localToWorld(new Vector3(0,0,.19))
      assert.ok(Math.abs(point.y-.371)<1e-6)
      assert.equal(wheel.position.y,.371)
      if(wheel.position.z<0){
        assert.ok(wheel.rotation.y>0)
        assert.ok(point.x>wheel.position.x)
      }else{
        assert.equal(wheel.rotation.y,0)
        assert.ok(point.z<wheel.position.z)
      }
    }
  }
})

test('coasting follows actual slip and change of lock does not flip the chassis instantly',()=>{
  const tick=suspension()
  assert.ok(tick(0,45,1,0,0,0).steering<0)
  const held={...tick(0,45,0,0,0,.9)}
  assert.ok(held.steering>0 && held.roll>0)
  const reverse={...tick(1/60,45,-1,0,0,.9)}
  assert.ok(reverse.steering>held.steering && reverse.roll>0)
  assert.ok(tick(1/60,45,-1,0,-1,-.9).roll>0)
  const reset=tick(0,0,0,0,0)
  for(const n of Object.values(reset))assert.equal(Math.abs(n),0)
  assert.ok(tick(1/60,44,0,0,0).pitch===0)
  assert.ok(tick(1/60,43,0,0,0).pitch<0)
})
