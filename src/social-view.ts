import {social, type Person, type Invitation} from './social'
import {selection, type CourseId} from './catalog'
import {clock, el} from './hud'
import {scenes} from './showroom'
import {carThumbnail} from './showroom-model'
import {cleanName} from './net-protocol'

const tabs={friends:'我的好友',recent:'最近同场',requests:'好友申请'}
type List=keyof typeof tabs|'blocked'|'search'
type Page=List|'profile'|'edit'|'invite'
const states={online:'在线',room:'房间中',racing:'比赛中',offline:'离线'}
const privacy='联机共享昵称、头像和成绩，身份存在本机'
const unsupported='此站点未开通好友服务，仍可使用房间码联机'
const text=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon=(id:string)=>`<svg aria-hidden="true" viewBox="0 0 32 32"><use href="#${id}"/></svg>`
const addIcon='<svg aria-hidden="true" viewBox="0 0 32 32"><circle cx="14" cy="9" r="6"/><path d="M18 28H3a11 10 0 0 1 19-7m4 0v10m-5-5h10"/></svg>'
const likeIcon='<svg aria-hidden="true" viewBox="0 0 32 32"><path d="M3 14h6v15H3zm6 1 6-11q5-3 4 4l-1 5h9q3 0 2 4l-3 10q-.3 2-3 2H9Z"/></svg>'
const head=(title:string)=>`<h2 id="socialTitle">${title}</h2>`
const avatar=(index:number)=>`<img class="sv-avatar" data-face="${index}" alt="">`
const status=(p:Person)=>p===social.state.me||social.state.friends.some(f=>f.uid===p.uid)?
  `<span class="sv-state" data-state="${p.state}">${states[p.state]}</span>`:
  `<span class="sv-state">ID ${text(p.uid)}</span>`
const matches=(list:Person[],uid:string)=>list.find(p=>p.uid===uid)
const courseName=(course:CourseId)=>selection({course}).course.name
const btn=(op:string,label:string,uid='',kind='',disabled=false)=>
  `<button type="button" class="sv-btn ${kind}" data-act="${op}" data-uid="${text(uid)}" ${disabled?'disabled':''}>${label}</button>`

function friendAction(p:Person,card=false){
  const s=social.state
  if(matches(s.blocked,p.uid))return btn('unblock','解除屏蔽',p.uid)
  if(matches(s.requests,p.uid))return btn('reject','拒绝',p.uid)+btn('accept','同意',p.uid,'sv-cyan')
  if(matches(s.friends,p.uid)){
    const unavailable=p.state!=='online'||s.screen==='results'
    if(unavailable&&!card)return ''
    const label=s.screen==='results'?'赛后回房邀请':p.state!=='online'?'暂不可邀':card?addIcon+'邀请比赛':'邀请'
    return btn('invite',label,p.uid,card?'yellow':'sv-cyan',unavailable)
  }
  const pending=s.outgoing.includes(p.uid)
  return btn('request',pending?'已申请':(card?addIcon:'')+'加好友',p.uid,card?'yellow':'sv-cyan',pending)
}

function personRow(p:Person){
  return `<li>
    <button class="sv-person" data-act="card" data-uid="${text(p.uid)}">
      ${avatar(p.avatar)}<span><bdi>${text(p.name)}</bdi>${status(p)}</span>
    </button>${friendAction(p)}
  </li>`
}

