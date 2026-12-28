import test from 'node:test'
import assert from 'node:assert/strict'
import {Soundtrack,bedGain,readMix} from '../src/music.ts'

const defaults=readMix(undefined)
test('old mute stays silent, switches preserve each level and invalid values cannot overload a bus',()=>{
  assert.deepEqual(readMix(undefined,true),{music:false,effects:false,musicVolume:40,effectsVolume:100})
  assert.deepEqual(readMix({effects:false,music:true,musicVolume:0,effectsVolume:37.6},true),
    {music:true,effects:false,musicVolume:0,effectsVolume:38})
  assert.equal(readMix({musicVolume:Infinity}).musicVolume,40)
  assert.equal(readMix({effectsVolume:-9}).effectsVolume,0)
  assert.equal(readMix({musicVolume:121}).musicVolume,100)
})

test('countdown and race leave room for engine, drift and jet sounds',()=>{
  const at=(drift=false,jet=false)=>bedGain('race',drift,jet)
  assert.ok(at()<bedGain('lobby',false,false))
  assert.ok(at(true,true)<at(true)&&at(true)<at())
  assert.ok(at(true,true)<at(false,true)&&at(false,true)<at())
  assert.ok(bedGain('grid',false,false)<at())
  assert.equal(bedGain('paused',false,false),0)
})

function fixture(){
  const gains:{value:number,targets:number[]}[]=[]
  const sources:{loop:boolean,buffer?:AudioBuffer,offset?:number,stopAt?:number}[]=[]
  const context={
    state:'running',currentTime:0,
    createGain(){
      const gain={value:1,targets:[] as number[],setTargetAtTime(n:number){this.targets.push(n)}}
      gains.push(gain)
      return {gain,connect(){},disconnect(){}}
    },
    createBufferSource(){
      const source={loop:false,buffer:undefined,offset:-1,stopAt:Infinity,
        start(t:number,s:number){this.offset=s},stop(t:number){this.stopAt=t},
        connect(){},disconnect(){}}
      sources.push(source)
      return source
    }
  }
  const pending=new Map<string,()=>void>(),reads:string[]=[]
  const music=new Soundtrack({lobby:'menu',race:'drive'},(_c,name)=>{
    reads.push(name)
    return new Promise<AudioBuffer>(resolve=>pending.set(name,()=>resolve({duration:name==='menu'?30:38.4} as AudioBuffer)))
  })
  const connect=()=>music.connect(context as unknown as AudioContext)
  const decode=async(key:string)=>{pending.get(key)!();await Promise.resolve()}
  return {music,connect,decode,context,reads,gains,sources}
}
test('a late download cannot play the wrong scene, start twice or undo mute',async()=>{
  const {music,connect,decode,sources,reads}=fixture()
  music.configure({...defaults,music:false})
  connect()
  assert.equal(reads.length,0)
  music.configure(defaults)
  music.setScene('grid')
  music.setScene('race')
  connect()
  await decode('menu')
  assert.equal(sources.length,0)
  music.configure({...defaults,musicVolume:0})
  await decode('drive')
  assert.equal(sources.length,0)
  music.configure(defaults)
  music.driving(true,false)
  music.configure({...defaults,effects:false})
  assert.equal(sources.length,1)
  assert.equal(sources[0].buffer?.duration,38.4)
  assert.ok(sources[0].loop)
  assert.deepEqual(reads,['menu','drive'])
})

test('music uses smooth gain changes, suspends in background, resumes on beat and resets for a fresh race',async()=>{
  const {music,connect,decode,context,gains,sources,reads}=fixture()
  connect()
  await decode('menu')
  assert.equal(gains[0].targets.at(-1),.4)
  assert.equal(gains[1].value,0)
  context.currentTime=31
  music.setScene('grid')
  await decode('drive')
  assert.ok(sources[0].stopAt!>31)
  assert.equal(gains[1].targets.at(-1),0)
  music.setScene('race')
  const level=gains[2].targets.at(-1)!
  music.driving(true,true)
  assert.ok(gains[2].targets.at(-1)!<level)
  music.configure({...defaults,effects:false})
  assert.equal(gains[2].targets.at(-1),level)
  context.currentTime=35
  music.background(true)
  assert.equal(gains[0].targets.at(-1),0)
  music.setScene('paused')
  context.currentTime=57
  music.background(false)
  assert.equal(sources.length,2)
  music.setScene('grid')
  assert.equal(sources.at(-1)?.offset,4)
  music.setScene('lobby')
  assert.equal(sources.at(-1)?.offset,1)
  context.currentTime+=.3
  music.setScene('race')
  assert.equal(sources.at(-1)?.offset,0)
  assert.ok(sources[2].stopAt!<=context.currentTime+.035)
  assert.deepEqual(reads,['menu','drive'])
})

test('unpausing during the fade transfers the playing beat without doubling it',async()=>{
  const {music,connect,decode,context,sources}=fixture()
  music.setScene('race')
  connect()
  await decode('drive')
  context.currentTime=1
  music.setScene('paused')
  assert.ok(sources[0].stopAt!>1.08)
  context.currentTime=1.08
  music.setScene('preview')
  assert.equal(sources[0].stopAt,1.08)
  assert.equal(sources[1].offset,1.08)
  music.setScene('grid')
  assert.equal(sources.length,2)
})

test('reconnection retries a failed download once and respects mute',async()=>{
  let calls=0
  const music=new Soundtrack({lobby:'menu',race:'drive'},async()=>{
    calls++
    throw Error('offline')
  })
  music.connect(fixture().context as unknown as AudioContext)
  await new Promise(resolve=>setTimeout(resolve,0))
  assert.equal(calls,1)
  music.configure({...defaults,music:false})
  music.retry()
  assert.equal(calls,1)
  music.configure(defaults)
  music.retry()
  assert.equal(calls,2)
  await new Promise(resolve=>setTimeout(resolve,0))
  music.retry()
  assert.equal(calls,3)
})
