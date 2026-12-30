import {social} from './social'
import {cleanName} from './net-protocol'
import {phrases,type RoomChat} from './room-chat'
import {helmet} from './helmet'

const people='<svg viewBox="0 0 32 32" aria-hidden="true"><use href="#people"/></svg>'
const edit='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 5 3 3M4 20l1-5L18 2l4 4L9 19z"/></svg>'

export function mountPark(dialog:HTMLDialogElement,name:HTMLInputElement,code:HTMLInputElement,
  enter:(action:'join'|'private')=>void,home:()=>void,digits:(s:string)=>string){
  const find=<T extends HTMLElement=HTMLElement>(selector:string)=>dialog.querySelector<T>(selector)!
  const pane=document.createElement('section')
  pane.hidden=true
  pane.id='parkHome'
  pane.innerHTML=`
    <button id="parkFriends" aria-label="我的好友">${people}<span></span><b>好友</b></button>
    <div class="park-panel">
      <button id="parkWhisper" aria-label="打开未读私聊" hidden><img alt=""><bdi></bdi><span></span></button>
      <button id="parkMe" aria-label="我的名片"><img alt=""><bdi></bdi>${edit}</button>
      <button id="parkHost"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4v24M4 16h24"/></svg>创建房间</button>
      <button id="parkJoin"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M14 5h13v22H14M3 16h16m-6-6 6 6-6 6"/></svg>加入房间</button>
    </div>
    <button id="parkPublic">联机大厅 <span>›</span></button>
    <dialog id="parkForm" aria-labelledby="parkPrompt">
      <form>
        <h3 id="parkPrompt">加入房间</h3>
        <label>昵称<input id="parkName" autocomplete="off" maxlength="16" autocapitalize="off" required></label>
        <label>房间码<input id="parkCode" placeholder="6 位数字" inputmode="numeric" autocomplete="off" pattern="[0-9]{6}" required></label>
        <div><button id="parkCancel" type="button">取消</button><button id="parkSubmit">加入房间</button></div>
      </form>
    </dialog>`
  find('.show-safe').append(pane)
  const modal=find<HTMLDialogElement>('#parkForm')
  const nickname=find<HTMLInputElement>('#parkName'),number=find<HTMLInputElement>('#parkCode')
  let stop:(()=>void)|undefined,avatars=''
  function refresh(){
    const {friends,me,available}=social.state
    const online=friends.filter(p=>p.state!=='offline')
    const icons=online.slice(0,3).map(p=>social.avatar(p.avatar))
    if(avatars!==icons.join()){
      avatars=icons.join()
      find('#parkFriends span').replaceChildren(...icons.map(url=>{
        const img=new Image()
        img.src=url;img.alt=''
        return img
      }))
    }
    find('#parkFriends b').textContent=online.length?online.length+' 人在线':friends.length?'好友 · 0 在线':'我的好友'
    find('#parkFriends').title=available?'好友与最近玩伴':'好友服务说明'
    find('#parkFriends').toggleAttribute('data-request',social.state.requests.length>0)
    const img=find<HTMLImageElement>('#parkMe img'),url=social.avatar(me.avatar)
    if(img.src!==url)img.src=url
    find('#parkMe bdi').textContent=me.name||name.value
    name.value=me.name||name.value
  }
  function joinRoom(){
    nickname.setCustomValidity('')
    nickname.value=name.value
    number.value=code.value
    modal.showModal()
    number.focus();number.select()
  }
  nickname.oninput=()=>nickname.setCustomValidity('')
  number.oninput=()=>{number.value=digits(number.value)}
  find('#parkCancel').onclick=()=>modal.close()
  modal.oncancel=e=>e.stopPropagation()
  find('#parkForm form').onsubmit=e=>{
    e.preventDefault()
    const n=cleanName(nickname.value)
    if(!n){nickname.setCustomValidity('请输入昵称');nickname.reportValidity();return}
    name.value=n
    modal.close()
    code.value=number.value
    enter('join')
  }
  find('#parkFriends').onclick=()=>social.openCard()
  find('#parkMe').onclick=()=>social.openCard(social.state.me.uid||'')
  find('#parkHost').onclick=()=>enter('private')
  find('#parkJoin').onclick=joinRoom
  find('#parkPublic').onclick=home
  return (active:boolean)=>{
    if(!active){
      stop?.();stop=undefined
      if(modal.open)modal.close()
    }else if(!stop){
      stop=social.subscribe(refresh)
      refresh()
    }
    pane.hidden=!active
    if(!active)find('#parkWhisper').hidden=true
  }
}

// Keep one recent line in the grid. Reuse the full chat (including its
// mute and moderation controls) when expanded. A table uses its own layout.
export function parkChat(dialog:HTMLDialogElement,chat:RoomChat){
  const summary=document.createElement('button')
  summary.id='parkChat'
  summary.hidden=true
  summary.setAttribute('aria-controls','crewChat')
  summary.setAttribute('aria-label','展开房间聊天')
  summary.innerHTML=`<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 5h24v17H14l-7 5v-5H4zM10 13h1m5 0h1m5 0h1"/></svg><bdi></bdi><span></span>`
  dialog.querySelector('.show-safe')!.append(summary)
  function expand(open:boolean){
    dialog.toggleAttribute('data-chat-open',open)
    summary.setAttribute('aria-expanded',String(open))
    if(open){
      const log=dialog.querySelector<HTMLElement>('#crewLog')
      if(log)log.scrollTop=log.scrollHeight
    }
  }
  summary.onclick=()=>expand(true)
  dialog.addEventListener('pointerdown',e=>{
    if(!(e.target as Element).closest('#crewChat,#parkChat'))expand(false)
  },true)
  dialog.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.defaultPrevented&&dialog.hasAttribute('data-chat-open')){
      e.preventDefault()
      expand(false)
      summary.focus()
    }
  })
  function refresh(){
    const last=chat.lines.at(-1)
    summary.querySelector('bdi')!.textContent=last?(last.mine?'我':last.name):'房间聊天'
    const text=summary.querySelector('span')!,p=last?.post
    if(p&&'emoji'in p)text.innerHTML=helmet(p.emoji)
    else text.textContent=p?('index'in p?phrases[p.index]:p.text):'说点什么…'
  }
  return {refresh,show(active:boolean){
    if(active===!summary.hidden)return
    summary.hidden=!active
    dialog.toggleAttribute('data-compact-chat',active)
    expand(false)
    if(active)refresh()
  }}
}
