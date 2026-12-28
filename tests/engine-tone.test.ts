import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EngineTone} from '../src/engine-tone.ts'
import {RaceSound} from '../src/sound.ts'

test('gear changes unload briefly and do not hunt through a fast corner',()=>{
  const tone=new EngineTone()
  const drive=(t:number,v:number)=>tone.update(t,v,0,0,0,false,false,true,false)
  const before=drive(0,58).pitch
  const dip=drive(.1,59).motor
  assert.ok(tone.pitch<before)
  assert.ok(drive(.25,59).motor>dip)
  const cruise=drive(.4,55).pitch
  assert.equal(drive(.5,57).pitch>cruise,true)
  assert.equal(drive(.6,55).pitch,cruise)
  const blip=drive(.7,50).pitch
  assert.ok(blip>drive(.9,50).pitch)
  tone.reset()
  assert.equal(drive(1,58).pitch,before)
  assert.equal(drive(1.1,0).pitch,41)
})

test('throttle lift darkens the motor and nitro sustains a separate air rush',()=>{
  const tone=new EngineTone()
  const dry=(throttle:boolean,jet:number)=>tone.update(0,56,0,jet,0,false,false,throttle,false)
  const {pitch,motor,cutoff,windHz,wind}=dry(true,0)
  dry(false,0)
  assert.ok(tone.motor<motor&&tone.cutoff<cutoff&&tone.pitch<pitch)
  assert.equal(tone.wind,wind)
  dry(true,1)
  assert.ok(tone.wind>wind&&tone.windHz>windHz&&tone.pitch>pitch)
  assert.ok(tone.update(1,56,0,1,0,false,true,true,false).wind<wind+.065)
})

test('tyre noise follows residual slip, surface and ground contact',()=>{
  const tone=new EngineTone()
  const scrub=(drift:number,slip:number,wet=false,air=false,v=55)=>
    tone.update(0,v,drift,0,slip,wet,false,true,air).tyre
  assert.equal(scrub(0,.04),0)
  const sliding=scrub(1,.8),dryHz=tone.tyreHz
  const coast=scrub(0,-.6)
  assert.ok(coast>0&&coast<sliding)
  assert.equal(coast,scrub(0,.6))
  assert.ok(scrub(1,.8,true)<sliding&&tone.tyreHz<dryHz)
  assert.ok(scrub(0,0,true)>0)
  assert.equal(scrub(1,.8,true,true),0)
  assert.equal(scrub(1,.8,true,false,0),0)
})

test('glancing contacts are quieter, pausing cancels tails and muting blocks new cues',()=>{
  // Exercise the envelope scheduling, without a speaker or a real browser.
  const peaks:number[]=[]
  let cancelled=0
  const param=()=>({value:0,setValueAtTime(){},setTargetAtTime(){},exponentialRampToValueAtTime(){},
    linearRampToValueAtTime(v:number){peaks.push(v)},cancelScheduledValues(){cancelled++}})
  const node=()=>({gain:param(),frequency:param(),Q:param(),delayTime:param(),
    connect:(next:unknown)=>next,start(){},stop(){}})
  class Context {
    state='running';currentTime=0;sampleRate=44100
    createGain=node;createDelay=node;createBiquadFilter=node;createBufferSource=node;createOscillator=node
    createBuffer(){return {getChannelData:()=>new Float32Array(2)}}
  }
  const previous=Object.getOwnPropertyDescriptor(globalThis,'AudioContext')
  const previousDocument=Object.getOwnPropertyDescriptor(globalThis,'document')
  Object.defineProperty(globalThis,'AudioContext',{configurable:true,value:Context})
  try{
    const sound=new RaceSound()
    sound.unlock()
    sound.update(45,0,0,0,false,false)
    sound.cue('hit',0)
    sound.cue('hit',.18)
    sound.cue('hit')
    sound.cue('hit',2)
    assert.deepEqual(peaks,[.62*.18,.62,.62])
    sound.silence()
    assert.equal(cancelled,3)
    sound.mute(true)
    sound.cue('boost')
    assert.equal(peaks.length,3)
    sound.mute(false)
    const page={hidden:true}
    Object.defineProperty(globalThis,'document',{configurable:true,value:page})
    sound.cue('finish')
    assert.equal(peaks.length,3)
    page.hidden=false
    sound.cue('finish')
    assert.equal(peaks[3],.13)
  }finally{
    if(previousDocument)Object.defineProperty(globalThis,'document',previousDocument)
    else Reflect.deleteProperty(globalThis,'document')
    if(previous)Object.defineProperty(globalThis,'AudioContext',previous)
    else Reflect.deleteProperty(globalThis,'AudioContext')
  }
})
