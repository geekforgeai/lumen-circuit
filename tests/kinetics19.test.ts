import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Scene,type BufferAttribute,type Mesh,type InstancedBufferGeometry} from 'three'
import {ChaseMotion} from '../src/chase-motion.ts'
import {createEffects} from '../src/effects.ts'
import {createPlumeGeometry} from '../src/wake.ts'

const ride={
  speed:63,drift:0,free:true,heading:0,travelYaw:0,boost:0,burstKind:'',burstFlash:0,
  airHeight:0,hit:0,slipAngle:0,airFlash:0,landFlash:0,glow:0,contact:0,cutFlash:0,
} as const
const slide={...ride,speed:48,slipAngle:1.1,drift:1}

test('the chase opens the exit side under load without pointing along the course',()=>{
  const view=new ChaseMotion()
  view.update(0,{...ride,speed:10},0,0,false)
  const {fov,back}=view
  view.reset()
  view.update(0,ride,0,0,false)
  assert.ok(view.fov>fov&&view.back<back&&view.rise<0)
  assert.equal(view.pan,0)
  view.update(1/60,slide,0,slide.slipAngle,false)
  assert.ok(view.pan>0&&view.pan<.03)
  for(let i=0;i<60;i++)view.update(1/60,slide,0,slide.slipAngle,false)
  const loaded=view.pan
  assert.ok(loaded>.04&&loaded<.05)
  view.update(0,ride,0,0,false)
  assert.equal(view.pan,loaded)
  view.update(1/60,slide,0,-slide.slipAngle,false)
  assert.ok(view.pan>0&&view.pan<loaded)
  view.reset()
  view.update(0,slide,0,-slide.slipAngle,false)
  assert.ok(Math.abs(loaded+view.pan)<.001)
  view.update(1/60,slide,0,slide.slipAngle,true)
  assert.equal(view.pan,0)
  assert.equal(view.rise,0)
})

function setup(mobile=false){
  const scene=new Scene(),car=new Group()
  scene.add(car)
  const fx=createEffects(scene,car,0,mobile)
  const prints=scene.getObjectByName('tyrePrints') as Mesh
  const smoke=scene.getObjectByName('tyreMist') as Mesh<InstancedBufferGeometry>
  return {fx,car,prints,smoke}
}

test('sideways rubber prints keep their width, fade on GPU and clear after a seek',()=>{
  const {fx,car,prints}=setup()
  fx.update(.05,slide)
  car.position.x=3
  car.updateMatrix()
  fx.update(.05,slide)
  const pos=prints.geometry.getAttribute('position')
  assert.ok(Math.abs(pos.getZ(1)-pos.getZ(0))>.26,'print width should survive lateral motion')
  const stamp=prints.geometry.getAttribute('tread') as BufferAttribute
  const before=stamp.version
  assert.equal(prints.geometry.drawRange.count,12)
  for(let i=0;i<20;i++)fx.update(.05,ride)
  assert.ok(prints.visible)
  assert.equal(stamp.version,before)
  for(let i=0;i<100;i++)fx.update(.05,ride)
  assert.ok(!prints.visible)
  fx.reset()
  fx.update(.05,slide)
  assert.ok(!prints.visible)
})

test('phone smoke uses fewer instances and the newest plume starts at the rear tyre',()=>{
  const counts=[]
  for(const mobile of [false,true]){
    const {fx,car,smoke}=setup(mobile)
    for(let i=0;i<6;i++){
      car.position.z=-i*2
      car.updateMatrix()
      fx.update(1/24,slide)
    }
    const {instanceCount:n}=smoke.geometry
    counts.push(n)
    const p=smoke.geometry.getAttribute('centerPoint')
    assert.ok(Array.from({length:n},(_,i)=>i).some(i=>
      Math.abs(p.getX(i)-.862)<.01&&Math.abs(p.getZ(i)-car.position.z-1.36)<.01))
  }
  assert.ok(counts[0]>counts[1]&&counts[1]>0&&counts[1]<=38)
})

test('jet shells have a white core and transparent cool tip, with a lower triangle budget for the pack',()=>{
  const sizes=[]
  for(const compact of [false,true]){
    const g=createPlumeGeometry(compact),pos=g.getAttribute('position'),tint=g.getAttribute('color')
    let hot=0,tip=0
    for(let i=0;i<pos.count;i++){
      assert.ok(Math.abs(pos.getX(i))>.05)
      if(tint.getX(i)>.5)hot=Math.max(hot,pos.getZ(i))
      else if(tint.getW(i)===0&&tint.getZ(i)>tint.getY(i))tip=Math.max(tip,pos.getZ(i))
    }
    assert.ok(hot>0&&tip>hot&&tip<1)
    assert.ok(g.index!.array.every(i=>i<pos.count))
    sizes.push(g.index!.count)
    g.dispose()
  }
  assert.ok(sizes[1]<sizes[0]/3)
})

test('the chase stays on the exit line at either sign of 180 degree slip',()=>{
  for(const side of [-1,1]){
    const view=new ChaseMotion()
    const tangent=1.9, travelYaw=.1
    view.update(0,{...slide,travelYaw,heading:travelYaw+side*Math.PI},tangent,side*Math.PI,false)
    const bias=(tangent-travelYaw-view.yaw)*side
    assert.ok(bias>.10 && bias<.12)
    assert.ok(view.pan*side>.05 && (bias+view.pan*side)<.18)
  }
})
