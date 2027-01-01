import marinaURL from './assets/marina.webp'
import {homeMenus,marina} from './marina'
import {decorateTrial} from './trial-result'
import { selection, tracks, vehicles, type CourseId } from './catalog'
import { createRooms } from './rooms'
import {openMahjong} from './mahjong-view'
import {openPractice} from './practice-view'
import {social} from './social'
import {mountSocialView} from './social-view'
import {showSocialResults} from './social-results'
import {createRankClient} from './rank-client'
import {createRankRecorder,replayGhost} from './rank-replay'
import {createMedalView} from './medal-view'
import {createMedalResult} from './medal-result'
import {createMedalBook} from './medal-book'
import {officialRuns} from './medal-runs'
import {earned,medalLabels,medalTicks,nextTier,type MedalKind,type MedalTier} from './medal'
import {createRankView} from './rank-view'
import {rankCourse,type RankEntry,type RankBoard,type RankKind,type RankResult} from './rank'
import { invite } from './net-protocol'
import type { NetStanding } from './net-race'
import { getCourse } from './courses'
import {kitId,loadBuilds,stock} from './custom'
import { openGarage, openTracks } from './showroom'
import { thumbnails } from './course-thumbnails'
import { createWorld, warmSky } from './world'
import { el, clock, createHud } from './hud'
import { RaceSound } from './sound'
import {readMix,Soundtrack} from './music'
import {createAudioView} from './audio-view'
import {bindMahjongAudio} from './mahjong-audio'
import coastline from './assets/coastline.mp3'
import overdrive from './assets/overdrive.mp3'
import { actionFor, autoSpray, editBindings, editing, keyboardCode, keyLabel, releaseKey, steeringAxis, throttleLabels, type Action } from './bindings'
import { createRace, type Difficulty } from './race'
import { createRecorder, loadGhost, saveGhost, sampleGhost, ghostDelta, type GhostRun } from './ghost'
import { teamColors, type Traffic } from './traffic'
import type { DriveInput, Handling } from './drive'
import { createTouchInput } from './touch-input'
import { COMPACT_DRILL,compactEntry,entries,RED_DRILL,redEntries,redRunSummary } from './compact-drill'
import { createStudio, isPad, isRed, selectDrill, spawnAt, type Drill } from './training'
import { TrainingReplay } from './training-replay'
import { FinishTake,finishDuration } from './finish-take'
import {createRaceFilm} from './race-film'
import { insidePassage } from './course-aurora'
import { impactStrength } from './chase-motion'
import { RenderBudget } from './render-budget'
import {createSpeedBench,trialTip} from './speed-bench'
import type {TrialPad} from './training-course'
import { steppingPad } from './test-drive'

type Mode = 'garage' | 'loading' | 'count' | 'drive' | 'pause' | 'finish' | 'replay'
type Control = Action | 'spray' // Touch has a separate spray button and automatic throttle.
type World = Awaited<ReturnType<typeof createWorld>>
type Choice = [string, ()=>void]
type RecordData = { best:number, laps:number, speed:number, minis:number }
const levels={easy:'新手',normal:'标准',hard:'高手'}
function blankScores(){
  return {race:{easy:0,normal:0,hard:0,games:0,wins:0},time:{best:0,laps:0,speed:0,minis:0},ghost:null as GhostRun|null}
}
const historyByCourse=new Map<string,ReturnType<typeof blankScores>>()
let scores=blankScores()
let profile:Handling='deep'
const profiles=['deep','sport','assist'] as const
let raceKey='',storeKey=''
let standingsRecord=scores.race
let selected:Difficulty='normal', sprint=false, showGhost=true
let race:ReturnType<typeof createRace>|undefined
// Development laps share the normal 60 Hz physics and rendering, but never
// write trial scores or ghosts. The production build excludes this import.
let roadTest:ReturnType<typeof import('../tests/roadTest').roadTest>|undefined
let localDrive:'live'|'step'|undefined
let benchOn:TrialPad=false,benchWaiting=false,chosenSpeed=240
let bench:ReturnType<typeof createSpeedBench>|undefined
let stepPad:ReturnType<typeof steppingPad>|undefined
let recording:ReturnType<typeof createRecorder>|undefined
let ghost:GhostRun|null=null
let queuedSprays=0
let throttleKey='', sprayKey=''
let lastDirection=0
let mode:Mode='garage', world:World | undefined, hud:ReturnType<typeof createHud> | undefined
let touch=matchMedia('(pointer:coarse)').matches
let last=0, count=0, remaining=0, seenCount=0
const budget=new RenderBudget()
let prePause:'drive'|'count'='drive'
let studio:ReturnType<typeof createStudio>|undefined
let returnTo:'drive'|'pause'|'finish'='drive'
const resting={throttle:false,brake:false,steer:0,drift:false,nitro:false,spray:false}
let record:RecordData=scores.time, storageOK=true
const audio=new RaceSound()
bindMahjongAudio(()=>audio.effectsBus)
const music=new Soundtrack({lobby:coastline,race:overdrive})
const canvas=el('world') as HTMLCanvasElement
const overlay=el('overlay'),controls=el('utilities'),countText=el('count')
const keys=new Set<string>()
// Keep the physical codes of taps that finish before the next simulation tick.
const tappedKeys=new Set<string>()
// Very short correction taps can begin and end between two simulation steps.
const taps=new Set<Action>()
let watching:number|undefined
const pads=createTouchInput(el('race'),()=>watching===undefined&&(mode==='count'||mode==='drive'),queuePress)
const setTouch=(val:boolean)=>{touch=val;el('app').classList.toggle('touch',val)}
setTouch(touch)
const optionKey='lumen.harbor.options.v2'
function read(key:string){
  try{return JSON.parse(localStorage.getItem(key)||'{}')??{}}catch{storageOK=false;return {}}
}
function mergeRecords(){
  const old=read(storeKey), stats=read(raceKey)
  const better=(a:number,b:number)=>Number.isFinite(b)&&b>0?Math.min(a||Infinity,b):a
  const higher=(a:number,b:number)=>Number.isFinite(b)?Math.max(a,b):a
  record.best=better(record.best,old.best)
  for(const k of ['laps','speed','minis'] as const)record[k]=higher(record[k],old[k])
  for(const k of ['easy','normal','hard'] as const)standingsRecord[k]=better(standingsRecord[k],stats[k])
  for(const k of ['wins','games'] as const)standingsRecord[k]=higher(standingsRecord[k],stats[k])
}
const opts=read(optionKey)
const display={
  rain:opts.rain!==false, film:opts.film!==false,
  compact:opts.compact===true, economy:opts.economy===true
}
el('app').classList.toggle('compactRace',display.compact)
let chosen=selection(opts)
sprint=opts.sprint===true
type Challenge={choice:typeof chosen,profile:Handling,rival?:RankEntry,target?:GhostRun}
type RankRun=Challenge & {mode:'rank',initial:RankBoard,recorder:ReturnType<typeof createRankRecorder>}
type MedalRun=Challenge & {mode:'medal',kind:MedalKind,tier:MedalTier,target:GhostRun,ghostCar:number}
let challenge:RankRun|MedalRun|undefined
const drivingProfile=()=>challenge?.profile??profile
const medalKind=(handling:Handling):MedalKind=>handling==='assist'?'assist':'manual'
const medalBook=createMedalBook()
const builds=loadBuilds(opts.builds)
// v0.11 stored only the active car's paint. Migrate it before switching cars.
if(chosen.paint!==undefined && !builds[chosen.car.id])
  builds[chosen.car.id]={paint:chosen.paint,kit:{...stock}}
