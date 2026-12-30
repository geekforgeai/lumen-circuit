export type Mix={music:boolean,effects:boolean,musicVolume:number,effectsVolume:number}
type Track='lobby'|'race'
type Scene=Track|'grid'|'paused'|'preview'
type Voice={track:Track,source:AudioBufferSourceNode,envelope:GainNode,started:number}

// Migrate an existing all-sound mute without unexpectedly starting music.
export function readMix(saved:Partial<Mix>|undefined,muted=false):Mix{
  const level=(n:unknown,fallback:number)=>typeof n==='number'&&Number.isFinite(n)?
    Math.max(0,Math.min(100,Math.round(n))):fallback
  return {
    music:typeof saved?.music==='boolean'?saved.music:!muted,
    effects:typeof saved?.effects==='boolean'?saved.effects:!muted,
    musicVolume:level(saved?.musicVolume,40),effectsVolume:level(saved?.effectsVolume,100)
  }
}

// Both masters are about -19 dBFS RMS. The race bed is quieter than the
// lobby, with a little extra space for the tyres and sustained jets.
export function bedGain(scene:Scene,drift:boolean,boost:boolean){
  if(scene==='lobby')return .56
  if(scene==='paused')return 0
  if(scene==='grid')return .10
  if(scene==='preview')return .20
  return .20*(drift&&boost?.48:drift?.58:boost?.68:1)
}

export async function decode(ctx:BaseAudioContext,url:string){
  let bytes:ArrayBuffer
  if(url.startsWith('data:')){
    // The portable file and LAN package are self-contained even on file://.
    const raw=atob(url.slice(url.indexOf(',')+1))
    const data=new Uint8Array(raw.length)
    for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i)
    bytes=data.buffer
  }else{
    const response=await fetch(url,{mode:'same-origin'})
    if(!response.ok)throw Error('Music unavailable')
    bytes=await response.arrayBuffer()
  }
  return ctx.decodeAudioData(bytes)
}

// One context shared with RaceSound, independent master gains. Decode on
// demand. A late load must never restore the previous scene or unmute a tab.
export class Soundtrack {
  private ctx?:AudioContext
  private master?:GainNode
  private scene:Scene='lobby'
  private hidden=false
  private mix=readMix(undefined)
  private buffers=new Map<Track,AudioBuffer>()
  private loading=new Set<Track>()
  private voice?:Voice
  private tails=new Map<Track,Voice&{stopAt:number}>()
  // A null playhead means a new race, even if the previous one is fading.
  private offset:Record<Track,number|null>={lobby:0,race:null}
  private duck=0
  private level=-1
  private urls:Record<Track,string>
  private load:typeof decode
  constructor(urls:Record<Track,string>,load=decode){
    this.urls=urls
    this.load=load
  }

  connect(ctx:AudioContext|undefined){
    if(!ctx||ctx.state==='closed'||this.ctx===ctx)return
    const master=ctx.createGain()
    master.gain.value=0
    master.connect(ctx.destination)
    this.ctx=ctx
    this.master=master
    this.sync()
  }
  configure(mix:Mix){
    this.mix={...mix}
    this.sync()
  }
  retry(){
    if(!this.voice)this.sync()
  }
  background(hidden:boolean){
    if(this.hidden===hidden)return
    this.hidden=hidden
    this.sync()
  }
  setScene(scene:Scene){
    if(scene===this.scene)return
    if(scene==='lobby')this.offset.race=null
    this.scene=scene
    this.duck=0
    this.sync()
  }
  driving(drift:boolean,boost:boolean){
    const duck=Number(drift)+2*Number(boost)
    if(duck===this.duck||this.scene!=='race')return
    this.duck=duck
    this.balance()
  }
  private balance(){
    if(!this.voice||!this.ctx)return
    const audible=this.mix.effects&&this.mix.effectsVolume>0
    const level=bedGain(this.scene,audible&&!!(this.duck&1),audible&&!!(this.duck&2))
    if(level===this.level)return
    const attack=level<this.level
    this.voice.envelope.gain.setTargetAtTime(level,this.ctx.currentTime,attack?.042:.155)
    this.level=level
  }
  private sync(){
    const c=this.ctx,master=this.master
    if(!c||!master||c.state==='closed')return
    const {music,musicVolume}=this.mix
    const track=this.scene==='lobby'?'lobby':'race'
    const active=!this.hidden&&music&&musicVolume>0
    const playing=active&&this.scene!=='paused'
    master.gain.setTargetAtTime(active?musicVolume/100:0,c.currentTime,this.hidden?.005:.022)
    const old=this.voice
    if(old&&(!playing||old.track!==track)){
      const now=c.currentTime
      const seconds=old.source.buffer!.duration
      // Continue a paused lap or a muted menu on the same beat. Begin a
      // fresh race from its opening riff after leaving the previous event.
      this.offset[old.track]=old.track==='race'&&track==='lobby'?null:(now-old.started)%seconds
      const fade=active?.13:.017
      old.envelope.gain.setTargetAtTime(0,now,fade)
      const stopAt=now+fade*7
      this.tails.set(old.track,{...old,stopAt})
      old.source.stop(stopAt)
      this.voice=undefined
      this.level=-1
    }
    if(!playing)return
    if(this.voice){this.balance();return}
    const buffer=this.buffers.get(track)
    if(!buffer){
      if(this.loading.has(track))return
      this.loading.add(track)
      void this.load(c,this.urls[track]).then(result=>{
        this.loading.delete(track)
        this.buffers.set(track,result)
        this.sync()
      }).catch(()=>{
        // A failed music download must not block racing or the SFX bus.
        // Retry on reconnection or the next scene/setting change.
        this.loading.delete(track)
      })
      return
    }
    const source=c.createBufferSource(),envelope=c.createGain()
    // Use the decoded sample clock, never a timer or the media ended event.
    source.buffer=buffer
    source.loop=true
    envelope.gain.value=0
    source.connect(envelope)
    envelope.connect(master)
    source.onended=()=>{
      if(this.tails.get(track)?.source===source)this.tails.delete(track)
      source.disconnect()
      envelope.disconnect()
    }
    let offset=this.offset[track]
    const now=c.currentTime
    const tail=this.tails.get(track)
    if(tail&&tail.stopAt>now){
      if(offset===null){
        // A quick rematch starts at the opening. Silence the old beat
        // before the new one becomes audible, with a short anti-click ramp.
        tail.envelope.gain.setTargetAtTime(0,now,.005)
        tail.source.stop(Math.min(tail.stopAt,now+.035))
      }else{
        // Resuming inside the fade must not replay the last beat over itself.
        offset=(now-tail.started)%buffer.duration
        envelope.gain.value=tail.envelope.gain.value
        tail.source.stop(now)
      }
      this.tails.delete(track)
    }
    offset??=0
    source.start(now,offset)
    this.voice={track,source,envelope,started:now-offset}
    this.balance()
  }
}
