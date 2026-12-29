import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {tracks} from '../src/catalog.ts'
import {courseVisibility} from '../src/course-visibility.ts'
import {roadway} from '../src/harbor.ts'
import {getCourse} from '../src/track-layout.ts'

// Exercise the real meshes and UVs without a GPU. Paint commands are inert,
// but the atlas allocation still reflects the size requested by roadway.
test('all road decks keep markings clear of junctions, launch pads and finish boxes',t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document')
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'document',previous)
    else Reflect.deleteProperty(globalThis,'document')
  })
  const ctx={
    createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)}),
    createLinearGradient:()=>({addColorStop(){}}),
    putImageData(){},fillRect(){},beginPath(){},ellipse(){},fill(){},
    save(){},restore(){},transform(){},translate(){},fillText(){}
  }
  const page={createElement:()=>({getContext:()=>ctx})}
  Object.defineProperty(globalThis,'document',{configurable:true,value:page})
  for(const {id} of tracks){
    const scene=new T.Scene()
    const course=getCourse(id)
    const {length,divider,launch}=course
    roadway(scene,course,id)
    assert.equal(scene.children.length,3,id+' must fit the deck, panels and furniture batches')
    const update=courseVisibility(scene),camera=new T.PerspectiveCamera()
    update(camera,true)
    const cropped=scene.children.filter((m):m is T.Mesh=>m instanceof T.Mesh&&Number.isFinite(m.geometry.drawRange.count))
    assert.equal(cropped.length,2,'omit the finish frame and its panel together')
    for(const {geometry:g} of cropped){
      const n=g.drawRange.count
      assert.equal(n%3,0)
      assert.ok(n>0&&n<g.index!.count)
      // Only the finish arch at z=0 was clipped, both sector gates remain.
      const p=g.getAttribute('position')
      for(let j=n;j<g.index!.count;j++)assert.ok(Math.abs(p.getZ(g.index!.getX(j)))<=.76)
    }
    update(camera)
    for(const {geometry:g} of cropped)assert.equal(g.drawRange.count,Infinity,'restore the entire grid after a cut')
    const deck=scene.getObjectByName('road-surface')
    assert.ok(deck instanceof T.Mesh)
    assert.equal(deck.material.map.image.width,1024)
    assert.equal(deck.material.map.image.height,1024)
    const {position,uv,laneMask}=deck.geometry.attributes
    assert.equal(uv.count,position.count)
    assert.equal(laneMask.count,position.count)
    assert.ok(laneMask.array instanceof Uint8Array)
    const metres=length/Math.round(length/20)
    let painted=0,branches=0
    for(let j=0;j<position.count;j+=4){
      const s=uv.getY(j)*metres,end=uv.getY(j+2)*metres
      const mid=(s+end)*.5
      const ink=laneMask.getX(j)
      for(let k=1;k<4;k++)assert.equal(laneMask.getX(j+k),ink)
      if(divider&&mid>divider.start&&mid<divider.end){
        assert.equal(ink,0,id+' divider')
        branches++
      }
      if(launch){
        assert.ok(mid<launch.start||mid>launch.end,'no pavement in the jump')
        if(mid>launch.start-30&&mid<launch.end+30)assert.equal(ink,0,'no dashes through the pad')
      }
      if(mid<8||mid>length-5)assert.equal(ink,0,id+' finish')
      painted+=ink
    }
    assert.ok(painted>0,id+' open road')
    if(divider)assert.ok(branches>0,id+' divider')
  }
})
