import type {createDrive,DriveInput} from '../src/drive.ts'
import type {createCourse} from '../src/harbor.ts'
import {createLapDriver} from './lapDriver.ts'
import {createRhythmDriver} from './rhythmDriver.ts'
import {createSwitchDriver} from './switchDriver.ts'
import {createSideDriver} from './sideDriver.ts'
import {clock} from '../src/hud.ts'

type Drive=ReturnType<typeof createDrive>
const toDegrees=180/Math.PI
function signed(value:number){
  const rounded=Math.round(value*10)/10
  return (rounded>0?'+':'')+rounded.toFixed(1)
}

// Diagnostics for the local Vite preview only. The keyboard variant adds
// throttle so that browsers supporting just one held direction can be tested.
export function roadTest(track:ReturnType<typeof createCourse>, kind:'lap'|'keys'|'rhythm'|'switch'|'side'){
  const drivers={lap:createLapDriver,rhythm:createRhythmDriver,switch:createSwitchDriver,side:createSideDriver}
  const input=kind==='keys'
    ? (_d:Drive,keys:DriveInput)=>({...keys,throttle:!keys.brake})
    : drivers[kind](track)
  const label={lap:'单圈按键测试',rhythm:'连漂试车',switch:'左右换向试车',side:'高速侧身试车',keys:'键盘试车 · 自动油门'}[kind]
  let bufferedDoubles=0, awaitingSecond=false
  let chains=0,previousChain=0
  let steps=0, cuts=0, dual=0, combos=0, hits=0, mini=0, lastHit=0, lastCut=0
  let cutDoubles=0, lastCombined=0, speed=0, lastJet=-999
  let linkJets=0, maxSlip=0
  const gains:number[]=[]
  const bends=track.segments.filter(segment=>segment.k)
  const entries:number[]=[]
  const bank=document.getElementById('race')!
  let note=document.getElementById('roadNotes')
  if(!note){
    note=document.createElement('div')
    note.id='roadNotes'
    note.style.cssText='position:absolute;left:2.5%;top:25%;pointer-events:none;font:700 max(11px,1.18rem)/1.6 Arial;color:#f1fbff;background:#021735d9;border-left:3px solid #30ecff;padding:.45em .8em;white-space:pre-line'
    bank.append(note)
  }
  note.hidden=false
  note.textContent=label+' · 不计纪录'
  function sample(d:Drive){
    steps++
    if(Math.abs(d.drift)>.1)maxSlip=Math.max(maxSlip,Math.abs(d.slipAngle))
    const bend=bends[entries.length]
    // Reversing over the start wraps s, but cannot be a forward entry.
    if(bend && d.raceDistance>=bend.s)entries.push(d.speed*3.6)
    if(d.driftChain>1 && d.driftChain>previousChain)chains++
    previousChain=d.driftChain
    if(d.hit>lastHit)hits++
    if(d.cutFlash>lastCut)cuts++
    if(d.miniCount>mini && d.shotIndex===1)awaitingSecond=d.secondQueued
    if(d.miniCount>mini && d.shotIndex===2){
      dual++
      if(d.linkJet)linkJets++
      if(awaitingSecond)bufferedDoubles++
      awaitingSecond=false
      if(d.cutExit)cutDoubles++
      lastJet=steps
      speed=d.speed
    }
    if(d.mini>0 && d.shotIndex===2 && d.burstKind==='combo' && lastCombined!==d.miniCount){
      combos++
      lastCombined=d.miniCount
    }
    if(steps-lastJet===18)gains.push((d.speed-speed)*3.6)
    lastCut=d.cutFlash;lastHit=d.hit;mini=d.miniCount
    if(steps%4===0){
      const last=bends[entries.length-1]
      const entry=last && d.raceDistance>=last.s && d.raceDistance<last.s+last.distance ?
        '\n弯道 '+entries.length+'　入弯 '+Math.round(entries.at(-1)!)+' km/h' : ''
      const line=kind==='keys'?
        '\n偏移 '+signed(d.offset)+' m　行进角 '+signed(d.travelYaw*toDegrees)+'°\n偏移和行进角向右为正' : ''
      note!.textContent=label+' · '+Math.floor(d.s)+' m\n断位 '+cuts+'　双喷 '+dual+'　衔接 '+combos+
        '\n换向 '+d.switchCount+'　碰墙 '+hits+'　角度 '+Math.round(d.slipAngle*toDegrees)+'°'+entry+line
    }
  }
  function report(d:Drive){
    note!.hidden=true
    const gain=gains.length?(gains.reduce((a,b)=>a+b,0)/gains.length).toFixed(1):'—'
    return [
      [label,clock(d.lastLap)],['出弯蓄喷 / 实际喷射',d.bankCount+' 组 / '+d.miniCount+' 次'],
      ['断位 / 双喷',cuts+' 次 / '+dual+' 次'],['断位双喷 / 氮气双喷',cutDoubles+' 次 / '+combos+' 次'],
      ['Link 喷 / 最大侧滑角',linkJets+' 次 / '+(maxSlip*toDegrees).toFixed(1)+'°'],
      kind==='side'?['侧身漂移 / 提前接双喷',d.sideCount+' 次 / '+bufferedDoubles+' 次']:
        ['续漂 / 持续反打换向',chains+' 次 / '+d.switchCount+' 次'],
      ['入弯 ≥ 240 km/h / 最快入弯',entries.filter(v=>v>=240).length+' 弯 / '+Math.round(Math.max(0,...entries))+' km/h'],
      ['二喷后 0.3 秒平均提速',gain+' km/h'],['最高速度 / 碰墙',Math.round(d.topSpeed*3.6)+' km/h / '+hits+' 次']
    ].map(([k,v])=>'<div class="row"><b>'+k+'</b><i>'+v+'</i></div>').join('')
  }
  return {input,sample,report,close:()=>note!.remove()}
}
