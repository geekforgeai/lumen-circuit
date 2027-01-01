import { PLANE_ORIGIN } from './compact-track'
import { compactBends, entries as compactEntries, guidePath } from './compact-drill'
import { COMPACT } from './compact-road'
import type {createDrive} from './drive'
import type {Circuit} from './courses'
import {onShortcut} from './tour'
import { cornerGuide } from './cornerGuide'
import { actionFor, autoSpray, drivingKey, keyLabel, label, type Action } from './bindings'
import type { TrainingFrame } from './training-replay'
import { teamColors, type Traffic } from './traffic'
import type { Racer } from './race'
import {tracks,type CourseId} from './catalog'
import type {RankKind} from './rank'

type Controls = { touch:boolean, driftHeld:boolean, throttleKey:string, sprayKey:string,keys:ReadonlySet<string> }
type Live={rank:number,size:number,laps:number,status:string,time:number,notice:string,label?:string,left?:number,watch?:Traffic,lap?:number}

export const el = (id:string)=>document.getElementById(id)!
export function clock(seconds:number){
  const hundredths=Math.max(0,Math.floor(seconds*100))
  const pad=(n:number)=>String(n).padStart(2,'0')
  return pad(Math.floor(hundredths/6000))+':'+pad(Math.floor(hundredths/100)%60)+'.'+pad(hundredths%100)
}
export function createHud(track:Circuit, d:ReturnType<typeof createDrive>, course:{name:string,id:CourseId|'practice'}=tracks[0]){
  const practice=course.id==='practice'
  const harbor=course.id==='harbor'
  const first=track.segments.find(seg=>seg.k)??{k:-1,s:0,distance:0}
  const firstSide=first.k>0?'右':'左'
  const lapLength='单圈 · '+(track.length/1000).toFixed(2)+' km'
  el('map').querySelectorAll('[data-racer]').forEach(node=>node.remove())
  const route=Array.from({length:270},(_,i)=>track.sample(track.length*i/270))
  const xs=route.map(p=>p.x),zs=route.map(p=>p.z)
  const x0=Math.min(...xs),z0=Math.min(...zs),w=Math.max(...xs)-x0,h=Math.max(...zs)-z0
  const scale=Math.min(214/w,132/h)
  function point(p:{x:number,z:number}) {
    if(d.compact?.red)return [120+p.z*6,36-p.x*2.35]
    if(d.compact)return [120+p.z*1.55,49-p.x*1.13]
    return [120+(p.x-x0-w/2)*scale,78+(p.z-z0-h/2)*scale]
  }
  function move(id:string,xy:number[]) {
    el(id).setAttribute('cx',String(xy[0]))
    el(id).setAttribute('cy',String(xy[1]))
  }
  el('mapped').style.stroke=d.compact?.red?'#ff536e':''
  if(d.compact?.red){
    el('mapRoute').setAttribute('d','M120 142V36 M94 45V92')
    el('mapped').setAttribute('d','M107.4 107V26C107.4 13 132.6 13 132.6 26V142')
    move('flag',[132.6,142])
  }else if(d.compact){
    const line=(index:number)=>guidePath(compactBends[index],-COMPACT.startF,-COMPACT.finishF,
      (x,y)=>point({x:-y,z:x}))
    el('mapRoute').setAttribute('d',line(1))
    el('mapped').setAttribute('d',line(0))
    move('flag',[109,100])
  }else{
    for(const id of ['mapRoute','mapped']) el(id).setAttribute('d','M'+route.map(p=>point(p).join(',')).join('L')+'Z')
    move('flag',point(route[0]))
  }
  const c=track.shortcut
  el('map').querySelector('[data-shortcut]')?.remove()
  if(c){
    const link=document.createElementNS('http://www.w3.org/2000/svg','path')
    link.dataset.shortcut=''
    link.setAttribute('d','M'+[0,c.length].map(t=>point(c.sample(t))).join('L'))
    link.setAttribute('stroke','#39f4ff')
    link.setAttribute('stroke-width','5')
    link.setAttribute('stroke-linecap','round')
    el('map').insertBefore(link,el('dot'))
  }
  const tanks=[el('tank1'),el('tank2')]
  const km=el('km'),timer=el('time'),rpm=el('rpm'),race=el('race'),tip=el('tip'),pop=el('pop')
  const driftReadout=document.createElement('small')
  // A new course gets a new HUD instance on the same race surface.
  tip.classList.remove('cutoff','urgent')
  tip.replaceChildren()
  const countdown=document.createElement('strong')
  function notice(live?:Live,hint=''){
    const left=live?.left
    const text=live?.notice||hint
    if(left===undefined||!Number.isFinite(left)){
      if(countdown.parentNode){
        tip.classList.remove('cutoff','urgent')
        tip.replaceChildren()
      }
      set(tip,text)
      return
    }
    const seconds=Math.ceil(left)
    if(!countdown.parentNode||tip.firstChild?.textContent!==text)tip.replaceChildren(text,countdown)
    tip.classList.add('cutoff')
    tip.classList.toggle('urgent',seconds<=3)
    set(countdown,seconds>0?seconds+' 秒':'结算中')
  }
  const sprayButton=el('sprayButton')
  const app=el('app'),streaks=el('streaks')
  const compact=()=>app.classList.contains('compactRace')
  let lastSpeed=-1,lastWake=-1
  const set=(e:HTMLElement,v:string)=>{if(e.textContent!==v)e.textContent=v}
  const markers=teamColors.map(color=>{
    const mark=document.createElementNS('http://www.w3.org/2000/svg','circle')
    mark.dataset.racer=''
    mark.setAttribute('fill',color)
    mark.setAttribute('stroke','#082048')
    mark.setAttribute('r','6.2')
    mark.setAttribute('stroke-width','1.75')
    el('map').insertBefore(mark,el('dot'))
    return mark
  })
  const actionsShown=['throttle','brake','left','right','drift','nitro'] as const
  function controls(autoThrottle=false){
    const gas='<kbd id="throttleKey">'+keyLabel('throttle',true)+'</kbd> '+(autoThrottle?'自动油门':'加速')+(autoSpray()?' · 自动小喷':' · 回按小喷')
    const actions=[gas,'<kbd id="leftKey"></kbd><kbd id="rightKey"></kbd> 转向',
      '<kbd id="driftKey"></kbd> 漂移','<kbd id="nitroKey"></kbd> 氮气','<kbd id="brakeKey"></kbd> 刹车']
    el('keys').innerHTML=actions.map(label=>'<span>'+label+'</span>').join('')
    el('resetCar').title='复位 '+keyLabel('reset')
    el('pauseRace').title='暂停 '+keyLabel('pause')
    for(const id of ['resetCar','pauseRace'])el(id).setAttribute('aria-label',el(id).title)
  }
  controls()
  function keycaps(keys:Iterable<string>,throttle:string,input?:TrainingFrame['input']){
    const pressed=new Map<Action,string>()
    for(const code of keys){
      const action=actionFor(code)
      if(action)pressed.set(action,[pressed.get(action),label(code)||'Shift'].filter(Boolean).join(' + '))
    }
    for(const a of actionsShown){
      const key=el(a+'Key')
      const active=input && (a==='left'?input.steer<0:a==='right'?input.steer>0:input[a])
      key.classList.toggle('held',!!active || pressed.has(a))
      set(key,pressed.get(a) || (a==='throttle'?keyLabel(a,true):drivingKey(a,throttle)))
    }
  }
  function instruments(state:Pick<TrainingFrame,'speed'|'s'|'offset'|'boost'|'hit'|'gas'>,time:number,progress:number){
    const speed=Math.round(Math.abs(state.speed)*3.6)
    set(km,String(speed))
    set(timer,clock(time))
    if(lastSpeed!==speed){
      rpm.style.strokeDashoffset=String(100-Math.min(speed/3.32,100))
      lastSpeed=speed
    }
    // Static, masked peripheral streaks share one compositor layer. Quantise
    // opacity so a steady run doesn't keep repainting the entire viewport.
    const rush=Math.max(0,Math.min(1,(speed-166)/80))
    const wake=Math.round(30*Math.max(.22*rush*rush,state.boost*.73))
    if(wake!==lastWake){
      streaks.style.opacity=String(wake/30)
      lastWake=wake
    }
    if(!compact()){
      const p=track.sample(state.s,state.offset)
      move('dot',point(d.compact?{x:p.x,z:state.offset}:p))
      el('mapped').setAttribute('stroke-dashoffset',d.compact?'0':String(1-progress))
    }
    race.classList.toggle('hit',state.hit>.69)
    tanks.forEach((e,i)=>{
      e.style.transform='scaleX('+Math.min(1,Math.max(0,state.gas-i))+')'
      e.classList.toggle('ready',state.gas>=i+1)
    })
    return speed
  }
  function playback(frame:TrainingFrame){
    keycaps(frame.keys,'',frame.input)
    instruments(frame,frame.time,frame.s/track.length)
    for(const m of markers)m.style.display='none'
    set(el('position'),'慢动作回放')
    set(el('lap'),practice?'漂移训练场':course.name)
  }
  function display(active:boolean,{touch,driftHeld,throttleKey,sprayKey,keys}:Controls,others:Traffic[],pack?:Racer[],ghost?:number,delta?:number|null,live?:Live,rankKind?:RankKind,medal?:string){
    const left=drivingKey('left',throttleKey),right=drivingKey('right',throttleKey)
    const minimal=compact()
    if(!touch&&!minimal)keycaps(keys,throttleKey)
    const sport=d.free
    const handling=d.profile==='deep'?'大角度':'自由操控'
    const me=pack?.find(r=>!r.id)
    const compare=el('compare')
    const position=el('position')
    if(practice){
      position.dataset.rank=''
      set(position,'漂移训练场')
      set(el('lap'),sport?handling:'原版辅助')
    }else if(live){
      const key='live-'+live.rank+'-'+live.size
      if(position.dataset.rank!==key){
        position.dataset.rank=key
        position.innerHTML='<em>'+live.rank+'</em> / '+live.size
      }
      set(el('lap'),'LAP　'+Math.min(live.laps,live.lap??d.lap)+' / '+live.laps+' · '+(live.label??'好友赛'))
      set(compare,course.name+'　'+live.status)
    }else if(rankKind){
      position.dataset.rank=''
      set(position,medal?medal+'挑战':ghost?'幽灵挑战':rankKind==='weekly'?'每周挑战':rankKind==='assist'?'辅助榜挑战':'手动榜挑战')
      set(el('lap'),course.name+' · '+(sport?handling:'原版辅助'))
      set(compare,ghost?'目标　'+clock(ghost):lapLength)
    }else if(me && pack){
      const rank=pack.indexOf(me)+1
      if(position.dataset.rank!==String(rank)){
        position.dataset.rank=String(rank)
        position.innerHTML='<em>'+rank+'</em> / 6'
      }
      set(el('lap'),'LAP　'+Math.min(3,d.lap)+' / 3'+(sport&&!minimal?' · '+handling:''))
      set(compare,minimal?'':me.times.length?'上圈　'+clock(d.lastLap):course.name)
    }else{
      position.dataset.rank=''
      set(position,course.name)
      set(el('lap'),sport?'计时 · '+handling:'计时挑战')
      set(compare,ghost?'幽灵　'+clock(ghost):minimal?'':lapLength)
    }
    const split=el('delta')
    const gap=delta==null?'':Math.abs(delta).toFixed(2)
    set(split,delta==null?'':rankKind?(gap==='0.00'?'并驾齐驱':(delta>0?'落后 ':'领先 ')+gap+' 秒'):(delta>0?'+':'−')+gap+' s')
    split.classList.toggle('behind',!!delta && delta>0)
    if(!minimal){
      for(const m of markers)m.style.display='none'
      for(const o of others){
        if(o===live?.watch)continue
        const xy=point(track.sample(o.state.s,o.state.offset))
        const mark=markers[o.id]
        mark.setAttribute('cx',String(xy[0]));mark.setAttribute('cy',String(xy[1]))
        mark.style.display=''
      }
    }
    if(live?.watch){
      const q=live.watch.state
      instruments({...q,gas:0,hit:0},live.time,q.s/track.length)
      notice(live);set(pop,'')
      return
    }
    const speed=instruments(d,live?live.time:me?(me.finish||me.total+d.elapsed):(d.lastLap||d.elapsed),practice?d.s/track.length:d.progress)
    const flight=d.airborne||d.landReady||d.landFlash>0
    const ready=active && (flight?d.airReady||d.landReady:d.shots>0||d.canLinkSpray)
    sprayButton.classList.toggle('ready',ready || (active && !!d.reversingTo))
    pop.classList.toggle('timed',ready)
    if(ready)pop.style.setProperty('--window',String(d.landReady?d.landWindow:d.airReady?1:d.linkReady && !autoSpray()?d.linkWindow:d.sprayWindow))
    if(!active){notice(live);set(pop,'');return}
    if(d.compact){
      const run=d.compact
      const angle=Math.abs(d.travelYaw)*180/Math.PI
      // Leave a short reaction window before the exit. The tight inside
      // line needs more rotation before the driver can pull the nose back.
      const inner=run.route==='inner'
      const prepare=inner?174:160
      const release=inner?178.5:174
      let hint=d.hit>.2?'碰壁 · '+run.hits+' 次':
        run.state==='narrow'?'窄道 3.2 m　·　保持直行':
        run.state==='exit'?'冲过终点':
        angle>=release?(driftHeld?'松漂　·　轻点右转':'对准出口'):
        angle>=prepare && driftHeld?'准备松漂':
        angle>45?'沿标线控角':
        d.sliding?'保持左漂':
        d.s-PLANE_ORIGIN<COMPACT.gateEnd?'选线控速　·　内 '+compactEntries[0].speed+' / 外 '+compactEntries[1].speed:
        touch?'左转 + 漂移':left+' + '+keyLabel('drift')+' 起漂'
      if(run.red&&d.hit<=.2){
        const f=d.s-PLANE_ORIGIN
        const drift=touch?'右转 + 漂移':right+' + '+keyLabel('drift')
        // Show the release cue before the exit to allow for reaction time.
        // Use travel, not the car's nose or the early crossing of the median.
        if(driftHeld && angle>=135)hint='松漂　·　轻点左转'
        else if(angle>=172){
          if(f<COMPACT.gateEnd)hint='冲过终点'
          else if(angle>181)hint='向左轻修　·　对准红线'
          else if(angle<178)hint='对准红线'
          else hint='贴红线直行'
        }else if(angle>8||d.sliding)hint=driftHeld?'保持右漂':'继续右转　·　对准出口'
        else if(f>=-.23*d.speed)hint='右漂　·　'+drift
        else hint='保持油门　·　准备右转'
      }
      notice(live,hint)
      set(pop,ready?(d.doubleReady?'双喷就绪':'小喷就绪'):'')
      return
    }
    let hint=''
    // At cruise, allow about 8 m for reacting to each deep-mode cue.
    const deepHarbor=harbor && d.profile==='deep'
    const turnIn=first.s-(deepHarbor?0:sport?11:23)
    const firstRight=harbor && sport && d.lap===1 && d.s>=turnIn && d.s<294
    const pullAt=deepHarbor ? 261 : 268
    const cueCounter=firstRight && d.s>=pullAt && d.driftReady && d.drift>.35 && d.steer>=0
    if(speed<12 && !touch)hint='按住 '+keyLabel('throttle',true)+' 加速'
    else if(me && d.lap>1 && d.lap<=3 && d.elapsed<1.8)hint=d.lap===3?'最后一圈':'第 2 圈'
    else if(!minimal && d.lap===1 && d.s<70 && d.elapsed<5)hint=touch?'自动加速　·　按方向键转向':left+' / '+right+' 转向　·　'+drivingKey('brake',throttleKey)+' 刹车'
    else if(course.id==='port' && d.s>=64 && d.s<130)hint='左侧宽路　·　右侧近道'
    else if(d.lap===1 && d.s>=turnIn-(sport?48:61) && d.s<turnIn)hint='前方'+firstSide+'弯　·　准备漂移'
    else if(!minimal && d.lap===1 && d.s>=turnIn && d.s<first.s+39 && !d.driftReady)
      hint=firstSide+'弯　·　'+(d.profile==='deep'?'同按':'按住')+(touch?firstSide+'转和漂移':' '+(first.k>0?right:left)+' + '+keyLabel('drift'))
    else if(cueCounter)
      hint=deepHarbor?'反打 '+(touch?'左转':left)+'　·　拉回车头'
        :touch?'轻点左转　·　拉正车头':'轻点 '+left+'　·　拉正车头'
    else if(!minimal && d.lap===1 && d.s>298 && d.s<400 && d.gas>=1 && !d.nitro)hint=touch?'点击 N₂O 加速':'按 '+keyLabel('nitro')+' 释放氮气'
    else if(d.s>track.length-88 && d.splits.length===2 && (!me||d.lap===3))hint='终点冲刺'
    const gate=d.splits.at(-1)
    if(!me && gate && d.elapsed-gate<1.45)hint='计时门 '+d.splits.length+'　·　'+clock(gate)
    if(sport && d.hit>0 && !d.wrongWay){
      const side=(d.hitSide||d.offset)>0?'left':'right'
      const direction=side==='left'?'左':'右'
      hint=touch?'轻点'+direction+'转回正':'轻点 '+drivingKey(side,throttleKey)+' 向'+direction+'回正'
    }else if(!sport && d.hit>.55)hint='擦碰护栏　·　回到车道中间'
    const auto=autoSpray(),key=touch?'小喷':drivingKey('throttle',throttleKey)
    const angle=Math.round(Math.abs(d.slipAngle)*180/Math.PI)
    if(!minimal && d.canCut && !d.shotIndex)hint='再点 '+(touch?'漂移':keyLabel('drift'))+'　·　断位收车'
    else if(!minimal && d.shots && d.gas>=1 && !d.nitro)hint='可接 '+(touch?'N₂O':keyLabel('nitro'))+' 氮气加速'
    else if(d.glow>.1 && !d.hit)hint='追光弯　·　集气 +10%'
    if(sport && !d.hit && !d.wrongWay){
      const cue=cornerGuide(track,d)
      // Keep the lower prompt and its timing bar available for exit sprays.
      if(d.coastingDrift && angle>7 && cue?.action!=='correct'){
        const pull=d.drift>0 ? (touch?'左转':left) : (touch?'右转':right)
        hint='余滑 '+angle+'°　·　'+(d.profile==='deep'?'反打 '+pull+' 收角':'轻点 '+pull+' 拉正')
      }else if(cue){
        const direction=cue.side==='left'?'左':'右'
        const button=touch?direction+'转':drivingKey(cue.side,throttleKey)
        if(cue.action==='correct')hint='轻点 '+button+'　·　向'+direction+'微调'
        else if((!harbor || d.lap>1 || d.s>294) && !(course.id==='port' && d.s<130)){
          hint=cue.action==='turn'?direction+'弯'+(minimal?'':'　·　'+button+' + '+(touch?'漂移':keyLabel('drift')))
            :'前方'+direction+'弯　·　准备漂移'
        }
      }
    }
    if(driftHeld && !touch && !d.wrongWay && !d.hit && !d.sliding && !d.driftReady && !d.cutFlash && !d.canCut){
      if(d.speed<60/3.6)hint='加速到 60 km/h 再漂移'
      else if(!d.steer)hint=left+' / '+right+' + '+keyLabel('drift')+'　·　同时按住'
    }
    if(c && !d.wrongWay && !d.hit && d.speed>10){
      if(d.s>=c.start-90 && d.s<c.start)hint=c.side>0?'主路 ←　　近道 →':'← 近道　　主路 →'
      if(onShortcut(c,d.s,d.offset)){
        const remain=(c.end-d.s)*c.ratio
        const next=track.segments.find(seg=>seg.k && seg.s>=c.end)
        hint=remain>65?'近道　·　'+Math.ceil(remain)+' m':'即将汇合　·　前方'+((next?.k??0)>0?'右':'左')+'弯'
      }
    }
    const tap=touch?'点小喷':'回按 '+key
    const jump=track.launch
    if(jump && !d.wrongWay && d.s>=jump.start-95 && d.s<jump.start)
      hint=auto?'前方跳台 · 自动接喷':'前方跳台 · 离地后'+tap
    if(d.airborne)hint=d.airReady?tap+' 触发腾空喷':auto?'落地自动接喷':'落地再'+tap
    else if(d.landReady)hint=tap+' 触发落地喷'
    else if(d.landFlash)hint='准备入弯'
    if(d.wrongWay && !practice)hint=rankKind?'正在逆行　·　请调转方向':'正在逆行　·　'+(touch?'点复位返回':'按 '+keyLabel('reset')+' 复位')
    notice(live,hint)
    const earned=d.doubleReady?'双喷':'小喷'
    let driftTip=d.profile==='deep' ? earned+'就绪' : '松开漂移 · '+earned
    if(sport){
      if(cueCounter)driftTip='反打收漂'
      else if(firstRight && d.s<pullAt && d.drift>.35 && d.steer>=0)
        driftTip=deepHarbor?'短松方向可放宽弧线':'保持漂移'
    }else if(harbor && d.s>=136 && d.s<264)driftTip='保持漂移'
    else if(harbor && d.s>=264 && d.s<305)driftTip='松开转向和漂移'
    else if(!harbor && d.s>=first.s-23 && d.s<first.s+first.distance-14)driftTip='保持漂移'
    // Keep the slide and the path distinct. Practice already has both meters.
    const showAngles=d.profile==='deep' && !practice && !minimal && d.sliding && !ready && !flight
    const slip=showAngles?'':'　'+angle+'°'
    let message=d.nitro>.1?'N₂O  加速':''
    if(d.driftReady){
      message=sport && d.driftChain>1?'连漂 ×'+d.driftChain+' · '+(d.doubleReady?'双喷':'小喷'):driftTip
      if(sport && angle>4)message+=slip
    }else if(sport && d.coastingDrift && angle>3){
      message='点漂'
    }else if(sport && d.sliding && angle>4){
      message='起漂'+slip
    }
    const repeatKey=touch?key:drivingKey('throttle',sprayKey)
    const carryHint=d.secondQueued?'已接二喷':d.shotIndex===1?'二喷 '+repeatKey:d.canCarryDouble?'双喷 '+key+' ×2':'接喷 '+key
    if(d.shots && !d.shotIndex){
      const exit=d.shots===2?'双喷':'小喷'
      const timing=d.linkReady&&!auto?' · Link':'就绪'
      message=(d.cutExit?'断位 · ':'')+exit+timing+'　'+(auto?'自动':touch?key:'回按 '+key)
    }else if(d.canLinkSpray && !auto){
      message=carryHint
    }else if(d.mini>0 && (d.burstFlash || !d.driftReady) && !(d.driftReady && d.driftChain>1)
      && !(sport && d.sliding && !d.burstFlash)){
      const linked=d.burstKind==='combo'
      const prefix=linked?(d.cutExit && d.shotIndex===2?'断位 · 氮气':'氮气'):d.cutExit?'断位':''
      const next=d.secondQueued?'　已接二喷':auto?'':(d.linkReady?'　快按 ':'　再按 ')+repeatKey
      message=prefix+(d.shotIndex===2?(d.linkJet?'双喷 · Link 喷':'双喷'):d.shots?'一喷'+next:'小喷')
    }
    if(d.sideFlash && d.sliding && !d.canLinkSpray && !d.driftReady)
      message='侧身漂移'+slip
    if(d.reversingTo && !auto){
      message=(d.reversingTo<0?'← ':'')+'接喷 '+key+(d.reversingTo>0?' →':'')
    }else if(d.switchFlash && d.driftReady && d.driftChain>1 && d.shotIndex===2 && d.burstFlash){
      message='双喷成功 · 连漂 ×'+d.driftChain+slip
    }else if(d.switchFlash>0 && !d.driftReady && !d.shots && !d.cutFlash){
      const action=d.canLinkSpray&&!auto?carryHint:d.shotIndex===2?'双喷成功':d.shotIndex>0?'接喷成功':'漂移换向'
      message=(d.drift<0?'← ':'')+action+(d.drift>0?' →':'')
    }
    if(d.landFlash)message='落地喷'
    else if(d.landReady)message='落地喷就绪'
    else if(d.airborne)message=(d.airFlash||(!d.airReady&&d.airBoost)?'腾空喷':'腾空')+'　'+d.airHeight.toFixed(1)+' m'
    pop.dataset.kind=flight?(d.airborne?'flight':'double'):d.mini && d.shotIndex && !d.driftReady && (!sport || !d.sliding || d.burstFlash) ? d.burstKind : ''
    pop.classList.toggle('link',!flight && !auto && (d.linkReady || (d.linkJet && !!pop.dataset.kind)))
    if(showAngles && message){
      if(driftReadout.parentNode!==pop || pop.firstChild?.textContent!==message)
        pop.replaceChildren(message,driftReadout)
      set(driftReadout,'侧滑 '+angle+'° · 已转 '+Math.round(d.driftTurn*180/Math.PI)+'°')
    }else set(pop,message)
  }
  return {display,controls,playback}
}
