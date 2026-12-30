import {tracks,vehicles,type CourseId} from './catalog'
import {canLaunch,capacity,cleanName,randomKey,type Lobby,type Member} from './net-protocol'
import {kitId} from './custom'
import {carThumbnail} from './showroom-model'
import {scenes,courseDiagram} from './showroom'
import {gridPosition} from './room-grid'
import lounge from './assets/park-lounge.webp'
import {mountPark,parkChat} from './park'
import {trackActivities} from './park-stats'
import bridgeGrid from './assets/bridge-grid.webp'
import {networkMode,openDirect} from './link'
import {mountPhone,assisted,startPair,unpair} from './companion'
import {directSupport} from './transport'
import {allowGobe,hasGobe,relayHost,onlineHost} from './endpoint'
import {probeRelay} from './relay-probe'
import type {DirectoryState,RoomKind} from './directory'
import {createRoomList} from './lobby-view'
import {social} from './social'
import qrcode from 'qrcode-generator'
import {mountRoomChat,phrases,type RoomChat} from './room-chat'
import {helmet} from './helmet'
import {mahjongTable} from './mahjong-view'
import type {MahjongState,MahjongCommand} from './room-mahjong'
import {mountTableView} from './table-view'
import type {TableState,TableAction} from './room-table'

const arrows='<svg aria-hidden="true" viewBox="0 0 36 28"><use href="#chevrons"/></svg>'
const copyIcon='<svg aria-hidden="true" viewBox="0 0 32 32"><rect x="11" y="10" width="15" height="18" rx="2"/><path d="M6 21V5q0-2 2-2h11"/></svg>'
const turn='<svg aria-hidden="true" viewBox="0 0 32 32"><use href="#arrow"/></svg>'

export type RoomViewState=Lobby & {
  screen:'home'|'busy'|'room'
  code:string
  name:string
  self:number
  message:string
  directory:DirectoryState
  kind:RoomKind
  countdown:number
  queued:number
  quickCourse:CourseId|'any'
  relay?:boolean
  network?:string
  companion?:boolean
  sealed?:boolean
  rematch?:boolean
  vote?:import('./room-vote').VoteState
  manager?:number
  park?:boolean
  mahjong:MahjongState
  table:TableState
  opponents:number[]
}
type RoomActions={
  park:(enabled:boolean)=>void
  assist:(active:boolean)=>void
  host:(name:string)=>void
  publish:(name:string)=>void
  quick:(name:string,course:CourseId|'any')=>void
  cancel:()=>void
  refresh:()=>void
  join:(code:string,name:string,listed?:boolean)=>void
  leave:()=>void
  car:()=>void
  config:(course:CourseId,laps:number)=>void
  ready:(ready:boolean)=>void
  start:()=>void
  mahjong:(cmd:MahjongCommand)=>void
  table:(action:TableAction)=>void
  chat:RoomChat
  invite:()=>void
}

const digits=(s:string)=>(s.normalize('NFKC').split('#room=').at(-1)??'').replace(/\D/g,'').slice(0,6)
const nickname=(s:string)=>Array.from(s).slice(0,8).join('')
const routeName={direct:'直连',domestic:'华为',relay:hasGobe()?'备用':'中转',lan:'局域网'}

function mayManage(s:RoomViewState){
  return s.kind==='private'&&s.self===s.manager&&!!s.vote?.eligible&&!s.vote.active
}

