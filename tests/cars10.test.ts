import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh} from 'three'
import {createRaceCar} from '../src/car.ts'
import {vehicles} from '../src/catalog.ts'

function surfaces(root:Group){
  const body=root.children[0]
  assert.ok(body instanceof Group)
  // Trim, glass, lamps and paint are each batched into one mesh.
  const panels=body.children.filter(o=>o instanceof Mesh)
  assert.equal(panels.length,4)
  return panels
}

function checkLamps(lamps:Mesh){
  const pos=lamps.geometry.getAttribute('position')
  const normals=lamps.geometry.getAttribute('normal')
  // Lights are single-sided. Mirroring the geometry without flipping its
  // triangle winding can make one lamp disappear from the chase camera.
  for(const end of [-1,1])for(const side of [-1,1]){
    let visible=false
    for(let i=0;i<pos.count;i++){
      if(pos.getX(i)*side>.38 && pos.getY(i)>.38 && pos.getZ(i)*end>1.55 &&
        normals.getZ(i)*end>.32)visible=true
    }
    assert.ok(visible,'outward-facing lamp at end '+end+', side '+side)
  }
}

for(const id of [16,46,62,99,28,53,81,35]){
  test('car '+id+' shares its model across garage, traffic and ghosts',()=>{
    const spec=vehicles.find(v=>v.id===id)!
    const player=createRaceCar(id),traffic=createRaceCar(id,0x0adddb,true),ghost=createRaceCar(id,undefined,true,true)
    for(const car of [player,traffic,ghost]){
      assert.equal(car.root.name,spec.name+' '+id)
      const panels=surfaces(car.root)
      const wheels=car.root.children.filter(o=>o instanceof Mesh).filter(o=>o.geometry.type!=='PlaneGeometry')
      assert.equal(wheels.length,4)
      assert.equal(new Set(wheels.map(o=>o.geometry)).size,1)
      const meshes=[...panels,...wheels]
      let triangles=0
      for(const m of meshes){
        triangles+=m.geometry.index!.count/3
        for(const a of ['position','normal','color']){
          assert.ok(m.geometry.getAttribute(a).array.every(Number.isFinite))
        }
        if(car===ghost)assert.equal(m.material.transparent,true)
      }
      // Keep the new set within the existing 07's rendering budget.
      assert.ok(triangles<(car===player?40000:14000))
      checkLamps(panels[3])
      car.update(1/60,33,1,.5,.4)
      for(const wheel of wheels)assert.notEqual(wheel.rotation.x,0)
    }
  })
}

test('16 keeps the cockpit open with a driver on track and empty seats in the garage',()=>{
  const car=surfaces(createRaceCar(16).root)
  const display=surfaces(createRaceCar(16,undefined,false,false,'showroom').root)
  assert.ok(car[0].geometry.getAttribute('position').count>display[0].geometry.getAttribute('position').count)
  for(const m of [car[2],display[2]])assert.ok(m.material.transparent&&m.material.opacity<1)
})
