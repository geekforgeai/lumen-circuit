import { compactEntry, COMPACT_DRILL, entries, entryS, padMap, RED_DRILL, redEntries } from './compact-drill'
import { clock, el } from './hud'
import { actionFor, label } from './bindings'
import { createTrainingCourse } from './training-course'
import { onShortcut, type Shortcut } from './tour'
import { TrainingReplay, type TrainingFrame, type ReplayRate } from './training-replay'

const drills=[
  {name:'入弯练习',tag:'90°',s:0,end:340,tip:'沿直道加速，到起漂牌时向右漂。临近出口，提前反打拉回车头。'},
  {name:'连续换向',tag:'S 弯',s:340,end:750,tip:'先左漂，保持漂移键，向右反打约 0.2 秒。入右弯时用短松方向调整线路。'},
  {name:'发夹弯',tag:'180°',s:750,end:1210,tip:'持续右漂让路线收紧。贴近内侧时短松方向，出弯前向左反打。'},
  {name:'出弯双喷',tag:'冲刺',s:1170,end:1698,tip:'左漂蓄满双喷，反打拉正后松漂。回按两次油门，手机点两次小喷。'},
  {name:'紧凑发夹弯',tag:'3.2 m',s:0,end:0,tip:'大角度专练，右进左出。'},
  {name:'红线掉头',tag:'贴墙',s:0,end:0,tip:'左进右出，沿红线贴墙掉头。'}
]
export type Drill={section:number,speed:number,autoThrottle?:boolean}

