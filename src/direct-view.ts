import {social,type Direct,type Invitation,type Person} from './social'
import {selection} from './catalog'
import {scenes} from './showroom'
import {helmet,reactions} from './helmet'

const stroke=(body:string)=>`<svg aria-hidden="true" viewBox="0 0 32 32">${body}</svg>`
export const speech=stroke('<path d="M3 7q0-3 4-3h18q4 0 4 4v12q0 4-4 4h-9l-8 6v-6H7q-4 0-4-4Z"/><path stroke-width="3.2" d="M10 14h.01m6 0h.01m6 0h.01"/>')
const smile=stroke('<circle cx="16" cy="16" r="13"/><path d="M10 18q6 9 12 0M11 12h.1m10 0h.1"/>')
const plane=stroke('<path fill="currentColor" stroke="none" d="M2 13 30 2l-9 28-7-10L25 7 11 17ZM11 21v8l5-4Z"/>')
const texts=reactions.map(t=>'['+t+']')
const esc=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const states={online:'空闲',room:'房间中',racing:'竞速中',mahjong:'打牌中',gomoku:'对弈中',offline:'离线'}
export const presenceLabel=(p:Person)=>p.state==='offline'?'离线':p.dnd?'勿扰':states[p.state]
const online=(p:Person)=>!p.dnd&&p.state!=='offline'&&p.state!=='racing'
const face=(p:Person)=>`<img class="sv-avatar" data-face="${p.avatar}" alt="">`
function loadFaces(root:HTMLElement){
  for(const img of root.querySelectorAll<HTMLImageElement>('img[data-face]:not([src])'))
    img.src=social.avatar(Number(img.dataset.face))
}
const badges=(n:number)=>n?`<i aria-label="${n} 条未读">${n>9?'9+':n}</i>`:''
const lookup=(uid:string)=>social.state.friends.find(f=>f.uid===uid)

