import {rankCar,rankCourse,type RankBoard} from './rank'
import {medalLabels,medalTicks,medalTime,type MedalContext,type MedalResult,type MedalResultActions} from './medal'
import {medalIcon} from './medal-art'
import {officialRuns} from './medal-runs'
import {challenges,difference,medalProgress,type Challenge} from './recommend'
import {scenes} from './showroom'
import {carThumbnail} from './showroom-model'
import {social} from './social'

const icon=(id:string)=>`<svg aria-hidden="true" viewBox="0 0 32 32"><use href="#${id}"/></svg>`
const arrow='<svg aria-hidden="true" viewBox="0 0 36 28"><use href="#chevrons"/></svg>'
const backButton='<button data-mr="back" aria-label="返回"><svg viewBox="0 0 32 32"><path d="M25 4H15L4 16l11 12h10L14 16Z"/></svg></button>'
const button=(id:string,text:string,primary=false)=>`<button class="rv-btn${primary?' rv-gold':''}" data-mr="${id}">${primary?arrow:''}${text}</button>`
const confetti='<div class="mr-sparks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>'

export function createMedalResult(actions:MedalResultActions){
  const dialog=document.createElement('dialog')
  dialog.id='medalResult'
  dialog.className='show-screen'
  dialog.setAttribute('aria-labelledby','medalResultTitle')
  document.body.append(dialog)
  const find=<T extends HTMLElement=HTMLElement>(css:string)=>dialog.querySelector<T>(css)!
  let summary:MedalResult|undefined,context:MedalContext|undefined
  let load:Promise<RankBoard|undefined>|undefined
  let choices:Challenge[]=[],index=0,revision=0,starting=false

  function reset(){
    revision++
    summary=context=load=undefined
    choices=[]
    index=0
    starting=false
    dialog.removeAttribute('aria-busy')
  }
  function close(){
    reset()
    dialog.close()
    dialog.replaceChildren()
  }
  function screen(page:'result'|'recommend',data:MedalContext,title:string,body:string,car?:number){
    dialog.dataset.page=page
    dialog.innerHTML=`<div class="mr-scene"><img alt="" draggable="false"></div>
      <div class="show-safe">
        <header class="show-head">${page==='recommend'?backButton:''}<h2 id="medalResultTitle" tabindex="-1">${title}</h2></header>
        <div class="mr-course">${icon('trackIcon')}${rankCourse(data.course)}${page==='recommend'?(data.kind==='assist'?' · 辅助榜':' · 手动榜'):''}</div>
        ${car?'<div class="rv-car" aria-hidden="true"></div>':''}
        ${body}
        <div class="mr-alert" role="status"></div>
      </div>`
    find<HTMLImageElement>('.mr-scene img').src=scenes[data.course]
    if(!dialog.open)dialog.showModal()
    if(car){
      try{
        const width=Math.min(1180,Math.max(480,Math.round(innerWidth*devicePixelRatio*.6)))
        find('.rv-car').append(carThumbnail(car,undefined,undefined,width))
      }catch{ /* A missing preview must not prevent returning to the track. */ }
    }
    find('#medalResultTitle').focus({preventScroll:true})
  }

  function showResult(data:MedalResult){
    const {course,tier,car,time,rival}=data
    const progress=medalProgress(data,officialRuns(course,data.kind))
    const {achieved,first,heading,delta,next,gap}=progress
    const display=achieved??tier
    const compare=rival?time===rival.time?'追平':time<rival.time?'领先':'落后':''
    delete dialog.dataset.target
    screen('result',data,heading,`
      ${first?confetti:''}
      ${rival?`<div class="mr-rival">${compare}<bdi></bdi>${time===rival.time?'':difference(time,rival.time)}</div>`:''}
      <div class="mr-panel">
        <div class="mr-award" data-achieved="${achieved!==undefined}">
          ${medalIcon(course,display)}
          ${achieved===undefined?`<span>${medalLabels[tier]}目标</span>`:''}
        </div>
        <div class="mr-time">${icon('timer')}${medalTime(time)}</div>
        <div class="mr-delta">${delta}</div>
        <div class="mr-gap">${medalIcon(course,next)}${gap}</div>
      </div>
      ${data.saved?'':'<div class="mr-save" role="status">本圈成绩仅在本次打开游戏期间保留</div>'}
      <div class="rv-actions">${button('back','返回')}${button('recommend','推荐挑战',true)}</div>`,car)
    if(rival)find('.mr-rival bdi').textContent=rival.name
  }

  function drawChoice(data:MedalContext){
    const choice=choices[index]
    const {course,kind,best}=data
    const official=typeof choice==='number'
    const target=official?officialRuns(course,kind)[choice]:choice
    const atLimit=official&&choice===3&&best>0&&medalTicks(best)<=medalTicks(target.time)
    dialog.dataset.target=official?'official':'player'
    const gap=atLimit?'已获白金':best>0?'比你快 '+difference(best,target.time):'完成第一圈'
    const portrait=official?`<div class="mr-badge">${medalIcon(course,choice)}</div>`:'<img class="sv-driver" alt="" draggable="false">'
    screen('recommend',data,'推荐挑战',`
      ${portrait}
      <div class="mr-details" aria-live="polite">
        <bdi class="mr-name"></bdi>
        <div class="mr-model">${icon('carIcon')}${rankCar(target.car)}</div>
        <div class="mr-time">目标 <strong>${medalTime(target.time)}</strong></div>
        <div class="mr-gap" data-long="${gap.length>11}">${gap}</div>
        <div class="mr-best">我的最佳　${best>0?medalTime(best):'暂无纪录'}</div>
      </div>
      <div class="rv-actions">
        ${choices.length>1?button('next','换一位'):''}
        ${button('start',atLimit?'再战白金':'挑战幽灵',true)}
      </div>`,target.car)
    // A player's nickname is untrusted text, never part of the markup.
    find('.mr-course').append(!official&&!summary&&social.state.available?' · 公开计榜':' · 本机挑战')
    find('.mr-name').textContent=official?'官方幽灵 · '+medalLabels[choice]:choice.name
    if(!official)find<HTMLImageElement>('.sv-driver').src=social.portrait(choice.avatar)
  }

  async function showChoices(data:MedalContext){
    const id=++revision
    let board=data.board
    if(!board){
      delete dialog.dataset.target
      screen('recommend',data,'推荐挑战','<div class="mr-loading" role="status">正在挑选对手…</div>')
      // No directory read before opting into recommendations. Reuse a
      // pending request when a driver toggles back and forth from results.
      load??=Promise.resolve().then(()=>actions.load(data.course,data.kind)).catch(()=>undefined)
      board=await load
      if(id!==revision)return
    }
    // The first explicit lookup may reveal a faster pre-upgrade lap.
    const best=board?.me&&board.course===data.course&&board.kind===data.kind?
      Math.min(data.best||Infinity,board.me.time):data.best
    context={...data,best,board}
    const {me,blocked}=social.state
    choices=challenges(context,officialRuns(data.course,data.kind),me.uid,blocked.map(p=>p.uid))
    index=0
    drawChoice(context)
  }

  function back(){
    if(starting)return
    if(summary&&dialog.dataset.page==='recommend'){
      revision++
      showResult(summary)
      find('[data-mr="recommend"]').focus({preventScroll:true})
    }else{
      close()
      actions.back()
    }
  }
  async function start(data:MedalContext){
    const id=revision
    starting=true
    dialog.setAttribute('aria-busy','true')
    try{
      await actions.start(data.course,data.kind,choices[index])
    }catch(e){
      if(id===revision)find('.mr-alert').textContent=e instanceof Error?e.message:'暂时无法开始挑战'
    }finally{
      if(id===revision){
        starting=false
        dialog.removeAttribute('aria-busy')
      }
    }
  }
  dialog.oncancel=e=>{e.preventDefault();back()}
  dialog.onclick=e=>{
    const op=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mr]')?.dataset.mr
    if(starting)return
    if(op==='back')return back()
    if(op==='recommend'&&summary)void showChoices(summary)
    if(op==='next'&&context){
      index=(index+1)%choices.length
      drawChoice(context)
      find('[data-mr="next"]').focus({preventScroll:true})
    }
    if(op==='start'&&context)void start(context)
  }
  return {
    result(data:MedalResult){reset();summary=data;showResult(data)},
    recommend(data:MedalContext){reset();void showChoices(data)},
    close,visible:()=>dialog.open
  }
}