export function selectDrill(car:string,handling:string,start:(choice:Drill)=>void,initial?:Drill){
  const course=createTrainingCourse()
  let section=initial?.section??0,speed=initial?.speed??0
  let autoThrottle=initial?.autoThrottle??true
  const dialog=document.createElement('dialog')
  dialog.id='school'
  dialog.setAttribute('aria-labelledby','schoolTitle')
  const path=(s:number,end:number)=>{
    const points=[]
    for(let i=0;i<=180;i++){
      const p=course.sample(s+(end-s)*i/180)
      points.push((p.x+62).toFixed(1)+','+(p.z+493).toFixed(1))
    }
    return 'M'+points.join('L')
  }
  dialog.innerHTML=`
    <header><div><small>LUMEN  /  DRIFT ACADEMY</small><h2 id="schoolTitle">漂移训练场</h2></div>
      <div id="schoolCar"></div><button aria-label="关闭训练场" id="closeSchool">×</button>
    </header>
    <section class="drills">
      <div id="schoolMap">
        <b id="routeTitle">练习路线　/　2.34 km</b>
        ${padMap}
        <svg viewBox="0 0 814 735" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-label="练习区域示意">
          <path d="${path(0,course.length)}" stroke="#17375b" stroke-width="47"/>
          <path d="${path(0,course.length)}" stroke="#bfdfff" stroke-width="23"/>
          <path id="sectorPath" stroke="#00ebff" stroke-width="30"/>
          <circle id="sectorStart" r="24" stroke="#102648" stroke-width="9" fill="#ffe044"/>
        </svg>
        <em id="routeLegend">● 起步点　<span>━ 训练路段</span></em>
      </div>
      <div class="drillForm">
        <div class="exerciseList" role="group" aria-label="练习科目">
          ${drills.map((v,i)=>'<button data-section="'+i+'"><i>0'+(i+1)+'</i>'+v.name+'<small>'+v.tag+'</small></button>').join('')}
        </div>
        <p id="lesson"></p>
        <div class="paceSelect" role="group" aria-label="起步速度">起步速度
          ${[0,180,250].map(v=>'<button data-speed="'+v+'">'+(v?v+' km/h':'静止')+'</button>').join('')}
        </div>
      </div>
    </section>
    <footer><div id="drillHint">按「再练」对比两次走线，点「慢放」检查按键。<br>练习不计入个人纪录。</div>
      <div id="redThrottleChoice" class="paceSelect" hidden>
        <button id="redThrottle" aria-label="键盘自动油门"></button>触屏自动加速
      </div>
      <button class="big yellow" id="beginDrill">开始训练<svg><use href="#chevrons"/></svg></button>
    </footer>`
  document.body.append(dialog)
  const sections=dialog.querySelectorAll<HTMLButtonElement>('[data-section]')
  const speeds=dialog.querySelectorAll<HTMLButtonElement>('[data-speed]')
  function refresh(){
    const drill=drills[section]
    const red=section===RED_DRILL
    const pad=red||section===COMPACT_DRILL
    const options=red?redEntries:entries
    dialog.classList.toggle('redDrill',red)
    dialog.classList.toggle('padDrill',pad)
    el('drillHint').hidden=red
    el('redThrottleChoice').hidden=!red
    el('redThrottle').setAttribute('aria-pressed',String(autoThrottle))
    el('redThrottle').textContent='　键盘自动油门 · '+(autoThrottle?'开':'关')+'　'
    el('schoolCar').textContent=car+'　/　'+(pad?'大角度':handling)
    el('padMap').setAttribute('aria-label',red?'从左侧窄道进入，沿红线右漂绕过墙头，从右侧贴墙驶出':'右侧入弯，橙色穿内线窄道，蓝色走外线')
    el('padMap').setAttribute('viewBox',red?'-16 -22 32 58':'-26 -36 52 72')
    el('routeTitle').textContent=red?'高速入弯　/　红线 180°':pad?'右进左出　/　窄道 3.2 × 20 m':'练习路线　/　2.34 km'
    el('routeLegend').innerHTML=red?'━ 贴墙路线　<span>● 起步</span>':pad?'┅ 内线　<span>━ 外线</span>':'● 起步点　<span>━ 训练路段</span>'
    const spot=compactEntry(speed,red)
    el('padStart').setAttribute('cx',String(spot.x))
    el('padStart').setAttribute('cy',String(Math.min(32,-spot.f)))
    const p=course.sample(drill.s)
    el('sectorPath').setAttribute('d',path(drill.s,drill.end))
    el('sectorStart').setAttribute('cx',String(p.x+62))
    el('sectorStart').setAttribute('cy',String(p.z+493))
    el('lesson').textContent=section===2 && handling==='大角度'
      ? '按住右转和漂移，沿弧线转过 180°。贴近内侧时短松右转，出弯前松漂，向左反打。'
      : drill.tip
    if(red)el('lesson').textContent='已预压漂移。'+(autoThrottle?'':'键盘按住油门。')+(spot===redEntries[0]
      ? '倒计时按住右转和漂移。看到「松漂」松开两键，轻点左转。全程不刹车。'
      : '直穿左侧窄道，看到「右漂」按右转和漂移。松漂后轻点左转，全程不刹车。')
    else if(pad)el('lesson').textContent=spot===entries[2]
      ? '从 90 米外起步，自行选线刹车。橙线穿窄道，蓝线绕岛外侧。'
      : '倒计时按住油门、左转和漂移。'+(spot===entries[0]?'贴橙线绕过中墙，短按右转拉正，穿过窄道。':'沿蓝线从岛外绕行，出口前松漂，轻点右转拉正。')
    speeds.forEach((b,i)=>{
      b.hidden=pad&&!options[i]
      if(b.hidden){b.removeAttribute('aria-label');delete b.dataset.speed;return}
      const v=pad?options[i].speed:[0,180,250][i]
      b.dataset.speed=String(v)
      b.textContent=pad?options[i].name+' '+v:v?v+' km/h':'静止'
      b.setAttribute('aria-label',b.textContent+(pad?' km/h':''))
    })
    sections.forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.section)===section)))
    speeds.forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.speed)===speed)))
  }
  sections.forEach(b=>b.onclick=()=>{
    const next=Number(b.dataset.section)
    if(section!==next){
      if(next===COMPACT_DRILL)speed=entries[0].speed
      else if(next===RED_DRILL)speed=redEntries[0].speed
      else if(section===COMPACT_DRILL||section===RED_DRILL)speed=0
    }
    section=next;refresh()
  })
  speeds.forEach(b=>b.onclick=()=>{speed=Number(b.dataset.speed);refresh()})
  el('redThrottle').onclick=()=>{autoThrottle=!autoThrottle;refresh()}
  el('closeSchool').onclick=()=>dialog.close()
  el('beginDrill').onclick=()=>{
    dialog.close()
    start(section===RED_DRILL?{section,speed,autoThrottle}:{section,speed})
  }
  dialog.onclose=()=>dialog.remove()
  refresh()
  dialog.showModal()
  sections[section].focus()
}