const currentKit=()=>builds[chosen.car.id]?.kit??stock
let length=getCourse(chosen.course.id).length
const distance=(laps=1)=>(length*laps/1000).toFixed(2)+' km'
const preview=marina()
homeMenus(preview.stop)
;(el('backdrop') as HTMLImageElement).src=marinaURL
function showEvent(){
  const name=chosen.course.name+' · '+(sprint?'六车竞速':'计时挑战')
  el('trackBadge').querySelector('span')!.textContent=name
  el('trackBadge').setAttribute('aria-label','选择赛道，当前'+name)
  el('start').title=(sprint?levels[selected]+' · 3 圈':'单圈计时')+' · Enter 开跑'
}
function updateLobby(){
  const {car,course,paint,label}=chosen
  social.setCar(car.id)
  length=getCourse(course.id).length
  el('carBadge').querySelector('span')!.textContent=label
  showEvent()
  el('loadingCourse').textContent=course.name
  preview.show(car.id,paint,currentKit())
}
updateLobby()
function selectHandling(next:Handling){
  scores.ghost=ghost
  profile=next
  const suffix=(profile==='assist'?'v1':profile+'.v1')+(chosen.scope?'.'+chosen.scope:'')
  scores=historyByCourse.get(suffix)??blankScores()
  historyByCourse.set(suffix,scores)
  ghost=scores.ghost
  standingsRecord=scores.race
  record=scores.time
  storeKey='lumen.harbor.trial.'+suffix
  raceKey='lumen.harbor.sprint.'+suffix
  mergeRecords()
  if(record.best)social.recordLap(chosen.course.id,record.best)
  for(const id of profiles)el(id).setAttribute('aria-pressed',String(id===profile))
  refreshMedalCount()
}
selectHandling(opts.profile==='assist'||opts.profile==='sport'?opts.profile:'deep')
function handlingLabel(){return drivingProfile()==='deep'?'大角度':drivingProfile()==='sport'?'自由操控':'原版辅助'}
for(const id of profiles)el(id).onclick=()=>{
  if(mode!=='garage'||!overlay.hidden||editing())return
  selectHandling(id);save();el(id).blur()
}
const mix=readMix(opts.audio,!!(opts.muted??read('lumen.harbor.trial.v1').muted))
const isQuiet=()=>!(mix.music&&mix.musicVolume||mix.effects&&mix.effectsVolume)
if(Object.hasOwn(levels,opts.level))selected=opts.level
showEvent()
showGhost=opts.ghost!==false
function save(key=optionKey){
  try{
    const value=key===storeKey?record:key===raceKey?standingsRecord:{
      audio:mix,muted:isQuiet(),builds,level:selected,sprint,ghost:showGhost,profile,car:chosen.car.id,paint:chosen.paint,course:chosen.course.id,...display,
    }
    localStorage.setItem(key,JSON.stringify(value))
    storageOK=true
  }catch{storageOK=false}
}
function unlockAudio(){
  if(!document.hidden&&!isQuiet())music.connect(audio.unlock())
}
function applyMix(){
  audio.mute(!mix.effects,mix.effectsVolume)
  music.configure(mix)
  el('audio').classList.toggle('muted',isQuiet())
  el('audio').title=isQuiet()?'声音设置 · 已静音':'声音设置'
}
let lastSample=-Infinity
const mixer=createAudioView({
  read:()=>mix,
  change(patch){
    Object.assign(mix,patch)
    applyMix()
    unlockAudio()
    if((patch.effects||patch.effectsVolume)&&performance.now()-lastSample>120){
      lastSample=performance.now()
      audio.cue('click')
    }
    save()
  },
  leave:syncMusic
})
function syncMusic(){
  if(mode==='finish'||mode==='garage')music.setScene('lobby')
  else if(mode==='loading')music.setScene('grid')
  else if(mode==='pause'||mode==='replay'||!overlay.hidden)music.setScene(mixer.visible()?'preview':'paused')
  else music.setScene(mode==='drive'?'race':'grid')
}
function openMixer(){
  unlockAudio()
  music.retry()
  mixer.open()
  syncMusic()
}
applyMix()
function clear(){
  keys.clear();pads.clear();taps.clear();tappedKeys.clear()
  lastDirection=0
  queuedSprays=0
  throttleKey=sprayKey=''
}
function isDown(action:Control){
  for(const code of keys)if(actionFor(code)===action)return true
  return pads.held(action)
}
function queuePress(action:Control){
  if(isDown(action))return
  if(action==='left'||action==='right')lastDirection=action==='right'?1:-1
  if(mode!=='drive')return
  if(action==='spray')queuedSprays=Math.min(2,queuedSprays+1)
  else if(action==='left'||action==='right'||action==='brake'||action==='drift'||action==='nitro')taps.add(action)
}
function settings(){
  clear()
  editBindings(()=>{clear();pads.resize();hud?.controls(!!localDrive||studio?.drill?.autoThrottle);if(mode==='pause')drawPaused()},touch)
}
function cycleCar(direction:number){
  const pos=vehicles.indexOf(chosen.car)
  const car=vehicles[(pos+direction+vehicles.length)%vehicles.length].id
  chosen=selection({course:chosen.course.id,car,paint:builds[car]?.paint})
  selectHandling(profile)
  updateLobby()
  save()
}
function chooseCar(){openCar()}
function openCar(picked?:()=>void){
  preview.stop()
  openGarage(chosen.car.id,chosen.paint,builds,(car,paint,kit)=>{
    builds[car]={paint,kit}
    chosen=selection({course:chosen.course.id,car,paint})
    selectHandling(profile)
    updateLobby()
    save()
    picked?.()
  },settings)
}
function chooseTrack(){
  openTracks(chosen.course.id,sprint,(course:CourseId,isRace:boolean)=>{
    chosen=selection({course,car:chosen.car.id,paint:chosen.paint})
    selectHandling(profile)
    updateLobby()
    save()
    if(isRace)selectRace()
    else trial()
  },settings)
}
let clearTrial:(()=>void)|undefined
function leaveTrial(){
  clearTrial?.()
  clearTrial=undefined
}
function hide(){
  if(mode!=='replay')leaveTrial()
  overlay.hidden=true; controls.hidden=mode!=='garage'
  syncMusic()
  ;(document.activeElement as HTMLElement|null)?.blur()
}
let backAction=hide
function panel(title:string,html:string,choices:Choice[],back:()=>void=hide){
  leaveTrial()
  backAction=back
  el('panel').className=''
  el('heading').textContent=title
  el('content').innerHTML=html
  el('choices').replaceChildren()
  choices.forEach(([label,action],i)=>{
    const button=document.createElement('button')
    button.className='big'+(i===0?' yellow':'')
    button.textContent=label
    button.onclick=()=>action()
    el('choices').append(button)
  })
  overlay.hidden=false
  controls.hidden=true
  syncMusic()
  el('panel').scrollTop=0
  el('content').scrollTop=0
  ;(el('choices').firstElementChild as HTMLButtonElement)?.focus({preventScroll:true})
}
function row(label:string,value:string){return '<div class="row"><b>'+label+'</b><i>'+value+'</i></div>'}
function visuals(){
  const settings:[keyof typeof display,string,string,string][]=[
    ['economy','画面质量','自动','流畅'],
    ['compact','驾驶界面','标准','精简'],
    ['rain','星潮大桥','晴夜','雨夜'],
    ['film','起跑与冲线镜头','关闭','开启']
  ]
  panel('画面设置',settings.map(([key,label,off,on])=>
    '<div class="row viewRow"><b>'+label+'</b><div role="group" aria-label="'+label+'">'+
    [off,on].map((name,i)=>'<button type="button" data-view="'+key+'" aria-pressed="'+(display[key]===!!i)+'">'+name+'</button>').join('')+
    '</div></div>').join('')+'<p>精简模式隐藏小地图和键位表，减少操作提示。流畅模式降低渲染分辨率。</p>',
    [['完成',hide]])
  for(const [key] of settings){
    const buttons=el('content').querySelectorAll<HTMLButtonElement>('[data-view="'+key+'"]')
    buttons.forEach((btn,i)=>btn.onclick=()=>{
      display[key]=!!i
      buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===btn)))
      el('app').classList.toggle('compactRace',display.compact)
      save()
    })
  }
}
function guide(){
  const jet=touch?'小喷':'油门',nitro=touch?'N₂O':keyLabel('nitro')
  const [first,second]=throttleLabels()
  const slide=touch?'漂移':keyLabel('drift')
  const data=touch?[
    ['自动油门','按住刹车减速，停车后继续按可倒车'],
    ['转向与漂移','按住漂移，另一指在方向键之间滑动换向'],['按键设置','选手机触控，可拖动按键并调整大小']
  ]:[
    ['加速　·　刹车倒车',keyLabel('throttle',true)+'　·　'+keyLabel('brake',true)],
    ['左转　·　右转',keyLabel('left',true)+'　·　'+keyLabel('right',true)],
    ['漂移　·　氮气',keyLabel('drift',true)+'　·　'+keyLabel('nitro',true)],
    ['复位　·　暂停',keyLabel('reset',true)+'　·　'+keyLabel('pause',true)]
  ]
  const [into,out]=['cape','citrus'].includes(chosen.course.id)?['左','右']:['右','左']
  const guideText='车速达到 60 km/h 后，'+into+'转时按住 '+slide+' 入漂。'+
    (profile!=='assist'?'高速入漂时轻点'+out+'转，再按回'+into+'转可侧身。松开 '+slide+' 后车尾会继续滑，'+(profile==='deep'?'反打逐渐回正，按回原方向和 '+slide+' 可续漂。':'轻点'+out+'转可快速拉正。')+'蓄好小喷后，按住 '+slide+' 持续'+out+'转可换'+out+'漂。'+
      (autoSpray()?'换向时自动接喷。':'换向时点 '+jet+' 接喷。'):'出弯轻点'+out+'转反打，松开 '+slide+'。辅助模式会帮你修正弯道方向。')+
    (!autoSpray() && !touch && second?'也可一直按住 '+second+'，出弯点两次 '+first+' 双喷。':'')
  if(profile==='deep')data.push(['连续控角','方向和 '+slide+' 一起按。按得越久，路线转得越多，最多可掉头 180°'])
  if(profile!=='assist')data.push(
    ['点漂','短按方向和 '+slide+'，松手后轻点反向拉正'],
    ['弯中控角',profile==='deep'?'按住方向和 '+slide+'，沿弧线转弯，短松方向收角':'按住 '+slide+'，松方向收角，补方向贴弯'],
    ['同向连漂','蓄好小喷后松漂，0.35 秒内同向再漂'+(autoSpray()?'':'，可同时按 '+jet)])
  data.push(
    [autoSpray()?'自动小喷':touch?'手动小喷':'油门小喷',autoSpray()?'松漂自动喷射，可在按键设置切换':touch?'松漂后点小喷，蓄好双喷可连点两次':'出弯松开再按加速键，双喷再松按一次'],
    ['断位漂移','反打松漂后，0.35 秒内再点 '+slide],
    ['氮气双喷',autoSpray()?'松漂前开 '+nitro+'，接自动双喷':nitro+' → '+jet+' → '+jet+'　或　'+jet+' → '+nitro+' → '+jet])
  if(!autoSpray())data.push(['Link 喷','双喷就绪后稍等，看到 Link 就连点两次'+jet])
  data.push(['云海天梯 · 腾空喷',autoSpray()?'飞越跳台和落地时自动接喷':touch?'离地后点小喷，落地再点一次':'离地后松开再按油门，落地再松按一次'])
  panel('驾驶指南 · '+handlingLabel(),data.map(([a,b])=>row(a,b)).join('')+'<p>'+guideText+'</p>',[['计时练习',trial],['返回',hide]])
  el('panel').classList.add('guide')
}
function stats(){
  mergeRecords()
  panel('个人纪录 · '+handlingLabel(),row(chosen.course.name,chosen.label)+row('计时挑战','单圈最佳　/　'+record.laps+' 圈')+
    '<div id="bestTime">'+(record.best?clock(record.best):'--:--.--')+'</div>'+
    row('计时极速 / 小喷',record.speed+' km/h　/　'+record.minis+' 次')+
    row('六车竞速',standingsRecord.games+' 场　/　'+standingsRecord.wins+' 冠')+
    Object.entries(levels).map(([k,v])=>row(v+' · 三圈最佳',standingsRecord[k as Difficulty]?clock(standingsRecord[k as Difficulty]):'--:--.--')).join('')+
    '<p>'+(storageOK?'纪录保存在当前浏览器。':'本次纪录仅在当前页面保留。')+'</p>',
    [['计时挑战',trial],['返回',hide]])
}
function runEvent(isRace:boolean){
  sprint=isRace
  showEvent()
  save()
  void start()
}
function trial(){runEvent(false)}
function selectRace(){
  let pending=selected
  mergeRecords()
  const descriptions={easy:'对手入弯前会主动减速，适合熟悉路线。',normal:'对手会争夺内线，利用出弯小喷和氮气超车。',hard:'对手更早入弯，频繁漂移，并把氮气留给直道。'}
  panel('六车竞速',row(chosen.course.name+' · '+handlingLabel(),'3 圈　/　'+distance(3))+
    '<div id="difficulty">'+Object.entries(levels).map(([k,v])=>'<button data-level="'+k+'">'+v+'</button>').join('')+'</div>'+
    '<div id="pace"></div>'+row('三圈最佳','<span id="levelBest"></span>'),
    [['开始竞速',()=>{selected=pending;runEvent(true)}],['返回',hide]])
  const options=Array.from(document.querySelectorAll<HTMLButtonElement>('[data-level]'))
  function select(k:Difficulty){
    pending=k
    for(const b of options)b.setAttribute('aria-pressed',String(b.dataset.level===pending))
    el('pace').textContent=descriptions[k]
    el('levelBest').textContent=standingsRecord[k]?clock(standingsRecord[k]):'--:--.--'
  }
  for(const b of options)b.onclick=()=>select(b.dataset.level as Difficulty)
  select(selected)
}
let clearResults:(()=>void)|undefined
let take:FinishTake|undefined
const film=createRaceFilm(el('app'),el('finishShot'))
let shotTime:number|undefined,shotFocus:HTMLElement|null=null
let shotDone:(()=>void)|undefined
function endShot(){
  if(shotTime===undefined)return
  shotTime=undefined
  holdFinish()
  el('finishShot').hidden=true
  el('app').classList.remove('cinematic')
  shotFocus?.focus({preventScroll:true})
  shotFocus=null
  shotDone?.()
  shotDone=undefined
}
function holdFinish(){
  if(mode!=='finish'||!clearTrial||!world)return
  const d=world.drive
  const frame=take?.ready?take.sample(1):{
    t:1,player:d,side:d.offset>0?-1:1,others:[]
  }
  world.resetView()
  world.photo(0,frame,true)
}
function startShot(time?:number,previous?:number){
  if(!world||!take?.ready||!display.film||document.hidden||portrait.matches||
    matchMedia('(prefers-reduced-motion: reduce)').matches)return
  shotFocus=document.activeElement as HTMLElement|null
  film.showRecord(time,previous)
  world.resetView()
  el('finishShot').hidden=false
  el('app').classList.add('cinematic')
  el('skipShot').focus({preventScroll:true})
  shotTime=0
  scheduleFrame()
  world.photo(0,take.sample(0),film.hasRecord())
}
function animateShot(dt:number){
  if(shotTime===undefined)return
  const prev=shotTime
  shotTime+=dt*1000
  if(shotTime>=finishDuration||!world||!take){endShot();return}
  const next=shotTime/finishDuration
  const frame=take.sample(next)
  const travelled=(next-prev/finishDuration)*13*(1.55-1.10*next)
  world.photo(Math.min(.08,travelled/Math.max(10,frame.player.speed)),frame,film.hasRecord())
}
const rooms=createRooms({
  social,
  readInput,
  home:garage,
  warm:warmSky,
  progress(ready,total,local){
    el('wait').classList.add('racers')
    el('wait').style.setProperty('--ready',String(ready/total))
    el('loadingStatus').textContent=(local?'等待车手就绪':'正在准备赛道')+'　'+ready+' / '+total
  },
  selected:()=>({course:chosen.course.id,car:chosen.car.id,paint:chosen.paint,kit:currentKit(),profile}),
  garage:openCar,
  async load(course,active){
    endShot()
    clearResults?.();clearResults=undefined
    mode='loading';clear();hide();unlockAudio();audio.silence()
    el('loadingCourse').textContent=tracks.find(t=>t.id===course)!.name
    el('wait').hidden=false
    race=recording=roadTest=undefined
    warmSky()
    // Background tabs may stop receiving paint callbacks. Do not block the
    // entire grid on an optional loading-panel paint.
    if(!document.hidden)await new Promise<void>(resolve=>{
      const id=requestAnimationFrame(()=>{clearTimeout(timer);resolve()})
      const timer=setTimeout(()=>{cancelAnimationFrame(id);resolve()},100)
    })
    if(!active())return
    const previous=world
    const result=await prepareWorld(course,true)
    for(const p of rooms.roster){
      const color=p.paint??vehicles.find(v=>v.id===p.car)!.color
      teamColors[p.id+1]='#'+color.toString(16).padStart(6,'0')
    }
    if(result!==previous||!hud)hud=createHud(result.track,result.drive,tracks.find(t=>t.id===course))
    return result
  },
  begin(){
    el('garage').hidden=true;el('race').hidden=false;el('wait').hidden=true
    beginCountdown(3)
    el('pauseRace').title='联机菜单 Esc'
    el('pauseRace').setAttribute('aria-label','联机菜单 Esc')
  },
  finish:friendsResult
})
mountSocialView()
social.init({host:rooms.hostInvitation,join:rooms.join})

