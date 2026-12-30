import {EngineTone} from './engine-tone.ts'

const harmonics=[1,2.012,3.006]

/** Local sound effects. The motor uses filtered engine harmonics mixed with tyre and wind noise. */
export class RaceSound {
  private context?: AudioContext
  private main!: GainNode
  get effectsBus(){return this.context?this.main:undefined}
  private motor!: GainNode
  private exhaust!:GainNode
  private wind!: GainNode
  private hiss!: GainNode
  private scrape!:GainNode
  private pressure!:GainNode
  private pressureHz!:AudioParam
  private reflection!:GainNode
  private engine=new EngineTone()
  private motorHz!:AudioParam
  private windHz!:AudioParam
  private tyreHz!:AudioParam
  private cues=new Set<GainNode>()
  private tones: OscillatorNode[] = []
  private noiseSources:AudioBufferSourceNode[]=[]
  private lastControl=-Infinity
  private noise!:AudioBuffer
  private muted=false
  private level=.55
  private disabled=false

  unlock(){
    if(this.disabled)return
    try{
      if(!this.context) this.setup()
      if(this.context?.state!=='running')void this.context?.resume().catch(()=>{})
      return this.context
    }catch{this.disable()}
  }
  private disable(){
    this.disabled=true
    void this.context?.close?.().catch(()=>{})
    this.context=undefined
  }
  private setup(){
    const c=this.context=new AudioContext()
    this.main=c.createGain()
    this.main.gain.value=this.muted?0:this.level
    this.main.connect(c.destination)
    this.noise=c.createBuffer(1,c.sampleRate*2,c.sampleRate)
    const data=this.noise.getChannelData(0)
    for(let i=0;i<data.length;i++) data[i]=Math.random()*2-1
  }
  // Menus, results and paused races need no running loop sources.
  private startMotor(c:AudioContext){
    const gain=()=>{
      const g=c.createGain();g.gain.value=0;g.connect(this.main);return g
    }
    const noise=(offset:number)=>{
      const s=c.createBufferSource()
      s.buffer=this.noise;s.loop=true;s.start(c.currentTime,offset)
      this.noiseSources.push(s)
      return s
    }
    const band=(s:AudioBufferSourceNode,g:GainNode,hz:number,q:number)=>{
      const b=c.createBiquadFilter()
      b.type='bandpass';b.frequency.value=hz;b.Q.value=q
      s.connect(b).connect(g);return b.frequency
    }
    const air=noise(0),road=noise(.63)
    this.wind=gain();this.windHz=band(air,this.wind,430,.65)
    this.pressure=gain();this.pressureHz=band(air,this.pressure,1150,1.25)
    this.hiss=gain();this.tyreHz=band(road,this.hiss,1100,6.5)
    this.scrape=gain();band(road,this.scrape,390,.8)
    this.motor=gain()
    // A single filtered early reflection for the covered part of the course.
    // Keep UI, countdown and finish cues dry.
    const wall=c.createBiquadFilter(),delay=c.createDelay(.1)
    wall.type='lowpass';wall.frequency.value=1900
    delay.delayTime.value=.072
    this.reflection=gain()
    this.motor.connect(wall);this.hiss.connect(wall);this.wind.connect(wall)
    this.scrape.connect(wall);this.pressure.connect(wall)
    wall.connect(delay).connect(this.reflection)
    const body=c.createBiquadFilter()
    body.type='lowpass';body.frequency.value=460;body.Q.value=.7
    this.motorHz=body.frequency
    body.connect(this.motor)
    this.exhaust=c.createGain()
    this.exhaust.connect(body)
    for(const [i,t] of (['triangle','sawtooth','triangle'] as const).entries()){
      const tone=c.createOscillator(),g=c.createGain()
      tone.type=t;tone.frequency.value=this.engine.pitch*harmonics[i];g.gain.value=[.53,.22,.145][i]
      tone.connect(g).connect(i?this.exhaust:body)
      tone.start(c.currentTime);this.tones.push(tone)
    }
  }
  mute(value:boolean,volume=100){
    this.level=.55*volume/100
    this.muted=value||this.level===0
    if(this.muted)this.silence()
    if(this.context)this.main.gain.setTargetAtTime(this.muted?0:this.level,this.context.currentTime,.015)
  }
  silence(){
    this.engine.reset()
    this.lastControl=-Infinity
    if(!this.context)return
    const t=this.context.currentTime
    if(this.tones.length){
      for(const g of [this.wind,this.motor,this.hiss,this.scrape,this.pressure,this.reflection]){
        g.gain.setTargetAtTime(0,t,.017)
      }
      for(const source of [...this.tones,...this.noiseSources])source.stop(t+.105)
      this.tones.length=this.noiseSources.length=0
    }
    // An already scheduled spray should not play over the pause or result UI.
    for(const {gain} of this.cues){
      const level=gain.value
      gain.cancelScheduledValues(t)
      gain.setValueAtTime(level,t)
      gain.setTargetAtTime(0,t,.009)
    }
    this.cues.clear()
  }
  update(speed:number,drift:number,boost:number,slip:number,wet:boolean,enclosed:boolean,throttle=true,airborne=false,nitro=0){
    const c=this.context
    if(!c||this.muted||globalThis.document?.hidden)return
    const t=c.currentTime
    // Don't enqueue duplicate automation for 90/120 Hz displays or a
    // suspended audio clock. Ramps interpolate between control samples.
    if(t-this.lastControl<.012)return
    this.lastControl=t
    const e=this.engine.update(t,speed,drift,boost,slip,wet,enclosed,throttle,airborne,nitro)
    if(!this.tones.length){
      // A limited WebView may allow UI tones but reject a filter or delay.
      // Never let optional audio interrupt the simulation.
      try{this.startMotor(c)}catch{this.disable();return}
    }
    for(let i=0;i<this.tones.length;i++)this.tones[i].frequency.setTargetAtTime(e.pitch*harmonics[i],t,.041)
    this.motor.gain.setTargetAtTime(e.motor,t,.03)
    this.exhaust.gain.setTargetAtTime(e.exhaust,t,.025)
    this.motorHz.setTargetAtTime(e.cutoff,t,.039)
    this.wind.gain.setTargetAtTime(e.wind,t,.1)
    this.windHz.setTargetAtTime(e.windHz,t,.11)
    this.pressure.gain.setTargetAtTime(e.pressure,t,.065)
    this.pressureHz.setTargetAtTime(e.pressureHz,t,.06)
    this.scrape.gain.setTargetAtTime(e.scrape,t,airborne?.012:.027)
    this.hiss.gain.setTargetAtTime(e.tyre,t,airborne?.012:.052)
    this.tyreHz.setTargetAtTime(e.tyreHz,t,.048)
    this.reflection.gain.setTargetAtTime(enclosed?.42:0,t,.09)
  }
  cue(event:'click'|'tick'|'go'|'hit'|'finish'|'boost'|'glow'|'single'|'double'|'combo'|'cut',strength=1){
    const c=this.context
    // A remote result may arrive while the race tab is in the background.
    if(!c||this.muted||globalThis.document?.hidden||event==='hit'&&!(strength>0))return
    const [a,b,duration,volume]={
      click:[630,420,.045,.081],tick:[550,550,.11,.15],go:[1080,1120,.34,.14],
      finish:[460,1450,.42,.13],glow:[780,1880,.2,.1],hit:[370,52,.25,.62],boost:[420,2450,.47,.31],
      single:[1380,420,.19,.31],double:[2090,310,.25,.34],combo:[720,2480,.36,.32],cut:[2860,870,.115,.21]
    }[event]
    const level=event==='hit'?volume*Math.min(strength,1):volume
    const t=c.currentTime
    const g=c.createGain()
    const jet=event==='single'||event==='double'||event==='combo'
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(level,t+.009)
    if(jet||event==='cut'||event==='boost')g.gain.linearRampToValueAtTime(level*.54,t+duration*.39)
    g.gain.exponentialRampToValueAtTime(.0001,t+duration)
    g.connect(this.main)
    this.cues.add(g)
    const release=()=>this.cues.delete(g)
    if(event==='hit'||event==='boost'||jet||event==='cut'){
      const src=c.createBufferSource(),f=c.createBiquadFilter()
      src.buffer=this.noise
      f.type=jet||event==='cut'?'bandpass':'lowpass'
      f.frequency.setValueAtTime(a,t)
      f.frequency.exponentialRampToValueAtTime(b,t+duration*(jet||event==='cut'?.53:1))
      src.connect(f).connect(g)
      src.onended=release
      src.start(t);src.stop(t+duration)
      // The tank ignites with a deeper, longer thump than the two short jets.
      if(jet||event==='boost'){
        const punch=c.createOscillator(),body=c.createGain()
        const tank=event==='boost',tail=tank?.17:.1
        punch.frequency.setValueAtTime(tank?175:event==='single'?190:245,t)
        punch.frequency.exponentialRampToValueAtTime(tank?54:68,t+tail*.85)
        body.gain.setValueAtTime(tank?.54:event==='single'?.23:.36,t)
        body.gain.exponentialRampToValueAtTime(.001,t+tail)
        punch.connect(body).connect(g)
        punch.start(t);punch.stop(t+tail)
      }
    }else{
      const s=c.createOscillator()
      s.type='sine'
      s.frequency.setValueAtTime(a,t);s.frequency.exponentialRampToValueAtTime(b,t+duration)
      s.connect(g);s.onended=release;s.start(t);s.stop(t+duration)
    }
  }
}