// Only opaque read receipts survive a refresh of this tab. Never put the
// conversation, room codes or friend credentials in persistent storage.
const receipts='lumen.social.read.v1.'
let user='',read=new Set<string>()
function restore(){
  const uid=social.state.me.uid
  if(uid===user)return
  user=uid
  read.clear()
  try{
    const list:unknown=JSON.parse(sessionStorage.getItem(receipts+uid)||'[]')
    if(Array.isArray(list))read=new Set(list.filter(s=>typeof s==='string').slice(-80))
  }catch{/* storage can be unavailable in private browsing */}
}
const received=()=>social.state.messages.filter(m=>m.to===social.state.me.uid&&!read.has(m.id))
const unread=(uid:string)=>received().filter(m=>m.from===uid).length
function markRead(uid:string){
  if(document.hidden)return
  const list=received().filter(m=>m.from===uid)
  if(!list.length)return
  for(const item of list)read.add(item.id)
  read=new Set([...read].slice(-80))
  try{sessionStorage.setItem(receipts+user,JSON.stringify([...read]))}catch{/* optional */}
}
export function chatButton(p:Person){
  const count=unread(p.uid)
  return `<button type="button" class="sv-dm" data-act="dm" data-uid="${p.uid}" aria-label="与${esc(p.name)}私聊${count?'，有未读消息':''}">${speech}${badges(count)}</button>`
}
export function contactOrder(a:Person,b:Person){
  const score=(p:Person)=>unread(p.uid)?-1:p.state==='offline'?4:p.dnd?3:p.state==='online'?0:p.state==='room'?1:2
  return score(a)-score(b)
}
function extraAction(p:Person){
  const s=social.state.screen
  if(p.dnd||s==='results')return ''
  if(p.state==='online')return `<button class="sv-btn sv-cyan" data-act="invite" data-uid="${p.uid}">邀请</button>`
  if(p.joinable&&!social.state.me.dnd&&(s==='garage'||s==='lobby'))return `<button class="sv-btn" data-act="askJoin" data-uid="${p.uid}">申请加入</button>`
  return ''
}
function message(m:Direct,p:Person){
  const own=m.from!==p.uid,sticker=texts.indexOf(m.text)
  return `<div class="dm-line${own?' mine':''}">${face(own?social.state.me:p)}
    ${sticker<0?`<div class="dm-bubble" dir="auto">${esc(m.text)}</div>`:`<div class="dm-sticker">${helmet(sticker)}</div>`}</div>`
}
function card(invitation:Invitation){
  const {course,laps}=invitation
  return `<div class="dm-card"><img alt=""><div><strong>${selection({course}).course.name} · ${laps} 圈</strong>
    <button class="sv-btn yellow" data-act="dmJoin">加入房间</button></div></div>`
}
export function chatPage(){
  return `<section class="sv-drawer dm-chat">
    <header><button type="button" data-act="back" aria-label="返回好友"><svg aria-hidden="true"><use href="#arrow"/></svg></button>
      <div class="dm-person"></div><div class="dm-action"></div><button class="sv-close" data-act="close" aria-label="关闭私聊">×</button></header>
    <div class="dm-log" role="log" aria-label="私聊消息" aria-live="polite"></div>
    <div class="dm-emotes" hidden>${reactions.map((s,i)=>`<button type="button" aria-label="${s}" data-sticker="${i}">${helmet(i)}</button>`).join('')}</div>
    <form class="dm-composer">
      <label><input id="dmText" aria-label="私聊消息" maxlength="128" autocomplete="off" placeholder="输入消息…" enterkeyhint="send">
      <button data-act="emoji" aria-label="表情" aria-expanded="false" type="button">${smile}</button></label>
      <button data-act="send" type="submit" class="sv-cyan" aria-label="发送">${plane}</button>
    </form>
  </section>`
}
// Update only the transcript and card. Never replace the editable field while
// the user is composing Chinese text, even if a background poll returns.
function replace(node:HTMLElement,markup:string){
  if(node.dataset.source===markup)return
  node.dataset.source=markup
  node.innerHTML=markup
}
export function refreshChat(body:HTMLElement,p:Person,onRead:()=>void,v?:Invitation){
  const get=(q:string)=>body.querySelector<HTMLElement>(q)!
  const status=presenceLabel(p)
  const who=get('.dm-person')
  const key=[p.name,p.avatar,status].join('/')
  if(who.dataset.key!==key){
    who.dataset.key=key
    who.innerHTML=face(p)+`<div><bdi id="socialTitle">${esc(p.name)}</bdi><span class="sv-state" data-state="${p.dnd?'dnd':p.state}">${status}</span></div>`
  }
  loadFaces(who)
  replace(get('.dm-action'),v?'':extraAction(p))
  const input=get('#dmText') as HTMLInputElement
  input.disabled=!online(p)
  input.placeholder=input.disabled?'对方'+status+'，暂不可发消息':'输入消息…'
  if(input.disabled)emojiMenu(body,false)
  for(const b of body.querySelectorAll<HTMLButtonElement>('.dm-composer button'))b.disabled=input.disabled
  const log=get('.dm-log')
  const list=social.state.messages.filter(m=>m.from===p.uid||m.to===p.uid)
  const revision=[...list.map(m=>m.id),p.avatar,social.state.me.avatar,v?.id].join(':')
  const nearEnd=()=>log.scrollTop+log.clientHeight>=log.scrollHeight-12
  const seen=()=>{
    if(!log.isConnected||!log.clientHeight||!nearEnd()||document.hidden)return
    // A response may have arrived while sending, before this view catches up.
    if(social.state.messages.filter(m=>m.from===p.uid||m.to===p.uid).at(-1)?.id!==log.dataset.last)return
    if(unread(p.uid)){markRead(p.uid);onRead()}
  }
  if(log.dataset.revision===revision){seen();return}
  const last=log.lastElementChild
  const scroll=!last||nearEnd()||(v&&v.id!==log.dataset.offer)||
    (list.at(-1)?.from===social.state.me.uid&&list.at(-1)?.id!==log.dataset.last)
  const top=log.scrollTop
  log.dataset.revision=revision
  log.dataset.offer=v?.id||''
  log.dataset.last=list.at(-1)?.id||''
  log.innerHTML='<small>好友私聊 · 最多显示最近 5 分钟</small>'+list.map(m=>message(m,p)).join('')+(v?card(v):'')
  loadFaces(log)
  if(v)log.querySelector('.dm-card img')?.setAttribute('src',scenes[v.course])
  log.onscroll=seen
  log.scrollTop=scroll?log.scrollHeight:top
  seen()
}
export function emojiMenu(body:HTMLElement,open?:boolean){
  const box=body.querySelector<HTMLElement>('.dm-emotes')
  if(!box)return
  box.hidden=!(open??box.hidden)
  body.querySelector('[data-act=emoji]')!.setAttribute('aria-expanded',String(!box.hidden))
}