const ranking=createRankClient()
function includeBest(board:RankBoard){
  if(board.me&&board.kind!=='weekly')medalBook.record(board.course,board.kind,board.me.time)
  return board
}
async function readBoard(course:CourseId,kind:RankKind,force=false){
  // Import an old public PB only when the driver already requested this
  // board. Opening the medal book must work without any network requests.
  return includeBest(await ranking.load(course,kind,force))
}
const rankView=createRankView({...ranking,load:readBoard,start:startRank,leave:garage,
  recommend(data){
    if(data.kind==='weekly')return
    rankView.close()
    rankSummary=data
    const best=medalBook.best(data.course,data.kind)??data.time
    medalResult.recommend({course:data.course,kind:data.kind,best,board:data.board})
  },
  practice(course,kind){
    rankView.close()
    medalView.open(course,kind,'ghost',nextTier(officialRuns(course,kind),medalBook.best(course,kind)))
  }
})
let rankSummary:RankResult|undefined
let returnGoal:{course:CourseId,kind:MedalKind}|undefined
const medalView=createMedalView({best:medalBook.best,start:startMedal,leave:garage})
const medalResult=createMedalResult({
  async load(course,kind){
    // No directory reads are needed for medal runs. Only the driver's
    // explicit request for recommendations can look for public rivals.
    if(social.state.available)return readBoard(course,kind)
  },
  async start(course,kind,target){
    if(rankSummary&&typeof target!=='number')return startRank(course,kind,target)
    return startMedal(course,kind,target)
  },
  back(){
    if(rankSummary){
      const summary=rankSummary
      rankSummary=undefined
      rankView.result(summary)
    }else if(returnGoal){
      const {course,kind}=returnGoal
      medalView.open(course,kind,'goals')
    }else garage()
  }
})
function refreshMedalCount(){
  const kind=medalKind(profile)
  const count=tracks.filter(({id})=>earned(officialRuns(id,kind),medalBook.best(id,kind))!==undefined).length
  el('medalCount').textContent=count?count+' / '+tracks.length:'官方幽灵'
}
el('medals').onclick=()=>{
  social.screen('other')
  medalView.open(chosen.course.id,medalKind(profile))
}
async function startMedal(course:CourseId,kind:MedalKind,goal:MedalTier|RankEntry){
  const token=rankSession
  const runs=officialRuns(course,kind)
  const tier=typeof goal==='number'?goal:nextTier(runs,medalBook.best(course,kind))
  const rival=typeof goal==='number'?undefined:goal
  const run=runs[tier]
  const target=rival?await ranking.ghost({course,kind},rival):replayGhost(course,run.car,run.profile,run.tape)
  if(!target||!rival&&medalTicks(target.time)!==medalTicks(run.time))throw Error('幽灵录像不可用，请更换目标')
  if(token!==rankSession||!medalView.visible()&&!medalResult.visible())return
  medalView.close()
  medalResult.close()
  rankSummary=undefined
  const choice=selection({course,car:chosen.car.id,paint:chosen.paint})
  const handling=kind==='assist'?'assist':profile==='sport'?'sport':'deep'
  challenge={mode:'medal',choice,profile:handling,kind,tier,target,rival,ghostCar:rival?.car??run.car}
  await start()
}
async function finishMedal(run:MedalRun,time:number){
  const {choice,kind,tier,rival}=run,course=choice.course.id
  const result=medalBook.record(course,kind,time)
  startShot(time,result.previous)
  if(shotTime!==undefined)await new Promise<void>(resolve=>{shotDone=resolve})
  if(challenge!==run)return
  showGarage('other')
  returnGoal={course,kind}
  medalResult.result({course,kind,car:choice.car.id,time,tier,rival,...result})
}
const consent=el('rankConsent') as HTMLDialogElement
let accepted=false,rankSession=0
function agreeToPublish(){
  if(!social.state.available||accepted)return Promise.resolve(true)
  return new Promise<boolean>(resolve=>{
    consent.returnValue=''
    consent.addEventListener('close',()=>{
      accepted=consent.returnValue==='yes'
      resolve(accepted)
    },{once:true})
    consent.showModal()
  })
}
function updateWeekly(){
  const {course}=ranking.weekly(),button=el('weeklyRace')
  const image=button.querySelector('img')!
  if(image.dataset.track===course)return
  image.dataset.track=course
  image.src=thumbnails[course]
  button.querySelector('b')!.textContent=rankCourse(course)
}
function openRank(course:CourseId,kind:RankKind){
  social.screen('other')
  rankView.open(course,kind)
}
function returnToBoard(){
  const previous=challenge
  showGarage('other')
  if(previous?.mode==='rank')openRank(previous.initial.course,previous.initial.kind)
  else if(previous)medalView.open(previous.choice.course.id,previous.kind,previous.rival?'goals':'ghost',previous.tier)
}
async function startRank(course:CourseId,kind:RankKind,rival?:RankEntry){
  const token=rankSession
  const current=ranking.weekly()
  if(!await agreeToPublish())return
  const initial=await readBoard(course,kind)
  if(kind==='weekly'&&current.week!==initial.week)throw Error('本周挑战已更新，请重新进入')
  const target=rival?await ranking.ghost({course,kind,week:initial.week},rival):undefined
  if(token!==rankSession||!rankView.visible()&&!medalResult.visible())return
  // Keep the garage, trial ghost, tuning, records and saved handling intact.
  const choice=selection(kind==='weekly'?{course,car:current.car}:{course,car:chosen.car.id,paint:chosen.paint})
  const handling=kind==='weekly'?current.profile:kind==='assist'?'assist':profile==='sport'?'sport':'deep'
  rankView.close()
  medalResult.close()
  rankSummary=undefined
  challenge={mode:'rank',initial,choice,target,rival,profile:handling,recorder:createRankRecorder()}
  await start()
}
async function finishRank(run:RankRun,time:number){
  const {initial,rival,profile,choice}=run
  const {course,kind,week}=initial,car=choice.car.id,tape=run.recorder.finish()
  if(kind!=='weekly')medalBook.record(course,kind,time)
  const summary:RankResult={course,kind,time,car,rival}
  const submit=async():Promise<RankResult>=>{
    if(!tape)return {...summary,error:'超出单圈录制上限，未提交成绩'}
    try{
      const board=await ranking.submit({course,kind,week,car,profile,time,tape},initial)
      return {...summary,board:includeBest(board)}
    }catch(e){
      return {...summary,error:e instanceof Error?e.message:'成绩未提交',retry:async()=>{
        const token=rankSession
        const result=await submit()
        if(token===rankSession&&rankView.visible())rankView.result(result)
      }}
    }
  }
  startShot()
  const response=submit()
  if(shotTime!==undefined)await new Promise<void>(resolve=>{shotDone=resolve})
  if(challenge!==run)return
  panel('正在核验成绩',row(rankCourse(course),clock(time)),[['返回榜单',returnToBoard]],returnToBoard)
  const result=await response
  if(challenge!==run)return
  showGarage('other')
  rankView.result(result)
}
updateWeekly()
if(!social.state.available)el('rankings').querySelector('span')!.textContent='本机练习榜'
el('rankings').onclick=()=>openRank(chosen.course.id,profile==='assist'?'assist':'manual')
el('weeklyRace').onclick=()=>openRank(ranking.weekly().course,'weekly')
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateWeekly()})
window.setInterval(()=>{if(mode==='garage'&&!document.hidden)updateWeekly()},60000)

