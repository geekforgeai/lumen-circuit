import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {createRaceCar} from '../src/car.ts'
import {raceReflections} from '../src/car-reflections.ts'
import {createBridgeRain} from '../src/bridge-rain.ts'
import {getCourse} from '../src/track-layout.ts'
import {bridgeTowers} from '../src/course-bridge.ts'

function shaderFor(mat:T.Material,base=T.ShaderLib.standard){
  const shader={vertexShader:base.vertexShader,fragmentShader:base.fragmentShader,
    uniforms:{} as Record<string,T.IUniform>}
  mat.onBeforeCompile(shader as Parameters<T.Material['onBeforeCompile']>[0],{} as T.WebGLRenderer)
  return shader
}
function panel(root:T.Group,name:string){
  return (root.getObjectByName(name) as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>).material
}

test('paint and glass share the scene sky and adjust detail without a material rebuild',()=>{
  const car=createRaceCar(12),sky=new T.Texture()
  const paint=panel(car.root,'paint'),glass=panel(car.root,'glass')
  // Simulate a workshop decal already attached by fitKit.
  paint.onBeforeCompile=shader=>{shader.fragmentShader='// vinyl\n'+shader.fragmentShader}
  paint.customProgramCacheKey=()=>'vinyl'
  car.setEnvironment('harbor',sky)
  const body=shaderFor(paint),pane=shaderFor(glass)
  assert.match(body.fragmentShader,/\/\/ vinyl/)
  assert.match(paint.customProgramCacheKey(),/^vinyl-/)
  assert.equal(body.uniforms.coatSky.value,sky)
  assert.equal(pane.uniforms.coatSky,body.uniforms.coatSky)
  assert.equal(body.uniforms.coatGlass.value,0)
  assert.equal(pane.uniforms.coatGlass.value,1)
  assert.equal(body.uniforms.coatLight.value,0)
  assert.equal(pane.uniforms.coatDetail.value,1)
  const version=paint.version
  car.setQuality(.75)
  assert.equal(body.uniforms.coatDetail.value,0)
  car.setEnvironment('port',sky)
  assert.equal(body.uniforms.coatLight.value,1)
  car.setEnvironment('bridge',sky)
  assert.equal(body.uniforms.coatLight.value,2)
  assert.equal(body.uniforms.coatDetail.value,0)
  car.setQuality(1)
  assert.equal(body.uniforms.coatDetail.value,1)
  assert.equal(paint.version,version)
  assert.equal(shaderFor(paint).fragmentShader,body.fragmentShader)
})

test('the display car uses its own lighting program without a second sky texture',()=>{
  const car=createRaceCar(7,undefined,false,false,'showroom')
  const paint=panel(car.root,'paint'),glass=panel(car.root,'glass')
  const road=createRaceCar(7)
  road.setEnvironment('port')
  raceReflections(paint,glass,true).setEnvironment('port')
  for(const [name,mat] of [['paint',paint],['glass',glass]] as const){
    const race=panel(road.root,name)
    assert.notEqual(mat.customProgramCacheKey(),race.customProgramCacheKey())
    const shader=shaderFor(mat)
    assert.equal(shader.uniforms.coatDetail.value,0)
    assert.equal(shader.uniforms.coatSky.value,null)
    assert.match(shader.fragmentShader,/float openBay=/)
    assert.doesNotMatch(shaderFor(race).fragmentShader,/float openBay=/)
    assert.equal(shader.fragmentShader.match(/uniform sampler2D coat/g)?.length,1)
  }
})

test('traffic, the showroom and ghosts never allocate the extra shading path',()=>{
  for(const car of [createRaceCar(99,undefined,true),createRaceCar(7,undefined,false,false,'showroom'),
                    createRaceCar(62,undefined,true,'official')]){
    const paint=panel(car.root,'paint'),before=paint.onBeforeCompile
    car.setEnvironment('bridge')
    car.setQuality(1)
    assert.equal(paint.onBeforeCompile,before)
  }
})

test('only close bridge pylons are mirrored and the low setting drops their shader work',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(),car=new T.Group()
  const deck=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial())
  deck.name='road-surface'
  scene.add(deck)
  const track={...getCourse('bridge'),update:()=>{}}
  const rain=createBridgeRain(scene,camera,track,car)
  const {uniforms:u}=shaderFor(deck.material,T.ShaderLib.basic)
  for(const s of bridgeTowers){
    const p=track.sample(s)
    camera.position.set(p.x-23*p.tx,2,p.z-23*p.tz)
    rain.update(1/60,50,1)
    assert.equal(u.towerFade.value,1)
    assert.deepEqual(u.rainTower.value.toArray(),[p.x,p.z,p.tx,p.tz])
    rain.update(1/60,50,.75)
    assert.equal(u.towerFade.value,0)
    assert.equal(u.rainDetail.value,0)
  }
  camera.position.set(0,2,0)
  rain.update(1/60,50,1)
  assert.equal(u.towerFade.value,0)
  let freed=false
  u.rainTile.value.addEventListener('dispose',()=>freed=true)
  rain.dispose()
  assert.ok(freed)
})
