import {helmet,reactions} from './helmet.ts'
import type {Member} from './net-protocol.ts'

export const phrases=['大家好！','准备好了！','稍等一下','换条赛道吧','跑得漂亮！','再来一局！'] as const
type Post={index:number}|{emoji:number}|{text:string}
type Line={id:number,name:string,uid?:string,mine:boolean,post:Post}
type Context={privateRoom:boolean,active:boolean,legacyHost?:boolean,self:number,round:number,players:Member[]}
type Packet=Record<string,unknown>
const interval=1200

// Hosts before v0.21 only understand numeric phrases in the waiting room.
export function roomChatAccess(phase:string,full:boolean){
  return {active:phase==='lobby'||phase==='results'&&full,legacyHost:!full}
}

// The wire format accepts exactly one payload. The original six numeric
// phrases still work with older rooms. User text is confined to private rooms.
function readPost({index,emoji,text}:Packet,privateRoom:boolean):Post|undefined{
  if([index,emoji,text].filter(x=>x!==undefined).length!==1)return
  if(typeof index==='number'&&Number.isInteger(index)&&phrases[index])return {index}
  if(typeof emoji==='number'&&Number.isInteger(emoji)&&reactions[emoji])return {emoji}
  if(privateRoom&&typeof text==='string'&&text.length<=120){
    const cleaned=text.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/gu,'').trim()
    if(cleaned&&Array.from(cleaned).length<=60)return {text:cleaned}
  }
}

// Kept only in this tab. A receiver can be in results while a teammate has
// already gone back to the room, so gate by round instead of matching screens.
export function createRoomChat(context:()=>Context,relay:(packet:Packet)=>void,blocked:(uid:string)=>boolean){
  const feed:Line[]=[],next=new Map<number,number>()
  let changed:((line?:Line)=>void)|undefined
  let sent=-Infinity
  function receive(id:number,packet:Packet){
    const {active,privateRoom,round,players,self,legacyHost}=context()
    if(!active)return
    const driver=players.find(p=>p.id===id)
    if(!driver?.online||self!==0&&packet.uid!==undefined&&driver.uid!==packet.uid)return
    const post=readPost(packet,privateRoom)
    if(!post||legacyHost&&!('index' in post))return
    if(round!==packet.round&&!(packet.round===undefined&&'index' in post))return
    // A relay can bunch two valid sends into one frame. Allow two at the
    // host and four on the return path, then refill one per interval.
    const now=performance.now(),due=Math.max(now,next.get(id)??now)
    if(due-now>(self===0?1:3)*interval)return
    next.set(id,due+interval)
    // The host derives the speaker from the admitted link. Never relay the
    // client's claimed sender, name, seat, or any other unvalidated fields.
    if(self===0)relay({t:'say',id,uid:driver.uid,round,...post})
    if(driver.uid&&blocked(driver.uid))return
    const line:Line={id,uid:driver.uid,name:driver.name,mine:id===self,post}
    if(feed.length===24)feed.shift()
    feed.push(line)
    changed?.(line)
  }
  function send(body:Post){
    const {active,self,privateRoom,round,players,legacyHost}=context()
    if(!active||!players.find(p=>p.id===self)?.online)return '等待重新连接'
    const post=readPost(body,privateRoom)
    if(!post)return '请输入 1–60 个字符'
    if(legacyHost&&!('index' in post))return '当前房主仅支持快捷语'
    const now=performance.now()
    if(now-sent<interval)return '请稍后再发'
    sent=now
    if(self===0)receive(self,{round,...post})
    else relay(legacyHost?{t:'say',...post}:{t:'say',round,...post})
    return ''
  }
  function refresh(){
    const {players}=context()
    let dirty=false
    for(let i=feed.length-1;i>=0;i--){
      const line=feed[i]
      const p=players.find(v=>v.id===line.id)
      if(!p||p.uid&&blocked(p.uid)||(line.uid?line.uid!==p.uid:p.name!==line.name)){
        feed.splice(i,1)
        dirty=true
      }
    }
    if(dirty)changed?.()
  }
  function reset(){
    feed.length=0
    next.clear()
    sent=-Infinity
    changed?.()
  }
  // Keep the recent conversation only inside the same private room. Incoming
  // packets must still match the new race round and the current player's seat.
  function nextRound(){
    const {privateRoom,legacyHost}=context()
    if(privateRoom&&!legacyHost)refresh()
    else reset()
  }
  return {context,receive,send,refresh,reset,nextRound,get lines():readonly Line[]{return feed},
    listen(fn:(line?:Line)=>void){changed=fn;return ()=>{if(changed===fn)changed=undefined}}}
}
export type RoomChat=ReturnType<typeof createRoomChat>

// One composer for the grid and results. Never insert chat text as HTML.
const icon=(path:string)=>`<svg viewBox="0 0 32 32" aria-hidden="true">${path}</svg>`
const smile=icon('<circle cx="16" cy="16" r="13"/><path d="M10 18Q16 27 22 18M11 12h.1M21 12h.1" stroke-width="3"/>')
const quick=icon('<path d="M9 25C-2 19 1 4 16 4c17 0 18 22 0 22l-8 4Z"/><path d="M10 15h.1m6 0h.1m6 0h.1" stroke-width="3.5"/>')
const plane=icon('<path fill="currentColor" stroke="none" d="M1 13 30 2 20 30l-5-11L26 7 12 17Z"/>')

