import type {Tile,View} from './mahjong.ts'
import {decode} from './music.ts'

// The game's existing bus owns unlock, mute and volume. There is never a
// second AudioContext, microphone, speech service or extra timer on the table.
let effects:()=>GainNode|undefined=()=>undefined
export function bindMahjongAudio(output:typeof effects){effects=output}

// [offset, duration] in seconds, with quiet handles either side of each
// performance. Keep the sprite out of the startup fetch/decoding path.
const calls={
  换三张:[0,1.05],定缺:[1.13,.92],碰:[2.13,.47],杠:[2.68,.44],
  胡:[3.2,.77],自摸:[4.05,.77],杠上花:[4.9,1.01],杠上炮:[5.99,.98],
  抢杠胡:[7.05,1],一炮多响:[8.13,1.12],流局:[9.33,1.16],要得:[10.57,.66]
} as const
type Call=keyof typeof calls
type Cue=Call|'选牌'|'摸牌'|'打牌'|'整牌'
const wins=['杠上花','杠上炮','抢杠胡','自摸'] as const
type Clip=readonly [offset:number,length:number]
// 27 evenly spaced calls in tile order (萬, 筒, 条) followed by table chat.
// Only the three recorded lines can be spoken, never arbitrary network text.
const chat=new Map<string,Clip>([
  ['要得！',[18.9,.96]],['慢慢来',[19.93,.96]],['巴适得板！',[20.96,1.14]]
])
function sprite(load:()=>Promise<{default:string}>){
  const cache=new WeakMap<BaseAudioContext,{audio:Promise<AudioBuffer>,retryAt:number}>()
  return (c:BaseAudioContext)=>{
    const cached=cache.get(c)
    if(cached&&c.currentTime<cached.retryAt)return cached.audio
    const audio=load().then(asset=>decode(c,asset.default))
    const clip={audio,retryAt:Infinity}
    cache.set(c,clip)
    // A failed fetch shouldn't generate one request for every subsequent call.
    void audio.catch(()=>{clip.retryAt=c.currentTime+30})
    return audio
  }
}
const events=sprite(()=>import('./assets/mahjong-voice.mp3'))
const reports=sprite(()=>import('./assets/mahjong-calls.mp3'))

// last persists after a pass. Robbing a kong can also add a tile to a river.
// Require the player's actual discard in the immediately following frame.
export function discardedTile(old:View|undefined,v:View):Tile|undefined{
  const last=v.last
  if(!old||old.phase!=='play'||v.rev!==old.rev+1||v.phase==='over'||
    last?.kind!=='discard'||last.seat!==old.turn)return
  const river=v.players[last.seat].discards
  if(river.length===old.players[last.seat].discards.length+1&&river.at(-1)===last.tile)
    return last.tile
}

// Compare public outcomes, never a pending claim or a scrolling log line.
// In particular a proposed add-kong can still be robbed by other players.
export function tableSounds(old:View|undefined,v:View):Cue[]{
  if(!old)return v.phase==='exchange'&&v.rev===0?['换三张']:[]
  if(v.rev<=old.rev)return []
  if(v.phase==='ding'&&old.phase==='exchange')return ['定缺']
  if(old.phase==='ding'&&v.phase==='play')return ['整牌']
  const winners=v.players.filter((p,i)=>p.won&&!old.players[i].won)
  if(winners.length>1)return ['一炮多响']
  if(winners.length)return [wins.find(title=>winners[0].result.includes(title))??'胡']
  for(const [i,p] of v.players.entries()){
    const meld=p.melds.find((m,j)=>m.type!==old.players[i].melds[j]?.type)
    if(meld)return [meld.type==='pong'?'碰':'杠']
  }
  const sounds:Cue[]=[]
  if(v.players.some((p,i)=>p.discards.length>old.players[i].discards.length))sounds.push('打牌')
  if(v.phase==='over'&&old.phase!=='over')sounds.push('流局')
  else if(v.left<old.left)sounds.push('摸牌')
  return sounds
}

// Three short, reusable mono samples. A felt-covered table damps the low
// impact, while tile edges produce bright inharmonic clicks. A low-passed
// noise envelope approximates sliding a tile along the cloth.
type Material='felt'|'edge'|'slide'
const samples=new WeakMap<BaseAudioContext,Map<Material,AudioBuffer>>()
function material(c:BaseAudioContext,kind:Material){
  let bank=samples.get(c)
  if(!bank)samples.set(c,bank=new Map())
  const cached=bank.get(kind)
  if(cached)return cached
  const slide=kind==='slide',edge=kind==='edge'
  const b=c.createBuffer(1,Math.ceil(c.sampleRate*(slide?.145:.105)),c.sampleRate)
  const x=b.getChannelData(0)
  const modes=edge?[890,1460,2510,4340]:[172,468,983,1680]
  let low=0,body=0
  for(let i=0;i<x.length;i++){
    const t=i/c.sampleRate,n=Math.random()*2-1
    low+=.22*(n-low)
    body+=.046*(low-body)
    if(slide){
      x[i]=(low-body)*Math.sin(Math.PI*i/x.length)**1.6*(.46+.18*Math.sin(112*t))
    }else{
      const angle=2*Math.PI*t
      const ring=.24*Math.sin(angle*modes[0])+.21*Math.sin(angle*modes[1])+
        .17*Math.sin(angle*modes[2])+.12*Math.sin(angle*modes[3])
      x[i]=Math.min(1,t*4300)*(ring*Math.exp(-t*(edge?176:98))+
        (.29*n+.51*low)*Math.exp(-212*t)+.29*body*Math.exp(-53*t))
    }
  }
  bank.set(kind,b)
  return b
}

