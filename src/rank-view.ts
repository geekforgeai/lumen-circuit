import {tracks,type CourseId} from './catalog'
import {clock} from './hud'
import {rankCar,rankCourse,type RankActions,type RankBoard,type RankEntry,type RankKind,type RankResult,type Weekly} from './rank'
import {scenes} from './showroom'
import {carThumbnail} from './showroom-model'
import {social} from './social'

const labels={manual:'手动榜',assist:'辅助榜',weekly:'本周榜单'}
const presence={online:'空闲',room:'房间中',racing:'竞速中',mahjong:'打牌中',gomoku:'对弈中',offline:'离线'}
const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const message=(e:unknown)=>e instanceof Error&&e.message?e.message:'暂时无法连接，请稍后重试'
const icon=(id:string)=>`<svg aria-hidden="true" viewBox="0 0 32 32"><use href="#${id}"/></svg>`
const plus='<svg aria-hidden="true" viewBox="0 0 32 32"><circle cx="13" cy="9" r="6"/><path d="M17 28H3a10 10 0 0 1 18-7m5 0v10m-5-5h10"/></svg>'
const fast='<svg aria-hidden="true" viewBox="0 0 36 28"><use href="#chevrons"/></svg>'
const avatar=(id:number)=>`<img class="rv-avatar" alt="" data-face="${id}">`
const stat=(id:string,label:string,value:string)=>`<div class="rv-stat">${icon(id)}${label}<strong>${value}</strong></div>`
const btn=(op:string,label:string,style='',disabled=false)=>
  `<button data-rank="${op}" class="rv-btn ${style}" ${disabled?'disabled':''}>${label}</button>`
const primary=(op:string,label:string)=>btn(op,fast+label,'rv-gold')
function gap(a:number,b:number){
  const delta=Math.abs(a-b)
  if(!delta)return '同分'
  return delta<.005?'不足 0.01 秒':delta.toFixed(2)+' 秒'
}
const friendButton=(p:RankEntry)=>`<button data-rank="friend" data-uid="${escape(p.uid)}"></button>`

function countdown(ms:number){
  const min=Math.ceil(Math.max(ms,0)/60000),hours=Math.floor(min/60)
  const pad=(n:number)=>String(n).padStart(2,'0')
  return '剩余 '+(hours>=24?Math.floor(hours/24)+' 天 '+pad(hours%24)+' 小时':hours+' 小时 '+pad(min%60)+' 分')
}

function resultStats(summary:RankResult,local:boolean){
  const {rival,time,board,error}=summary
  const {previous,me,improved}=board??{}
  const delta=previous&&improved?'快了 '+gap(previous.time,time):
    me&&!improved?'个人最佳 '+clock(me.time):''
  const moved=previous&&me&&previous.rank>me.rank
  const compared=rival&&(rival.time>time?'超越':rival.time<time?'落后':'追平')
  return `<div class="rv-finish">
    <div>${icon('timer')}${improved?'最佳单圈':'本次用时'}</div>
    <div class="rv-time">${clock(time)}</div>
    <div class="rv-delta">${delta}</div>
    ${me?`<div>${local?'本机排名':'全服排名'}</div>
      <div class="rv-change" data-wide="${moved&&previous.rank>=100}">${moved?`<s>${previous.rank}</s><svg viewBox="0 0 60 30" aria-label="升至"><path fill="currentColor" d="M0 12h35L27 2h16l17 13-17 13H27l8-10H0z"/></svg>`:''}
      <strong>${me.rank}</strong></div>`:''}
    ${error?`<div class="rv-error" role="alert">${escape(error)}</div>`:''}
    ${rival?`<div class="rv-compare">${avatar(rival.avatar)}${compared}<bdi>${escape(rival.name)}</bdi>
      ${time===rival.time?'':'<span>'+gap(time,rival.time)+'</span>'}</div>`:''}
  </div>`
}