function garage(){showGarage('garage')}
function showGarage(screen:'garage'|'other'){
  if(localDrive)hud?.controls()
  localDrive=undefined
  clearBench()
  benchOn=false
  stepPad?.close();stepPad=undefined
  resetSpectator()
  film.skip()
  endShot()
  rankSession++
  challenge=undefined
  rankSummary=returnGoal=undefined
  delete el('race').dataset.medal
  el('race').style.removeProperty('--tier')
  refreshMedalCount()
  el('resetCar').hidden=false
  el('race').classList.remove('ranked')
  updateWeekly()
  clearResults?.();clearResults=undefined
  social.screen(screen)
  studio?.dispose()
  studio=undefined
  if(import.meta.env.DEV){roadTest?.close();roadTest=undefined}
  mode='garage';mixer.close();clear();hide()
  canvas.hidden=true;el('race').hidden=true;el('garage').hidden=false;el('wait').hidden=true
  el('loadingCourse').textContent=chosen.course.name
  countText.textContent='';audio.silence()
}
function beginCountdown(seconds:number){
  // The race surface was hidden while joining the room or rotating the phone.
  pads.resize()
  if(stepPad){
    mode='drive'
    hide()
    countText.textContent=''
    stepPad.show(true)
    syncRace(true)
    world!.render(0)
    return
  }
  scheduleFrame()
  budget.resetWindow()
  count=seconds;seenCount=0;mode='count';last=performance.now();remaining=0
  hide()
  countText.textContent=String(seconds)
  syncRace(false)
}
const spectate=el('spectate'),switchRacer=el('switchRacer')
let available:number[]=[]
function follow(target?:number){
  if(target===watching)return
  watching=target
  clear()
  audio.silence()
  el('race').classList.toggle('spectating',target!==undefined)
  if(target===undefined)pads.resize()
}
function resetSpectator(){
  if(watching!==undefined){
    follow()
    world?.traffic([])
  }
  available=[]
  spectate.hidden=switchRacer.hidden=true
}
spectate.onclick=()=>{
  if(rooms.race&&mode==='drive')follow(watching===undefined?available[0]:undefined)
}
switchRacer.onclick=()=>{
  if(watching!==undefined&&available.length)follow(available[(available.indexOf(watching)+1)%available.length])
}
function syncRace(active:boolean){
  const d=world!.drive, pack=race?.standings()
  const contenders:Traffic[]=[]
  const live=rooms.race
  if(live){
    const order=live.standings(),me=order.find(p=>p.id===rooms.id)!
    order.forEach((p,i)=>{
      if(p!==me && !p.finish && !p.dnf && rooms.roster.find(m=>m.id===p.id)?.online){
        contenders.push({id:p.id+1,name:p.name,car:p.car,paint:p.paint,kit:p.kit,state:p.state,place:i+1})
      }
    })
    // Follow a stable seat through overtakes. A finished or disconnected
    // driver gives the camera to the next active racer.
    if(me.finish||me.dnf){
      available=contenders.map(o=>o.id)
      if(watching!==undefined&&!available.includes(watching))follow(available[0])
      spectate.hidden=!available.length
      switchRacer.hidden=watching===undefined||available.length<2
      const caption=watching===undefined?'观战':me.dnf?'退出观战':'继续驾驶'
      if(spectate.textContent!==caption)spectate.textContent=caption
    }
    const watch=watching===undefined?undefined:contenders.find(p=>p.id===watching)
    const notice=watch?'观战 · '+watch.name:me.dnf?'已退赛 · 等待结算':me.finish?'已冲线 · 可继续驾驶':Number.isFinite(live.left)?'首车已冲线':''
    world!.traffic(contenders,watching)
    if(watch&&overlay.hidden&&!document.hidden){
      const q=watch.state
      audio.update(q.speed,q.drift,q.boost,0,world!.course==='bridge'&&world!.rain,false,q.speed>5,!!q.airHeight,0)
    }
    const finishLine=world!.track.length*rooms.laps
    // A guest can predict crossing before the host confirms the last gate.
    // Preserve the approach, but seal the shot only from an accepted result.
    if(me.finish||d.raceDistance<finishLine){
      take?.capture((me.finish?me.distance:d.raceDistance)-finishLine,me.finish?me.state:d,contenders,
        ()=>order.filter(p=>p!==me&&p.finish).map(p=>({...p,id:p.id+1})))
    }
    hud!.display(active&&!me.dnf&&!watch,{touch,driftHeld:isDown('drift'),throttleKey,sprayKey,keys},contenders,undefined,undefined,null,
      {rank:watch?.place??order.indexOf(me)+1,size:order.length,laps:rooms.laps,label:rooms.label,
        lap:watch?.place?order[watch.place-1].lap:undefined,status:rooms.status,
        time:me.finish||Math.max(0,rooms.elapsed/1000),notice,left:live.left,watch})
    return
  }
  let delta:number|null=null
  if(challenge){
    const {target,rival}=challenge
    if(target){
      const state=sampleGhost(target,d.elapsed)
      const car=challenge.mode==='medal'?challenge.ghostCar:rival?.car
      if(state&&d.lap===1)contenders.push({id:0,name:rival?.name??'官方幽灵',car,state,official:!rival})
      delta=ghostDelta(target,d)
    }
  }else if(pack){
    pack.forEach((r,i)=>{if(r.id && !r.finish)contenders.push({id:r.id,name:r.name,state:r.d,place:i+1})})
  }else if(!studio?.drill && !roadTest && !localDrive && ghost && showGhost && d.lap===1){
    const state=sampleGhost(ghost,d.elapsed)
    if(state)contenders.push({id:0,name:'个人幽灵',state})
    delta=ghostDelta(ghost,d)
  }
  world!.traffic(contenders)
  take?.capture(d.raceDistance-world!.track.length*(race?3:1),d,contenders,
    ()=>pack?.filter(r=>r.id&&r.finish).map(r=>({id:r.id,name:r.name,state:r.d}))??[])
  const target=challenge?challenge.target?.time:showGhost&&!roadTest&&!localDrive?ghost?.time:undefined
  const kind=challenge?.mode==='rank'?challenge.initial.kind:challenge?.kind
  const medal=challenge?.mode==='medal'&&!challenge.rival?medalLabels[challenge.tier]:undefined
  hud!.display(active,{touch,driftHeld:isDown('drift'),throttleKey,sprayKey,keys},contenders,pack,target,delta,undefined,kind,medal)
  if(studio?.drill){
    const {reel}=studio
    studio.show(reel.frames.at(-1)!)
    world!.traces.show(reel.frames,reel.baseline,reel.duration)
  }
}
let worldGrid=''
async function prepareWorld(course:CourseId|'practice',online=false,compact:boolean|'red'=false){
  canvas.hidden=false
  const {car,paint}=challenge?.choice??chosen
  const kit=challenge?.mode==='rank'&&challenge.initial.kind==='weekly'?stock:currentKit()
  // Traffic caches the mesh for each seat. Reuse the one current scene only
  // on an identical grid. Never carry a ranked ghost or online fleet offline.
  const training=course==='practice' && localDrive==='live' && benchOn
  const grid=online?JSON.stringify(rooms.roster.map(p=>[p.id,p.car,p.paint,kitId(p.kit)])):training?'bench-'+training:''
  if(challenge || grid!==worldGrid || !world || world.course!==course || world.compact!==compact || world.model!==car.id || world.paint!==paint || world.kit!==kitId(kit)||
    (course==='bridge'&&world.rain!==display.rain)){
    world?.dispose()
    world=undefined
    world=await createWorld(canvas,course,car.id,paint,kit,display.rain,!online,compact,training)
    worldGrid=challenge?'challenge':grid
    if(!online)hud=createHud(world.track,world.drive,course==='practice'?{id:course,name:'漂移训练场'}:(challenge?.choice??chosen).course)
  }else world.resize()
  world.setScale(budget.effectiveScale(display.economy))
  take=course!=='practice'&&display.film?new FinishTake(world.track.length):undefined
  world.traffic([])
  world.drive.profile=compact?'deep':drivingProfile()
  world.reset()
  return world
}
function trainingMenu(){
  selectDrill(chosen.label,handlingLabel(),drill=>start(drill),studio?.drill)
}

