import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh,MeshBasicMaterial,PlaneGeometry,Texture} from 'three'
import {contactLight,footprint} from '../src/contact-light.ts'

test('wheel shadows stay at the road and exhaust spill falls behind the rear bumper',()=>{
  const pixels=footprint(-1.24)
  const channel=(x:number,z:number,c:number)=>{
    const col=Math.floor((x/4+.5)*96),row=Math.floor((.5-(z-.84)/7.8)*192)
    return pixels[(row*96+col)*4+c]
  }
  assert.ok(channel(.86,-1.24,0)>channel(.86,0,0))
  assert.ok(channel(-.86,1.36,0)>channel(-.86,0,0))
  assert.ok(channel(.3,2.76,2)>240)
  assert.equal(channel(.3,-2.76,2),0)
  assert.ok(channel(.7,2.18,1)>235)
  for(let i=0;i<96*192;i++){
    if(i%96!==0&&i%96!==95&&i>=96&&i<96*191)continue
    for(let c=0;c<3;c++)assert.ok(pixels[4*i+c]<3,'no hard borders on the road')
  }
})

test('lighting reuses the existing footprint, turns off over gaps and returns at landing',()=>{
  const root=new Group(),map=new Texture()
  const shadow=new Mesh(new PlaneGeometry(3.18,5.73),new MeshBasicMaterial({map}))
  shadow.name='shadow'
  root.add(shadow)
  let freed=0
  map.addEventListener('dispose',()=>freed++)
  const update=contactLight(root,'skyway',1,false)
  const tex=shadow.material.map
  assert.equal(freed,1)
  assert.notEqual(tex,map)
  update(.6,1)
  assert.equal(shadow.visible,false)
  update(0,0)
  assert.equal(shadow.visible,true)
  assert.deepEqual(root.children,[shadow])
  assert.equal(shadow.material.map,tex)
})