export function createRankView(actions:RankActions){
  const dialog=document.createElement('dialog')
  dialog.id='rankView'
  dialog.className='show-screen'
  dialog.setAttribute('aria-labelledby','rankTitle')
  document.body.append(dialog)
  const find=<T extends HTMLElement=HTMLElement>(selector:string)=>dialog.querySelector<T>(selector)!
  const local=!social.state.available
  let course:CourseId,kind:RankKind,weekly:Weekly
  let board:RankBoard|undefined,driver:RankEntry|undefined,summary:RankResult|undefined
  let friends=false,scroll=0,error='',busy=false,revision=0,ticker=0,toastTimer=0

  function toast(text:string){
    clearTimeout(toastTimer)
    const line=find('.rv-toast')
    line.textContent=text
    toastTimer=window.setTimeout(()=>{line.textContent=''},3600)
  }

  // Invitations, requests and removals can change during a visit. Keep scroll
  // position, focus and the rendered car intact when social presence updates.
  function updateFriends(){
    if(!dialog.open||local)return
    const s=social.state
    for(const button of dialog.querySelectorAll<HTMLButtonElement>('[data-rank="friend"]')){
      const id=button.dataset.uid!
      const card=!!driver
      const status=s.friends.some(f=>f.uid===id)?'已是好友':s.blocked.some(f=>f.uid===id)?'已屏蔽':
        s.outgoing.includes(id)?'已申请':s.requests.some(f=>f.uid===id)?'同意申请':'添加好友'
      button.disabled=status!=='添加好友'&&status!=='同意申请'
      button.className=card?'rv-btn rv-cyan':'rv-interact'
      button.title=status
      button.setAttribute('aria-label',status)
      if(button.dataset.state===status)continue
      button.dataset.state=status
      button.innerHTML=status==='添加好友'?plus+(card?status:''):status
    }
    const badge=find('.rv-presence')
    if(badge&&driver){
      const person=s.friends.find(f=>f.uid===driver!.uid)
      badge.hidden=!person
      if(person){
        badge.dataset.state=person.state
        badge.textContent=presence[person.state]
      }
    }
  }
  social.subscribe(updateFriends)

  function decorate(el:HTMLElement){
    for(const img of el.querySelectorAll<HTMLImageElement>('img[data-face]'))img.src=social.avatar(Number(img.dataset.face))
    updateFriends()
  }

  function frame(page:'board'|'weekly'|'profile'|'result',title:string,content:string,car?:number){
    dialog.dataset.page=page
    dialog.innerHTML=`<div class="rv-scene"><img draggable="false" alt=""></div>
      <div class="show-safe">
        <header class="show-head">
          ${page==='result'?'':`<button data-rank="back" aria-label="返回" title="返回 (Esc)">
            <svg viewBox="0 0 32 32"><path d="M25 4H15L4 16l11 12h10L14 16Z"/></svg></button>`}
          <h2 id="rankTitle" tabindex="-1">${title}</h2>
          ${local&&page!=='board'?'<span class="rv-local">本机练习</span>':''}
        </header>
        ${car?'<div class="rv-car" aria-hidden="true"></div>':''}
        ${content}
        <div class="rv-toast" role="status"></div>
      </div>`
    find<HTMLImageElement>('.rv-scene img').src=scenes[course]
    if(!dialog.open)dialog.showModal()
    if(car){
      try{
        const width=Math.min(1180,Math.max(480,Math.round(innerWidth*devicePixelRatio*.6)))
        find('.rv-car').append(carThumbnail(car,undefined,undefined,width))
      }catch{ /* The standings remain usable if WebGL is unavailable. */ }
    }
    decorate(dialog)
    find('#rankTitle').focus({preventScroll:true})
  }

  function standings(){
    const {me,above}=board??{}
    const list=friends?board?.friends:board?.rows
    const own=me?.uid||social.state.me.uid
    const rows=list?.map(p=>`<div class="rv-row" data-uid="${escape(p.uid)}" data-rank-no="${p.rank}" data-self="${own===p.uid}">
      <button class="rv-driver" data-rank="driver" data-uid="${escape(p.uid)}" title="查看${escape(p.name)}的车手名片">
        <span class="rv-place" data-wide="${p.rank>=100}">${p.rank}</span>
        <span class="rv-name">${avatar(p.avatar)}<bdi>${own===p.uid?'我':escape(p.name)}</bdi></span>
        <span>${rankCar(p.car)}</span>
        <span class="rv-lap">${clock(p.time)}</span>
      </button>
      ${local||own===p.uid?'':friendButton(p)}
    </div>`).join('')
    const empty=error?escape(error):!board?'正在读取榜单…':friends?'还没有好友上榜':'还没有车手上榜'
    const panel=find('.rv-panel')
    panel.innerHTML=`<div class="rv-head" aria-hidden="true">
        <span>${friends?'全服名次':'名次'}</span><span>车手</span><span>赛车</span><span>最佳单圈</span><span>${local?'':'互动'}</span>
      </div>
      ${rows?`<div class="rv-list" aria-label="${friends?'好友':'车手'}成绩">${rows}</div>`:
        `<div class="rv-empty" role="status">${icon(friends?'people':'trophy')}${empty}
          ${error?btn('refresh','重试'):friends?btn('all','去全服榜看看'):
            board&&kind!=='weekly'&&actions.practice?btn('practice','挑战官方幽灵'):''}</div>`}
      <div class="rv-foot">
        <span>我的排名 <b>${me?.rank??'—'}</b></span>
        ${me?'<button class="rv-remove" data-rank="remove">撤下成绩</button>':''}
        ${above&&me?`<span class="rv-gap">距上一名 <b data-wide="${me.time-above.time<.005}">${gap(me.time,above.time)}</b></span>`:''}
        ${above?.ghost?primary('rival','挑战上一名'):primary('start',me?'刷新纪录':'上榜挑战')}
      </div>`
    decorate(panel)
    if(rows)find('.rv-list').scrollTop=scroll
  }

  function showBoard(){
    driver=undefined
    summary=undefined
    const week=kind==='weekly'
    frame('board',local?'本机练习':week?'本周榜单':'全服竞速榜',`
      <div class="rv-pick">
        <div class="rv-course">
          ${week?'':`<button data-rank="prev" aria-label="上一条赛道">${icon('arrow')}</button>`}
          <strong>${rankCourse(course)}</strong>
          ${week?'':`<button data-rank="next" aria-label="下一条赛道">${icon('arrow')}</button>`}
        </div>
        ${week?btn('back','每周挑战'):`<label class="rv-filter">
          <select data-rank="kind" aria-label="榜单模式">
            <option value="manual" ${kind==='manual'?'selected':''}>手动榜</option>
            <option value="assist" ${kind==='assist'?'selected':''}>辅助榜</option>
          </select>${icon('arrow')}</label>`}
      </div>
      <div class="rv-tabs">
        <button data-rank="refresh" aria-label="刷新榜单" title="刷新榜单">${icon('reset')}</button>
        ${local?'':`<button data-rank="all" aria-pressed="${!friends}">全服</button>
        <button data-rank="friends" aria-pressed="${friends}">好友</button>`}
      </div>
      <div class="rv-panel"></div>`)
    standings()
  }

  function showProfile(p:RankEntry){
    scroll=find('.rv-list').scrollTop
    driver=p
    const own=board?.me?.uid===p.uid||social.state.me.uid===p.uid
    frame('profile','车手名片',`
      <img class="sv-driver" alt="" draggable="false">
      <div class="rv-details">
        <div class="rv-who"><bdi>${escape(p.name)}</bdi><span class="rv-presence" hidden></span></div>
        <div class="rv-sub">${rankCourse(course)} · ${labels[kind]}</div>
        ${stat('trophy',local?'本机排名':'全服排名','第 '+p.rank+' 名')}
        ${stat('carIcon','参赛车辆',rankCar(p.car))}
        <div class="rv-best">${icon('timer')}最佳单圈</div>
        <div class="rv-time">${clock(p.time)}</div>
      </div>
      <div class="rv-actions">
        ${own?btn('remove','撤下成绩'):local?'':friendButton(p)}
        ${p.ghost?primary('rival','挑战幽灵'):own?primary('start','刷新纪录'):btn('rival','暂无幽灵','',true)}
      </div>`,p.car)
    find<HTMLImageElement>('.sv-driver').src=social.portrait(p.avatar)
  }

  function weekBest(){
    const p=board?.me
    find('.rv-week-best').textContent=error||(p?'第 '+p.rank+' 名 · '+clock(p.time):board?'本周尚未挑战':'正在读取本周成绩…')
  }

  function showWeekly(){
    frame('weekly','每周挑战',`<div class="rv-details">
      <div class="rv-until">${icon('timer')}<span>${countdown(weekly.ends-weekly.now)}</span></div>
      <div class="rv-event">${rankCourse(course)}</div>
      ${stat('carIcon','指定赛车',rankCar(weekly.car))}
      ${stat('book','驾驶模式','大角度')}
      ${stat('trackIcon','比赛圈数','1 圈')}
      <div class="rv-week-best"></div>
    </div>
    <div class="rv-actions">${primary('start','开始挑战')}${btn('weekly-board','本周榜单')}</div>`,weekly.car)
    weekBest()
  }

  function clear(){
    revision++
    clearInterval(ticker)
    clearTimeout(toastTimer)
    busy=false
    dialog.removeAttribute('aria-busy')
    find<HTMLDialogElement>('.rv-confirm')?.close()
    board=driver=summary=undefined
    error=''
    scroll=0
    friends=false
  }

  function close(){
    clear()
    dialog.close()
    dialog.replaceChildren()
  }

  function result(data:RankResult){
    clear()
    course=data.course
    kind=data.kind
    summary=data
    board=data.board
    weekly=actions.weekly()
    const heading=data.error?'单圈完成':!board?.improved?'挑战完成':board.previous?'刷新个人纪录':'首次上榜'
    frame('result',heading,`
      <div class="rv-line">${icon('trackIcon')}${rankCourse(course)} · ${labels[kind]}
        ${!data.error&&kind!=='weekly'&&actions.recommend?btn('recommend','推荐挑战 ›'):''}
      </div>
      ${resultStats(data,local)}
      <div class="rv-actions">
        ${btn('board','返回榜单')}
        ${data.retry?primary('retry','重试提交'):board?.above?.ghost?primary('rival','挑战下一名'):primary('start','再跑一次')}
      </div>`,data.car)
  }

  // Re-check the event when the tab wakes up, including a result from last week.
  function checkWeek(){
    if(kind!=='weekly'||busy)return true
    const event=actions.weekly()
    if(event.week!==weekly.week||course!==event.course||board?.week!==undefined&&board.week!==event.week){
      open(event.course,'weekly')
      toast('新一周的挑战已开启')
      return false
    }
    const text=find('.rv-until span')
    if(text)text.textContent=countdown(event.ends-event.now)
    return true
  }

  async function load(force=false){
    const id=++revision
    error=''
    board=undefined
    scroll=0
    const update=()=>{
      if(dialog.dataset.page==='weekly')weekBest()
      if(dialog.dataset.page==='board')standings()
    }
    update()
    try{
      const incoming=await actions.load(course,kind,force)
      if(id!==revision)return
      board=incoming
    }catch(e){
      if(id!==revision)return
      error=message(e)
    }
    if(checkWeek())update()
  }

  function open(id:CourseId,mode:RankKind){
    clear()
    weekly=actions.weekly()
    course=mode==='weekly'?weekly.course:id
    kind=mode
    if(mode==='weekly'){
      ticker=window.setInterval(checkWeek,15000)
      showWeekly()
    }else showBoard()
    void load()
  }

  function back(){
    if(busy)return
    if(driver){
      const uid=driver.uid
      showBoard()
      const buttons=dialog.querySelectorAll<HTMLButtonElement>('[data-rank="driver"]')
      Array.from(buttons).find(b=>b.dataset.uid===uid)?.focus({preventScroll:true})
    }else if(!summary&&dialog.dataset.page==='board'&&kind==='weekly')showWeekly()
    else{
      close()
      actions.leave()
    }
  }

  function confirmRemove(){
    const prompt=document.createElement('dialog')
    prompt.className='rv-confirm'
    prompt.setAttribute('aria-labelledby','rvQuestion')
    prompt.innerHTML=`<strong id="rvQuestion">撤下这条成绩？</strong>
      <p>${rankCourse(course)} · ${labels[kind]}的个人成绩和幽灵将被移除，无法恢复。</p>
      <div>${btn('cancel','取消')}${btn('confirm','确认撤下','rv-gold')}</div>`
    prompt.onclose=()=>prompt.remove()
    dialog.append(prompt)
    prompt.showModal()
  }

  async function perform(button:HTMLButtonElement){
    const op=button.dataset.rank,uid=button.dataset.uid
    if(busy)return
    if(op==='back')return back()
    if(op==='cancel')return find<HTMLDialogElement>('.rv-confirm').close()
    if(!checkWeek())return
    if(op==='prev'||op==='next'){
      const i=tracks.findIndex(t=>t.id===course)+(op==='next'?1:-1)
      course=tracks[(i+tracks.length)%tracks.length].id
      board=undefined
      showBoard()
      find(`[data-rank="${op}"]`).focus({preventScroll:true})
      return load()
    }
    if(op==='refresh')return load(true)
    if(op==='practice'&&kind!=='weekly')return actions.practice?.(course,kind)
    if(op==='recommend'&&summary)return actions.recommend?.(summary)
    if(op==='all'||op==='friends'){
      friends=op==='friends'
      scroll=0
      for(const b of dialog.querySelectorAll('.rv-tabs [aria-pressed]'))b.setAttribute('aria-pressed',String(b.getAttribute('data-rank')===op))
      // load reuses the cached result only while friend and block lists match.
      return load()
    }
    if(op==='weekly-board'||op==='board'){
      showBoard()
      if(kind==='weekly'&&op==='board')ticker=window.setInterval(checkWeek,15000)
      if(op==='board'&&!board)return load(true)
      return
    }
    if(op==='driver'){
      const p=(friends?board?.friends:board?.rows)?.find(row=>row.uid===uid)
      if(p)showProfile(p)
      return
    }
    if(op==='remove')return confirmRemove()
    const id=revision
    busy=true
    dialog.setAttribute('aria-busy','true')
    try{
      if(op==='confirm'){
        find<HTMLDialogElement>('.rv-confirm').close()
        const updated=await actions.remove(course,kind)
        if(id!==revision)return
        board=updated
        showBoard()
        toast('已撤下成绩')
      }else if(op==='friend'&&uid){
        const accept=social.state.requests.some(f=>f.uid===uid)
        const problem=await social.action(accept?'accept':'request',uid)
        if(id!==revision)return
        toast(problem||(accept?'已成为好友':'已发送好友申请'))
        updateFriends()
      }else if(op==='retry')await summary?.retry?.()
      else if(op==='start'||op==='rival')await actions.start(course,kind,op==='rival'?driver??board?.above:undefined)
    }catch(e){
      if(id===revision)toast(message(e))
    }finally{
      if(id===revision){
        busy=false
        dialog.removeAttribute('aria-busy')
      }
    }
  }

  dialog.oncancel=e=>{e.preventDefault();back()}
  dialog.onclick=e=>{
    const button=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-rank]')
    if(button&&!button.disabled)void perform(button)
  }
  dialog.onchange=e=>{
    const select=e.target as HTMLSelectElement
    if(busy){select.value=kind;return}
    kind=select.value==='assist'?'assist':'manual'
    void load()
  }
  return {open,close,result,visible:()=>dialog.open}
}