function drawer(page:List,query:string){
  const s=social.state,search=page==='search',blocked=page==='blocked'
  const labels={friends:'还没有好友，试试用车手 ID 添加',recent:'联机竞速后，会在这里看到同场车手',requests:'暂时没有新申请',blocked:'没有屏蔽的车手',search:''}
  let rows=search?(s.found?.uid===query&&query?[s.found]:[]):s[page]
  if(page==='friends'){
    const order={online:0,room:1,racing:2,offline:3}
    rows=[...rows].sort((a,b)=>order[a.state]-order[b.state])
  }
  const title=search?'添加好友':blocked?'已屏蔽':'好友'
  const control=search?`<form class="sv-query"><input id="socialQuery" aria-label="车手 ID" placeholder="对方的 8 位车手 ID" value="${text(query)}" maxlength="8" inputmode="numeric" autocomplete="off" enterkeyhint="search"><button class="sv-btn sv-cyan" data-act="find">查找</button></form>`:
    blocked?'':`<nav class="sv-tabs" aria-label="好友分类">${Object.entries(tabs).map(([key,label])=>
      `<button data-tab="${key}" aria-pressed="${key===page}">${label}${key==='requests'&&s.requests.length?' ('+s.requests.length+')':''}</button>`).join('')}</nav>`
  const link=s.me.uid?btn('copy','我的 ID　'+text(s.me.uid),'','sv-copy'):''
  const footer=search||blocked?btn('back','返回好友'):btn('add',addIcon+'添加好友','', '',!s.available)
  const empty=!s.available?unsupported+(location.hostname==='geekforgeai.github.io'?
    ' <a href="https://race.zjxlink.cn/" target="_blank" rel="noopener noreferrer">进入联机版 ↗</a>':''):s.busy&&!s.me.uid?'正在连接…':labels[page]
  return `<section class="sv-drawer">
    <header>${head(title)}<button class="sv-close" data-act="close" aria-label="关闭好友栏">×</button></header>
    ${control}
    ${s.error&&s.available?`<div class="sv-error">${text(s.error)} ${btn('sync','重试')}</div>`:''}
    <ul class="sv-list">${rows.length?rows.map(personRow).join(''):`<li class="sv-empty">${empty}</li>`}</ul>
    <footer>${footer}${blocked?'':btn('blocked','屏蔽名单','','sv-quiet')}</footer>
    <small>${link}${search?'点击 ID 即可复制':privacy}</small>
  </section>`
}

function card(p:Person,more:boolean,confirm:string){
  const s=social.state,uid=p.uid,own=p===s.me,blocked=matches(s.blocked,uid)
  const liked=p.liked||s.liked.includes(uid)
  let controls=own?btn('edit','编辑名片','','yellow')+btn('copy','复制 ID','','sv-cyan',!uid):friendAction(p,true)
  if(!own&&!blocked)controls+=btn('like',likeIcon+(liked?'已赞':'点赞')+(p.likes?' '+p.likes:''),uid,'sv-cyan',liked)
  const options=confirm?btn('cancel','取消')+btn(confirm,confirm==='block'?'确认屏蔽':'确认删除',uid,'yellow'):
    (matches(s.friends,uid)?btn('ask-remove','删除好友',uid):'')+btn('ask-block','屏蔽车手',uid)
  const best=p.best?`<b>${courseName(p.best.course)}</b><strong>${clock(p.best.time)}</strong>`:'<b>暂无纪录</b>'
  return `<section class="sv-card">
    <img class="sv-bg" alt=""><div class="sv-car"></div><img class="sv-driver" alt="">
    <header class="show-head"><button data-act="back" aria-label="返回">${icon('arrow')}</button>${head('车手名片')}
      ${own||blocked?'':`<button data-act="more" aria-label="更多操作" aria-expanded="${more}">•••</button>`}
    </header>
    ${more?`<aside class="sv-options">${options}</aside>`:''}
    <section class="sv-info">
      <div class="sv-name"><bdi>${text(p.name)}</bdi>${own||matches(s.friends,uid)?status(p):''}</div>
      <div id="socialId">ID　${text(uid)||(!s.available?'本地车手':'连接中…')}${own&&p.likes?'　获赞 '+p.likes:''}</div>
      <div class="sv-model">${icon('carIcon')}常用赛车 <b>${selection({car:p.car}).label}</b></div>
      <div class="sv-lap">${icon('timer')}最佳单圈</div>${best}
    </section>
    <footer>${controls}</footer>${own?`<small>${!s.available?unsupported:s.error?text(s.error):privacy}</small>`:''}
  </section>`
}

function editor(){
  const {me}=social.state
  return `<form class="sv-edit">
    ${head('编辑名片')}
    <label for="socialName">昵称</label>
    <input id="socialName" maxlength="16" autocomplete="off" value="${text(me.name)}" placeholder="最多 8 个字" enterkeyhint="done">
    <div class="sv-faces">${Array.from({length:6},(_,i)=>
      `<button type="button" data-avatar="${i}" aria-pressed="${i===me.avatar}" aria-label="头像 ${i+1}">${avatar(i)}</button>`).join('')}</div>
    <small>${privacy}</small>
    <footer>${btn('back','取消')}<button class="sv-btn yellow" data-act="save">保存</button></footer>
  </form>`
}