export function mountRoomChat(parent:HTMLElement,chat:RoomChat,onUpdate?:(line?:Line)=>void){
  const root=document.createElement('section')
  const {privateRoom,legacyHost}=chat.context()
  const allowText=privateRoom&&!legacyHost
  root.id='crewChat'
  root.setAttribute('aria-label','房间聊天')
  root.innerHTML=`
    <div id="crewLog" role="log" aria-label="最近消息" tabindex="0"></div>
    <div id="crewHint" role="status" hidden></div>
    <div class="crew-tools">
      ${allowText?'<input id="crewText" autocomplete="off" aria-label="发房间消息" placeholder="发消息…" maxlength="120" enterkeyhint="send">':''}
      <button id="roomChat" title="快捷语" aria-label="快捷语" aria-expanded="false" aria-controls="roomPhrases">${quick}${allowText?'':'快捷语'}</button>
      ${legacyHost?'':`<button id="crewEmoji" title="表情" aria-label="发送表情" aria-expanded="false" aria-controls="crewHelmets">${smile}</button>`}
      ${allowText?`<button id="crewSend" aria-label="发送消息">${plane}</button>`:''}
    </div>
    <div id="roomPhrases" role="group" aria-label="快捷语" hidden>
      ${phrases.map((text,i)=>`<button data-phrase="${i}">${text}</button>`).join('')}
    </div>
    ${legacyHost?'':`<div id="crewHelmets" role="group" aria-label="头盔表情" hidden>
      ${reactions.map((text,i)=>`<button data-helmet="${i}" title="${text}">${helmet(i)}</button>`).join('')}
    </div>`}`
  parent.append(root)
  const get=(id:string)=>root.querySelector<HTMLElement>('#'+id)!
  const log=get('crewLog'),hint=get('crewHint')
  const input=root.querySelector('input')
  const menus=[{button:get('roomChat'),menu:get('roomPhrases')}]
  if(!legacyHost)menus.push({button:get('crewEmoji'),menu:get('crewHelmets')})
  function showMenu(which?:HTMLElement){
    const showingStickers=menus[1]&&!menus[1].menu.hidden
    for(const {button,menu} of menus){
      menu.hidden=menu!==which
      button.setAttribute('aria-expanded',String(!menu.hidden))
    }
    if(showingStickers&&menus[1].menu.hidden)log.scrollTop=log.scrollHeight
  }
  for(const {button,menu} of menus)button.onclick=()=>showMenu(menu.hidden?menu:undefined)
  let timer:number|undefined
  function post(value:Post){
    const error=chat.send(value)
    clearTimeout(timer)
    hint.hidden=!error
    if(error){
      hint.textContent=error
      timer=window.setTimeout(()=>{hint.hidden=true},1600)
    }else{
      showMenu()
      if(input&&'text' in value)input.value=''
    }
  }
  root.querySelectorAll<HTMLButtonElement>('[data-helmet]').forEach((b,emoji)=>b.onclick=()=>post({emoji}))
  root.querySelectorAll<HTMLButtonElement>('[data-phrase]').forEach((b,index)=>b.onclick=()=>post({index}))
  if(input){
    get('crewSend').onclick=()=>post({text:input.value})
    input.onfocus=()=>showMenu()
    input.onkeydown=e=>{
      if(e.isComposing)return
      if(e.key==='Enter'){
        e.preventDefault()
        if(!e.repeat)post({text:input.value})
      }else if(e.key==='Escape'){
        e.preventDefault()
        showMenu()
        input.blur()
      }
    }
  }
  const outside=(e:Event)=>{if(!root.contains(e.target as Node)&&menus.some(m=>!m.menu.hidden))showMenu()}
  const escape=(e:KeyboardEvent)=>{
    if(!e.isComposing&&e.key==='Escape'&&menus.some(m=>!m.menu.hidden)){
      e.preventDefault()
      showMenu()
    }
  }
  document.addEventListener('pointerdown',outside,true)
  parent.addEventListener('keydown',escape)

  function append({id,name,mine,post}:Line){
    const row=document.createElement('div')
    row.className='crew-line'
    row.dataset.speaker=String(id)
    const who=document.createElement('bdi'),message=document.createElement('span')
    who.textContent=mine?'我':name
    if(mine)row.classList.add('mine')
    if('emoji' in post)message.innerHTML=helmet(post.emoji)
    else message.textContent='text' in post?post.text:phrases[post.index]
    row.append(who,message)
    log.append(row)
  }
  function render(line?:Line){
    const latest=!line||line.mine||log.scrollTop+log.clientHeight>=log.scrollHeight-4
    if(line){
      if(log.children.length>=chat.lines.length)log.firstElementChild?.remove()
      append(line)
    }else{
      log.replaceChildren()
      chat.lines.forEach(append)
    }
    onUpdate?.(line)
    if(latest)log.scrollTop=log.scrollHeight
  }
  const stop=chat.listen(render)
  render()
  // Opening occurs before the room modal is visible.
  const scroll=()=>{log.scrollTop=log.scrollHeight}
  const frame=requestAnimationFrame(scroll)
  window.addEventListener('resize',scroll)
  return ()=>{
    stop()
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    window.removeEventListener('resize',scroll)
    document.removeEventListener('pointerdown',outside,true)
    parent.removeEventListener('keydown',escape)
    root.remove()
  }
}
