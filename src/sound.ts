/** Local sound effects. The motor uses filtered engine harmonics mixed with tyre and wind noise. */
export class RaceSound {
  private context?: AudioContext
  private main!: GainNode
  private motor!: GainNode
  private wind!: GainNode
  private hiss!: GainNode
  private reflection!:GainNode
  private gear=0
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
    const noise=(hz:number,q:number)=>{
      const g=gain(),s=c.createBufferSource(),b=c.createBiquadFilter()
      s.buffer=this.noise;s.loop=true;b.type='bandpass';b.frequency.value=hz;b.Q.value=q
      s.connect(b).connect(g);s.start();return g
    }
    this.wind=noise(430,.52)
    this.hiss=noise(1390,5.6)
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
    body.connect(this.motor)
    for(const [i,t] of (['triangle','sawtooth','triangle'] as const).entries()){
      const tone=c.createOscillator(),g=c.createGain()
      tone.type=t;g.gain.value=[.54,.19,.105][i]
      tone.connect(g).connect(body)
      tone.start();this.tones.push(tone)
    }
  }
  mute(value:boolean){
    this.muted=value
    if(this.context)this.main.gain.setTargetAtTime(value?0:.55,this.context.currentTime,.015)
  }
  silence(){
    if(!this.context)return
    for(const g of [this.wind,this.motor,this.hiss,this.reflection])g.gain.setTargetAtTime(0,this.context.currentTime,.027)
  }
  update(speed:number,drift:number,boost:number,slip:number,wet:boolean,enclosed:boolean){
    if(!this.context)return
    const t=this.context.currentTime,v=Math.abs(speed),load=Math.min(1,v/66)
    // Gear hysteresis avoids a repeated change of note at a steady speed.
    while(this.gear<5&&v>14*(this.gear+1)+2)this.gear++
    while(this.gear>0&&v<14*this.gear-1)this.gear--
    const pitch=36+load*58+(v-14*this.gear)*1.74+boost*11
    this.tones.forEach((o,i)=>o.frequency.setTargetAtTime(pitch*[1,2.02,3.004][i],t,.085))
    this.motor.gain.setTargetAtTime(.046+load*.107+boost*.018,t,.048)
    this.wind.gain.setTargetAtTime((enclosed?.17:.24)*load*load,t,.12)
    const scrub=Math.min(1,Math.max(Math.abs(drift),Math.abs(slip)*.64))
    this.hiss.gain.setTargetAtTime(((wet?.32:.42)*scrub+(wet?.14*load:0))*Math.min(v/23,1),t,.055)
    this.reflection.gain.setTargetAtTime(enclosed?.42:0,t,.09)
  }
  cue(event:'click'|'tick'|'go'|'hit'|'finish'|'boost'|'glow'|'single'|'double'|'combo'|'cut'){
    const c=this.context
    if(!c||this.muted)return
    const [a,b,duration,level]={
      click:[630,420,.045,.081],tick:[550,550,.11,.15],go:[1080,1120,.34,.14],
      finish:[460,1450,.42,.13],glow:[780,1880,.2,.1],hit:[370,52,.25,.62],boost:[220,1950,.42,.28],
      single:[1380,420,.19,.31],double:[2480,310,.25,.36],combo:[720,3500,.36,.35],cut:[4300,950,.115,.24]
    }[event]
    const t=c.currentTime
    const g=c.createGain()
    const jet=event==='single'||event==='double'||event==='combo'
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(level,t+.009)
    if(jet||event==='cut')g.gain.linearRampToValueAtTime(level*.54,t+duration*.39)
    g.gain.exponentialRampToValueAtTime(.0001,t+duration)
    g.connect(this.main)
    if(event==='hit'||event==='boost'||jet||event==='cut'){
      const src=c.createBufferSource(),f=c.createBiquadFilter()
      src.buffer=this.noise
      f.type=jet||event==='cut'?'bandpass':'lowpass'
      f.frequency.setValueAtTime(a,t)
      f.frequency.exponentialRampToValueAtTime(b,t+duration*(jet||event==='cut'?.53:1))
      src.connect(f).connect(g)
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
      s.connect(g);s.start();s.stop(t+duration)
    }
  }
}