export const isRed=(drill?:Drill)=>drill?.section===RED_DRILL
export const isPad=(drill?:Drill)=>drill?.section===COMPACT_DRILL||isRed(drill)
export const spawnAt=(drill:Drill)=>isPad(drill)?entryS(drill.speed,isRed(drill)):drills[drill.section].s
const speed=(v:number)=>Math.round(v*3.6)
const degrees=(angle:number)=>Math.round(Math.abs(angle)*180/Math.PI)
function set(id:string,value:string){
  const node=el(id)
  if(node.textContent!==value)node.textContent=value
}

// Each vertical stroke represents a sample of slip. Gold ticks mark actual
// jet events and red ticks mark wall impacts, independently of key presses.
function drawHistory(reel:TrainingReplay){
  const bar=el('historyLine') as HTMLCanvasElement
  const ctx=bar.getContext('2d')!
  const w=bar.width,h=bar.height,frames=reel.frames
  ctx.clearRect(0,0,w,h)
  ctx.fillStyle='#6293ad'
  ctx.fillRect(0,h-2,w,2)
  for(let i=1;i<frames.length;i++){
    const f=frames[i],prev=frames[i-1],x=i*w/frames.length
    ctx.fillStyle=f.input.drift?'#37e6f6':'#527399'
    ctx.fillRect(x,h,Math.ceil(w/frames.length),-Math.max(2,Math.min(1,Math.abs(f.slipAngle)/Math.PI)*h))
    if(f.miniCount>prev.miniCount || f.hit>prev.hit){
      ctx.fillStyle=f.hit>prev.hit?'#ff6661':'#ffdf33'
      ctx.fillRect(x,0,5,h)
    }
  }
}

