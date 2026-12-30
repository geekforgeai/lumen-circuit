import {social, type Person, type Invitation} from './social'
import {selection, type CourseId} from './catalog'
import {clock, el} from './hud'
import {scenes} from './showroom'
import {carThumbnail} from './showroom-model'
import {cleanName} from './net-protocol'
import profileArt from './assets/park-profile.webp'
import coastArt from './assets/park-coast.webp'

import {chatButton,chatPage,contactOrder,emojiMenu,mountInbox,presenceLabel,refreshChat,replyText,speech,watchChatKeyboard} from './direct-view'

const tabs={friends:'我的好友',recent:'最近玩伴',requests:'好友申请'}
type List=keyof typeof tabs|'blocked'|'search'
type Page=List|'profile'|'edit'|'invite'|'chat'
const privacy='身份保存在本机，签名和对局统计仅好友可见'
const unsupported='此站点未开通好友服务，仍可使用房间码联机'
const text=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon=(id:string)=>`<svg aria-hidden="true" viewBox="0 0 32 32"><use href="#${id}"/></svg>`
const addIcon='<svg aria-hidden="true" viewBox="0 0 32 32"><circle cx="14" cy="9" r="6"/><path d="M18 28H3a11 10 0 0 1 19-7m4 0v10m-5-5h10"/></svg>'
const likeIcon='<svg aria-hidden="true" viewBox="0 0 32 32"><path d="M3 14h6v15H3zm6 1 6-11q5-3 4 4l-1 5h9q3 0 2 4l-3 10q-.3 2-3 2H9Z"/></svg>'
const flag='<svg aria-hidden="true" viewBox="0 0 38 32"><path stroke-width="2" d="M2 30 11 3m0 3C21-2 26 13 36 6l-5 15C21 28 16 13 6 21"/><path stroke="none" fill="currentColor" d="M10 6q3-2 7-1l-2 5q-4-1-7 1Zm12 1 7 1-2 5-7-1Zm5 6 7-1-2 5-7 1-2 5-6-1 1-5-6-2 2-5 6 2-2 5 7 1ZM7 16l6-1-1 5-6 1Z"/></svg>'
const door='<svg aria-hidden="true" viewBox="0 0 32 32"><path d="M4 29h25M6 28V5h20v23M18 5v23M13 17h1"/></svg>'
const stones='<i class="sv-stones" aria-hidden="true"></i>'
const tile='<i class="sv-tile" aria-hidden="true">萬</i>'
const marks={racing:flag,room:door,mahjong:tile,gomoku:stones,offline:'',online:''}
const head=(title:string)=>`<h2 id="socialTitle">${title}</h2>`
const avatar=(index:number)=>`<img class="sv-avatar" data-face="${index}" alt="">`
const status=(p:Person)=>p===social.state.me||social.state.friends.some(f=>f.uid===p.uid)?
  `<span class="sv-state" data-state="${p.dnd&&p.state!=='offline'?'dnd':p.state}">${p.dnd?'':marks[p.state]}${presenceLabel(p)}</span>`:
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
    const dm=card?btn('dm',speech+'私聊',p.uid,'sv-talk'):chatButton(p)
    if(p.joinable&&!p.dnd&&!s.me.dnd&&(s.screen==='garage'||s.screen==='lobby'))
      return dm+btn('askJoin','申请加入',p.uid,card?'yellow':'')
    const unavailable=p.state!=='online'||!!p.dnd||s.screen==='results'
    if(unavailable&&!card)return dm
    const label=s.screen==='results'?'赛后回房邀请':p.state!=='online'||p.dnd?'暂不可邀':card?addIcon+'邀请入房':'邀请'
    return dm+btn('invite',label,p.uid,card?'yellow':'sv-cyan',unavailable)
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
  const labels={friends:'还没有好友，试试用车手 ID 添加',recent:'一起竞速、下棋或打牌后，可以在这里找到玩伴',requests:'暂时没有新申请',blocked:'没有屏蔽的车手',search:''}
  let rows=search?(s.found?.uid===query&&query?[s.found]:[]):s[page]
  if(page==='friends'){
    rows=[...rows].sort(contactOrder)
  }
  const title=search?'添加好友':blocked?'已屏蔽':'好友'
  const control=search?`<form class="sv-query"><input id="socialQuery" aria-label="车手 ID" placeholder="对方的 8 位车手 ID" value="${text(query)}" maxlength="8" inputmode="numeric" autocomplete="off" enterkeyhint="search"><button class="sv-btn sv-cyan" data-act="find">查找</button></form>`:
    blocked?'':`<nav class="sv-tabs" aria-label="好友分类">${Object.entries(tabs).map(([key,label])=>
      `<button data-tab="${key}" aria-pressed="${key===page}">${label}${key==='requests'&&s.requests.length?' ('+s.requests.length+')':''}</button>`).join('')}</nav>`
  const link=s.me.uid?btn('copy','我的 ID　'+text(s.me.uid),'','sv-copy'):''
  const footer=search||blocked?btn('back','返回好友'):btn('add',addIcon+'添加好友','', '',!s.available)
  const empty=!s.available?unsupported+(location.hostname==='geekforgeai.github.io'?
    ' <a href="https://race.zjxlink.cn/" target="_blank" rel="noopener noreferrer">进入联机版 ↗</a>':''):s.busy&&!s.me.uid?'正在连接…':labels[page]
  return `<img class="sv-coast" alt=""><section class="sv-drawer sv-book">
    <header>${head(title)}${page==='friends'&&s.available?`<button class="sv-dnd" data-act="dnd" aria-pressed="${!!s.me.dnd}" title="勿扰时不接收新消息和邀请"><svg aria-hidden="true" viewBox="0 0 32 32"><path d="M15 3A13 13 0 1 0 29 19 12 12 0 0 1 15 3Z"/></svg>勿扰</button>`:''}<button class="sv-close" data-act="close" aria-label="关闭好友栏">×</button></header>
    ${control}
    ${s.error&&s.available?`<div class="sv-error">${text(s.error)} ${btn('sync','重试')}</div>`:''}
    <ul class="sv-list">${rows.length?rows.map(personRow).join(''):`<li class="sv-empty">${empty}</li>`}</ul>
    <footer>${footer}</footer>
    <small>${link}${search?'点击 ID 即可复制':blocked?'':btn('blocked','屏蔽名单','','sv-quiet')}</small>
  </section>`
}