function rosterSlot(previews:Map<HTMLElement,()=>void>){
  const slot=document.createElement('li')
  slot.className='room-slot'
  slot.innerHTML=`
    <div class="room-thumb" aria-hidden="true"></div>
    <button class="room-avatar">
      <img class="room-face" alt="">
      <span class="room-driver"><bdi></bdi><span>我</span></span>
      <span class="room-state"><b></b><small></small></span>
      <span class="room-model"></span>
    </button>`
  const item=(selector:string)=>slot.querySelector<HTMLElement>(selector)!
  const thumb=item('.room-thumb'),name=item('bdi'),me=item('.room-driver span')
  const model=item('.room-model'),status=item('.room-state b'),signal=item('.room-state small')
  const badge=slot.querySelector<HTMLButtonElement>('.room-avatar')!
  const face=item('.room-face') as HTMLImageElement
  let car='',card=''
  let position:ReturnType<typeof gridPosition>|undefined
  let speaker:number|undefined,fade:number|undefined
  function clearPop(){
    clearTimeout(fade)
    slot.querySelector('.crew-pop')?.remove()
  }
  function react(emoji:number){
    clearPop()
    const pop=document.createElement('span')
    pop.className='crew-pop'
    pop.innerHTML=helmet(emoji)
    slot.append(pop)
    fade=window.setTimeout(clearPop,2500)
  }
  function clear(){
    clearPop()
    speaker=undefined
    if(!position)return
    position=undefined
    previews.delete(slot)
    if(car)thumb.replaceChildren()
    car=card=''
    name.textContent=model.textContent=''
    badge.onclick=null
  }
  function update(p:Member|undefined,self:number,index:number,count:number,localIndex:number,manager?:number){
    slot.classList.toggle('empty',!p)
    if(!p)return clear()
    if(speaker!==p.id||!p.online)clearPop()
    speaker=p.id
    const mine=p.id===self
    const avatar=social.avatar(p.avatar)
    if(face.src!==avatar)face.src=avatar
    slot.classList.toggle('manager',p.id===manager)
    slot.classList.toggle('mine',mine)
    slot.classList.toggle('owner',p.id===0)
    slot.classList.toggle('ready',p.ready)
    slot.classList.toggle('away',!p.online)
    const bay=gridPosition(count,index,localIndex)
    if(position!==bay){
      position=bay
      slot.style.left=bay[0]+'%'
      slot.style.top=bay[1]+'%'
      slot.style.width=bay[2]+'%'
      slot.style.zIndex=String(bay[1])
      slot.classList.toggle('back-row',bay[1]<50)
    }
    const uid=p.uid??''
    badge.disabled=!uid||!social.state.available
    if(card!==uid){
      card=uid
      badge.onclick=uid?()=>social.openCard(uid):null
    }
    const v=vehicles.find(v=>v.id===p.car)??vehicles[0]
    const livery=JSON.stringify([v.id,p.paint,kitId(p.kit)])
    const key=mine+':'+livery
    // A slot owns at most one pending snapshot. A newer livery replaces
    // it before the next frame, without showing the previous driver's car.
    if(car!==key){
      model.textContent=v.name+' '+String(v.id).padStart(2,'0')
      thumb.replaceChildren()
      const {paint,kit}=p
      previews.set(slot,()=>{
        const width=mine?Math.min(690,Math.max(390,innerWidth*.48)):Math.min(540,Math.max(250,innerWidth*bay[2]/100))
        try{
          // The local car is drawn first and at a higher resolution. Borrow a
          // matching, mounted snapshot instead of re-rendering identical cars.
          // Never retain canvases after a slot changes or the room is hidden.
          const source=!mine&&Array.from(slot.parentElement!.querySelectorAll<HTMLCanvasElement>('.room-thumb canvas'))
            .find(c=>c.dataset.livery===livery)
          let canvas:HTMLCanvasElement
          if(source){
            canvas=document.createElement('canvas')
            canvas.width=Math.min(source.width,Math.round(width*Math.min(2,Math.max(1.5,devicePixelRatio))))
            canvas.height=Math.round(canvas.width*source.height/source.width)
            canvas.getContext('2d')!.drawImage(source,0,0,canvas.width,canvas.height)
          }else canvas=carThumbnail(v.id,paint,kit,Math.round(width))
          canvas.dataset.livery=livery
          thumb.replaceChildren(canvas)
        }catch{thumb.textContent=model.textContent}
      })
      car=key
    }
    if(name.textContent!==p.name)name.textContent=p.name
    me.hidden=!mine
    const note=!p.online?'已掉线':p.id===0?'房主':p.id===manager?'管理':p.ready?'已准备':'未准备'
    if(status.textContent!==note)status.textContent=note
    // Each measurement is between this driver and the host. Keep it visible
    // on our own car too, but never invent a route or a zero RTT for the host.
    const ping=Math.round(p.ping)
    const route=p.route?routeName[p.route]:''
    const latency=Number.isFinite(ping)&&ping>0?ping+' ms':''
    const link=p.online&&p.id!==0?[route,latency].filter(Boolean).join(' '):''
    signal.hidden=!link
    if(signal.textContent!==link)signal.textContent=link
    signal.classList.toggle('slow',ping>160)
    const label=(mine?'我 · ':'')+p.name+' · '+model.textContent+' · '+note+(link?' · '+link:'')
    badge.title=label
    badge.setAttribute('aria-label',label+(badge.disabled?'':' · 查看车手名片'))
  }
  return {slot,update,clear,react,clearPop}
}
export function createRoomView(actions:RoomActions){
  const mode=networkMode()
  const lan=mode!=='online'
  const download=document.querySelector('meta[name=lumen-host][content=makers]')?
    '/lumen-lan.zip':'https://geekforgeai.github.io/lumen-circuit/lumen-lan.zip'
  if(mode==='lan')mountPhone(openDirect)
  const shareURL=location.protocol==='https:'||location.protocol==='http:'
  const dialog=document.createElement('dialog')
  dialog.id='roomDialog'
  dialog.className='show-screen'
  dialog.setAttribute('aria-labelledby','roomTitle')
  dialog.innerHTML=`
    <img alt="" class="show-art" draggable="false">
    <div class="show-safe">
      <header class="show-head">
        <button id="roomLeave" class="show-back" aria-label="返回"><svg viewBox="0 0 32 32"><path d="M25 4H15L4 16l11 12h10L14 16Z"/><path d="M28 16H4M15 5 4 16l11 11"/></svg></button>
        <h2 id="roomTitle">游戏大厅</h2>
        <div class="room-occupancy" hidden><b></b><small class="room-lan"></small></div>
        <button id="roomPlay" aria-label="切换玩法" hidden>
          <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 9h21l-5-5m7 19H6l5 5M25 9l-5 5M6 23l5-5"/></svg>切换玩法</button>
        <div class="room-mode"><i></i><span></span></div>
        <button id="roomPair" hidden>手机辅助</button>
        <button id="roomNetwork">${lan?'局域网帮助':'网络诊断'} <span>›</span></button>
        <div class="room-share" hidden>
          <button id="roomCopy" aria-label="复制房间码" title="复制房间码">房间码 <strong></strong>${copyIcon}</button>
          <button id="roomQR" title="扫码邀请" aria-label="扫码邀请" ${shareURL?'':'hidden'}>
            <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 4h9v9H4zm15 0h9v9h-9zM4 19h9v9H4zm15 0v4h4v5m5-9v4m0 5v.2m-9-.2v.2"/></svg>
          </button>
          <button id="roomInvite" title="复制房间邀请链接" aria-label="复制邀请链接" ${shareURL?'':'hidden'}>
            <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M14 11l5-5a6 6 0 1 1 8 8l-5 5M19 21l-5 5a6 6 0 1 1-8-8l5-5M11 21l10-10"/></svg>
          </button>
        </div>
      </header>
      <div class="room-entry">
        <div class="room-controls">
          <label for="roomName" class="lobby-row">昵称
            <input id="roomName" type="text" placeholder="最多 8 个字" maxlength="16" autocomplete="off" spellcheck="false" enterkeyhint="done">
          </label>
          <label for="roomQuickCourse" class="lobby-row">匹配
            <select id="roomQuickCourse" aria-label="快速匹配赛道">
              <option value="any">不限赛道</option>
              ${tracks.map(t=>`<option value="${t.id}">${t.name} · ${t.stars} 星</option>`).join('')}
            </select>
          </label>
          <button id="roomQuick" class="show-race">${arrows}快速匹配</button>
          <div class="room-hosts">
            <button id="roomPublic"><svg viewBox="0 0 32 32" aria-hidden="true"><use href="#trackIcon"/></svg>创建公开房</button>
            <button id="roomHost"><svg viewBox="0 0 32 32" aria-hidden="true"><use href="#people"/></svg>创建好友房</button>
          </div>
          <div class="room-join">
            <input id="roomCode" type="text" aria-label="房间码" placeholder="6 位房间码" inputmode="numeric" autocomplete="off" enterkeyhint="go">
            <button id="roomJoin">加入房间</button>
          </div>
        </div>
        <section class="companion-card" hidden>
          <h3>手机辅助已连接</h3>
          <p>在电脑上建好友房，或填入异地好友发来的房间码。手机负责公网直连，不占车位。</p>
          <p>比赛期间保持手机页面在前台。断开配对后将恢复局域网大厅。</p>
        </section>
        <section class="room-directory" aria-label="公开房间"></section>
      </div>
      <div class="room-privacy"></div>
      <section class="room-grid" hidden>
        <ol class="room-roster" aria-label="房间车手"></ol>
        <div class="room-course">
          <div class="room-route">
            <div class="room-flag" aria-hidden="true"></div>
            <button id="roomPrev" aria-label="上一条赛道">${turn}</button>
            <div aria-live="polite"><h3></h3><div class="course-stars" role="img"></div></div>
            <button id="roomNext" aria-label="下一条赛道">${turn}</button>
          </div>
          <div class="room-laps" role="group" aria-label="比赛圈数">
            ${[1,2,3].map(n=>`<button data-room-laps="${n}">${n} 圈</button>`).join('')}
          </div>
          <div class="room-guest-laps"></div>
        </div>
      </section>
      <div class="room-actions" hidden>
        <button id="roomCar" aria-label="更换赛车" title="更换赛车"><svg viewBox="0 0 32 32" aria-hidden="true"><use href="#carIcon"/></svg></button>
        <button id="roomFriends">
          <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="12" cy="10" r="6"/><path d="M18 28H2c0-9 8-13 16-9m7-1v11m-5-6h10"/></svg>
          邀请好友
        </button>
        <button id="roomUnready" hidden>取消准备</button>
        <button id="roomReady" class="show-race">${arrows}<span></span></button>
        <button id="roomStart" class="show-race">${arrows}<span>开始比赛</span></button>
        <button id="roomExitQuick">退出匹配</button>
        <div class="room-countdown" aria-live="polite" hidden></div>
      </div>
      <div class="room-busy" hidden>
        <div class="room-spinner"></div>
        <div class="match-elapsed" hidden><b></b><span></span></div>
        <button id="roomCancel">取消连接</button>
      </div>
      <div id="roomMessage" role="status"></div>
      <div id="roomBubble" role="status" hidden><bdi></bdi><span></span></div>
    </div>
    <div class="show-portrait">请横屏进入游戏大厅</div>
    <dialog class="room-prompt" id="pairPanel" aria-label="手机辅助">
      <h3>手机辅助联机</h3>
      <p id="pairStatus" role="status"></p>
      <a id="companionLink" target="_blank" rel="noopener noreferrer"><img alt="手机配对二维码"></a>
      <p>仅限本人手机与可信 Wi-Fi。配对码两分钟有效，请勿转发。配对后手机会与异地车手直连。</p>
      <div><button id="pairStop">断开配对</button><button id="pairClose">返回大厅</button></div>
    </dialog>
    <dialog class="room-prompt" id="roomDomestic" aria-labelledby="domesticTitle">
      <h3 id="domesticTitle">启用华为国内中转？</h3>
      <p>优先直连，车手可能看到彼此的网络地址。允许后，建房时会同时向华为联机对战服务登记房间。直连受限时优先尝试华为，再尝试新加坡备用线路。</p>
      <p>华为软件技术有限公司的联机对战 SDK（JS 版）将处理随机玩家标识、设备和网络信息、房间与比赛数据，并可能收集 SDK 版本、平台和连接事件用于诊断。可在网络诊断中更改选择。</p>
      <p><a href="https://developer.huawei.com/consumer/cn/doc/games-guides/gameobe-sdksecurity-js-0000002395190653/" target="_blank" rel="noopener noreferrer">SDK 隐私声明 ↗</a>　<a href="https://developer.huawei.com/consumer/cn/doc/AppGallery-connect-Library/gameobe-sdkdownload-jssdk-0000001226603167/" target="_blank" rel="noopener noreferrer">开源软件说明 ↗</a></p>
      <div><button id="roomDecline">暂不启用</button><button id="roomAccept">同意并启用</button></div>
    </dialog>
    <dialog class="room-prompt" id="roomGuide" aria-label="网络诊断与局域网">
      <h3>网络诊断</h3>
      <dl class="network-check">
        <dt>房间大厅</dt><dd id="netDirectory"></dd>
        <dt>WebRTC 直连</dt><dd id="netDirect"></dd>
        <dt id="netDomesticLabel">华为国内中转</dt><dd id="netDomestic"></dd>
        <dt>中转连接耗时</dt><dd id="netRelay"></dd>
      </dl>
      <p id="netAdvice"></p>
      <button id="roomRecheck">重新检测</button>
      <button id="roomChangeRoute">国内中转设置</button>
      <h3>局域网联机</h3>
      <ol>
        <li>电脑和手机连同一个 Wi-Fi，避免使用访客网络。</li>
        <li>电脑安装 Node.js 24。解压联机包，双击「手机试玩.cmd」，或运行 <code>node phone.mjs</code>。</li>
        <li>所有人打开电脑显示的本地地址。房主建房后点「扫码邀请」，好友扫码即可填入房间码。</li>
      </ol>
      <p>纯局域网无需 WebRTC。电脑要和异地好友竞速时，可在局域网大厅点「手机辅助」，用支持 WebRTC 的手机扫码配对，再创建或加入公网好友房。</p>
      <div><button id="roomUnderstood">关闭</button>${lan?'':`<a href="${download}" download>下载电脑联机包</a>`}</div>
    </dialog>
    <dialog class="room-prompt" id="roomScan" aria-label="扫码邀请">
      <h3>${lan?'同一 Wi-Fi 扫码入房':'好友扫码入房'}</h3>
      <img alt="房间邀请二维码">
      <button id="roomScanClose">关闭</button>
    </dialog>
    <dialog class="room-prompt" aria-labelledby="roomPromptText">
      <div id="roomPromptText"></div>
      <input type="text" aria-label="邀请内容" readonly hidden>
      <div>
        <button id="roomKeep">继续等待</button>
        <button id="roomDisband">解散房间</button>
      </div>
    </dialog>`
  const get=<T extends HTMLElement=HTMLElement>(selector:string)=>dialog.querySelector<T>(selector)!
  const button=(id:string)=>get<HTMLButtonElement>('#room'+id)
  const name=get<HTMLInputElement>('#roomName'),code=get<HTMLInputElement>('#roomCode')
  const artwork=get<HTMLImageElement>('.show-art')
  const message=get('#roomMessage')
  const target=get<HTMLSelectElement>('#roomQuickCourse')
  const renderList=createRoomList(get('.room-directory'),id=>{
    if(state?.directory.status==='online')enter('join',id)
  })
  const previews=new Map<HTMLElement,()=>void>()
  const slots=Array.from({length:capacity},()=>rosterSlot(previews))
  get('.room-roster').append(...slots.map(s=>s.slot))
  const portrait=matchMedia('(orientation:portrait)')
  let previewFrame:number|undefined
  function stopPreviews(){
    if(previewFrame!==undefined)cancelAnimationFrame(previewFrame)
    previewFrame=undefined
  }
  function canPreview(){
    return previews.size && dialog.open && dialog.dataset.screen==='room' && !state?.mahjong.view && !document.hidden && !portrait.matches
  }
  function drawPreview(){
    previewFrame=undefined
    if(!canPreview())return
    const showroom=document.querySelector('#showroom[open]')
    if(showroom){
      // The garage is using the same renderer. Resume when it is free.
      showroom.addEventListener('close',schedulePreviews,{once:true})
      return
    }
    const slot=slots.find(s=>s.slot.classList.contains('mine') && previews.has(s.slot))?.slot ??
      previews.keys().next().value!
    const draw=previews.get(slot)!
    previews.delete(slot)
    draw()
    if(previews.size)previewFrame=requestAnimationFrame(drawPreview)
  }
  function schedulePreviews(){
    if(!canPreview())return stopPreviews()
    // Paint names and controls before borrowing WebGL for the local car.
    // Drain the remaining seats one per frame without delaying ready/start.
    if(previewFrame===undefined)previewFrame=requestAnimationFrame(()=>{
      previewFrame=requestAnimationFrame(drawPreview)
    })
  }
  document.addEventListener('visibilitychange',schedulePreviews)
  portrait.addEventListener('change',schedulePreviews)
  const laps=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-room-laps]'))
  const prompt=get<HTMLDialogElement>('dialog[aria-labelledby="roomPromptText"]')
  const guide=get<HTMLDialogElement>('#roomGuide')
  const consent=get<HTMLDialogElement>('#roomDomestic')
  const domestic=mode==='online'&&hasGobe()
  let resume:(()=>void)|undefined
  function choseRoute(){
    try{return !!localStorage.getItem('lumen.gobe.v1')}catch{return false}
  }
  function setRoute(value:string){
    try{localStorage.setItem('lumen.gobe.v1',value)}catch{notice('浏览器禁止保存选择，继续使用原有线路')}
    const next=resume
    resume=undefined
    consent.close()
    if(guide.open)void diagnose()
    next?.()
  }
  consent.oncancel=()=>{resume=undefined}
  function confirmRoute(){
    if(!domestic||choseRoute())return Promise.resolve(true)
    return new Promise<boolean>(resolve=>{
      resume=()=>resolve(true)
      consent.addEventListener('close',()=>resolve(false),{once:true})
      consent.showModal()
    })
  }
  button('Accept').onclick=()=>setRoute('yes')
  button('Decline').onclick=()=>setRoute('no')
  button('ChangeRoute').onclick=()=>consent.showModal()
  for(const id of ['netDomesticLabel','netDomestic','roomChangeRoute'])get('#'+id).hidden=!domestic
  const pair=get<HTMLDialogElement>('#pairPanel')
  const statusLine=get('#pairStatus')
  const qrLink=get<HTMLAnchorElement>('#companionLink')
  function markPair(ok:boolean){
    qrLink.hidden=true
    qrLink.removeAttribute('href')
    qrLink.querySelector('img')!.removeAttribute('src')
    get('#pairStop').hidden=!ok
    statusLine.textContent=ok?'已连接 · 返回大厅即可使用好友房':'配对已结束，请关闭后重试'
    actions.assist(ok)
  }
  button('Pair').onclick=()=>{
    if(mode!=='lan')return
    pair.showModal()
    if(assisted()){markPair(true);return}
    const key=randomKey()
    qrLink.href=location.origin+'/?lan=1#companion='+key
    const qr=qrcode(0,'M')
    qr.addData(qrLink.href);qr.make()
    qrLink.querySelector('img')!.src=qr.createDataURL(7,28)
    qrLink.hidden=false;get('#pairStop').hidden=true
    statusLine.textContent='同一 Wi-Fi 下，用手机浏览器扫码并确认'
    try{startPair(key,markPair)}catch{markPair(false)}
  }
  get('#pairClose').onclick=()=>pair.close()
  get('#pairStop').onclick=()=>{unpair();pair.close()}
  pair.onclose=()=>{if(!assisted())unpair()}
  window.addEventListener('pagehide',unpair)
  const scan=get<HTMLDialogElement>('#roomScan')
  let unmountChat:(()=>void)|undefined
  const bubble=get('#roomBubble')
  const fallback=get<HTMLInputElement>('.room-prompt input')
  let state:RoomViewState|undefined
  let scene:CourseId|'bridge-grid'|'park'|undefined
  let timer:number|undefined
  let bubbleTimer:number|undefined

  const parkHome=mountPark(dialog,name,code,enter,()=>actions.park(false),digits)
  const summary=parkChat(dialog,actions.chat)
  const track=trackActivities(social)

  function mountChat(){
    unmountChat=mountRoomChat(get('.show-safe'),actions.chat,line=>{
      summary.refresh()
      if(state?.screen!=='room')return
      if(!line){
        window.clearTimeout(bubbleTimer)
        bubble.hidden=true
        slots.forEach(slot=>slot.clearPop())
        return
      }
      const {id,post,name}=line
      if('emoji' in post){
        const i=state.players.findIndex(p=>p.id===id)
        slots[i]?.react(post.emoji)
      }else if('index' in post){
        window.clearTimeout(bubbleTimer)
        get('#roomBubble bdi').textContent=name
        get('#roomBubble span').textContent=phrases[post.index]
        bubble.hidden=false
        bubbleTimer=window.setTimeout(()=>{bubble.hidden=true},2700)
      }
    })
  }
  function clearChat(){
    summary.show(false)
    window.clearTimeout(bubbleTimer)
    bubble.hidden=true
    unmountChat?.()
    unmountChat=undefined
  }

  function invite(){
    if(state?.screen!=='room'||state.kind==='quick'||state.sealed||state.players.length>=capacity)return
    if(!social.state.available){void copy(shareURL);return}
    actions.invite()
  }
  button('Friends').onclick=invite

  function status(){
    const s=state
    if(!s)return
    const host=s.self===0
    let hint=''
    if(s.screen==='busy')hint='正在连接…'
    if(s.queued>=0)hint='正在寻找对手…'
    if(s.screen==='room'){
      if(s.players.some(p=>!p.online))hint='等待车手重新连接'
      else if(s.kind==='quick')hint=s.countdown?'已匹配，准备发车':'等待其他车手加入'
      else if(host&&s.rematch)hint='已准备 '+s.players.filter(p=>p.ready).length+'/'+s.players.length+' · 全员准备后自动发车'
      else if(s.kind==='public' && host && s.players.length<2)hint='公开房间已创建，等待车手加入'
      else if(s.self===s.manager&&!s.vote?.eligible)hint='等待好友回房或更新版本后恢复管理'
      else if(mayManage(s))hint=canLaunch(s)?'全员已准备，可以代为发车':'已获委任，可选赛道和发车'
      else if(host)hint=s.players.length<2?(shareURL?'复制链接，邀请好友加入':'点击房间码复制，邀请好友加入'):
        s.players.some(p=>p.id!==0 && !p.ready)?'等待其他车手准备':'全员已准备，可以出发！'
      else hint=s.players.find(p=>p.id===s.self)?.ready?'等待房主开始比赛':'准备后由房主发车'
    }
    const listed=s.screen==='room' && (host&&s.kind==='public' || s.kind==='quick'&&s.players.length<2)
    if((listed||s.queued>=0) && s.directory.status==='offline'){
      hint=s.directory.message||'大厅连接中断，正在重试'
    }
    const text=s.sealed?'房号冲突，已暂停邀请，现有车手可继续比赛':s.message||hint
    if(message.textContent!==text)message.textContent=text
  }
  function clearNotice(){
    window.clearTimeout(timer)
    timer=undefined
  }
  function notice(text:string){
    clearNotice()
    message.textContent=text
    timer=window.setTimeout(()=>{timer=undefined;status()},2400)
  }
  function ask(text:string,copy?:string){
    if(prompt.open || !dialog.open)return
    get('#roomPromptText').textContent=text
    button('Keep').textContent=copy?'关闭':'留在房间'
    button('Disband').hidden=!!copy
    fallback.hidden=!copy
    prompt.showModal()
    if(copy){
      fallback.value=copy
      fallback.focus()
      fallback.select()
    }else button('Keep').focus()
  }
  button('Keep').onclick=()=>prompt.close()
  button('Disband').onclick=()=>{prompt.close();actions.leave()}
  function invitation(id:string){
    if(assisted())return 'https://race.zjxlink.cn/#room='+id
    const version=new URLSearchParams(location.search).get('v')
    const query=lan?(mode==='rtc'?'?lan=rtc':'?lan=1'):version && /^\d+\.\d+\.\d+$/.test(version)?'?v='+version:''
    return location.origin+location.pathname+query+'#room='+id
  }
  let diagnostic:AbortController|undefined
  async function diagnose(){
    diagnostic?.abort()
    const test=new AbortController()
    diagnostic=test
    const d=state?.directory
    const server=lan?(mode==='lan'?location.origin:''):onlineHost()||relayHost()
    const issue=directSupport()
    get('#netDirectory').textContent=d?.sleeping?'已暂停':d?.status==='online'?'在线':d?.status==='connecting'?'连接中':'暂不可用'
    get('#netDirect').textContent=issue||'本机可用'
    get('#netDomestic').textContent=allowGobe()?'已允许 · 入房时连接':'未启用'
    const external=!!server&&server!==location.origin
    get('#netAdvice').textContent=external?'检测中转连接，休眠后唤醒约需 1 分钟。实际比赛延迟以房间为准。':
      issue?'本机直连受限，正在检查中转。':'检测本机接口和中转延迟，实际比赛延迟以房间为准。'
    const relay=get('#netRelay')
    relay.textContent=server?'检测中…':'此入口未配置'
    const ms=server?await probeRelay(server,test.signal,external?75000:10000):undefined
    if(test.signal.aborted)return
    if(server)relay.textContent=ms===undefined?'暂无响应':'可用 · '+ms+' ms'
    get('#netAdvice').textContent=allowGobe()?'依次尝试直连、华为国内中转和备用中转。上方耗时含备用线路握手，比赛延迟以赛中显示为准。':ms!==undefined?
      (lan?'所有人请使用同一台电脑分享的地址。':onlineHost()||issue?'此环境会使用服务器中转。':'优先直连，连接失败时自动尝试中转。'):
      external?(issue?'本机直连受限，中转暂无响应。约 1 分钟后请重新检测。':'中转暂无响应，约 1 分钟后可重新检测，直连仍可尝试。'):
      issue?'本机直连受限。可下载联机包，同网用电脑转发，异地好友赛用手机辅助。':
      '可以尝试直连。若跨网络连接失败，请检查中转或使用局域网电脑转发。'
  }
  guide.onclose=()=>diagnostic?.abort()
  button('Network').onclick=()=>{guide.showModal();void diagnose()}
  button('Recheck').onclick=()=>void diagnose()
  button('Understood').onclick=()=>guide.close()
  button('ScanClose').onclick=()=>scan.close()
  button('QR').onclick=()=>{
    if(!shareURL || state?.screen!=='room'||state.sealed)return
    const qr=qrcode(0,'M')
    qr.addData(invitation(state.code))
    qr.make()
    scan.querySelector('h3')!.textContent=assisted()?'公网好友扫码入房':lan?'同一 Wi-Fi 扫码入房':'好友扫码入房'
    scan.querySelector('img')!.src=qr.createDataURL(8,32)
    scan.showModal()
  }
  async function copy(link:boolean){
    if(state?.screen!=='room'||state.sealed)return
    const id=state.code
    if(link && !shareURL){
      notice('离线文件无法分享链接，请复制房间码')
      return
    }
    const text=link?invitation(id):id
    try{
      await navigator.clipboard.writeText(text)
      if(state?.screen==='room' && state.code===id)notice(link?'邀请链接已复制':'房间码已复制')
    }catch{
      if(state?.screen==='room' && state.code===id)ask(link?'请手动复制邀请链接':'请手动复制房间码',text)
    }
  }
  function leave(){
    if(state && state.queued>=0 && state.screen!=='room')actions.cancel()
    else if(state?.screen==='room' && state.self===0 && state.players.length>1 && state.kind!=='quick'){
      ask('离开会解散房间，其他车手也会退出。')
    }else actions.leave()
  }
  const tableView=mountTableView(dialog,actions.table,leave,notice,rounds=>actions.mahjong({op:'start',rounds}))
  const tiles=mahjongTable(actions.mahjong,actions.leave,false,actions.chat,()=>tableView.pick())
  button('Leave').onclick=()=>{if(!tableView.cancel())leave()}
  button('ExitQuick').onclick=leave
  button('Cancel').onclick=leave
  button('Copy').onclick=()=>copy(false)
  button('Invite').onclick=()=>copy(true)
  dialog.oncancel=e=>{e.preventDefault();if(!tableView.cancel())leave()}
  dialog.onkeydown=e=>e.stopPropagation()

  name.oninput=e=>{
    if(!(e as InputEvent).isComposing)name.value=nickname(name.value)
  }
  name.addEventListener('compositionend',()=>{name.value=nickname(name.value)})
  code.oninput=()=>{code.value=digits(code.value)}
  function enter(action:RoomKind|'join',listing?:string,confirmed=false){
    if(state?.screen!=='home' || state.queued>=0)return
    name.value=cleanName(name.value)
    if(!name.value){
      notice('请填写车手昵称')
      name.focus()
      return
    }
    if(listing)code.value=listing
    code.value=digits(code.value)
    if(action==='join' && code.value.length!==6){
      notice('请输入 6 位数字房间码')
      code.focus()
      return
    }
    if(!lan&&!onlineHost()&&!relayHost()&&directSupport()){
      guide.showModal()
      void diagnose()
      return
    }
    if(domestic&&!confirmed&&!choseRoute()){
      resume=()=>enter(action,listing,true)
      consent.showModal()
      return
    }
    if(action==='join')actions.join(code.value,name.value,!!listing)
    else if(action==='private')actions.host(name.value)
    else if(state.directory.status==='online'){
      if(action==='public')actions.publish(name.value)
      else actions.quick(name.value,target.value as CourseId|'any')
    }
  }
  button('Host').onclick=()=>enter('private')
  button('Join').onclick=()=>enter('join')
  button('Public').onclick=()=>enter('public')
  button('Quick').onclick=()=>enter('quick')
  button('Refresh').onclick=()=>{
    actions.refresh()
    if(state?.directory.status==='online')notice('正在刷新房间…')
  }
  name.onkeydown=code.onkeydown=e=>{
    if(e.key==='Enter' && !e.isComposing){
      e.preventDefault()
      enter(e.target===code || code.value!==''?'join':'private')
    }
  }

  function cycle(direction:number){
    if(state?.screen!=='room'||(state.self!==0&&!mayManage(state))||state.kind==='quick')return
    const {course,laps}=state
    const i=tracks.findIndex(t=>t.id===course)
    actions.config(tracks[(i+direction+tracks.length)%tracks.length].id,laps)
  }
  button('Prev').onclick=()=>cycle(-1)
  button('Next').onclick=()=>cycle(1)
  laps.forEach((b,i)=>b.onclick=()=>{
    if(state?.screen==='room' && (state.self===0||mayManage(state)) && state.kind!=='quick' && state.laps!==i+1)actions.config(state.course,i+1)
  })
  button('Unready').onclick=()=>actions.ready(false)
  button('Ready').onclick=()=>{
    if(state?.screen!=='room' || state.self===0)return
    const {self,players}=state
    actions.ready(!players.find(p=>p.id===self)?.ready)
  }
  button('Start').onclick=()=>actions.start()
  button('Car').onclick=()=>actions.car()

  function renderRoom(s:RoomViewState){
    const quick=s.kind==='quick'
    get('.room-share').hidden=quick||!!s.sealed
    if(s.sealed&&scan.open)scan.close()
    if(s.sealed&&prompt.open&&!fallback.hidden)prompt.close()
    const host=s.self===0 && !quick
    const manager=mayManage(s)
    const control=host||manager
    const isReady=!host && !!s.players.find(p=>p.id===s.self)?.ready
    const current=tracks.find(t=>t.id===s.course)??tracks[0]
    get('#roomCopy strong').textContent=s.code
    button('Copy').setAttribute('aria-description','房间码 '+s.code)
    const count=s.players.length
    const localIndex=s.players.findIndex(p=>p.id===s.self)
    slots.forEach((slot,i)=>slot.update(s.players[i],s.self,i,count,localIndex,s.manager))
    get('.room-occupancy b').textContent=count+'/'+capacity
    button('Friends').hidden=quick||!!s.sealed
    button('Friends').disabled=count>=capacity
    get('.room-course').classList.toggle('guest',!control)
    button('Prev').hidden=button('Next').hidden=!control
    get('.room-laps').hidden=!control
    get('.room-guest-laps').hidden=control
    get('.room-guest-laps').textContent=s.laps+' 圈'
    laps.forEach((b,i)=>b.setAttribute('aria-pressed',String(i+1===s.laps)))
    if(get('.room-route h3').textContent!==current.name){
      get('.room-route h3').textContent=current.name
      get('.room-flag').innerHTML=courseDiagram(current.id)
      const stars=get('.course-stars')
      stars.setAttribute('aria-label','赛道难度 '+current.stars+' / 6')
      stars.innerHTML=Array.from({length:6},(_,i)=>i<current.stars?'<i></i>':'<i class="empty"></i>').join('')
    }
    const start=button('Start'),auto=host&&!!s.rematch
    const delegated=manager&&isReady
    start.hidden=!host&&!delegated
    button('Unready').hidden=!delegated
    start.disabled=!!s.vote?.active||!auto&&!canLaunch(s)
    start.toggleAttribute('data-rematch',auto)
    const caption=get('#roomStart span'),action=auto?'取消发车':'开始比赛'
    if(caption.textContent!==action)caption.textContent=action
    button('Ready').hidden=host||quick||delegated
    button('ExitQuick').hidden=!quick
    const countdown=get('.room-countdown')
    countdown.hidden=!quick
    if(quick){
      const text=s.countdown?s.countdown+' 秒后发车':s.players.length+' / '+capacity+' 等待中'
      if(countdown.textContent!==text)countdown.textContent=text
    }
    const network=s.companion?'手机辅助':lan?'局域网 · '+(mode==='rtc'?'设备直连':'电脑转发'):s.network||(s.relay?'服务器中转':'玩家直连')
    get('.room-lan').textContent=network
    button('Ready').setAttribute('aria-pressed',String(isReady))
    const label=isReady?'取消准备':'准备'
    const title=get('#roomReady span')
    if(title.textContent!==label)title.textContent=label
    const online=!!s.players.find(p=>p.id===s.self)?.online
    button('Ready').disabled=!online
    button('Car').hidden=quick||delegated
    button('Car').disabled=isReady||!online
    summary.show(!!s.park&&s.kind==='private'&&!s.mahjong.view&&!s.table.board)
    if(s.mahjong.view){if(unmountChat)clearChat();return}
    if(!unmountChat)mountChat()
    get('#crewChat').querySelectorAll<HTMLInputElement|HTMLButtonElement>('button,input').forEach(b=>{
      if(b.disabled===online)b.disabled=!online
    })
  }

  function show(s:RoomViewState){
    const room=s.screen==='room',matching=!room && s.queued>=0
    const busy=s.screen==='busy'||matching
    // Keep the same DOM between ping updates so input selection and focus
    // (including any garage dialog above this one) survive roster changes.
    const park=s.screen==='home'&&!!s.park&&!busy
    const changed=s.park!==state?.park || s.screen!==state?.screen || s.kind!==state?.kind || matching!==dialog.hasAttribute('data-queued')
    if(changed || state?.message!==s.message)clearNotice()
    if(changed){
      if(!room&&state?.screen==='room')slots.forEach(slot=>slot.clear())
      resume=undefined
      clearChat()
      for(const modal of [prompt,scan,guide,pair,consent])if(modal.open)modal.close()
      dialog.dataset.screen=busy?'busy':s.screen
      dialog.toggleAttribute('data-queued',matching)
      dialog.toggleAttribute('data-park',park)
      dialog.toggleAttribute('data-private',room&&s.kind==='private')
      get('#roomTitle').textContent=park?'好友乐园':matching||room&&s.kind==='quick'?'快速匹配':
        room?s.kind==='private'?(s.park?'好友休闲房':'好友房间'):'公开房间':'游戏大厅'
      const back=button('Leave')
      back.title=room?'退出房间':'返回'
      back.setAttribute('aria-label',back.title)
      back.hidden=busy
      get('.room-mode').hidden=room||busy||park
      get('.room-occupancy').hidden=!room
      button('Network').hidden=room||busy||park
      button('Pair').hidden=room||busy||park||mode!=='lan'
      get('.room-entry').hidden=room||busy||park
      get('.room-privacy').hidden=room||busy
      get('.room-share').hidden=!room||s.kind==='quick'||!!s.sealed
      get('.room-grid').hidden=get('.room-actions').hidden=!room
      get('.room-busy').hidden=!busy
      button('Cancel').textContent=matching?'取消匹配':'取消连接'
      get('.match-elapsed').hidden=!matching
      if(s.screen==='home' && !busy && (state?.screen!=='busy' || !name.value)){
        name.value=nickname(s.name||'车手'+(1000+Math.floor(Math.random()*9000)))
        code.value=digits(s.code)
      }
      parkHome(park)
      if(!state)target.value=s.quickCourse
    }
    state={...s}
    track(room&&s.kind==='private'?s:undefined)
    const course=park?'park':room?(s.course==='bridge'||s.park&&s.kind==='private'?'bridge-grid':s.course):matching && s.quickCourse!=='any'?s.quickCourse:'bridge'
    if(scene!==course){
      scene=course
      dialog.dataset.scene=course
      artwork.src=course==='park'?lounge:course==='bridge-grid'?bridgeGrid:scenes[course]
    }
    tableView.update(s)
    if(room)renderRoom(s)
    else if(matching){
      const elapsed=Math.floor(s.queued)
      get('.match-elapsed b').textContent=String(Math.floor(elapsed/60)).padStart(2,'0')+':'+String(elapsed%60).padStart(2,'0')
      const track=tracks.find(t=>t.id===s.quickCourse)?.name??'不限赛道'
      const waiting=s.directory.status==='online'?' · '+s.directory.waiting+' 人匹配中':''
      get('.match-elapsed span').textContent=track+waiting
    }else if(!busy){
      const d=s.directory,online=d.status==='online'
      dialog.dataset.status=d.status
      dialog.toggleAttribute('data-assisted',!!s.companion)
      button('Pair').textContent=s.companion?'配对设置':'手机辅助'
      get('.companion-card').hidden=!s.companion
      get('.room-directory').hidden=!!s.companion
      const modeLabel=lan?'局域网':'联机竞速'
      const population=d.sleeping?'大厅已暂停':online?'大厅 '+d.online+' 人':d.status==='connecting'?'大厅连接中':'大厅离线'
      get('.room-mode span').textContent=s.companion?'公网好友房':modeLabel+' · '+population
      get('.room-privacy').textContent=(park?'':'公开房间会展示房主昵称。')+(lan?'仅与同一 Wi-Fi 的可信好友联机，局域网使用明文连接。':
        s.relay?'当前由服务器中转比赛数据。':relayHost()?'直连时双方可见网络地址。房主向中转登记房号，直连失败时由中转转发比赛数据。':'匹配或加入时可能与其他车手直连，对方可见你的网络地址。')
      if(s.companion)get('.room-privacy').textContent='公网直连时好友可见辅助手机的网络地址。只向可信好友发送游戏邀请。'
      button('Public').disabled=button('Quick').disabled=!online||!!s.companion
      button('Refresh').disabled=d.status==='connecting'&&!d.sleeping
      if(!park)renderList(d)
    }
    if(timer===undefined)status()
    if(!dialog.open){
      document.body.append(dialog)
      dialog.showModal()
    }
    if(changed&&park)dialog.dispatchEvent(new Event('lumen:park-open',{bubbles:true}))
    tiles.update(room&&s.kind==='private'?s.mahjong:undefined,
      s.mahjong.ids.map((id,i)=>s.players.find(p=>p.id===id)?.avatar??i),s.players.find(p=>p.id===s.self)?.online===true)
    schedulePreviews()
    if(changed && busy)button('Cancel').focus({preventScroll:true})
  }
  function hide(leaving=false){
    parkHome(false)
    track()
    tiles.update()
    tableView.update()
    stopPreviews()
    clearNotice()
    clearChat()
    slots.forEach(slot=>slot.clear())
    if(leaving&&mode==='lan')unpair()
    for(const modal of [prompt,scan,guide,pair])if(modal.open)modal.close()
    dialog.close()
    dialog.remove()
    state=undefined
  }
  return {show,hide,confirmRoute}
}
