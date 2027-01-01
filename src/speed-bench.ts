import type {createDrive, DriveInput, Track} from './drive'
import type {TrialPad} from './training-course'
import {autoSpray,keyLabel} from './bindings'

function trialRight(touch:boolean){
  return touch?'右转':keyLabel('right',true).includes('→')?'→':keyLabel('right')
}
export function trialTip(benchOn:TrialPad,touch:boolean){
  const right=trialRight(touch)
  const left=touch?'左转':keyLabel('left',true).includes('←')?'←':keyLabel('left')
  const drift=touch?'漂移':keyLabel('drift')
  const jet=autoSpray()?'自动小喷':touch?'出弯点小喷':'出弯点 '+keyLabel('throttle',true)+' 小喷'
  const start=benchOn==='hairpin'?'建议 180–240 km/h，长按 ':benchOn?'测普通弯转角，同按 ':'首弯起漂，同按 '
  return '<p>'+start+right+' + '+drift+'。<br>松 '+drift+' 续漂，轻点 '+left+' 修线，按住回正。<br>'+jet+'　·　自动油门<br>1 霜峰　2 开阔场　3 雾都　4 窄弯 12m</p>'
}

// Only attached during a non-scoring speed trial.
export function createSpeedBench(parent:HTMLElement, benchOn:Exclude<TrialPad,false>, touch:boolean,
    retry:(speed:number)=>void,jumpTo:(key:string)=>void){
  const benchSpeeds=[60,90,120,180,200,240]
  let attempt=0,peakTurn=0,peakAcross=0,peakForward=0,uturn=0,minKph=0
  let travelTurn=0,firstLift=''
  const bench=document.createElement('div')
  bench.id="speedBench"
  bench.style.cssText="display:none;position:absolute;top:15%;left:50%;transform:translateX(-50%);z-index:14;background:#041831e6;padding:5px 8px;border:1px solid #36c3edaa;border-radius:10px;color:white;text-align:center;font:bold clamp(11px,1.8vh,15px) Arial,sans-serif;white-space:nowrap;box-shadow:0 4px 22px #011b3433;width:max-content;max-width:min(94vw,max(265px,44vw));box-sizing:border-box"
  const buttons=benchSpeeds.map((v,i)=>{
    const b=document.createElement('button')
    b.type="button"
    b.textContent=String(v)
    b.title='以 '+v+' km/h 重试'
    b.style.cssText="display:inline-block;font:bold 1.1em Arial;margin:0 2px;min-width:2.65em;padding:5px 3px;border:1px solid #55e7fa70;border-radius:5px;touch-action:manipulation;cursor:pointer"
    b.onclick=()=>{retry(v);b.blur()}
    bench.appendChild(b)
    return b
  })
  const note=document.createElement('div')
  note.style.cssText='margin-top:4px;color:#eaf7ff;font-variant-numeric:tabular-nums;display:flex;flex-wrap:wrap;gap:2px 10px;justify-content:center'
  const velocity=document.createElement('span'),extent=document.createElement('span')
  bench.appendChild(note)
  parent.appendChild(bench)

  function reset(chosenSpeed:number){
    peakTurn=peakAcross=peakForward=uturn=travelTurn=attempt=0
    firstLift=''
    minKph=chosenSpeed
    bench.style.display='block'
    buttons.forEach((b,i)=>{
      b.style.backgroundColor=benchSpeeds[i]===chosenSpeed?'#ffee45':'#0a385d'
      b.style.color=benchSpeeds[i]===chosenSpeed?'#05233b':'#cefaff'
    })
    const key=touch?'漂移':keyLabel('drift')
    const right=trialRight(touch)
    const tip=document.createElement('span')
    tip.style.width='100%'
    tip.textContent=benchOn==='hairpin'?'长按 '+right+' + '+key+' · 12 米窄弯':right+' + '+key+' 起漂 · 松 '+key+' 看转角'
    note.replaceChildren(tip)
    for(const [key,label] of [['1','霜峰天路'],['2','开阔场'],['3','雾都叠环'],['4','窄弯 12m']]){
      if((key==='2'&&benchOn===true)||(key==='4'&&benchOn==='hairpin'))continue
      const jump=document.createElement('button')
      jump.type='button'
      jump.textContent=key+' '+label
      jump.style.cssText='font:inherit;background:none;color:#75eaff;border:0;padding:3px 4px;cursor:pointer'
      jump.onclick=()=>jumpTo(key)
      note.append(jump)
    }
  }
  function sample(d:ReturnType<typeof createDrive>,track:Track,current:DriveInput){
    if(attempt<0)return
    // Remember the last fully held frame, before inertia on release.
    if(!current.drift && !firstLift && attempt>0)
      firstLift='松键 '+(attempt/60).toFixed(2)+'s · '+travelTurn.toFixed(1)+'°'
    // Measure actual travel in the start frame, including when
    // the circuit tangent changes by 180° around the guardrails.
    if(!d.hit){
      minKph=Math.min(minKph,Math.abs(d.speed)*3.6)
      const p=benchOn==='hairpin'?track.sample(d.s):undefined
      const angle=d.travelYaw+(p?Math.atan2(p.tx,-p.tz):0)
      travelTurn=Math.abs(Math.atan2(Math.sin(angle),Math.cos(angle)))*180/Math.PI
      peakTurn=Math.max(peakTurn,travelTurn)
      if(!uturn)peakAcross=Math.max(peakAcross,Math.abs(p?p.x-p.tz*d.offset:d.offset))
      if(!uturn)peakForward=Math.max(peakForward,(p?-p.z-p.tx*d.offset:d.s)-160)
    }
    attempt++
    const done=d.hit || d.brushing || attempt===180
    if(!uturn && peakTurn>=179.5)uturn=attempt
    const phase=current.steer*d.drift<0?'反打':d.sliding?'收紧':d.coastingDrift?(current.steer?'续漂':'滑行'):'回正'
    const info=d.hit?'碰壁':d.brushing?'轻擦':uturn?'掉头 '+(uturn/60).toFixed(2)+' s':done?'峰值 '+peakTurn.toFixed(1)+'°':phase+' '+travelTurn.toFixed(1)+'°'
    if(attempt===1)note.replaceChildren(velocity,extent)
    velocity.textContent=info+' · 最低 '+Math.round(minKph)+' km/h'
    extent.textContent=benchOn===true && firstLift ? firstLift : '横移 '+peakAcross.toFixed(1)+'m · 前冲 '+peakForward.toFixed(1)+'m'
    if(done)attempt=-1
  }
  return {reset,sample,show:(visible:boolean)=>{bench.style.display=visible?'block':'none'},dispose:()=>bench.remove()}
}