function card(p:Person,more:boolean,confirm:string){
  const s=social.state,uid=p.uid,own=p===s.me,blocked=matches(s.blocked,uid)
  const liked=p.liked||s.liked.includes(uid)
  const friend=matches(s.friends,uid),stats=own?p.card:friend?.card
  const controls=own?btn('copy','复制 ID','','sv-talk',!uid)+btn('edit','编辑名片','','yellow'):friendAction(p,true)
  const options=confirm?btn('cancel','取消')+btn(confirm,confirm==='block'?'确认屏蔽':'确认删除',uid,'yellow'):
    (friend?btn('ask-remove','删除好友',uid):'')+(!own&&!blocked?btn('ask-block','屏蔽车手',uid):'')
  const best=p.best?courseName(p.best.course)+' · '+clock(p.best.time):'暂无纪录'
  const detail=`<aside class="sv-options">
    <div>${icon('carIcon')}常用赛车 <b>${selection({car:p.car}).label}</b></div>
    <div>${icon('timer')}最佳单圈 <b>${best}</b></div>${options}
  </aside>`
  const signature=stats?.signature||(!own&&!friend?'加为好友后可查看签名和战绩':own?'编辑名片，写一句签名吧':'暂未设置签名')
  const row=(icon:string,label:string,value:number|undefined,unit:string)=>
    `<div>${icon}<span>${label}</span><strong class="${value&&value>999?'sv-many':''}">${value===undefined?'—':value} ${unit}</strong></div>`
  return `<section class="sv-card">
    <img class="sv-bg" alt=""><div class="sv-car"></div><img class="sv-driver" alt="">
    <header class="show-head"><button data-act="back" aria-label="返回">${icon('arrow')}</button>${head('个人名片')}
      <button data-act="more" aria-label="更多操作" aria-expanded="${more}">•••</button>
    </header>
    ${more?detail:''}
    <section class="sv-info">
      <div class="sv-name${Array.from(p.name).length>5?' sv-longname':''}"><bdi>${text(p.name)}</bdi>${own||friend?status(p):''}</div>
      <div class="sv-signature" dir="auto">${text(signature)}</div>
      <section class="sv-totals" aria-label="本机记录的对局统计">
        ${row(flag,'竞速',stats?.race,'胜')}
        ${row(stones,'五子棋',stats?.gomoku,'胜')}
        ${row(tile,'四川麻将',stats?.mahjong,'局')}
      </section>
      <div class="sv-meta">
        <span id="socialId">ID　${text(uid)||(!s.available?'本地车手':'连接中…')}</span>
        ${own?p.likes?'获赞 '+p.likes:'':blocked?'':btn('like',likeIcon+(liked?'已赞':'点赞')+(p.likes?' '+p.likes:''),uid,'sv-like',liked)}
      </div>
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
    <label for="socialSignature">个性签名</label>
    <input id="socialSignature" maxlength="48" autocomplete="off" value="${text(me.card?.signature||'')}" placeholder="仅好友可见，最多 24 个字" enterkeyhint="done">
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
      <div><bdi>${text(v.from.name)}</bdi>邀请你加入房间</div>
      <div>${icon('trackIcon')}${courseName(v.course)} <strong>${v.laps} 圈</strong></div>
      ${v.from.dnd?'<div>邀请人已开启勿扰</div>':`<div class="sv-quick">${btn('wait',speech+'稍等一下')}${btn('later',speech+'跑完叫我')}</div>`}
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
    <button class="ico" id="socialFriends" aria-label="好友" title="好友">${icon('people')}好友<i></i><span></span></button>`
  el('settingsMenu').querySelector('.options-head')!.append(bar.querySelector('#socialMe')!)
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
  watchChatKeyboard()
  const renderInbox=mountInbox(garage,openChat)
  let chatTimer=0
  function openChat(uid:string){
    if(pending||!matches(social.state.friends,uid)||social.state.screen==='racing')return
    target=uid
    show('chat')
    refresh()
  }
  function chatOffer(){
    return social.state.invites.find(v=>v.from.uid===target&&v.expires>Date.now()&&!dismissed.has(v.id))
  }
  function updateChat(){
    const peer=matches(social.state.friends,target)
    if(!peer){show('friends');return}
    const v=chatOffer()
    refreshChat(body,peer,()=>renderInbox(peer.uid),v)
    clearTimeout(chatTimer)
    if(v)chatTimer=window.setTimeout(()=>{if(dialog.open&&page==='chat')updateChat()},Math.max(1,v.expires-Date.now()))
  }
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
    if(!force&&page==='chat'){updateChat();return}
    const person=lookup()
    if(!force&&(page==='edit'||page==='invite'||page==='search'&&document.activeElement instanceof HTMLInputElement))return
    const markup=page==='chat'?chatPage():page==='profile'?(person?card(person,more,confirm):`<section class="sv-edit">${head('车手名片')}<p>暂时无法显示名片</p>${btn('back','返回')}</section>`):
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
    if(page==='chat'){
      updateChat()
      body.querySelector<HTMLButtonElement>('[data-act=back]')?.focus({preventScroll:true})
      return
    }
    for(const face of body.querySelectorAll<HTMLImageElement>('[data-face]'))face.src=social.avatar(Number(face.dataset.face))
    const coast=body.querySelector<HTMLImageElement>('.sv-coast')
    if(coast)coast.src=coastArt
    const bg=body.querySelector<HTMLImageElement>('.sv-bg')
    if(bg){
      const v=page==='invite'?invite:undefined
      const driver=v?.from??person!
      if(!v&&driver.avatar===1){
        bg.classList.add('sv-hero')
        bg.src=profileArt
      }else{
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
    if(page==='chat'&&next!=='chat')clearTimeout(chatTimer)
    page=next
    social.conversation(next==='chat')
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
    clearTimeout(chatTimer)
    social.conversation(false)
    garage.classList.remove('sv-shift')
    dialog.close()
    body.replaceChildren()
    social.focus(false)
    renderInbox()
  }
  function back(){
    if(page==='invite'){if(!pending)void act('decline','');return}
    if(more){more=false;confirm='';draw(true);return}
    if(page==='edit')show('profile')
    else if(page==='chat'||page==='search'||page==='blocked')show('friends')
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
    const chatting=dialog.open&&page==='chat'
    renderInbox(chatting?target:undefined)
    const offer=chatting&&chatOffer()?undefined:nextInvite()
    if(dialog.open){
      if(s.screen==='racing'||(invite&&!pending&&!s.invites.some(v=>v.id===invite?.id))){close();return}
      if(pending||invite)return
      if(offer&&(page==='friends'||page==='requests'||page==='recent')){present(offer);return}
      // Preserve an active nickname or ID field, even across several polls.
      nudge.hidden=!offer
      if(offer)nudge.textContent=offer.from.name+' 邀请你入房　›'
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
    if(op==='dm'){openChat(uid);return}
    if(op==='emoji'){emojiMenu(body);return}
    if(op==='dmJoin'){
      const v=chatOffer()
      if(!v){updateChat();notify('邀请已过期');return}
      const result=social.reply(v,true)
      if(!social.state.invites.some(o=>o.id===v.id))close()
      const error=await result
      if(error)notify(error)
      return
    }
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
      if(op==='send'||op==='sticker'){
        const input=body.querySelector<HTMLInputElement>('#dmText')
        if(!input||page!=='chat')return
        const draft=input.value
        const content=op==='send'?draft.trim():replyText(Number(uid))
        if(!content){notify('请输入消息');return}
        if(Array.from(content).length>64){notify('每条最多 64 个字');return}
        emojiMenu(body,false)
        error=await social.message(target,content)
        if(current!==generation)return
        if(!error&&op==='send'&&input.value===draft)input.value=''
        if(page==='chat')updateChat()
        if(error)notify(error)
        return
      }else if(op==='dnd'){
        error=await social.dnd(!social.state.me.dnd)
        if(current!==generation)return
        draw()
        notify(error||(social.state.me.dnd?'已开启勿扰，暂停接收私信和邀请':'已关闭勿扰'))
        return
      }else if(op==='askJoin'){
        error=await social.askJoin(uid)
        if(current!==generation)return
        if(!error){
          target=uid
          show('chat')
          renderInbox(uid)
          notify('已发送申请，等待好友邀请')
          return
        }
      }else if((op==='wait'||op==='later')&&invite){
        error=await social.quick(invite,op==='wait'?'稍等一下':'跑完叫我')
        if(current!==generation)return
        if(!error){close();return}
      }else if(op==='save'){
        const face=dialog.querySelector<HTMLElement>('[data-avatar][aria-pressed=true]')!
        error=await social.edit(cleanName((el('socialName') as HTMLInputElement).value),Number(face.dataset.avatar),(el('socialSignature') as HTMLInputElement).value)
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
      if(op==='invite'&&roomFeedback(error||'已发送房间邀请')){close();return}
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
  dialog.onkeydown=e=>{
    e.stopPropagation()
    if(page!=='chat')return
    if(e.isComposing||e.keyCode===229)return
    if(e.key==='Enter'&&e.repeat)e.preventDefault()
    if(e.key==='Escape'&&dialog.querySelector('.dm-emotes:not([hidden])')){
      e.preventDefault()
      emojiMenu(body,false)
    }
  }
  dialog.oncancel=e=>{e.preventDefault();back()}
  dialog.onclick=e=>{
    const b=(e.target as Element).closest('button')
    if(!b){
      if(e.target===body&&dialog.classList.contains('sv-side'))close()
      return
    }
    if(b.dataset.sticker!==undefined){void act('sticker',b.dataset.sticker);return}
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
  dialog.onsubmit=e=>{e.preventDefault();void act(page==='chat'?'send':page==='edit'?'save':'find','')}
  social.onOpen(open)
  social.subscribe(refresh)
  document.addEventListener('visibilitychange',refresh)
  refresh()
}
