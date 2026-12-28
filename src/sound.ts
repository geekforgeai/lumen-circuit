import {EngineTone} from './engine-tone.ts'

const harmonics=[1,2.02,3.004]

/** Local sound effects. The motor uses filtered engine harmonics mixed with tyre and wind noise. */
export class RaceSound {
  private context?: AudioContext
  private main!: GainNode
  private motor!: GainNode
  private wind!: GainNode
  private hiss!: GainNode
  private reflection!:GainNode
  private engine=new EngineTone()
  private motorHz!:AudioParam
  private windHz!:AudioParam
  private tyreHz!:AudioParam
  private cues=new Set<GainNode>()
  private tones: OscillatorNode[] = []
  private noise!:AudioBuffer
  private muted=false
  private disabled=false

  unlock(){
    if(this.disabled)return
    try{
      if(!this.context) this.setup()
      if(this.context?.state!=='running')void this.context?.resume().catch(()=>{})
    }catch{this.disabled=true;this.context=undefined}
  }
  private setup(){
    const c=this.context=new AudioContext()
    this.main=c.createGain()
    this.main.gain.value=this.muted?0:.55
    this.main.connect(c.destination)
    this.noise=c.createBuffer(1,c.sampleRate*2,c.sampleRate)
    const data=this.noise.getChannelData(0)
    for(let i=0;i<data.length;i++) data[i]=Math.random()*2-1
    const gain=()=>{
      const g=c.createGain();g.gain.value=0;g.connect(this.main);return g
    }
    const noise=(g:GainNode,hz:number,q:number,offset:number)=>{
      const s=c.createBufferSource(),b=c.createBiquadFilter()
      s.buffer=this.noise;s.loop=true;b.type='bandpass';b.frequency.value=hz;b.Q.value=q
      s.connect(b).connect(g);s.start(0,offset);return b.frequency
    }
    this.wind=gain();this.windHz=noise(this.wind,430,.65,0)
    this.hiss=gain();this.tyreHz=noise(this.hiss,1100,4.2,.63)
    this.motor=gain()
    // A single filtered early reflection for the covered part of the course.
    // Keep UI, countdown and finish cues dry.
    const wall=c.createBiquadFilter(),delay=c.createDelay(.1)
    wall.type='lowpass';wall.frequency.value=1900
    delay.delayTime.value=.072
    this.reflection=gain()
    this.motor.connect(wall);this.hiss.connect(wall);this.wind.connect(wall)
    wall.connect(delay).connect(this.reflection)
    const body=c.createBiquadFilter()
    body.type='lowpass';body.frequency.value=460;body.Q.value=.7
    this.motorHz=body.frequency
    body.connect(this.motor)
    for(const [i,t] of (['triangle','sawtooth','triangle'] as const).entries()){
      const tone=c.createOscillator(),g=c.createGain()
      tone.type=t;tone.frequency.value=36*harmonics[i];g.gain.value=[.54,.19,.105][i]
      tone.connect(g).connect(body)
      tone.start();this.tones.push(tone)
    }
  }
  mute(value:boolean){
    this.muted=value
    if(value)this.silence()
    if(this.context)this.main.gain.setTargetAtTime(value?0:.55,this.context.currentTime,.015)
  }
  silence(){
    this.engine.reset()
    if(!this.context)return
    const t=this.context.currentTime
    for(const g of [this.wind,this.motor,this.hiss,this.reflection])g.gain.setTargetAtTime(0,t,.027)
    // An already scheduled spray should not play over the pause or result UI.
    for(const {gain} of this.cues){
      const level=gain.value
      gain.cancelScheduledValues(t)
      gain.setValueAtTime(level,t)
      gain.setTargetAtTime(0,t,.009)
    }
    this.cues.clear()
  }
  update(speed:number,drift:number,boost:number,slip:number,wet:boolean,enclosed:boolean,throttle=true,airborne=false){
    if(!this.context||this.muted)return
    const t=this.context.currentTime
    const e=this.engine.update(t,speed,drift,boost,slip,wet,enclosed,throttle,airborne)
    for(let i=0;i<this.tones.length;i++)this.tones[i].frequency.setTargetAtTime(e.pitch*harmonics[i],t,.065)
    this.motor.gain.setTargetAtTime(e.motor,t,.04)
    this.motorHz.setTargetAtTime(e.cutoff,t,.054)
    this.wind.gain.setTargetAtTime(e.wind,t,.1)
    this.windHz.setTargetAtTime(e.windHz,t,.11)
    this.hiss.gain.setTargetAtTime(e.tyre,t,airborne?.018:.055)
    this.tyreHz.setTargetAtTime(e.tyreHz,t,.07)
    this.reflection.gain.setTargetAtTime(enclosed?.42:0,t,.09)
  }
  cue(event:'click'|'tick'|'go'|'hit'|'finish'|'boost'|'glow'|'single'|'double'|'combo'|'cut',strength=1){
    const c=this.context
    // A remote result may arrive while the race tab is in the background.
    if(!c||this.muted||globalThis.document?.hidden||event==='hit'&&!(strength>0))return
    const [a,b,duration,volume]={
      click:[630,420,.045,.081],tick:[550,550,.11,.15],go:[1080,1120,.34,.14],
      finish:[460,1450,.42,.13],glow:[780,1880,.2,.1],hit:[370,52,.25,.62],boost:[270,1560,.42,.26],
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
      src.start();src.stop(t+duration)
      // A quick low thump under the air release keeps the second jet audible at speed.
      if(jet){
        const punch=c.createOscillator(),body=c.createGain()
        punch.frequency.setValueAtTime(event==='single'?190:245,t)
        punch.frequency.exponentialRampToValueAtTime(68,t+.085)
        body.gain.setValueAtTime(event==='single'?.23:.36,t)
        body.gain.exponentialRampToValueAtTime(.001,t+.1)
        punch.connect(body).connect(g)
        punch.start();punch.stop(t+.1)
      }
    }else{
      const s=c.createOscillator()
      s.type='sine'
      s.frequency.setValueAtTime(a,t);s.frequency.exponentialRampToValueAtTime(b,t+duration)
      s.connect(g);s.onended=release;s.start();s.stop(t+duration)
    }
  }
}
