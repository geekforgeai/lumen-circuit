import test from 'node:test'
import assert from 'node:assert/strict'
import {actionFor,applySprayMode,autoSpray,bindKey,defaults,keyLabel,restoreBindings} from '../src/bindings.ts'

test('default keys retain both keyboard schemes and primary HUD labels',()=>{
  for (const [code,action] of Object.entries({
    KeyW:'throttle',ArrowUp:'throttle',KeyS:'brake',ArrowDown:'brake',
    KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',
    ShiftLeft:'drift',ShiftRight:'drift',KeyF:'spray',Space:'nitro',KeyE:'nitro',KeyR:'reset',Escape:'pause',
  })) assert.equal(actionFor(code),action)
  assert.equal(actionFor(''),undefined)
  assert.equal(actionFor('KeyH'),undefined)
  assert.equal(keyLabel('drift'),'Shift')
  assert.equal(keyLabel('drift',true),'左 Shift / 右 Shift')
  assert.equal(keyLabel('spray',true),'F')
  assert.equal(keyLabel('nitro',true),'E / 空格')
  assert.equal(autoSpray(),false)
})

test('arrow controls can use W for manual sprays and keep both nitro keys',()=>{
  const draft=defaults()
  assert.ok(bindKey(draft,{action:'spray',index:0},'KeyW').ok)
  assert.deepEqual(draft.keys.throttle,['KeyF','ArrowUp'])
  assert.deepEqual(draft.keys.spray,['KeyW',''])
  assert.deepEqual(draft.keys.nitro,['KeyE','Space'])
  assert.ok(bindKey(draft,{action:'spray',index:1},'KeyC').ok)
  draft.autoSpray=true
  assert.deepEqual(restoreBindings(JSON.stringify(draft)),draft)
})

test('legacy controls keep every existing binding even when F and fallback letters are occupied',()=>{
  const {spray,...keys}=defaults().keys
  const legacy={southpaw:true,keys}
  assert.deepEqual(restoreBindings(JSON.stringify(legacy)),{...defaults(),southpaw:true})
  keys.reset=['KeyF','KeyG']
  keys.pause=['KeyH','KeyI']
  const upgraded=restoreBindings(JSON.stringify(legacy))
  assert.equal(upgraded.southpaw,true)
  assert.equal(upgraded.autoSpray,false)
  for(const [action,pair] of Object.entries(keys))assert.deepEqual(upgraded.keys[action as keyof typeof keys],pair)
  assert.match(upgraded.keys.spray[0],/^Key[A-Z]$/)
  assert.ok(!Object.values(keys).flat().includes(upgraded.keys.spray[0]))
  assert.deepEqual(restoreBindings(JSON.stringify(upgraded)),upgraded)
})

test('changing spray mode does not change the spray key or defaults',()=>{
  applySprayMode(true)
  assert.equal(autoSpray(),true)
  assert.equal(defaults().autoSpray,false)
  assert.equal(actionFor('KeyF'),'spray')
  applySprayMode(false)
  assert.equal(autoSpray(),false)
})

test('draft remaps and conflict exchanges are atomic and independent of live controls',()=>{
  const draft=defaults()
  assert.equal(bindKey(draft,{action:'throttle',index:0},'KeyD').ok,true)
  assert.deepEqual(draft.keys.throttle,['KeyD','ArrowUp'])
  assert.deepEqual(draft.keys.right,['KeyW','ArrowRight'])
  assert.equal(actionFor('KeyW'),'throttle')
  assert.equal(bindKey(draft,{action:'throttle',index:1},'').ok,true)
  assert.equal(bindKey(draft,{action:'throttle',index:1},'KeyW').ok,false)
  assert.deepEqual(draft.keys.right,['KeyW','ArrowRight'])
  assert.equal(bindKey(draft,{action:'throttle',index:1},'ArrowRight').ok,true)
  assert.deepEqual(draft.keys.right,['KeyW',''])
  assert.equal(bindKey(draft,{action:'pause',index:0},'KeyW').ok,false)
  assert.equal(bindKey(draft,{action:'pause',index:0},'KeyP').ok,true)
  draft.southpaw=true
  assert.deepEqual(restoreBindings(JSON.stringify(draft)),draft)
})

test('reserved shortcuts, blank primary keys and malformed browser storage fail safely',()=>{
  const draft=defaults()
  for(const code of ['','Escape','ControlLeft','AltLeft','Tab','F5','F12','MetaRight','__proto__','toString']) {
    assert.equal(bindKey(draft,{action:'reset',index:0},code).ok,false)
    assert.deepEqual(draft,defaults())
  }
  draft.southpaw=true
  for(const code of ['','Escape','AltLeft','KeyW','ArrowLeft','<img>']) {
    draft.keys.reset[0]=code
    assert.deepEqual(restoreBindings(JSON.stringify(draft)),defaults())
  }
  for(const broken of [null,'[]','{','{}','{"southpaw":true,"keys":{}}']) {
    assert.deepEqual(restoreBindings(broken),defaults())
  }
})
