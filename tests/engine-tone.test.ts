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

test('upper engine harmonics follow gear unload, throttle tip-in and free revs after takeoff',()=>{
  const tone=new EngineTone()
  const drive=(t:number,v:number,throttle=true,air=false)=>tone.update(t,v,0,0,0,false,false,throttle,air)
  const open=drive(0,58).exhaust
  const change=drive(.1,59).exhaust
  assert.ok(change<open)
  const steady=drive(.4,59).exhaust
  assert.ok(steady>change)
  assert.ok(drive(.5,59,false).exhaust<steady)
  const attack=drive(.7,59)
  assert.ok(attack.exhaust>steady)
  const pitch=drive(1,59).pitch
  assert.equal(tone.exhaust,steady)
  assert.ok(drive(1.1,59,true,true).pitch>pitch)
  drive(2,59,false)
  drive(2.1,59)
  tone.reset()
  assert.equal(drive(2.11,59).exhaust,steady)
})

test('contact noise precedes deep slip and tank pressure fades independently of mini jets',()=>{
  const tone=new EngineTone()
  const mix=(angle:number,tank=0,air=false,boost=1)=>tone.update(0,64,1,boost,angle,false,false,true,air,tank)
  const {tyre,scrape,tyreHz}=mix(.05)
  assert.ok(scrape>0&&tyre>0)
  assert.equal(tone.pressure,0)
  const held=mix(.76,2)
  assert.ok(held.tyreHz>tyreHz&&held.tyre>tyre&&held.scrape>scrape)
  assert.ok(held.tyre/held.scrape>tyre/scrape)
  const {pressure,pressureHz}=held
  assert.ok(pressure>0)
  assert.equal(mix(.76,.5,true).pressure,pressure)
  assert.equal(tone.scrape+tone.tyre,0)
  assert.ok(mix(.76,.1).pressure<pressure&&tone.pressure>0&&tone.pressureHz<pressureHz)
  assert.equal(mix(.76,0,false,.72).pressure,0)
})

const counters=()=>({peaks:[] as number[],cancelled:0,started:0,stopped:0,targets:0,closed:0})

function withSound(run:(sound:RaceSound,page:{hidden:boolean},stats:ReturnType<typeof counters>)=>void,filter=true){
  // Exercise the envelope scheduling, without a speaker or a real browser.
  const stats=counters()
  const param=()=>({value:0,setValueAtTime(){},setTargetAtTime(){stats.targets++},exponentialRampToValueAtTime(){},
    linearRampToValueAtTime(v:number){stats.peaks.push(v)},cancelScheduledValues(){stats.cancelled++}})
  const node=()=>({gain:param(),frequency:param(),Q:param(),delayTime:param(),
    connect:(next:unknown)=>next,start(){stats.started++},stop(){stats.stopped++}})
  class Context {
    state='running';currentTime=0;sampleRate=44100
    createGain=node;createDelay=node;createBufferSource=node;createOscillator=node
    createBiquadFilter(){
      if(!filter)throw Error('filter unavailable')
      return node()
    }
    async close(){stats.closed++}
    createBuffer(){return {getChannelData:()=>new Float32Array(2)}}
  }
  const previous=Object.getOwnPropertyDescriptor(globalThis,'AudioContext')
  const previousDocument=Object.getOwnPropertyDescriptor(globalThis,'document')
  Object.defineProperty(globalThis,'AudioContext',{configurable:true,value:Context})
  try{
    const page={hidden:false}
    Object.defineProperty(globalThis,'document',{configurable:true,value:page})
    const sound=new RaceSound()
    sound.unlock()
    run(sound,page,stats)
  }finally{
    if(previousDocument)Object.defineProperty(globalThis,'document',previousDocument)
    else Reflect.deleteProperty(globalThis,'document')
    if(previous)Object.defineProperty(globalThis,'AudioContext',previous)
    else Reflect.deleteProperty(globalThis,'AudioContext')
  }
}

test('glancing contacts are quieter, pausing cancels tails and muting blocks new cues',()=>{
  withSound((sound,page,stats)=>{
    sound.update(45,0,0,0,false,false)
    sound.cue('hit',0)
    sound.cue('hit',.18)
    sound.cue('hit')
    sound.cue('hit',2)
    assert.deepEqual(stats.peaks,[.62*.18,.62,.62])
    sound.silence()
    assert.equal(stats.cancelled,3)
    sound.mute(true)
    sound.cue('boost')
    assert.equal(stats.peaks.length,3)
    sound.mute(false)
    page.hidden=true
    sound.cue('finish')
    assert.equal(stats.peaks.length,3)
    page.hidden=false
    sound.cue('finish')
    assert.equal(stats.peaks[3],.13)
  })
})

test('persistent sources run only during driving and are released on pause and mute',()=>{
  withSound((sound,page,stats)=>{
    const update=()=>sound.update(68,.8,1,.59,true,true,true,false,1.8)
    assert.equal(stats.started,0)
    sound.cue('click')
    assert.equal(stats.started-stats.stopped,0)
    update()
    assert.equal(stats.started-stats.stopped,5)
    const {targets}=stats
    for(let i=0;i<30;i++)update()
    assert.equal(stats.targets,targets)
    sound.silence()
    sound.silence()
    assert.equal(stats.started-stats.stopped,0)
    page.hidden=true
    update()
    assert.equal(stats.started-stats.stopped,0)
    page.hidden=false
    update()
    assert.equal(stats.started-stats.stopped,5)
    sound.mute(true)
    update()
    assert.equal(stats.started-stats.stopped,0)
    sound.mute(false)
    update()
    assert.equal(stats.started-stats.stopped,5)
    const before=stats.started
    sound.cue('boost')
    assert.equal(stats.started-before,2)
    sound.silence()
    assert.equal(stats.started,stats.stopped)
  })
})

test('a failed audio graph is closed and leaves subsequent driving frames unaffected',()=>{
  withSound((sound,_,stats)=>{
    for(let i=0;i<2;i++){
      sound.unlock()
      sound.update(45,0,0,0,false,false)
      sound.silence()
    }
    assert.equal(stats.closed,1)
  },false)
})
