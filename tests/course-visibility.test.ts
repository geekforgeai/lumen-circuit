import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Frustum,Matrix4,Mesh,MeshBasicMaterial,PerspectiveCamera,Scene,Vector3} from 'three'
import {courseVisibility} from '../src/course-visibility.ts'

function scenery(){
  const g=new BufferGeometry()
  const positions:number[]=[],indices:number[]=[]
  // 24 clusters of roadside panels distributed around the car, and one
  // final triangle so the last block isn't aligned to a page boundary.
  for(let cluster=0;cluster<24;cluster++){
    const a=cluster*Math.PI/12
    const x=40*Math.sin(a),z=-40*Math.cos(a)
    for(let n=0;n<1024;n++){
      const i=positions.length/3
      positions.push(x,0,z,x+.18,.2,z,x+.15,-.2,z)
      indices.push(i,i+1,i+2)
    }
  }
  positions.push(0,0,-6,.5,0,-6,0,1,-6)
  indices.push(indices.length,indices.length+1,indices.length+2)
  g.setIndex(indices)
  g.setAttribute('position',new Float32BufferAttribute(positions,3))
  return new Mesh(g,new MeshBasicMaterial({vertexColors:true}))
}

test('scenery ranges keep visible geometry, order and partial last triangle through camera cuts',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera(60,1.7,.1,160)
  const mesh=scenery(),geo=mesh.geometry
  scene.add(mesh)
  const update=courseVisibility(scene)
  const index=geo.index!,before=index.array.slice()
  const frustum=new Frustum(),matrix=new Matrix4(),pt=new Vector3()
  for(const angle of [0,.51,Math.PI,1.93]){
    mesh.position.set(2,.5,1)
    mesh.rotation.y=-angle*.3
    camera.rotation.y=angle
    camera.updateMatrixWorld()
    update(camera)
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    let tail=0,total=0
    assert.ok(geo.groups.length>=1&&geo.groups.length<=4)
    for(const {start,count} of geo.groups){
      assert.ok(start>=tail&&count>0&&start+count<=index.count)
      assert.equal(start%3,0)
      assert.equal(count%3,0)
      tail=start+count;total+=count
    }
    assert.ok(total<index.count*.8)
    for(let i=0;i<index.count;i++){
      pt.fromBufferAttribute(geo.getAttribute('position'),index.getX(i)).applyMatrix4(mesh.matrixWorld)
      if(frustum.containsPoint(pt))assert.ok(geo.groups.some(g=>i>=g.start&&i<g.start+g.count))
    }
  }
  mesh.position.y=500
  update(camera)
  assert.equal(geo.groups.length,0)
  assert.equal(index.version,0)
  assert.deepEqual(index.array,before)
})

test('animated shaders, translucent props and already grouped geometry stay untouched',()=>{
  const scene=new Scene(),animated=scenery(),glass=scenery(),grouped=scenery()
  animated.material.onBeforeCompile=()=>{}
  glass.material.transparent=true
  grouped.geometry.addGroup(0,3,0)
  scene.add(animated,glass,grouped)
  courseVisibility(scene)(new PerspectiveCamera())
  for(const obj of [animated,glass,grouped])assert.ok(!Array.isArray(obj.material))
  assert.equal(grouped.geometry.groups[0].count,3)
})