export function mountInbox(garage:HTMLElement,open:(uid:string)=>void){
  const rail=document.createElement('aside'),inbox=document.createElement('button')
  rail.id='friendRail'
  rail.setAttribute('aria-label','常用好友')
  garage.append(rail)
  inbox.className='sv-inbox'
  inbox.type='button'
  inbox.hidden=true
  inbox.onclick=()=>{if(inbox.dataset.dm)open(inbox.dataset.dm)}
  rail.onclick=e=>{
    const button=(e.target as HTMLElement).closest('button')
    if(button?.dataset.dm)open(button.dataset.dm)
    else if(button)document.getElementById('socialFriends')?.click()
  }
  let preview='',timer=0,seen=''
  function render(chatting?:string){
    restore()
    const s=social.state
    const waiting=received()
    const latest=waiting.at(-1)
    const friends=document.getElementById('socialFriends')!
    friends.classList.toggle('sv-unread',waiting.length>0&&!s.me.dnd)
    const description='好友 · '+s.friends.filter(p=>p.state!=='offline').length+' 人在线'+(s.requests.length?' · 有新申请':'')
    friends.setAttribute('aria-label',description+(waiting.length&&!s.me.dnd?' · '+waiting.length+' 条未读':''))
    const incoming=latest&&lookup(latest.from)
    if(!latest||s.me.dnd||chatting||s.screen!=='garage'||document.hidden)preview=''
    if(latest&&seen!==latest.id&&incoming&&s.screen==='garage'&&!s.me.dnd&&!chatting&&!document.hidden){
      preview=latest.id
      clearTimeout(timer)
      timer=window.setTimeout(()=>{preview='';rail.querySelector('.rail-preview')?.remove()},4800)
    }
    seen=latest?.id??''
    const list=s.friends.filter(f=>f.state!=='offline'||unread(f.uid)>0).sort(contactOrder)
    if(incoming&&list.indexOf(incoming)>0){list.splice(list.indexOf(incoming),1);list.unshift(incoming)}
    const top=list.slice(0,3)
    rail.hidden=s.screen!=='garage'||!top.length
    garage.classList.toggle('has-friends',!rail.hidden)
    const key=[rail.hidden,preview,s.me.dnd,...top.map(p=>[p.uid,p.avatar,p.name,p.state,p.dnd,unread(p.uid)])].join('/')
    if(rail.dataset.key!==key){
      rail.dataset.key=key
      rail.innerHTML=rail.hidden?'':top.map(p=>`<button data-dm="${p.uid}" aria-label="与${esc(p.name)}私聊 · ${presenceLabel(p)}">
        ${face(p)}<span data-presence="${p.dnd?'dnd':p.state}"></span>${s.me.dnd?'':badges(unread(p.uid))}
        ${preview&&latest?.from===p.uid?`<span class="rail-preview"><bdi>${esc(p.name)}</bdi><span>${esc(latest.text)}</span></span>`:''}
      </button>`).join('')+'<button aria-label="展开好友列表"><svg viewBox="0 0 32 32"><path d="m6 10 10 10 10-10"/></svg></button>'
      loadFaces(rail)
    }
    const room=document.querySelector('#roomDialog')
    // The park uses the same unread queue as the garage and opens the same
    // conversation. A read receipt or Do Not Disturb restores the profile.
    const whisper=room?.querySelector<HTMLButtonElement>('#parkWhisper')
    if(whisper){
      whisper.hidden=!(incoming&&latest&&s.screen==='lobby'&&!s.me.dnd&&!chatting)
      if(incoming&&latest&&!whisper.hidden){
        const img=whisper.querySelector('img')!,url=social.avatar(incoming.avatar)
        if(img.src!==url)img.src=url
        whisper.querySelector('bdi')!.textContent=incoming.name
        whisper.querySelector('span')!.textContent=latest.text
        whisper.onclick=()=>open(incoming.uid)
      }else{
        whisper.querySelector('span')!.textContent=''
        whisper.onclick=null
      }
    }
    inbox.hidden=!(latest&&incoming&&s.screen==='room'&&!s.me.dnd&&!chatting)
    if(latest&&incoming&&!inbox.hidden&&room){
      if(!inbox.isConnected)room.append(inbox)
      inbox.dataset.dm=incoming.uid
      inbox.textContent=incoming.name+'　'+latest.text
      inbox.title='打开私聊'
    }else inbox.textContent=''
  }
  // The lobby can be attached after the last social update. Repaint
  // existing messages on entry without adding a network request.
  document.addEventListener('lumen:park-open',()=>render())
  return render
}

export function replyText(index:number){return texts[index]??''}

// Mobile soft keyboards can cover the bottom of the layout viewport without
// resizing it. Move just the active chat, never the 3D canvas or driving HUD.
export function watchChatKeyboard(){
  const viewport=window.visualViewport
  if(!viewport)return
  let active:HTMLElement|null=null
  const reset=()=>{
    if(!active)return
    active.removeAttribute('data-keyboard')
    active.style.removeProperty('--keyboard-top')
    active.style.removeProperty('--keyboard-inset')
    active=null
  }
  const fit=()=>{
    const field=document.activeElement
    const panel=field?.matches('#dmText,#crewText')?field.closest<HTMLElement>('.dm-chat,#crewChat'):null
    const bottom=Math.round(innerHeight-viewport.height-viewport.offsetTop)
    if(active!==panel)reset()
    if(!panel||bottom<52||viewport.scale>1.05){reset();return}
    active=panel
    panel.dataset.keyboard=viewport.height<175?'compact':'open'
    panel.style.setProperty('--keyboard-inset',bottom+'px')
    panel.style.setProperty('--keyboard-top',Math.max(0,viewport.offsetTop)+'px')
  }
  document.addEventListener('focusin',e=>{
    if((e.target as HTMLElement).matches('#dmText,#crewText'))fit()
  })
  viewport.addEventListener('resize',fit)
  viewport.addEventListener('scroll',fit)
}