function seedDrill(drill:Drill){
  const {drive}=world!
  hud!.controls(drill.autoThrottle)
  world!.reset(()=>drive.practiceGrid(spawnAt(drill),drill.speed,isPad(drill)?compactEntry(drill.speed,isRed(drill)).x:0))
  studio!.reel.record(drive,resting)
  beginCountdown(2)
}

function retryDrill(){
  if(!studio?.drill || !world)return
  clear()
  audio.silence()
  studio.reel.restart()
  seedDrill(studio.drill)
}

function review(){
  if(!studio?.reel.ready || !world || (mode!=='drive'&&mode!=='pause'&&mode!=='finish'))return
  returnTo=mode
  stepPad?.show(false)
  mode='replay'
  scheduleFrame()
  clear()
  hide()
  audio.silence()
  countText.textContent=''
  bench?.show(false)
  studio.open()
  last=performance.now()
  drawReview(0)
}

function drawReview(dt:number,resized=false){
  const {reel}=studio!
  const prev=reel.time
  reel.update(dt)
  const {frame,overhead,reset}=studio!.render()
  if(benchOn==='hairpin')el('gapRead').textContent='偏移 '+frame.offset.toFixed(1)+'m'
  else if(benchOn)el('gapRead').textContent='横移 '+Math.abs(frame.offset).toFixed(1)+'m'+(overhead?' · 10m/格':'')
  if(!resized&&!reset&&prev===reel.time)return
  if(reset)world!.resetView()
  hud!.playback(frame)
  world!.traces.show(reel.frames,reel.baseline,reel.time)
  world!.render(reset?0:reel.time-prev,frame,overhead)
}

function exitReview(){
  if(mode!=='replay' || !world || !studio)return
  bench?.show(true)
  studio.close()
  studio.reel.seek(studio.reel.duration)
  clear()
  world.resetView()
  world.traces.hide()
  mode=returnTo
  syncMusic()
  if(returnTo==='drive')beginCountdown(2)
  else{
    syncRace(false)
    overlay.hidden=false
    ;(el('choices').firstElementChild as HTMLButtonElement)?.focus({preventScroll:true})
  }
  if(clearTrial)holdFinish()
  else world.render(0)
}