export function createStudio(reel:TrainingReplay,drill:Drill|undefined,exit:()=>void,fork?:Shortcut){
  let overhead=false
  const race=el('race'),bar=el('reviewBar'),telemetry=el('telemetry')
  race.classList.toggle('practice',!!drill)
  race.classList.toggle('redPractice',isRed(drill))
  el('watch').hidden=el('tryAgain').hidden=telemetry.hidden=!drill
  telemetry.innerHTML=`
    <div class="angle"><b id="slipRead">0°</b><span id="turnRead"></span><i id="sprayRead"></i></div>
    <div class="slipScale"><i></i></div>
    <div class="lines"><span>━ 本次</span><span id="arcRead" hidden></span><span id="prior"></span></div>
    <div id="gapRead"></div><div id="pressedRead"></div>`
  const meter=telemetry.querySelector<HTMLElement>('.slipScale i')!
  bar.innerHTML=`
    <div class="progressRow">
      <time id="playTime"></time>
      <label><canvas id="historyLine" width="1440" height="52"></canvas>
      <input id="scrub" type="range" min="0" step="any" aria-label="回放进度"></label>
      <time id="playEnd"></time>
    </div>
    <div class="playRow">
      <button id="playPause"></button>
      <button id="stepBack" aria-label="上一帧">◀Ⅰ</button>
      <button id="stepNext" aria-label="下一帧">Ⅰ▶</button>
      <div class="rates">${[.25,.5,1].map(rate=>'<button data-rate="'+rate+'">'+rate+'×</button>').join('')}</div>
      <button id="overhead">俯视</button>
      <span class="legend">漂移　<b>▏喷射</b>　<i>▏碰撞</i></span>
      <button id="exitReplay">退出回放</button>
    </div>`
  const scrub=el('scrub') as HTMLInputElement
  const rates=bar.querySelectorAll<HTMLButtonElement>('[data-rate]')
  let dirty=true
  function seek(time:number){
    reel.pause()
    reel.seek(time)
    dirty=true
  }
  scrub.oninput=()=>seek(Number(scrub.value))
  scrub.onpointerdown=()=>reel.pause()
  el('stepBack').onclick=()=>seek((Math.ceil(reel.time*60-1e-6)-1)/60)
  el('stepNext').onclick=()=>seek((Math.floor(reel.time*60+1e-6)+1)/60)
  el('playPause').onclick=()=>{
    if(reel.playing)reel.pause()
    else{
      if(reel.time>=reel.duration)dirty=true
      reel.play()
    }
  }
  const updateRates=()=>rates.forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.rate)===reel.rate)))
  rates.forEach(b=>b.onclick=()=>{reel.setRate(Number(b.dataset.rate) as ReplayRate);updateRates()})
  el('overhead').onclick=()=>{overhead=!overhead;dirty=true}
  el('exitReplay').onclick=exit
  function show(frame:TrainingFrame,watching=false){
    const active=frame.input
    // The same F coordinate occurs on both sides of the divider.
    const before=isPad(drill)?undefined:reel.compare(frame.s)
    const angle=degrees(frame.slipAngle)
    const angleSide=angle<2?'直行':frame.slipAngle>0?'右滑':'左滑'
    set('slipRead',angle+'°')
    set('turnRead',angleSide)
    set('sprayRead',frame.landFlash?'落地喷':frame.airFlash?'腾空喷':frame.airHeight?'腾空':frame.linkJet?'Link 喷':frame.doubleActive?'双喷':frame.mini>0?'小喷':frame.nitro>0?'氮气':'喷射 ×'+frame.miniCount)
    meter.style.transform='scaleX('+Math.max(-1,Math.min(1,frame.slipAngle/Math.PI))+')'
    const swept=degrees(isPad(drill)?frame.travelYaw:frame.driftTurn)
    el('arcRead').hidden=swept===0
    set('arcRead',!isPad(drill)&&swept>180?'已转 180°+':'已转 '+swept+'°')
    set('prior',reel.baseline.length?'━ 上次':drill&&!swept?'再练后可对比':'')
    let diff=''
    if(before && onShortcut(fork,frame.s,frame.offset)!==onShortcut(fork,frame.s,before.offset)){
      diff='路线不同，合流后对比'
    }else if(before){
      const delta=speed(frame.speed)-speed(before.speed)
      const lateral=frame.offset-before.offset
      diff=(Math.abs(lateral)<.05?'同线':(lateral>0?'偏右':'偏左')+Math.abs(lateral).toFixed(1)+' m')+'　'+(delta>0?'+':'')+delta+' km/h'
    }
    set('gapRead',diff)
    const actions=frame.keys.map(k=>label(k)||'Shift')
    const held=frame.keys.map(actionFor)
    if(active.throttle&&!held.includes('throttle'))actions.push(drill?.autoThrottle?'自动油门':'油门')
    if(active.brake&&!held.includes('brake'))actions.push('刹车')
    if(active.steer&&!held.includes(active.steer<0?'left':'right'))actions.push(active.steer<0?'←':'→')
    if((active.drift||active.driftTap)&&!held.includes('drift'))actions.push('漂移')
    if((active.nitro||active.nitroTap)&&!held.includes('nitro'))actions.push('氮气')
    if(active.spray || active.sprayTap)actions.push(frame.keys.length?'回按':'小喷')
    set('pressedRead',actions.join(' + ')||'松开')
    if(!watching && drill){
      const lap=1+Math.floor(Math.max(0,frame.distance-spawnAt(drill))/reel.length)
      set('lap',isPad(drill)?drills[drill.section].name+' · 大角度':drills[drill.section].name+' · 第 '+lap+' 圈')
      set('time',clock(frame.time))
      ;(el('watch') as HTMLButtonElement).disabled=!reel.ready
    }
  }
  function open(){
    race.classList.add('watching')
    bar.hidden=telemetry.hidden=false
    scrub.max=String(reel.duration)
    set('playEnd',clock(reel.duration))
    reel.seek(Math.max(0,reel.duration-8))
    reel.play()
    updateRates()
    dirty=true
    drawHistory(reel)
  }
  function render(){
    const frame=reel.at(reel.time)!
    show(frame,true)
    set('playTime',clock(reel.time))
    set('playPause',reel.playing?'暂停':reel.time>=reel.duration?'重播':'播放')
    el('overhead').setAttribute('aria-pressed',String(overhead))
    scrub.value=String(reel.time)
    const reset=dirty
    dirty=false
    return {frame,overhead,reset}
  }
  function close(){
    reel.pause()
    race.classList.remove('watching')
    bar.hidden=true
    telemetry.hidden=!drill
  }
  function dispose(){
    close()
    race.classList.remove('practice','redPractice')
    el('watch').hidden=el('tryAgain').hidden=telemetry.hidden=true
    bar.replaceChildren()
  }
  return {reel,drill,open,show,render,close,dispose}
}