const voiceKey='lumen.mahjong.voice'
function preference(){
  try{return localStorage.getItem(voiceKey)!=='off'}catch{return true}
}

export function createMahjongAudio(){
  let previous:View|undefined,session=-1,disposed=false,voice=preference()
  let needsOpening=false
  let speaking:{node:AudioBufferSourceNode,gain:GainNode}|undefined,request=0
  const active=new Set<AudioBufferSourceNode>()
  function hush(){
    request++
    if(speaking){
      const {node,gain}=speaking,now=node.context.currentTime
      gain.gain.setTargetAtTime(0,now,.004)
      node.stop(now+.022)
      speaking=undefined
    }
  }
  function stop(){
    hush()
    for(const s of active)s.stop()
    active.clear()
  }
  function background(){if(document.hidden)stop()}
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',background)

  function play(bus:GainNode,buffer:AudioBuffer,gain:number,delay:number,rate=1,start=0,length=buffer.duration){
    const c=bus.context,s=c.createBufferSource(),g=c.createGain()
    g.gain.value=gain
    s.playbackRate.value=rate
    s.buffer=buffer
    s.connect(g).connect(bus)
    s.onended=()=>{
      if(speaking?.node===s)speaking=undefined
      active.delete(s);s.disconnect();g.disconnect()
    }
    s.start(c.currentTime+delay,start,length)
    active.add(s)
    return {node:s,gain:g}
  }
  function output(){
    const bus=effects()
    if(!disposed&&bus&&bus.context.state==='running'&&bus.gain.value>=.0001&&!globalThis.document?.hidden)return bus
  }
  async function announce(bus:GainNode,load:typeof events,[offset,length]:Clip,wait=.03){
    hush()
    const c=bus.context,id=request,at=c.currentTime
    const buffer=await load(c)
    if(id!==request||output()!==bus||c.currentTime-at>.8)return
    const delay=Math.max(0,at+wait-c.currentTime)
    speaking=play(bus,buffer,1,delay,1,offset,length)
  }
  function sound(cue:Cue,discard?:Tile){
    const bus=output()
    if(!bus)return
    const tap=(kind:Material,level:number,at=0,pitch=1)=>
      play(bus,material(bus.context,kind),level,at,pitch*(.945+Math.random()*.11))
    switch(cue){
      case '选牌':tap('edge',.32,0,1.13);return
      case '摸牌':tap('slide',.24,.104);tap('edge',.21,.175,.88);return
      case '打牌':
        tap('felt',.83);tap('edge',.54,.008);tap('felt',.26,.034,1.16)
        if(voice&&discard!==undefined)void announce(bus,reports,[discard*.7,.63]).catch(()=>{})
        return
      case '整牌':
        tap('slide',.3);tap('edge',.32,.042);tap('edge',.28,.078)
        if(voice)void reports(bus.context) // warm at the start of play
        return
      case '换三张':
        for(let i=0;i<16;i++){
          const at=i*.027+Math.random()*.021
          if(i%4===0)tap('slide',.28,at,.68)
          tap(i%3?'edge':'felt',.19+Math.random()*.25,at,.72+Math.random()*.5)
        }
        break
      case '定缺':tap('slide',.37);tap('edge',.36,.09);tap('felt',.56,.13);break
      case '碰':case '杠':
        tap('felt',.84,0,cue==='杠'?.77:1)
        for(let i=0;i<(cue==='杠'?4:3);i++)tap('edge',.52-i*.054,.015+i*.044)
        break
      case '流局':tap('slide',.42,0,.62);break
      case '要得':break
      default:
        tap('slide',.38,0,.74)
        for(let i=0;i<7;i++)tap(i%2?'edge':'felt',.58-i*.036,.044+i*.014,.88+i*.062)
    }
    if(voice)void announce(bus,events,calls[cue],cue==='换三张'?.22:.03).catch(()=>{})
  }
  return {
    get voice(){return voice},
    setVoice(on:boolean){
      if(disposed)return
      voice=on
      try{localStorage.setItem(voiceKey,voice?'on':'off')}catch{/* Private browsing */}
      if(voice)sound('要得')
      else hush()
    },
    // A direct #mahjong link can deal before the browser permits audio.
    // Resume only on this hand's first interaction, never on a later turn.
    gesture(){
      if(!needsOpening||disposed||effects()?.context.state!=='running')return
      needsOpening=false
      sound('换三张')
    },
    pick(){sound('选牌')},
    say(text:string){
      const clip=chat.get(text),bus=output()
      if(voice&&clip&&bus)void announce(bus,reports,clip).catch(()=>{})
    },
    update(v:View,id:number){
      if(disposed||id<session)return
      if(id!==session){stop();session=id;previous=undefined;needsOpening=false}
      if(previous&&v.rev<=previous.rev)return
      const cues=tableSounds(previous,v)
      const discard=discardedTile(previous,v)
      previous=v
      if(v.phase!=='exchange')needsOpening=false
      for(const cue of cues){
        if(cue==='换三张'&&effects()?.context.state!=='running')needsOpening=true
        else sound(cue,discard)
      }
    },
    dispose(){
      disposed=true
      stop()
      if(typeof document!=='undefined')document.removeEventListener('visibilitychange',background)
    }
  }
}