async function start(drill?:Drill){
  if(mode==='loading')return
  preview.stop()
  social.screen('racing')
  mode='loading';clear();hide();unlockAudio();audio.silence()
  el('loadingCourse').textContent=benchOn==='hairpin'?'极限窄弯':benchOn?'开阔试驾场':drill?'漂移训练场':(challenge?.choice??chosen).course.name
  el('wait').classList.remove('racers')
  el('loadingStatus').textContent='正在准备赛道…'
  el('wait').hidden=false
  warmSky()
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
  try{
    stepPad?.close();stepPad=undefined
    const previous=studio
    previous?.dispose()
    studio=undefined
    if(challenge){
      race=recording=roadTest=undefined
      if(challenge.mode==='rank')challenge.recorder=createRankRecorder()
      else if(!challenge.rival){
        el('race').dataset.medal=String(challenge.tier)
        el('race').style.setProperty('--tier',['#f3a270','#daedff','#ffdb24','#54f8ff'][challenge.tier])
      }
      await prepareWorld(challenge.choice.course.id)
      el('resetCar').hidden=true
      el('race').classList.add('ranked')
      el('garage').hidden=true;el('race').hidden=false;el('wait').hidden=true
      beginCountdown(3)
      if(document.hidden||portrait.matches)pause()
      return
    }
    if(drill){
      const {track}=await prepareWorld('practice',false,isRed(drill)?'red':isPad(drill))
      race=recording=roadTest=undefined
      studio=createStudio(new TrainingReplay(track.length),drill,exitReview)
      el('garage').hidden=true;el('race').hidden=false;el('wait').hidden=true
      seedDrill(drill)
      if(document.hidden||portrait.matches)pause()
      return
    }
    const {track,drive}=await prepareWorld(benchOn?'practice':chosen.course.id)
    race=sprint?createRace(track,drive,selected,Math.floor(Math.random()*1000)):undefined
    roadTest=undefined
    if(import.meta.env.DEV && !sprint && !chosen.scope && profile==='sport'){
      const kind=new URLSearchParams(location.search).get('roadTest')
      if(kind==='lap'||kind==='keys'||kind==='rhythm'||kind==='switch'||kind==='side')roadTest=(await import('../tests/roadTest')).roadTest(track,kind)
    }
    const slot=profile==='deep'?'deep':profile==='sport'?'tech':'techAssist'
    recording=sprint||roadTest||localDrive?undefined:createRecorder(track,slot)
    if(!sprint && !roadTest){
      const reel=!localDrive&&previous&&!previous.drill?previous.reel:new TrainingReplay(track.length)
      reel.restart()
      reel.record(drive,resting)
      studio=createStudio(reel,undefined,exitReview,track.shortcut)
      if(localDrive){
        hud!.controls(true)
        if(localDrive==='step'){
          el('resetCar').hidden=true
          stepPad=steppingPad(track,drive,input=>reel.record(drive,input),seconds=>{
            syncRace(true)
            world!.render(Math.min(.12,seconds),reel.frames.at(-1))
            if(drive.lap>1)finish()
          })
        }
      }else{
        // Keep the earlier best lap as the target until a faster run replaces it.
        const best=await loadGhost(track,slot,chosen.scope) ?? (chosen.scope||slot==='deep'?null:await loadGhost(track,profile))
        if(best&&(!ghost||best.time<ghost.time))ghost=best
      }
    }
    recording?.capture(drive)
    el('garage').hidden=true;el('race').hidden=false;el('wait').hidden=true
    beginCountdown(3)
    if(benchOn)armBench(chosenSpeed)
    if(race&&display.film&&!display.economy&&!portrait.matches)film.begin()
    if(document.hidden || matchMedia('(orientation:portrait)').matches)pause()
  }catch(error){
    console.error(error)
    if(challenge){
      mode='garage'
      panel('赛道加载失败','请确认浏览器已开启硬件加速。',[[challenge.mode==='medal'?'返回奖牌':'返回榜单',returnToBoard]],returnToBoard)
      el('wait').hidden=true
      return
    }
    garage()
    panel('赛道加载失败','请在支持 WebGL 2 的浏览器中打开，确认硬件加速已启用。',[['重试',()=>start(drill)],['返回',hide]])
  }
}
function resume(){
  if(mode!=='pause')return
  unlockAudio()
  beginCountdown(prePause==='count'?3:2)
}
function pause(manual=false){
  film.skip()
  if(mode==='replay'){studio?.reel.pause();return}
  if(mode!=='count'&&mode!=='drive')return
  if(stepPad&&!manual)return
  stepPad?.show(false)
  if(rooms.race){
    clear()
    if(!manual || !overlay.hidden)return
    audio.silence()
    const me=rooms.race.standings().find(p=>p.id===rooms.id)!
    const choices:Choice[]=[['继续比赛',hide]]
    if(!me.dnf&&!me.finish)choices.push(['退出比赛',()=>{rooms.retire();hide()}])
    choices.push([rooms.id?'离开房间':'解散房间',()=>panel('确认离开？',
      rooms.id?(me.finish?'离开后将无法查看本场结算。':'离开后本场将记为退赛。'):'解散后所有车手都会退出本场比赛。',
      [['继续比赛',hide],['确认离开',rooms.leave]],hide)])
    choices.push(['声音设置',openMixer])
    panel('联机菜单',me.finish?'成绩已锁定，可继续驾驶至结算。':'比赛继续计时，退出比赛后可在房间等待结算。',choices,hide)
    el('panel').className='pausing'
    return
  }
  prePause=mode; mode='pause';clear();audio.silence()
  countText.textContent=''
  drawPaused()
}
function drawPaused(){
  const d=world!.drive
  if(challenge){
    const {choice}=challenge
    const title=challenge.mode==='rank'&&challenge.initial.kind==='weekly'?'每周挑战':'暂停挑战'
    panel(title,row(choice.course.name,clock(d.elapsed))+
      row(choice.label,handlingLabel())+'<p>单圈挑战不能复位，可以重新开始。</p>',
      [['继续比赛',resume],['重新开始',start],[challenge.mode==='medal'?'返回奖牌':'返回榜单',returnToBoard],['按键设置',settings],['声音设置',openMixer]],resume)
    el('panel').className='pausing'
    return
  }
  if(studio?.drill){
    const {reel}=studio
    const choices:Choice[]=[['继续训练',resume],['再练一次',retryDrill],['回大厅',garage],
      ['按键设置',settings],['更换练习',trainingMenu]]
    if(reel.ready)choices.push(['慢动作回放',review])
    choices.push(['声音设置',openMixer])
    if(d.compact){
      panel('暂停训练',row(chosen.label+'　/　大角度',clock(d.elapsed))+
        row(d.compact.red?'红线掉头':'紧凑发夹弯',compactEntry(studio.drill.speed,d.compact.red).name+'起步　'+studio.drill.speed+' km/h')+
        row('实际转向',Math.round(Math.abs(d.travelYaw)*180/Math.PI)+'°')+
        row('碰壁',d.compact.hits+' 次'),choices,resume)
      return
    }
    const distance=Math.max(0,reel.frames.at(-1)!.distance-spawnAt(studio.drill))
    panel('暂停训练',row(chosen.label+'　/　'+handlingLabel(),clock(reel.frames.at(-1)!.time))+
      row('训练距离',Math.floor(distance)+' m　/　完成 '+Math.floor(distance/reel.length)+' 圈')+
      row('起步速度',studio.drill.speed+' km/h')+row('本次小喷',d.miniCount+' 次')+
      '<p>再练一次会保留上次走线，至少需前进 5 米。更换练习或离开训练场会清空记录。</p>',choices,resume)
    el('panel').className='pausing'
    return
  }
  const title=race?'竞速 · '+levels[selected]+'　第 '+d.lap+' / 3 圈':
    localDrive?trialName()+'　/　试驾':chosen.course.name+'　/　单圈计时'
  const rank=race?race.standings().findIndex(r=>!r.id)+1:0
  const info=rank?'当前第 '+rank+' 名':'本圈进度'
  const choices:Choice[]=[['继续比赛',resume],['重新开始',start],['回大厅',garage],
    ['按键设置',settings],['声音设置',openMixer]]
  if(!race&&!localDrive)choices.push(['幽灵 · '+(showGhost?'开':'关'),()=>{showGhost=!showGhost;save();drawPaused()}])
  if(studio?.reel.ready)choices.push(['慢动作回放',review])
  panel('暂停比赛',row(title,clock((race?.racers[0].total||0)+d.elapsed))+
    row('驾驶手感',handlingLabel()+'　·　'+(autoSpray()?'自动小喷':touch?'手动小喷':'油门小喷 '+keyLabel('throttle',true)))+
    (benchOn?row('起步速度',chosenSpeed+' km/h'):row(info,Math.floor(100*d.progress)+'%'))+
    '<p>'+(localDrive?'试驾自动油门，不计成绩。':race?'复位保留计时和已通过的检查点。':ghost?'最佳幽灵　'+clock(ghost.time)+'　·　幽灵不会碰撞':'跑完首个计时圈后，即可挑战自己的幽灵车。')+'</p>',
    choices,resume)
  el('panel').className='pausing'
}
function friendsResult(result:NetStanding[]){
  resetSpectator()
  mode='finish';clear();audio.silence();audio.cue('finish')
  mixer.close()
  countText.textContent=''
  const course=world!.course as CourseId
  social.remember(result,rooms.id,course)
  social.played('race',result[0]?.id===rooms.id&&!result[0].dnf&&result[0].finish>0)
  social.screen('results')
  hide()
  clearResults=showSocialResults({result,self:rooms.id,course,laps:rooms.laps,
    quick:rooms.quick,chat:rooms.chat,back:rooms.back,again:rooms.again,leave:rooms.toDirectory})
  // A final packet can arrive between animation frames. Freeze the confirmed
  // winner order before showing the local camera, never delay network replies.
  const me=result.find(p=>p.id===rooms.id)
  if(me?.finish){
    take?.capture(me.distance-world!.track.length*rooms.laps,me.state,
      result.filter(r=>r!==me&&!r.dnf&&!r.finish).map(r=>({...r,id:r.id+1})),
      ()=>result.filter(r=>r!==me&&r.finish).map(r=>({...r,id:r.id+1})))
    startShot()
  }
}
function raceResult(){
  const ranks=race!.settle()
  const me=race!.racers[0]
  const rank=ranks.indexOf(me)+1
  const previous=standingsRecord[selected]
  const isBest=!previous||me.finish<previous
  if(isBest)standingsRecord[selected]=me.finish
  standingsRecord.games++
  if(rank===1)standingsRecord.wins++
  save(raceKey)
  const lines=ranks.map((r,i)=>{
    const gap=i===0?'冠军':r.finish?'+'+(r.finish-ranks[0].finish).toFixed(2):'—'
    return '<div class="scoreLine'+(r.id?'':' player')+'"><b>'+(i+1)+'</b><span><i style="background:'+teamColors[r.id]+'"></i>'+r.name+'</span><span>'+(r.finish?clock(r.finish):'未完赛')+'</span><span>'+gap+'</span><span>'+ (r.times.length?clock(Math.min(...r.times)):'—')+'</span></div>'
  }).join('')
  const fast=Math.min(...me.times)
  const laps=me.times.map((time,i)=>'<span class="'+(time===fast?'fast':'')+'">L'+(i+1)+'　'+clock(time)+'</span>').join('')
  panel(rank===1?'夺得冠军':'完赛 · 第 '+rank+' 名',
    '<div class="podium"><b>'+chosen.course.name+'　/　'+levels[selected]+'　/　3 圈</b><i>'+(isBest?'个人新纪录　':'')+clock(me.finish)+'</i></div>'+
    '<div class="scoreLine titles"><span>#</span><span>车手</span><span>总用时</span><span>差距</span><span>最佳圈</span></div>'+lines+
    '<div class="lapTimes">'+laps+'</div>'+
    '<div class="metrics">极速 '+Math.round(me.d.topSpeed*3.6)+' km/h　·　小喷 '+me.d.miniCount+' 次'+(storageOK?'':'　·　仅本次可见')+'</div>',
    [['再来一局',start],['更换难度',()=>{garage();selectRace()}],['回大厅',garage]],garage)
  el('panel').className='results'
  startShot(me.finish,previous)
}
function padDone(){
  const run=world?.drive.compact
  return run && (run.finished || run.state==='missed' || run.state==='wrong' || run.state==='wide')
}

function finishPad(){
  const d=world!.drive,run=d.compact!
  mode='finish'
  clear();audio.silence()
  if(run.finished)audio.cue('finish')
  const route=run.red?'红线 · '+compactEntry(studio!.drill!.speed,true).name+'起步' : run.route==='inner'?'内线 · 3.2 米窄道':'外线 · 绕岛'
  const title=run.finished?(run.clean?'无碰撞通过':'完成练习'):
    run.state==='wide'?'出弯偏宽':run.state==='missed'?'错过窄道':'偏离路线'
  const detail=run.finished?row(route,clock(d.elapsed)):
    run.red?'<p>'+(run.state==='wide'
      ? '下次稍晚松漂，轻点左转拉正车头，沿红线贴墙驶出。'
      : '从左侧窄道向前开，右漂绕过中墙顶端，贴着墙的右侧驶出。')+'</p>':
    '<p>'+(run.state==='missed'?'沿橙色虚线从两道护栏之间穿过，出弯前短按右方向修正。':'从右侧出发，向左漂过弯顶，再沿左侧直道驶过终点。')+'</p>'
  const choices:Choice[]=[['再练一次',retryDrill],['更换练习',trainingMenu]]
  if(studio?.reel.ready)choices.push(['慢动作回放',review])
  choices.push(['回大厅',garage])
  let report=row('当前速度',Math.round(d.speed*3.6)+' km/h')
  if(run.red && studio){
    const {entry,apex,pedals}=redRunSummary(studio.reel.frames)
    if(entry!==undefined)report=apex===undefined?row('起漂',entry+' km/h'):row('起漂 → 弯顶',entry+' → '+apex+' km/h')
    report+=row('踏板',pedals)
  }
  panel(title,detail+row('碰壁',run.hits+' 次')+row('实际转向',Math.round(Math.abs(d.travelYaw)*180/Math.PI)+'°')+
    report,choices,garage)
}

