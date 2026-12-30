import {avatar} from './social-art'
import {reactions} from './helmet'
import {phrases,type RoomChat} from './room-chat'
import type {MahjongState} from './room-mahjong'

type Line=RoomChat['lines'][number]
const sayings=['要得！','慢慢来','巴适得板！']
const stickers=['[熊猫点赞]','[熊猫大笑]','[熊猫捂脸]']

// Keep the drawings local. The wire carries only the short, readable label,
// so a friend returning to the room can still read the same conversation.
function panda(i:number){
  const mirror=(shapes:string)=>shapes+'<g transform="translate(120 0) scale(-1 1)">'+shapes+'</g>'
  const eyes=[
    '<circle cx="45" cy="53" r="5" fill="#201611"/><circle cx="46" cy="51" r="2.65" fill="#fff"/><circle cx="42" cy="56" r="1" fill="#fff8cc"/>',
    '<path d="M34 53q6-8 16 0l-8 1" fill="none" stroke="#fffaef" stroke-width="2.7" stroke-linecap="round"/>',
    ''
  ]
  const extras=[
    `<path fill="url(#p)" stroke="#fff1bd" stroke-width="2.2" d="M83 68q9-7 10-20c1-9 14-5 10 12q16-1 12 11q2 16-13 18q-24 1-19-21Z"/>
      <path fill="none" stroke="#160f12" stroke-width="2.5" stroke-linecap="round" d="M114 70h-10m9 8h-9M95 56q-2 5-7 10"/>
      <path fill="#ffd942" stroke="#fff1b3" d="M103 15q2 11 9 13q-8 2-9 13q-2-10-9-13q6-2 9-13Z"/>`,
    `<path fill="none" stroke="#ffda44" stroke-width="3" stroke-linecap="round" d="M12 42q1-22 21-24m-8 5v-9m45 0q24-5 35 20M83 7v11m14 4 6-5"/>
      <path fill="#ffda44" d="m26 9 3 5 5 2-5 2-3 5-2-5-5-2 5-2Z"/>`,
    `<g stroke="#fff5cc" stroke-width="1.6">
        ${mirror('<path fill="url(#p)" d="M21 76Q13 59 39 47C53 40 58 52 47 65Q28 96 21 76Z"/><path d="M39 51q4-4 9-3" stroke="#786257" stroke-linecap="round"/>')}
        <path fill="url(#b)" d="M88 21q-4-19 6-14q8 4-6 14Zm9 7q9-18 16-10q7 9-16 10Zm4 6q23-6 16 6q-5 6-16-6Z"/>
        <path fill="#ffcf30" d="m10 27 7 7 1-2-5-8ZM4 36l12 3 1-2-11-6Zm0 7 12 1v-2L4 39Z"/>
      </g>`
  ]
  return 'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100">
    <defs>
      <radialGradient id="f" cx=".49" cy=".26" r=".79"><stop stop-color="white"/><stop offset=".7" stop-color="#fff6eb"/><stop offset=".94" stop-color="#e4c3a9"/><stop offset="1" stop-color="#986952"/></radialGradient>
      <linearGradient id="p" x2=".18" y2="1"><stop stop-color="#625047"/><stop offset=".49" stop-color="#302526"/><stop offset="1" stop-color="#160e12"/></linearGradient>
      <linearGradient id="b" x2="0" y2="1"><stop stop-color="#9dfffb"/><stop offset="1" stop-color="#00a1e1"/></linearGradient>
    </defs>
    <g transform="${i===0?'translate(-6 0) rotate(-5 60 52)':i===1?'rotate(5 60 52)':'translate(0 1)'}">
      <ellipse cx="60" cy="83" rx="38" ry="10" fill="url(#p)" stroke="#ffe8b0" stroke-width="2"/>
      <path fill="#e6b276" d="M37 91q24-17 46 0q-19 4-46 0Z"/>
      <circle cx="60" cy="83" r="5.5" fill="#e4982f" stroke="#fff3a0" stroke-width="2"/>
      ${mirror('<circle cx="33" cy="34" r="13.5" fill="url(#p)" stroke="#fff1bf" stroke-width="2.1"/><circle cx="33" cy="34" r="8" fill="#4a3731" stroke="#190f12" stroke-width="1.8"/>')}
      <path fill="url(#f)" stroke="#fff2d4" stroke-width="2" d="M60 25Q88 24 98 52Q116 87 60 83Q4 87 22 52Q32 24 60 25Z"/>
      ${mirror(`<ellipse cx="32" cy="64" rx="8" ry="4" fill="#ff9c91" opacity=".77"/><ellipse cx="42" cy="52" rx="13" ry="8.3" transform="rotate(${i===1?-13:-34} 42 52)" fill="url(#p)" stroke="#27191a" stroke-width="1.2"/>${eyes[i]}`)}
      <path fill="#24161b" d="M54 57q6-5 12 0q-6 9-12 0Z"/>
      <g transform="${i===1?'translate(-18 -18) scale(1.3)':''}">
        <path d="M52 62q5 3 8-2q3 5 8 2q1 14-8 14q-9 0-8-14Z" fill="#8c1a20" stroke="#431410" stroke-width="1.5"/>
        <ellipse cx="60" cy="72" rx="6.3" ry="4.2" fill="#ff8985"/>
      </g>
    </g>${extras[i]}
  </svg>`)
}
const pandas=stickers.map((_,i)=>panda(i))
const icon=(path:string)=>`<svg viewBox="0 0 32 32" aria-hidden="true">${path}</svg>`
const bubble=icon('<path d="M4 22Q1 18 2 13Q3 3 16 3Q31 3 30 15Q29 26 14 25L6 30 7 23Z"/><path stroke-width="3.5" d="M10 14h.1m6 0h.1m6 0h.1"/>')
const plane=icon('<path fill="currentColor" stroke="none" d="M1 13 30 2 20 30l-5-11L26 7 12 17Z"/>')
const close=icon('<path d="M6 6l20 20M6 26 26 6"/>')
const wave=icon('<path d="M4 13v6m6-11v16m6-21v26m6-20v14m6-10v6"/>')

function label({post}:Line){
  return 'text' in post?post.text:'index' in post?phrases[post.index]:'['+reactions[post.emoji]+']'
}
function message(target:HTMLElement,line:Line){
  const text=label(line)
  const src=pandas[stickers.indexOf(text)]
  if(!src){target.textContent=text;return}
  const img=document.createElement('img')
  img.alt=text
  img.src=src
  target.classList.add('mj-sticker')
  target.append(img)
}

export function mountMahjongChat(root:HTMLDialogElement,chat:RoomChat,say?:(s:string)=>void){
  const toggle=document.createElement('button')
  toggle.id='mjChatToggle'
  toggle.innerHTML=bubble
  toggle.setAttribute('aria-label','牌桌聊天')
  toggle.setAttribute('aria-expanded','false')
  toggle.setAttribute('aria-controls','mjChat')
  root.querySelector('#mjHistory')!.after(toggle)
  const summary=document.createElement('button')
  summary.id='mjResultChat'
  summary.innerHTML='<img alt=""><bdi></bdi><span></span>'+bubble
  summary.setAttribute('aria-label','战绩聊天')
  summary.setAttribute('aria-expanded','false')
  summary.setAttribute('aria-controls','mjChat')
  const opener=()=>toggle.hidden?summary:toggle
  const panel=document.createElement('section')
  panel.id='mjChat'
  panel.hidden=true
  panel.setAttribute('aria-label','牌桌聊天')
  panel.innerHTML=`<header>牌桌聊天<button id="mjChatClose" aria-label="关闭聊天">${close}</button></header>
    <div id="mjChatLog" role="log" tabindex="0" aria-label="最近的房间消息"></div>
    <div class="mj-pandas" role="group" aria-label="熊猫表情">
      ${stickers.map((s,i)=>`<button data-panda="${i}" aria-label="${s.slice(1,-1)}"><img alt=""></button>`).join('')}
    </div>
    <div class="mj-say" role="group" aria-label="快捷语">
      ${sayings.map(s=>`<button data-mj-say>${wave}${s}</button>`).join('')}
    </div>
    <footer><input id="mjChatInput" aria-label="发牌桌消息" autocomplete="off" enterkeyhint="send" maxlength="120" placeholder="说点什么…">
      <button id="mjChatSend" aria-label="发送消息">${plane}</button></footer>
    <div id="mjChatNotice" hidden role="status"></div>`
  panel.querySelectorAll<HTMLImageElement>('.mj-pandas img').forEach((img,i)=>{img.src=pandas[i]})
  const board=root.querySelector('.mj-safe')!
  board.append(panel)
  const el=(id:string)=>panel.querySelector<HTMLElement>('#'+id)!
  const log=el('mjChatLog'),input=panel.querySelector('input')!,notice=el('mjChatNotice')
  const pops=new Map<number,{node:HTMLElement,timer:number}>()
  let session=-1,me=0,ids:number[]=[],faces:number[]=[],timer:number|undefined
  function clearPop(id:number){
    const p=pops.get(id)
    if(p){
      p.node.remove()
      clearTimeout(p.timer)
      pops.delete(id)
    }
  }
  function pop(line:Line){
    const seat=ids.indexOf(line.id)
    if(seat<0||toggle.hidden)return
    const card=root.querySelector('.mj-player.mj-pos'+((seat+4-me)%4))
    if(!card)return
    clearPop(line.id)
    const node=document.createElement('strong')
    node.className='mj-pop'+(line.mine?' mine':'')
    node.dataset.speaker=String(line.id)
    message(node,line)
    card.append(node)
    pops.set(line.id,{node,timer:window.setTimeout(()=>clearPop(line.id),3200)})
  }
  function append(line:Line){
    const seat=ids.indexOf(line.id)
    if(seat<0)return
    const row=document.createElement('div'),photo=document.createElement('img')
    row.className='mj-line'+(line.mine?' mine':'')
    row.dataset.speaker=String(line.id)
    photo.src=avatar(faces[seat]??((faces[0]??0)+seat)%6)
    photo.alt=line.mine?'我':''
    row.append(photo)
    if(!line.mine){
      const who=document.createElement('bdi')
      who.textContent=line.name
      row.append(who)
    }
    const content=document.createElement('span')
    message(content,line)
    row.append(content)
    log.append(row)
  }
  // Only preview messages that are also visible in this table's chat log.
  function preview(){
    const line=[...chat.lines].reverse().find(m=>ids.includes(m.id))
    const seat=line?ids.indexOf(line.id):me
    summary.querySelector('img')!.src=avatar(faces[seat]??((faces[0]??0)+seat)%6)
    summary.querySelector('bdi')!.textContent=line?(line.mine?'我':line.name):'好友房'
    summary.querySelector('span')!.textContent=line?label(line):'和好友聊聊…'
  }
  function render(line?:Line){
    if(!line){
      for(const id of pops.keys())clearPop(id)
      opener().classList.remove('unread')
    }else{
      if(!ids.includes(line.id))return
      pop(line)
      // Only play approved live lines, including our own confirmed room echo.
      if('text' in line.post&&sayings.includes(line.post.text))say?.(line.post.text)
      if(panel.hidden&&!line.mine)opener().classList.add('unread')
    }
    if(toggle.hidden&&summary.isConnected)preview()
    if(panel.hidden)return
    const scroll=!line||line.mine||log.scrollHeight-log.clientHeight-log.scrollTop<=4
    if(!line){
      log.replaceChildren()
      chat.lines.forEach(append)
    }else{
      if(log.childElementCount>=chat.lines.length)log.firstElementChild?.remove()
      append(line)
    }
    if(scroll)log.scrollTop=log.scrollHeight
  }
  // On some mobile browsers the keyboard resizes only the visual viewport.
  // Keep the input and send button in the visible part of the table.
  function fitKeyboard(){
    const area=window.visualViewport
    if(!area||panel.hidden)return
    const box=board.getBoundingClientRect(),top=Math.max(box.top,area.offsetTop)
    const free=Math.min(box.bottom,area.offsetTop+area.height)-top
    const typing=free<box.height*.85&&(input===document.activeElement||panel.classList.contains('typing'))
    panel.classList.toggle('typing',typing)
    if(typing){
      panel.style.setProperty('--mj-chat-top',(top-box.top+4)+'px')
      panel.style.setProperty('--mj-chat-space',Math.max(0,free-8)+'px')
    }
    log.scrollTop=log.scrollHeight
  }
  function cancel(){
    if(panel.hidden)return false
    if(panel.contains(document.activeElement))opener().focus({preventScroll:true})
    panel.hidden=true
    panel.classList.remove('typing')
    window.visualViewport?.removeEventListener('resize',fitKeyboard)
    window.visualViewport?.removeEventListener('scroll',fitKeyboard)
    opener().setAttribute('aria-expanded','false')
    log.replaceChildren()
    notice.hidden=true
    clearTimeout(timer)
    return true
  }
  function open(){
    if(!panel.hidden)return
    panel.hidden=false
    opener().setAttribute('aria-expanded','true')
    opener().classList.remove('unread')
    chat.lines.forEach(append)
    log.scrollTop=log.scrollHeight
    window.visualViewport?.addEventListener('resize',fitKeyboard)
    window.visualViewport?.addEventListener('scroll',fitKeyboard)
  }
  toggle.onclick=summary.onclick=()=>{if(!cancel())open()}
  el('mjChatClose').onclick=cancel
  function post(text:string,typed=false){
    const error=chat.send({text})
    clearTimeout(timer)
    notice.hidden=!error
    if(error){
      notice.textContent=error
      timer=window.setTimeout(()=>{notice.hidden=true},1600)
    }else if(typed){
      input.value=''
      input.blur()
    }
  }
  panel.querySelectorAll<HTMLButtonElement>('[data-mj-say]').forEach((b,i)=>b.onclick=()=>post(sayings[i]))
  panel.querySelectorAll<HTMLButtonElement>('[data-panda]').forEach((b,i)=>b.onclick=()=>post(stickers[i]))
  input.onfocus=fitKeyboard
  el('mjChatSend').onpointerdown=e=>{if(document.activeElement===input)e.preventDefault()}
  el('mjChatSend').onclick=()=>post(input.value,true)
  panel.onkeydown=e=>{
    e.stopPropagation()
    if(e.isComposing)return
    if(e.key==='Escape'){e.preventDefault();cancel()}
    if(e.key==='Enter'&&e.target===input){
      e.preventDefault()
      if(!e.repeat)post(input.value,true)
    }
  }
  const outside=(e:Event)=>{
    if(!panel.hidden&&!panel.contains(e.target as Node)&&!opener().contains(e.target as Node))cancel()
  }
  root.addEventListener('pointerdown',outside,true)
  const stop=chat.listen(render)
  function update(s:MahjongState,portraits:number[]){
    ids=s.ids
    me=s.view?.me??0
    faces=portraits
    const hidden=!s.view||s.view.phase==='over'
    if(session!==s.session||toggle.hidden!==hidden){
      cancel()
      toggle.hidden=hidden
      session=s.session
      render()
    }
  }
  function dispose(){
    stop()
    cancel()
    for(const id of pops.keys())clearPop(id)
    root.removeEventListener('pointerdown',outside,true)
    toggle.remove()
    summary.remove()
    panel.remove()
  }
  function result(parent:HTMLElement){
    parent.append(summary)
    preview()
  }
  function invite(text:string){
    open()
    post(text)
  }
  return {update,cancel,dispose,result,invite}
}
