import test from 'node:test'
import assert from 'node:assert/strict'
import {createDrive, type DriveInput, type Track} from '../src/drive.ts'

const straight:Track={length:4000,halfWidth:1000,sample:s=>({x:s,z:0,tx:1,tz:0})}
const gas:DriveInput={throttle:true,brake:false,steer:0,drift:false,nitro:false,spray:false}
const right={...gas,steer:1,drift:true}
const tap={...gas,sprayTap:true}
type Car=ReturnType<typeof createDrive>
function run(d:Car,ticks:number,input=gas){for(let i=0;i<ticks;i++)d.step(input)}

function exit(){
  const d=createDrive(straight,'sport')
  d.speed=49
  run(d,40,right)
  d.step(gas) // release tick is t=0
  assert.equal(d.shots,2)
  return d
}

test('Link needs a delayed first press and a tight second press, including both boundaries',()=>{
  for(const first of [1,8,9,30,31,45]){
    for(const gap of [1,6,7,12,13,30]){
      const d=exit()
      run(d,first-1)
      d.step(tap)
      const eligible=first>=9 && first<=30
      assert.equal(d.linkReady,eligible)
      assert.equal(d.linkJet,false)
      run(d,gap-1)
      d.step(tap)
      if(gap<7)assert.ok(d.secondQueued)
      run(d,Math.max(0,7-gap))
      assert.equal(d.linkJet,eligible && gap<=12,'first='+first+', gap='+gap)
      assert.equal(d.linkReady,false)
      assert.equal(d.burstKind,'double')
      d.step(tap)
      assert.equal(d.miniCount,2)
    }
  }
})

test('Link feedback counts down each input window separately from the ordinary double',()=>{
  const d=exit()
  assert.equal(d.linkWindow,0)
  run(d,9)
  assert.equal(d.linkWindow,1)
  run(d,20)
  assert.ok(d.linkWindow>0 && d.linkWindow<.1)
  d.step(tap)
  assert.equal(d.linkWindow,1)
  run(d,12)
  assert.ok(d.linkWindow>0 && d.linkWindow<.1)
  d.step(gas)
  assert.equal(d.linkWindow,0)
  assert.ok(d.sprayWindow>.5)
})

test('only a cut before the first spray restarts the Link timer',()=>{
  const cut={...right,steer:-1}
  for(const before of [true,false]){
    const d=exit()
    run(d,10)
    if(!before)d.step(tap)
    d.step(cut)
    assert.ok(d.cutExit && !d.linkReady)
    run(d,8)
    assert.equal(d.linkReady,false)
    d.step(tap)
    if(before){
      assert.ok(d.linkReady)
      run(d,7)
      d.step(tap)
    }
    assert.equal(d.miniCount,2)
    assert.equal(d.linkJet,before)
  }
})

test('Link cannot be earned by holding, automatic fire, carrying a jet or cancelling the exit',()=>{
  for(const mode of ['held','auto','carry','brake','respawn','expired']){
    const d=exit()
    run(d,9)
    assert.ok(d.linkReady)
    if(mode==='held')run(d,20,{...gas,spray:true})
    else if(mode==='auto')run(d,18,{...gas,autoSpray:true})
    else{
      d.step(tap)
      run(d,6)
      if(mode==='brake')d.step({...gas,brake:true})
      if(mode==='respawn')d.respawn()
      if(mode==='expired')run(d,40)
      d.step(mode==='carry'?{...right,sprayTap:true}:tap)
    }
    assert.equal(d.linkReady,false,mode)
    assert.equal(d.linkJet,false,mode)
    assert.equal(d.miniCount,mode==='carry'||mode==='auto'?2:1,mode)
  }
})

test('Link strengthens the initial second pulse without changing the top speed or nitro cost',()=>{
  for(const nitro of [false,true]){
    function measure(first:number){
      const d=exit()
      const tank=d.gas
      run(d,first-1)
      d.step(tap)
      d.step({...gas,nitro})
      run(d,5)
      const speed=d.speed
      d.step(tap)
      assert.equal(d.linkJet,first===9)
      assert.equal(d.burstKind,nitro?'combo':'double')
      assert.equal(d.gas,tank-Number(nitro))
      const gain=d.speed-speed
      run(d,35)
      assert.equal(d.speed,nitro?92:76)
      run(d,25)
      assert.equal(d.mini>0,first===9)
      run(d,10)
      assert.equal(d.linkJet,false)
      return gain
    }
    assert.ok(measure(9)>measure(8))
  }
})