function finish(){
  const d=world!.drive
  mode='finish';clear();audio.silence();audio.cue('finish')
  syncMusic()
  if(challenge?.mode==='medal'){void finishMedal(challenge,d.lastLap);return}
  if(challenge){void finishRank(challenge,d.lastLap);return}
  if(localDrive){
    stepPad?.close()
    panel('试驾完成 · 不计成绩',row(trialName(),chosen.label+' · '+handlingLabel())+
      row('单圈用时',clock(d.lastLap))+(stepPad?.report()??''),
      [['再跑一圈',start],['返回大厅',garage],['慢动作回放',review]],garage)
    return
  }
  if(roadTest){
    panel('试车完成 · 不计纪录',roadTest.report(d),[['再跑一圈',start],['返回大厅',garage]],garage)
    return
  }
  mergeRecords()
  if(race){raceResult();return}
  const prior=ghost?.time
  const gap=medalTicks(prior??0)-medalTicks(d.lastLap)
  const run=recording?.finish(d.lastLap)
  const replace=!!run&&(!ghost||run.time<ghost.time)
  const note=replace?'正在保存幽灵车…':run?'幽灵已保留，下次挑战可继续追赶。':'本圈超过录制限制，仅保留成绩。'
  const previous=record.best
  const isBest=!previous||previous>d.lastLap
  const kind=medalKind(profile),targets=officialRuns(chosen.course.id,kind)
  const progress=medalBook.record(chosen.course.id,kind,d.lastLap)
  const tier=earned(targets,progress.best),old=earned(targets,progress.previous)
  const medal=tier!==undefined&&tier!==old?' · <span class="trialMedal">首获'+medalLabels[tier]+'</span>':''
  record.laps++;record.minis+=d.miniCount;record.speed=Math.max(record.speed,Math.round(d.topSpeed*3.6))
  if(isBest)record.best=d.lastLap
  social.recordLap(chosen.course.id,d.lastLap)
  save(storeKey)
  panel(previous&&medalTicks(d.lastLap)<medalTicks(previous)?'刷新个人纪录':'冲线成功',
    row(chosen.course.name+'　/　单圈计时',chosen.label)+'<div id="bestTime">'+clock(d.lastLap)+'</div>'+
    row('个人最佳',clock(record.best)+medal)+(prior?row('对比上次幽灵',gap===0?'持平':(gap>0?'快 ':'慢 ')+(Math.abs(gap)/100).toFixed(2)+' 秒'):'')+
    row('极速 / 小喷次数',Math.round(d.topSpeed*3.6)+' km/h　/　'+d.miniCount+' 次')+
    '<p id="ghostMessage">'+(showGhost?note:'幽灵显示已关闭，可在暂停界面开启。')+'</p>'+
    (!storageOK?'<p>成绩仅在当前页面保留。</p>':''),
    [['再跑一圈',start],['返回大厅',garage],['慢动作回放',review]],garage)
  clearTrial=decorateTrial({course:chosen.course.name,time:d.lastLap,previous,onChallenge:()=>{
    const course=chosen.course.id
    showGarage('other')
    medalView.open(course,kind,'goals')
  }})
  if(replace && run){
    ghost=run
    const message=el('ghostMessage')
    message.dataset.save='pending'
    saveGhost(run,chosen.scope).then(ok=>{
      message.dataset.save=ok?'saved':'failed'
      if(!ok)message.textContent='本地存储不可用，幽灵仅在本次页面中保留。'
      else if(showGhost)message.textContent=prior?'已刷新幽灵车，下次开跑即可挑战。':'已保存首个幽灵车，再跑一圈与它同场。'
    })
  }
  startShot(d.lastLap,previous)
  if(shotTime===undefined)holdFinish()
}
function clearBench(){
  benchWaiting=false
  bench?.dispose()
  bench=undefined
}
function trialName(){
  return benchOn==='hairpin'?'极限窄弯 · 12 米':benchOn?'开阔试驾场':chosen.course.name
}
function armBench(v:number){
  if(!benchOn||localDrive!=='live'||!world||!['drive','count'].includes(mode))return
  if(v!==chosenSpeed)studio?.reel.clear()
  else studio?.reel.restart()
  chosenSpeed=v
  benchWaiting=true
  clear()
  world.reset(()=>world!.drive.practiceGrid(160,v))
  studio?.reel.record(world.drive,resting)
  remaining=0
  count=-1
  mode='drive';syncMusic()
  last=performance.now()
  countText.textContent=''
  bench??=createSpeedBench(el('race'),benchOn,touch,armBench,switchTrial)
  bench.reset(v)
  syncRace(true)
  world.render(0)
}
function switchTrial(key:string){
  if(!world||localDrive!=='live'||(mode!=='drive'&&mode!=='count'))return
  const wide=key==='4'?'hairpin':key==='2'
  const course=wide===true?chosen.course.id:key==='3'?'neon':'frost'
  if(benchOn!==wide || course!==chosen.course.id){
    benchOn=wide
    clearBench()
    chosenSpeed=240
    if(course!==chosen.course.id){
      chosen=selection({course,car:62,paint:builds[62]?.paint})
      updateLobby()
    }
    // Retain the proper route on refresh without loading the whole bundle again.
    const url=new URL(location.href)
    url.searchParams.delete('hairpin')
    url.searchParams.delete('speeds')
    if(wide)url.searchParams.set(wide==='hairpin'?'hairpin':'speeds','1')
    url.hash='drive-'+course
    history.replaceState(history.state,'',url)
    void start()
  }else if(wide)armBench(chosenSpeed)
  else if(mode==='drive'){
    clear()
    world.reset()
    studio?.reel.restart()
    studio?.reel.record(world.drive,resting)
    remaining=0
    count=-1
    countText.textContent=''
    last=performance.now()
    syncRace(true)
  }
}