function invitation(v:Invitation){
  return `<section class="sv-invitation">
    <img class="sv-bg" alt=""><img class="sv-driver" alt="">
    <div class="sv-count">${icon('timer')}<span></span></div>
    <div class="sv-offer">
      ${head('好友邀请')}
      <div><bdi>${text(v.from.name)}</bdi>邀请你一起比赛</div>
      <div>${icon('trackIcon')}${courseName(v.course)} <strong>${v.laps} 圈</strong></div>
      <div>房间码　${text(v.code)}</div>
      <footer>${btn('decline','婉拒')}${btn('join',icon('chevrons')+'接受邀请','','yellow')}</footer>
    </div>
  </section>`
}

// Opening a new room puts its modal above this dialog. Keep delivery
// feedback in the visible room, independently of roster updates.
function roomFeedback(message:string){
  const room=document.querySelector('#roomDialog[open]')
  if(!room)return false
  room.querySelector('.sv-toast')?.remove()
  const note=document.createElement('div')
  note.className='sv-toast'
  note.setAttribute('role','status')
  note.textContent=message
  room.append(note)
  window.setTimeout(()=>note.remove(),2700)
  return true
}

export function mountSocialView(){
  const utilities=el('utilities'),garage=el('garage')
  const bar=document.createElement('div')
  bar.id='socialBar'
  bar.innerHTML=`<button class="ico" id="socialMe" aria-label="我的车手名片"><img class="sv-avatar" alt=""><bdi></bdi></button>
    <button class="ico" id="socialFriends">${icon('people')}好友<i></i><span></span></button>`
  const dock=document.createElement('footer')
  dock.id='socialDock'
  dock.append(garage.querySelector('.garage-tools')!,garage.querySelector('.identity')!,el('handling'))
  garage.append(dock)
  const track=el('chooseTrack')
  track.setAttribute('aria-label','选择赛道')
  track.title='选择赛道'
  el('trackBadge').before(track)
  utilities.prepend(bar)

  const dialog=document.createElement('dialog')
  dialog.id='socialDialog'
  dialog.setAttribute('aria-labelledby','socialTitle')
  dialog.innerHTML='<div class="sv-body"></div><button class="sv-nudge" data-act="preview" hidden></button><div class="sv-toast" role="status"></div>'
  document.body.append(dialog)
  const body=dialog.querySelector<HTMLElement>('.sv-body')!,toast=dialog.querySelector<HTMLElement>('.sv-toast')!
  const nudge=dialog.querySelector<HTMLButtonElement>('.sv-nudge')!
  let page:Page='friends',parent:List|undefined,target='',query='',more=false,confirm=''
  let pending=false,generation=0,last='',timer=0,toastTimer=0,invite:Invitation|undefined
  const dismissed=new Set<string>()
  function notify(message:string){
    clearTimeout(toastTimer)
    toast.textContent=message
    if(message)toastTimer=window.setTimeout(()=>toast.textContent='',2900)
  }
  function lookup(){
    const s=social.state
    if(!target||target===s.me.uid)return s.me
    return matches(s.friends,target)||matches(s.requests,target)||matches(s.blocked,target)||
      (s.found?.uid===target?s.found:undefined)||matches(s.recent,target)
  }
  function draw(force=false){
    if(!dialog.open)return
    const person=lookup()
    if(!force&&(page==='edit'||page==='invite'||page==='search'&&document.activeElement instanceof HTMLInputElement))return
    const markup=page==='profile'?(person?card(person,more,confirm):`<section class="sv-edit">${head('车手名片')}<p>暂时无法显示名片</p>${btn('back','返回')}</section>`):
      page==='edit'?editor():page==='invite'?invitation(invite!):drawer(page,query)
    if(!force&&last===markup)return
    const scroll=body.querySelector('.sv-list')?.scrollTop
    const active=body.querySelector<HTMLElement>(':focus')
    last=markup
    dialog.dataset.page=page
    dialog.classList.toggle('sv-side',page!=='profile'&&page!=='edit'&&page!=='invite')
    garage.classList.toggle('sv-shift',dialog.classList.contains('sv-side')&&social.state.screen==='garage')
    dialog.classList.toggle('sv-clear',garage.classList.contains('sv-shift'))
    body.innerHTML=markup
    for(const face of body.querySelectorAll<HTMLImageElement>('[data-face]'))face.src=social.avatar(Number(face.dataset.face))
    const bg=body.querySelector<HTMLImageElement>('.sv-bg')
    if(bg){
      const v=page==='invite'?invite:undefined
      const driver=v?.from??person!
      bg.src=scenes[v?.course??'bridge']
      const portrait=body.querySelector<HTMLImageElement>('.sv-driver')!
      const art=social.portrait(driver.avatar)
      portrait.classList.toggle('sv-medallion',!art)
      portrait.src=art||social.avatar(driver.avatar)
      if(!v){
        const car=body.querySelector('.sv-car')!
        try{car.append(carThumbnail(driver.car,undefined,undefined,Math.min(800,Math.ceil(window.innerWidth*.51))))}
        catch{car.remove()}
      }
    }
    const list=body.querySelector('.sv-list')
    if(scroll&&list&&!force)list.scrollTop=scroll
    const restore=!force&&active&&Array.from(body.querySelectorAll('button')).find(b=>
      b.dataset.act===active.dataset.act&&b.dataset.uid===active.dataset.uid&&b.dataset.tab===active.dataset.tab)
    const focus=restore||body.querySelector<HTMLElement>('input, [aria-pressed="true"]')||body.querySelector('button')
    focus?.focus({preventScroll:true})
  }
  function show(next:Page){
    notify('')
    more=false;confirm=''
    page=next
    if(!dialog.open){
      dialog.showModal()
      social.focus(true)
    }
    draw(true)
  }
  function close(){
    ++generation
    pending=false
    delete dialog.dataset.waiting
    if(invite)dismissed.add(invite.id)
    invite=undefined
    nudge.hidden=true
    clearInterval(timer)
    garage.classList.remove('sv-shift')
    dialog.close()
    body.replaceChildren()
    social.focus(false)
  }
  function back(){
    if(page==='invite'){if(!pending)void act('decline','');return}
    if(more){more=false;confirm='';draw(true);return}
    if(page==='edit')show('profile')
    else if(page==='search'||page==='blocked')show('friends')
    else if(page==='profile'&&parent)show(parent)
    else close()
  }
  function countdown(){
    if(!invite)return
    const seconds=Math.ceil((invite.expires-Date.now())/1000)
    if(seconds<=0&&!pending){close();return}
    const label=body.querySelector('.sv-count span')
    if(label)label.textContent=Math.max(0,seconds)+'s'
  }
  function nextInvite(){
    const {screen,invites}=social.state
    if(document.hidden||screen!=='garage'&&screen!=='lobby')return
    for(const id of dismissed)if(!invites.some(v=>v.id===id))dismissed.delete(id)
    return invites.find(v=>v.expires>Date.now()&&!dismissed.has(v.id))
  }
  function present(v:Invitation){
    nudge.hidden=true
    invite=v
    show('invite')
    countdown()
    timer=window.setInterval(countdown,350)
  }
  function refresh(){
    const s=social.state
    const me=el('socialMe'),friends=el('socialFriends')
    me.querySelector('bdi')!.textContent=s.me.name
    const face=me.querySelector('img')!
    if(face.dataset.current!==String(s.me.avatar)){
      face.dataset.current=String(s.me.avatar)
      face.src=social.avatar(s.me.avatar)
    }
    friends.querySelector('span')!.textContent=String(s.friends.filter(p=>p.state!=='offline').length)
    friends.classList.toggle('sv-pending',s.requests.length>0)
    friends.classList.toggle('sv-disconnected',!s.available||!!s.error||!s.me.uid)
    const offer=nextInvite()
    if(dialog.open){
      if(s.screen==='racing'||(invite&&!pending&&!s.invites.some(v=>v.id===invite?.id))){close();return}
      if(pending||invite)return
      if(offer&&(page==='friends'||page==='requests'||page==='recent')){present(offer);return}
      // Preserve an active nickname or ID field, even across several polls.
      nudge.hidden=!offer
      if(offer)nudge.textContent=offer.from.name+' 邀请你比赛　›'
      draw()
      return
    }
    if(offer&&!document.querySelector('dialog[open]:not(#roomDialog),#overlay:not([hidden]),#wait:not([hidden])')&&
      !(document.activeElement instanceof HTMLInputElement))present(offer)
  }
  async function act(op:string,uid:string){
    if(op==='back'){back();return}
    if(op==='close'){close();return}
    if(pending)return
    if(op==='preview'){
      const v=nextInvite()
      if(v)present(v)
      else{nudge.hidden=true;notify('邀请已过期')}
      return
    }
    if(op==='edit'){show('edit');return}
    if(op==='more'||op==='cancel'||op.startsWith('ask-')){
      more=op==='more'?!more:op!=='cancel'
      confirm=op.startsWith('ask-')?op.slice(4):''
      draw(true)
      return
    }
    if(op==='blocked'){show('blocked');return}
    if(op==='add'){query='';show('search');return}
    if(op==='card'){parent=page as List;target=uid;show('profile');return}
    if(op==='copy'){
      try{await navigator.clipboard.writeText(social.state.me.uid);notify('车手 ID 已复制')}
      catch{notify('我的车手 ID　'+social.state.me.uid)}
      return
    }
    if(op==='find'){
      query=(el('socialQuery') as HTMLInputElement).value.normalize('NFKC').trim()
      if(!/^[1-9]\d{7}$/.test(query)){notify('请输入 8 位数字 ID');return}
      if(query===social.state.me.uid){notify('这是你自己的 ID');return}
    }
    if(op==='save'&&!cleanName((el('socialName') as HTMLInputElement).value)){notify('请先输入昵称');return}
    const current=generation
    pending=true
    dialog.dataset.waiting='true'
    notify('')
    try{
      let error=''
      if(op==='save'){
        const face=dialog.querySelector<HTMLElement>('[data-avatar][aria-pressed=true]')!
        error=await social.edit(cleanName((el('socialName') as HTMLInputElement).value),Number(face.dataset.avatar))
      }else if((op==='join'||op==='decline')&&invite){
        const id=invite.id
        const result=social.reply(invite,op==='join')
        // Joining happens locally. Do not keep a modal over the lobby while
        // the directory acknowledges that the invitation was read.
        if(!social.state.invites.some(v=>v.id===id))close()
        error=await result
      }else if(op==='find')error=await social.action('lookup',query)
      else if(op==='like'||op==='invite'||op==='reject'||op==='accept'||op==='unblock'||op==='request'||op==='remove'||op==='block'||op==='sync')
        error=await social.action(op,uid||undefined)
      if(current!==generation)return
      if(op==='decline'){close();return}
      if(op==='invite'&&roomFeedback(error||'已发送比赛邀请')){close();return}
      if(error){
        if(op==='find')draw(true)
        notify(error)
        return
      }
      if(op==='join'||op==='invite'){close();return}
      if(op==='save'){target='';show('profile');return}
      if(op==='block'||op==='remove'||op==='unblock'||op==='reject'){show('friends');return}
      draw(true)
      if(op==='request')notify('已发送好友申请')
      if(op==='accept')notify('已成为好友')
    }catch{if(current===generation){if(op==='decline')close();else notify('连接中断，请稍后再试')}}
    finally{if(current===generation){pending=false;delete dialog.dataset.waiting}}
  }
  const open=(uid?:string)=>{
    target=uid||''
    parent=undefined
    show(uid===undefined?'friends':'profile')
    if(uid&&!lookup())void social.action('lookup',uid).then(error=>{if(dialog.open&&target===uid){draw(true);notify(error)}})
  }
  el('socialMe').onclick=()=>open(social.state.me.uid||'')
  el('socialFriends').onclick=()=>open()
  dialog.onkeydown=e=>e.stopPropagation()
  dialog.oncancel=e=>{e.preventDefault();back()}
  dialog.onclick=e=>{
    const b=(e.target as Element).closest('button')
    if(!b){
      if(e.target===body&&dialog.classList.contains('sv-side'))close()
      return
    }
    if(b.dataset.tab&&!pending)show(b.dataset.tab as List)
    if(b.dataset.avatar&&!pending)
      for(const f of dialog.querySelectorAll('[data-avatar]'))f.setAttribute('aria-pressed',String(f===b))
    if(b.dataset.act&&(!b.form||b.type!=='submit'))void act(b.dataset.act,b.dataset.uid||'')
  }
  dialog.oninput=e=>{
    if((e.target as HTMLElement).id==='socialQuery'){
      query=(e.target as HTMLInputElement).value
      body.querySelector('.sv-list')?.replaceChildren()
    }
  }
  dialog.onsubmit=e=>{e.preventDefault();void act(page==='edit'?'save':'find','')}
  social.onOpen(open)
  social.subscribe(refresh)
  document.addEventListener('visibilitychange',refresh)
  refresh()
}
