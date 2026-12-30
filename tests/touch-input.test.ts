import test from 'node:test'
import assert from 'node:assert/strict'
import {createTouchInput} from '../src/touch-input.ts'
import {resolveLayout,type TouchKey} from '../src/touch-layout.ts'

// A minimal race surface exercises the actual registered event handlers,
// including browser timing combinations that are hard to force with CDP.
function controls(capture:(id:number)=>void=()=>{}){
  const viewport={width:844,height:390}
  const positions=resolveLayout({},viewport,'left')
  const pressed:string[]=[],lit=new Set<string>()
  const events=new Map<string,(e:unknown)=>void>()
  const surface={
    onpointerrawupdate:null,
    addEventListener:(name:string,fn:(e:unknown)=>void)=>events.set(name,fn),
    closest:()=>null,
    setPointerCapture:capture,
    querySelector:(selector:string)=>{
      const key=selector.split('"')[1]
      return {style:{setProperty:()=>{}},classList:{add:()=>lit.add(key),remove:()=>lit.delete(key)}}
    }
  }
  function emit(type:string,id:number,key:TouchKey,timeStamp=0){
    const {x,y}=positions[key]
    events.get(type)!({type,pointerId:id,pointerType:'touch',target:surface,button:0,
      clientX:x,clientY:y,timeStamp,preventDefault:()=>{}})
  }
  function endTouches(type:string,remaining:number,timeStamp:number){
    events.get(type)!({timeStamp,touches:{length:remaining}})
  }
  Object.assign(globalThis,{
    document:{documentElement:{}},getComputedStyle:()=>({getPropertyValue:()=>''}),
    window:{innerWidth:viewport.width,innerHeight:viewport.height}
  })
  try{
    const input=createTouchInput(surface as unknown as HTMLElement,()=>true,key=>pressed.push(key))
    return {input,emit,endTouches,pressed,lit}
  }finally{
    for(const key of ['window','document','getComputedStyle'])Reflect.deleteProperty(globalThis,key)
  }
}

test('a retired spray tap fires once without interrupting drift or sticking down',()=>{
  const {input,emit,pressed}=controls(id=>{
    if(id===2)throw new DOMException('Pointer is no longer active','NotFoundError')
  })
  emit('pointerdown',1,'ShiftLeft',10)
  emit('pointerdown',2,'spray',11)
  assert.deepEqual(pressed,['drift','spray'])
  assert.ok(input.held('drift')&&!input.held('spray'))
  emit('pointerup',1,'ShiftLeft',12)
  assert.equal(input.active(),false)
})

test('steering, drift and repeated spray taps stay independent across a swallowed up and id reuse',t=>{
  const {input,emit,endTouches,pressed,lit}=controls()
  const frames:FrameRequestCallback[]=[]
  const before=Object.getOwnPropertyDescriptor(globalThis,'requestAnimationFrame')
  Object.defineProperty(globalThis,'requestAnimationFrame',{configurable:true,value:(f:FrameRequestCallback)=>frames.push(f)})
  t.after(()=>{
    if(before)Object.defineProperty(globalThis,'requestAnimationFrame',before)
    else Reflect.deleteProperty(globalThis,'requestAnimationFrame')
  })
  emit('pointerdown',1,'ArrowLeft',10)
  emit('pointerdown',2,'ShiftLeft',11)
  emit('pointerdown',3,'spray',12)
  emit('pointermove',1,'ArrowRight',13)
  emit('pointerup',3,'spray',14)
  endTouches('touchend',2,14)
  assert.equal(frames.length,0)
  assert.ok(input.held('right')&&input.held('drift')&&!input.held('spray'))
  emit('pointerdown',3,'spray',15)
  emit('pointerup',3,'spray',16)
  endTouches('touchcancel',0,17)
  emit('pointerdown',1,'ArrowLeft',18)
  emit('pointerdown',1,'KeyE',8)
  assert.equal(frames.length,1)
  frames[0](20)
  assert.deepEqual(pressed,['left','drift','spray','right','spray','left'])
  assert.deepEqual([...lit],['ArrowLeft'])
  assert.ok(input.held('left')&&!input.held('drift')&&!input.held('right'))
  emit('pointerup',1,'ArrowLeft',21)
  assert.equal(input.active(),false)
})

test('raw steering gets immediate feedback and stale batched moves cannot undo the reversal',()=>{
  const {input,emit,pressed,lit}=controls()
  emit('pointerdown',1,'ArrowLeft',1)
  emit('pointerdown',2,'ShiftLeft',2)
  emit('pointerrawupdate',1,'ArrowRight',5)
  assert.deepEqual([...lit],['ShiftLeft','ArrowRight'])
  emit('pointermove',1,'ArrowLeft',4)
  emit('pointermove',1,'ArrowRight',5)
  emit('pointerrawupdate',2,'spray',6)
  assert.deepEqual(pressed,['left','drift','right'])
  assert.ok(input.held('right')&&!input.held('left')&&input.held('drift'))
  emit('pointercancel',1,'ArrowLeft',7)
  emit('lostpointercapture',2,'ShiftLeft',8)
  assert.ok(!input.active()&&!input.held('right')&&!input.held('drift'))
  assert.equal(lit.size,0)
  assert.equal(pressed.length,3)
})

test('a fast steering flick can finish on release without any intermediate move',()=>{
  const {input,emit,pressed,lit}=controls()
  emit('pointerdown',1,'ArrowRight')
  emit('pointerup',1,'ArrowLeft')
  assert.deepEqual(pressed,['right','left'])
  assert.ok(!input.active())
  assert.equal(lit.size,0)
})

test('two fingers can share a button, then clear during rotation without a stuck or duplicate press',()=>{
  const {input,emit,pressed,lit}=controls()
  emit('pointerdown',1,'KeyE')
  emit('pointerdown',2,'KeyE')
  emit('pointerup',1,'KeyE')
  assert.ok(input.held('nitro')&&lit.has('KeyE'))
  emit('pointerdown',3,'ArrowLeft')
  emit('pointermove',3,'ArrowRight')
  assert.deepEqual(pressed,['nitro','left','right'])
  input.clear()
  emit('pointerup',2,'KeyE')
  emit('pointermove',3,'ArrowLeft')
  assert.equal(lit.size,0)
  assert.equal(pressed.length,3)
  assert.ok(!input.active()&&!input.held('nitro')&&!input.held('right'))
})

test('a recycled pointer cannot leave a stuck action or release a newer contact',()=>{
  const {input,emit,pressed,lit}=controls()
  emit('pointerdown',1,'ShiftLeft',10)
  emit('pointerdown',2,'ShiftLeft',11)
  emit('pointerdown',1,'ArrowLeft',20)
  emit('pointerup',2,'ShiftLeft',21)
  assert.ok(!input.held('drift')&&input.held('left'))
  emit('lostpointercapture',1,'ShiftLeft',15)
  assert.ok(input.held('left'))
  emit('pointerup',1,'ArrowLeft',22)
  assert.deepEqual(pressed,['drift','left'])
  assert.equal(lit.size,0)
  assert.ok(!input.active())
})