function respawn(){
  if(bench && mode==='drive'){armBench(chosenSpeed);return}
  if(mode==='drive'&&!challenge&&!stepPad){
    if(world?.drive.compact){retryDrill();return}
    if(!rooms.race)take?.reset()
    audio.silence()
    taps.clear();tappedKeys.clear();queuedSprays=0
    if(rooms.race)rooms.race.respawn()
    else world!.reset(race?.respawn??(()=>world!.drive.respawn()))
    audio.cue('click')
  }
}
// Some mobile browsers only grant audio playback on the release gesture.
window.addEventListener('pointerdown',unlockAudio,{capture:true,passive:true})
window.addEventListener('touchend',unlockAudio,{capture:true,passive:true})
window.addEventListener('keydown',e=>{if(!e.repeat)unlockAudio()},true)
window.addEventListener('keydown',e=>{
  if(shotTime!==undefined){
    if(['Escape','Enter','Space'].includes(e.code)){e.preventDefault();if(!e.repeat)endShot()}
    return
  }
  if(clearResults)return
  if(editing()||document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey)return
  const code=keyboardCode(e)
  const action=actionFor(code)
  if(film.active()&&e.code==='Enter'&&!action&&!e.repeat){e.preventDefault();film.skip();return}
  if(mode==='replay'){
    if(e.code==='Escape' || action==='pause'){
      e.preventDefault()
      if(!e.repeat)exitReview()
    }
    return
  }
  if(!overlay.hidden){
    if(e.code==='Escape'||(mode==='pause'&&action==='pause')){
      if(!e.repeat)backAction()
      e.preventDefault();return
    }
    if(e.code==='Tab'){
      const buttons=[...overlay.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(b=>b.getClientRects().length)
      const idx=buttons.indexOf(document.activeElement as HTMLButtonElement)
      buttons[(idx+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus()
      e.preventDefault()
    }
    return
  }
  if(mode==='garage'&&e.code==='Enter'&&!e.repeat&&!(document.activeElement instanceof HTMLButtonElement)){
    e.preventDefault();runEvent(sprint);return
  }
  if(mode==='garage'&&e.code==='KeyT'&&!e.repeat){e.preventDefault();trial();return}
  if(mode!=='drive'&&mode!=='count')return
  if(watching!==undefined&&action!=='pause')return
  if(!action && localDrive==='live' && /^Digit[1234]$/.test(code)){
    if(!e.repeat)switchTrial(code.slice(-1))
    e.preventDefault()
    return
  }
  // A host that only reports the modifier on steering events may omit
  // Shift keyup too. A repeat with no modifier ends that inferred hold.
  if(!e.shiftKey && !code.startsWith('Shift'))keys.delete('Shift')
  if(action){
    e.preventDefault()
    // Shift may already be held when focus reaches the race. Recover the
    // modifier on steering input only if both sides are mapped to drift.
    if((action==='left'||action==='right') && e.shiftKey && !isDown('drift') && actionFor('Shift')==='drift'){
      queuePress('drift')
      keys.add('Shift')
    }
    if(e.repeat||keys.has(code))return
    if(action==='pause'){pause(true);return}
    if(action==='reset'){respawn();return}
    if(mode==='drive' && studio)tappedKeys.add(code)
    if(action==='throttle'){
      // Count physical presses, not a change in the combined throttle state.
      // A W tap with ↑ held is a new jet, as is releasing and re-pressing ↑.
      if(!keys.has(throttleKey))throttleKey=code
      sprayKey=code
      if(!autoSpray())queuePress('spray')
    }else queuePress(action)
    if(touch&&!pads.active())setTouch(false)
    keys.add(code)
  }
})
window.addEventListener('keyup',e=>{
  releaseKey(keys,e)
  // Keep the steering prompts on the held accelerator's layout during W taps.
  if(keys.has(sprayKey) && !keys.has(throttleKey))throttleKey=sprayKey
})
window.addEventListener('pointerdown',e=>{
  if(e.pointerType==='touch'&&!touch)setTouch(true)
  if((e.target as Element).closest('button:not([data-key],[data-audio],#mahjongDialog button)'))audio.cue('click')
})
el('close').onclick=()=>backAction()
el('guide').onclick=guide
el('stats').onclick=stats
el('start').onclick=()=>runEvent(sprint)
el('solo').onclick=trial
el('prevCar').onclick=()=>cycleCar(-1)
el('nextCar').onclick=()=>cycleCar(1)
el('training').onclick=trainingMenu
el('mahjong').onclick=el('portraitMahjong').onclick=mahjong
function mahjong(){
  if(mode!=='garage'||!overlay.hidden||editing()||document.querySelector('dialog[open]'))return
  preview.stop()
  clear()
  openMahjong(social.state.me.avatar)
}
el('practice').onclick=el('portraitPractice').onclick=practice
function practice(){
  if(mode!=='garage'||!overlay.hidden||editing()||document.querySelector('dialog[open]'))return
  preview.stop()
  clear()
  openPractice(social.state.me.avatar,()=>audio.cue('click'))
}
el('watch').onclick=review
el('tryAgain').onclick=retryDrill
el('chooseCar').onclick=el('carBadge').onclick=chooseCar
el('chooseTrack').onclick=el('trackBadge').onclick=chooseTrack
el('sprint').onclick=selectRace
el('friends').onclick=rooms.open
el('park').onclick=rooms.park
el('bindings').onclick=settings
el('visuals').onclick=visuals
el('skipShot').onclick=endShot
el('pauseRace').onclick=()=>pause(true)
el('resetCar').onclick=respawn
el('audio').onclick=openMixer
el('fullscreen').hidden=!document.fullscreenEnabled
el('fullscreen').onclick=async()=>{
  try {
    if(document.fullscreenElement)await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }catch{el('fullscreen').hidden=true}
}
const portrait=matchMedia('(orientation:portrait)')
portrait.addEventListener('change',e=>{if(e.matches)pause()})
// A mobile browser can finish rotating its CSS viewport after window.resize.
// Recompute both the visible controls and hit areas without saving a layout.
function syncPads(){
  if(!el('race').hidden&&!document.hidden)pads.resize()
}
if(typeof ResizeObserver!=='undefined')new ResizeObserver(syncPads).observe(el('race'))
window.visualViewport?.addEventListener('resize',syncPads)
document.addEventListener('fullscreenchange',syncPads)
window.addEventListener('resize',()=>{
  if(portrait.matches)pause()
  syncPads()
  if(world && !canvas.hidden){
    world.resize()
    if(shotTime!==undefined)animateShot(0)
    else if(mode==='replay')drawReview(0,true)
    else if(clearTrial)holdFinish()
    else world.render(0,undefined,false,film.progress(count))
  }
})
window.addEventListener('blur',()=>{clear();pause()})
document.addEventListener('visibilitychange',()=>{
  budget.resetWindow()
  music.background(document.hidden)
  if(document.hidden){endShot();clear();audio.silence();pause()}
  else syncPads()
})
window.addEventListener('pagehide',()=>{music.background(true);audio.silence()})
window.addEventListener('pageshow',()=>{music.background(document.hidden);syncPads()})
window.addEventListener('online',()=>music.retry())
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();pause()})

function gasDown(){
  return touch || !!localDrive || studio?.drill?.autoThrottle || isDown('throttle')
}
function readInput():DriveInput{
  if(watching!==undefined||rooms.race&&(!overlay.hidden||document.hidden||portrait.matches))return resting
  const brake=isDown('brake')||taps.has('brake')
  const left=isDown('left'),right=isDown('right')
  const tapped=taps.has('left')||taps.has('right')
  const current={
    throttle:!brake&&gasDown(),
    brake,
    steer:world?.drive.compact || drivingProfile()!=='assist'?steeringAxis(left,right,lastDirection,tapped)
      :left||right?Number(right)-Number(left):tapped?lastDirection:0,
    drift:isDown('drift')||taps.has('drift'),driftTap:taps.has('drift'),
    nitro:isDown('nitro'),nitroTap:taps.has('nitro'),
    spray:isDown('spray'),sprayTap:queuedSprays>0,autoSpray:autoSpray()
  }
  taps.clear()
  if(queuedSprays)queuedSprays--
  return current
}

// Menus, paused races and still results need no display-rate callback.
// A transition can happen inside a frame or in a network message.
let queuedFrame=false
function scheduleFrame(){
  if(queuedFrame)return
  queuedFrame=true
  requestAnimationFrame(frame)
}
function frame(now:number){
  queuedFrame=false
  if(stepPad&&mode==='drive')return
  if(shotTime===undefined&&mode!=='count'&&mode!=='drive'&&mode!=='replay')return
  scheduleFrame()
  if(shotTime!==undefined){
    animateShot(Math.max(0,(now-last)/1000))
    last=now
    return
  }
  if(mode==='replay'){
    drawReview(Math.min(.25,Math.max(0,(now-last)/1000)))
    last=now
    return
  }
  if(!world||!hud||(mode!=='count'&&mode!=='drive'))return
  const dt=Math.max(0,(now-last)/1000)
  last=now
  const {drive:d}=world
  const live=rooms.race
  if(mode==='count'){
    if(live)count=Math.min(3,-rooms.elapsed/1000)
    else count-=Math.min(dt,.2)
    if(Math.ceil(count)!==seenCount){
      seenCount=Math.ceil(count)
      countText.textContent=count<=0?'GO!':String(seenCount)
      if(overlay.hidden&&!document.hidden)audio.cue(count<=0?'go':'tick')
    }
    if(count<=0){mode='drive';syncMusic()}
  }else{
    count-=dt
    if(count < (d.compact?.red ? -.17 : -.54)) countText.textContent=''
    const {speed,nitro,miniCount,glow,hit,contact,cutFlash,airFlash,landFlash}=d
    if(live)live.tick(rooms.elapsed,readInput)
    else remaining+=Math.min(.25,dt)
    while(!live && remaining>=1/60){
      remaining-=1/60
      const current=readInput()
      if(benchWaiting){
        if(!current.steer||!current.drift)continue
        benchWaiting=false
      }
      if(race)race.step(current)
      else {
        if(challenge?.mode==='rank')challenge.recorder.capture(current)
        d.step(roadTest?.input(d,current)??current)
        bench?.sample(d,world.track,current)
        roadTest?.sample(d)
        recording?.capture(d)
        if(studio){
          const codes=[...keys]
          for(const key of tappedKeys)if(!keys.has(key))codes.push(key)
          studio.reel.record(d,current,codes)
          tappedKeys.clear()
        }
      }
      if(d.compact && padDone())break
      if(!studio?.drill && d.lap>(race?3:1))break
    }
    if(watching===undefined&&overlay.hidden&&!document.hidden&&mode==='drive'){
      if(d.hit>hit || d.contact>contact)audio.cue('hit',impactStrength(speed,d.speed))
      if(d.glow>glow)audio.cue('glow')
      if(d.cutFlash>cutFlash)audio.cue('cut')
      if(d.landFlash>landFlash)audio.cue('double')
      else if(d.airFlash>airFlash)audio.cue('combo')
      else if(d.burstKind && (d.miniCount>miniCount || (d.nitro>nitro && d.mini>0)))audio.cue(d.burstKind)
      else if(d.nitro>nitro)audio.cue('boost')
      music.driving(!d.airborne&&(d.sliding||Math.abs(d.slipAngle)>.19),d.nitro>0||d.mini>0)
      audio.update(d.speed,d.drift,d.boost,d.airborne?0:d.slipAngle,
        world.course==='bridge'&&world.rain,world.course==='aurora'&&insidePassage(d.s),
        !isDown('brake')&&gasDown(),d.airborne,d.nitro)
    }
  }
  if(!document.hidden&&(!display.economy||touch)&&budget.sample(dt,touch)){
    world.setScale(budget.effectiveScale(display.economy))
  }
  syncRace(mode==='drive')
  world.render(Math.min(dt,.12),undefined,false,film.progress(count))
  if(d.compact && padDone())finishPad()
  else if(!live && !studio?.drill && d.lap>(race?3:1))finish()
}
function openInvitation(){
  if(mode!=='garage'||!overlay.hidden||document.querySelector('dialog[open]'))return
  const drive=/^#drive-(frost|neon)(-step)?$/.exec(location.hash)
  // Public shortcuts only start a real-time, unranked trial. Keep the
  // stop-between-inputs instrument panel local to offline testing.
  if(drive && (!drive[2]||location.protocol==='file:'||['127.0.0.1','localhost','[::1]'].includes(location.hostname))){
    const params=new URLSearchParams(location.search)
    benchOn=!drive[2] && (params.has('hairpin')?'hairpin':params.has('speeds'))
    const course=drive[1]==='neon'?'neon':'frost'
    chosen=selection({course,car:62,paint:builds[62]?.paint})
    sprint=false
    selectHandling('deep')
    updateLobby()
    if(drive[2]){
      localDrive='step'
      void start()
    }else panel(benchOn?'连续漂移 · 不计成绩':'单圈试驾',row(trialName(),chosen.label+' · '+handlingLabel())+
      trialTip(benchOn,touch),
      [['开始试驾',()=>{localDrive='live';void start()}],['返回大厅',garage]],garage)
  }
  else if(location.hash==='#compact'||location.hash==='#redline'){
    const red=location.hash==='#redline'
    chosen=selection({course:chosen.course.id,car:62,paint:builds[62]?.paint})
    selectHandling('deep')
    updateLobby()
    selectDrill(chosen.label,handlingLabel(),drill=>start(drill),{section:red?RED_DRILL:COMPACT_DRILL,speed:red?redEntries[0].speed:entries[0].speed})
  }
  else if(location.hash==='#mahjong')mahjong()
  else if(location.hash==='#practice')practice()
  else if(location.hash==='#park')rooms.park()
  else if(invite(location.hash)||location.hash==='#lobby')rooms.open()
}
openInvitation()
window.addEventListener('hashchange',openInvitation)
