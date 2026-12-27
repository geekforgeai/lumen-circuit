import assert from 'node:assert/strict'
import test from 'node:test'
import {Mesh} from 'three'
import {createRaceCar,createRimGeometry} from '../src/car.ts'
import {vehicles} from '../src/catalog.ts'

test('all cars provide named workshop anchors at the chassis and tyre datums',()=>{
  for(const v of vehicles){
    const {root,update}=createRaceCar(v.id,0xc4573b,true)
    const body=root.getObjectByName('chassis')!
    const {y,z,width}=body.userData.wingMount
    assert.ok(y>.5 && y<1.9 && z>1 && z<2.3 && width>1 && width<2.5)
    for(const name of ['paint','trim','glass','lamps'])
      assert.ok(body.getObjectByName(name) instanceof Mesh)
    const jets=body.getObjectByName('jets')!
    update(.1,50,0,1,0)
    assert.ok(jets.visible && jets.scale.z>2.5)
    const wheels=root.children.filter(o=>o.name==='wheel')
    assert.equal(wheels.length,4)
    for(const w of wheels)assert.ok(w.position.y===.371 && w.scale.x*w.position.x>0)
  }
})

test('each rim kit fits the same wheel well at both detail levels',()=>{
  for(const compact of [true,false]){
    const counts=new Set<number>()
    for(const style of [1,2,3,4]){
      const g=createRimGeometry(style,compact)
      g.computeBoundingBox()
      const {min,max}=g.boundingBox!
      assert.ok(min.x<0 && max.x<.205)
      assert.ok(min.y>-.38 && max.y>.362 && max.y<.38)
      assert.ok(g.getAttribute('color').array.every(Number.isFinite))
      counts.add(g.index!.count)
      g.dispose()
    }
    assert.equal(counts.size,4)
  }
})

test('prototype rear fins rise above its canopy and the pickup bed stays flat behind its cabin',()=>{
  for(const id of [81,35]){
    const root=createRaceCar(id).root
    const paint=root.getObjectByName('paint') as Mesh
    const vertices=paint.geometry.getAttribute('position')
    const tops=[0,0]
    for(let i=0;i<vertices.count;i++){
      if(vertices.getZ(i)<1.08)continue
      const side=Number(vertices.getX(i)>0)
      tops[side]=Math.max(tops[side],vertices.getY(i))
    }
    for(const h of tops)assert.ok(id===81?h>1.34:h<1.09&&h>1.0)
  }
})
