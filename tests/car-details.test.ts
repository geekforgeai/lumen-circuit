import test from 'node:test'
import assert from 'node:assert/strict'
import {Mesh,MeshBasicMaterial,Raycaster,Sprite,Vector3} from 'three'
import {createRaceCar} from '../src/car.ts'
import {vehicles} from '../src/catalog.ts'

test('body detailing fits the four existing surface batches and shared wheels',()=>{
  for(const {id} of vehicles)for(const compact of [false,true]){
    const {root}=createRaceCar(id,undefined,compact)
    const panels=root.getObjectByName('chassis')!.children.filter(o=>o instanceof Mesh)
    assert.deepEqual(panels.map(o=>o.name),['paint','trim','glass','lamps'])
    const wheels=root.children.filter(o=>o.name==='wheel') as Mesh[]
    assert.equal(new Set(wheels.map(o=>o.geometry)).size,1)
    assert.equal(new Set(wheels.map(o=>o.material)).size,1)
    const meshes=[...panels,...wheels]
    const triangles=meshes.reduce((sum,m)=>sum+m.geometry.index!.count/3,0)
    assert.ok(triangles<(compact?13000:36500),'car '+id+' triangles '+triangles)
    // No extra mesh, material or individual draw groups for vents, lenses
    // or the wheel barrel. Parked and racing cars share the same batches.
    for(const mesh of meshes){
      assert.ok(!Array.isArray(mesh.material))
      assert.equal(mesh.geometry.groups.length,0)
    }
  }
})

test('the 07 rear light rings face the chase camera and leave a dark lens centre',()=>{
  const {root}=createRaceCar(7)
  root.updateMatrixWorld()
  const lamps=root.getObjectByName('lamps')!
  for(const x of [-.674,-.44,.44,.674]){
    const ray=new Raycaster(new Vector3(x,.742,3),new Vector3(0,0,-1),0,1)
    assert.equal(ray.intersectObject(lamps).length,0)
    ray.ray.origin.y+=.085
    assert.ok(ray.intersectObject(lamps).length>0)
  }
})

test('cruise preserves the exhaust recess and boost lights the same nozzles',()=>{
  for(const compact of [false,true]){
    const {root,update}=createRaceCar(12,undefined,compact)
    const jets=root.getObjectByName('jets')!
    const halo=root.getObjectByName('jetHalo') as Sprite
    const plume=(jets.children[0] as Mesh).material as MeshBasicMaterial
    assert.ok(!jets.visible)
    update(.1,55,0,0,0)
    assert.ok(jets.visible&&halo.material.opacity<.15&&plume.opacity<.1)
    update(.1,55,0,1,0)
    assert.ok(halo.material.opacity>=1&&plume.opacity>=.99)
    update(.1,0,0,0,0)
    assert.ok(!jets.visible&&halo.material.opacity<.1)
  }
})
