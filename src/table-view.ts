import {tracks} from './catalog'
import type {Choice,VoteState} from './room-vote'
import tileScene from './assets/park-tiles.webp'
import {mountBoard} from './gomoku-board'
import {atTable,type TableAction} from './room-table'
import type {RoomViewState} from './room-view'
import {avatar} from './social-art'
import {flag,stones,stoneArt} from './table-art'
import bridge from './assets/bridge-grid.webp'

const seatCard=(colour:string)=>`<div class="five-seat" data-side="${colour}">
  <img alt=""><div><bdi></bdi><small></small></div><i></i></div>`
const content=()=>`
  <section id="playPick" aria-label="切换玩法" hidden>
    <header><h3>切换玩法</h3><button id="playManage" hidden>委任管理</button><button id="playDismiss" aria-label="关闭">×</button></header>
    <div id="playStandard">
    <div class="five-options">
      <button id="playRace">${flag}<span>竞速</span></button>
      <button id="playGomoku" aria-pressed="true">${stones}<span>五子棋</span></button>
      <button id="playMahjong" aria-pressed="false"><i class="mj-icon" aria-hidden="true">萬</i><span>麻将</span></button>
    </div>
    <div class="five-cover">${stoneArt()}</div>
    <div id="mjCover" hidden></div>
    <div class="five-title"><strong>五子棋</strong><p>2 人对弈 · 其余好友可观战</p></div>
    <label class="five-select"><span>对手</span><select id="playTarget" aria-label="选择对手"></select></label>
    <div id="playTrack" hidden><strong></strong><p>全员同意后直接发车</p></div>
    <div id="mjChoice" hidden>
      <strong>血战到底</strong>
      <div class="mj-rounds" role="group" aria-label="选择局数"><button id="mjRoom4" aria-pressed="true">四局</button><button id="mjRoom8" aria-pressed="false">八局</button></div>
      <p id="mjRoster"></p>
    </div>
    <footer id="playFooter">
      <button class="five-secondary" id="playPropose">发起投票</button>
      <button class="five-main" id="playOffer">邀请对弈</button>
      <button class="five-main" id="playTiles">开始牌局</button>
    </footer>
    </div>
    <div id="playDelegation" hidden>
      <label class="five-select"><span>管理者</span><select id="playManager" aria-label="选择管理者"></select></label>
      <p>可选赛道、发车和开启麻将桌。<br>房主仍需在线，随时可收回权限。</p>
      <button class="five-main" id="playAssign">确认委任</button>
    </div>
    <div id="voteCard" hidden>
      <p class="vote-origin"><bdi></bdi> 提议切换到</p>
      <div class="vote-scene"><div><strong></strong><span></span></div>${stones}</div>
      <div id="voteSeats"></div>
      <div class="vote-tally" aria-live="polite"><b></b> 同意 <span><i></i><em></em> 秒</span></div>
      <p id="voteRule"></p>
      <footer>
        <button class="five-secondary" id="voteNo">暂不</button>
        <button class="five-main" id="voteYes">同意</button>
      </footer>
    </div>
  </section>
  <section id="playInvitation" hidden aria-label="五子棋邀请">
    <div>${stones}<h3>五子棋</h3></div>
    <p></p>
    <footer>
      <button class="five-secondary" id="playDecline">婉拒</button>
      <button class="five-main" id="playAccept">接受邀请</button>
      <button class="five-secondary" id="playCancel">取消邀请</button>
    </footer>
  </section>
  <section id="playStage" hidden aria-label="五子棋棋局">
    <div class="five-left">
      <header><h3>五子棋</h3><small id="playAudience"></small></header>
      <div class="five-players">${seatCard('black')}${seatCard('white')}</div>
    </div>
    <div class="five-field"></div>
    <div class="five-right">
      <div class="five-turn" aria-live="polite"><small></small><strong></strong><p></p></div>
      <div class="five-buttons">
        <button class="five-main" id="playRematch">换先再来</button>
        <button class="five-secondary" id="playReturn">返回竞速房</button>
        <button class="five-secondary" id="playResign">认输</button>
        <button class="five-main" id="playConfirm">确认认输</button>
        <button class="five-secondary" id="playKeep">继续对弈</button>
        <button class="five-secondary" id="playLeave">离开房间</button>
      </div>
    </div>
  </section>`

export function mountTableView(dialog:HTMLDialogElement,send:(a:TableAction)=>void,leave:()=>void,notice:(s:string)=>void,startTiles:(rounds:4|8)=>void){
  const get=<T extends HTMLElement=HTMLElement>(q:string)=>dialog.querySelector<T>(q)!
  const btn=(id:string)=>get<HTMLButtonElement>('#play'+id)
  const open=get<HTMLButtonElement>('#roomPlay'),panel=document.createElement('div')
  panel.className='five-panel'
  get('.show-safe').append(panel)
  let s:RoomViewState|undefined,choosing=false,confirming=false,oldStatus=''
  let game:Choice['game']='gomoku',rounds:4|8=4,managing=false
  let clock:number|undefined
  let chess:ReturnType<typeof mountBoard>|undefined
  const own=()=>s?.players.find(p=>p.id===s?.self)
  const hidePicker=()=>{choosing=false;paint();open.focus({preventScroll:true})}
  function pick(){
    if(!s||s.table.board||s.mahjong.view)return
    game='gomoku';managing=false;choosing=true
    paint()
    btn('Dismiss').focus({preventScroll:true})
  }
  open.onclick=pick
  const player=(id:number)=>s?.players.find(p=>p.id===id)
  function setup(){
    panel.innerHTML=content()
    panel.style.setProperty('--park-tiles','url("'+tileScene+'")')
    btn('Dismiss').onclick=hidePicker
    btn('Race').onclick=()=>{if(!s?.vote?.eligible)hidePicker();else{game='race';paint()}}
    btn('Gomoku').onclick=()=>{game='gomoku';paint();get('#playTarget').focus()}
    btn('Mahjong').onclick=()=>{game='mahjong';paint()}
    btn('Manage').onclick=()=>{managing=true;paint();get('#playManager').focus()}
    const manager=get<HTMLSelectElement>('#playManager')
    manager.onchange=()=>{btn('Assign').textContent=manager.value==='0'?'收回权限':'确认委任'}
    btn('Assign').onclick=()=>{
      if(s?.self!==0||!manager.value)return
      hidePicker()
      send({op:'vote',request:{op:'delegate',seat:Number(manager.value)}})
    }
    btn('Propose').onclick=()=>{
      const choice:Choice=game==='mahjong'?{game,rounds}:game==='race'?{game}:
        {game,seat:Number(get<HTMLSelectElement>('#playTarget').value)}
      send({op:'vote',request:{op:'propose',choice}})
    }
    for(const yes of [false,true])get(yes?'#voteYes':'#voteNo').onclick=()=>{
      const a=s?.vote?.active
      if(a)send({op:'vote',request:{op:'answer',id:a.id,yes}})
    }
    for(const count of [4,8] as const)get('#mjRoom'+count).onclick=()=>{
      rounds=count
      for(const n of [4,8])get('#mjRoom'+n).setAttribute('aria-pressed',String(n===count))
    }
    btn('Tiles').onclick=()=>{if(s?.mahjong.allowed)startTiles(rounds)}
    btn('Offer').onclick=()=>{
      const value=get<HTMLSelectElement>('#playTarget').value
      if(value&&s?.opponents.includes(Number(value)))send({op:'invite',seat:Number(value)})
    }
    btn('Accept').onclick=()=>send({op:'accept'})
    btn('Decline').onclick=()=>send({op:'decline'})
    btn('Cancel').onclick=btn('Return').onclick=()=>send({op:'close'})
    btn('Rematch').onclick=()=>send({op:'rematch'})
    btn('Resign').onclick=()=>{confirming=true;paint()}
    btn('Keep').onclick=()=>{confirming=false;paint()}
    btn('Confirm').onclick=()=>{confirming=false;send({op:'resign'})}
    btn('Leave').onclick=leave
  }
  function targetList(room:RoomViewState){
    const list=get<HTMLSelectElement>('#playTarget')
    const players=room.players.filter(p=>room.opponents.includes(p.id))
    const key=JSON.stringify([room.players.length,...players.map(p=>[p.id,p.name])])
    if(list.dataset.key===key)return
    list.dataset.key=key
    const chosen=list.value||String(room.self)
    list.replaceChildren(...players.map(p=>new Option(p.name,String(p.id))))
    if(!players.length)list.add(new Option(room.players.length<2?'等待好友加入':'等待好友回房或更新版本',''))
    if(players.some(p=>String(p.id)===chosen))list.value=chosen
    btn('Offer').disabled=list.disabled=!players.length
  }
  const track=(room:RoomViewState)=>tracks.find(t=>t.id===room.course)?.name+' · '+room.laps+' 圈'
  function picker(room:RoomViewState){
    const chess=game==='gomoku',tiles=game==='mahjong',race=game==='race'
    const owner=room.self===0,manager=room.self===room.manager,n=room.players.length
    btn('Gomoku').setAttribute('aria-pressed',String(chess))
    btn('Mahjong').setAttribute('aria-pressed',String(tiles))
    btn('Race').setAttribute('aria-pressed',String(race))
    btn('Manage').hidden=!owner||(!room.vote?.eligible&&!room.manager)
    btn('Manage').textContent=room.manager?'变更管理':'委任管理'
    for(const q of ['.five-cover','.five-title','#playStandard .five-select'])get(q).hidden=!chess
    btn('Offer').hidden=!owner||!chess
    btn('Tiles').hidden=!(owner||manager)||!tiles
    const direct=!btn('Offer').hidden||!btn('Tiles').hidden
    const propose=btn('Propose')
    propose.hidden=direct&&!room.vote?.eligible
    propose.className=direct?'five-secondary':'five-main'
    propose.disabled=!room.vote?.eligible||tiles&&n>4
    propose.textContent=room.vote?.eligible?'发起投票':'等待好友回房'
    get('#mjCover').hidden=get('#mjChoice').hidden=!tiles
    get('#playTrack').hidden=!race
    if(chess){
      get('.five-title p').textContent=owner?'2 人对弈 · 其余好友可观战':'房主与所选好友对弈 · 其余观战'
      targetList(room)
    }else if(race){
      get('#playTrack strong').textContent=track(room)
    }else{
      const m=room.mahjong
      get('#mjRoster').textContent=n>4?'麻将最多 4 人':m.allowed||room.vote?.eligible?
        n+' 人同桌'+(n<4?' · '+(4-n)+' 家电脑补位':''):m.reason
      btn('Tiles').disabled=!m.allowed||manager&&!room.vote?.eligible
    }
  }
  function delegation(room:RoomViewState){
    const list=get<HTMLSelectElement>('#playManager')
    const players=room.vote?.eligible?room.players.filter(p=>p.id):[]
    const key=JSON.stringify([room.manager,...players.map(p=>[p.id,p.name])])
    if(list.dataset.key===key)return
    list.dataset.key=key
    list.replaceChildren(...players.map(p=>new Option(p.name,String(p.id))))
    if(room.manager){
      list.add(new Option('房主自行管理','0'),0)
      list.value='0'
    }
    btn('Assign').disabled=!list.value
    btn('Assign').textContent=list.value==='0'?'收回权限':'确认委任'
  }
  function tick(){
    const a=s?.vote?.active
    if(!a)return
    const left=Math.max(0,a.until-performance.now())
    get('.vote-tally em').textContent=String(Math.ceil(left/1000))
    get('.vote-tally i').style.setProperty('--remaining',left/150+'%')
    if(!left)get<HTMLButtonElement>('#voteYes').disabled=true
  }
  function ballot(room:RoomViewState,a:NonNullable<VoteState['active']>){
    const {choice,yes}=a,n=room.players.length
    const voted=yes.includes(room.self)
    get('.vote-origin bdi').textContent=player(a.by)?.name??'好友'
    get('.vote-scene').dataset.game=choice.game
    get('.vote-scene strong').textContent=choice.game==='mahjong'?'四川麻将':choice.game==='gomoku'?'五子棋':'好友竞速'
    get('.vote-scene span').textContent=choice.game==='mahjong'?'血战到底 · '+choice.rounds+' 局':
      choice.game==='gomoku'?'双人对弈':track(room)
    get('#voteRule').textContent=choice.game==='race'?'同意即准备，全票通过后发车':
      choice.game==='gomoku'?'房主对弈 '+player(choice.seat)?.name+(n>2?' · 其余观战':''):
      n<4?'全票开局 · '+(4-n)+' 家电脑补位':'全票通过后开局'
    const seats=get('#voteSeats')
    const key=JSON.stringify([yes,room.players.map(p=>[p.name,p.avatar])])
    if(seats.dataset.key!==key){
      seats.dataset.key=key
      seats.replaceChildren(...room.players.map(p=>{
        const span=document.createElement('span'),img=new Image()
        span.classList.toggle('agreed',yes.includes(p.id))
        span.title=img.alt=p.name+(yes.includes(p.id)?' 已同意':' 待回应')
        img.src=avatar(p.avatar);span.append(img)
        return span
      }))
    }
    get('.vote-tally b').textContent=yes.length+' / '+n
    get('#voteNo').textContent=a.by===room.self?'撤回提议':voted?'撤回同意':'暂不'
    get('#voteYes').textContent=voted?'已同意':'同意'
    get<HTMLButtonElement>('#voteYes').disabled=voted||!own()?.online
    tick()
    clock=window.setInterval(tick,250)
  }
  function paint(){
    const b=s?.table.board
    const offer=b?.status==='offer',active=!!b&&!offer
    if(b||s?.mahjong.view)choosing=false
    window.clearInterval(clock)
    if(s){
      const title=choosing||s.park?'好友休闲房':'好友房间'
      if(get('#roomTitle').textContent!==title)get('#roomTitle').textContent=title
      get('.room-occupancy').dataset.code='房间码 '+s.code
    }
    open.hidden=!s||s.self!==0&&!s.vote?.eligible&&!s.vote?.active&&s.self!==s.manager||!!b
    const label=s?.vote?.active?'投票中':'切换玩法'
    if(open.lastChild?.nodeType===Node.TEXT_NODE)open.lastChild.textContent=label
    open.setAttribute('aria-label',label)
    if(!b&&!choosing){
      delete dialog.dataset.table
      panel.hidden=true
      chess?.destroy()
      chess=undefined
      oldStatus=''
      confirming=false
      return
    }
    if(!s)return
    if(!panel.firstChild)setup()
    dialog.dataset.table=choosing?'pick':offer?'offer':'board'
    if(!dialog.style.getPropertyValue('--table-scene'))dialog.style.setProperty('--table-scene','url("'+bridge+'")')
    panel.hidden=false
    get('#playPick').hidden=!choosing
    get('#playInvitation').hidden=!offer
    const stage=get('#playStage')
    stage.hidden=!active
    if(!b){
      const current=s.vote?.active
      if(current)managing=false
      get('#playPick h3').textContent=current?'换玩法投票':managing?'委任管理':'切换玩法'
      get('#playStandard').hidden=!!current||managing
      get('#playDelegation').hidden=!managing
      get('#voteCard').hidden=!current
      btn('Manage').hidden=true
      if(current)ballot(s,current)
      else if(managing)delegation(s)
      else picker(s)
      return
    }
    const black=player(b.black),white=player(b.white)
    const both=!!(black?.online&&white?.online&&own()?.online)
    const watching=!atTable(b,s.self)
    if(offer){
      const invited=s.self===b.white
      btn('Accept').hidden=btn('Decline').hidden=!invited
      btn('Accept').disabled=!both
      btn('Cancel').hidden=s.self!==b.black
      get('#playInvitation p').textContent=invited?(black?.name||'房主')+' 邀请你下一盘棋':
        watching?'等待对方接受邀请，开局后可观战':'等待 '+(white?.name||'好友')+' 接受邀请'
      return
    }
    const playing=b.status==='playing'
    const count=b.moves.length,blackTurn=count%2===0
    const turn=blackTurn?b.black:b.white,canMove=playing&&both&&turn===s.self
    const status=b.id+'/'+b.status
    if(status!==oldStatus){confirming=false;oldStatus=status}
    Object.assign(stage.dataset,{status:b.status,ply:String(count),black:String(b.black),white:String(b.white),
      role:watching?'spectator':'player'})
    get('#playAudience').textContent=(watching?'观战中':'观战')+' · '+s.players.filter(p=>!atTable(b,p.id)&&p.online).length+' 人'
    for(const [i,p] of [black,white].entries()){
      const card=get(i?'.five-seat[data-side=white]':'.five-seat[data-side=black]')
      card.classList.toggle('active',p?.id===(playing?turn:b.winner))
      const img=card.querySelector('img')!,face=String(p?.avatar??p?.id??0)
      if(img.dataset.face!==face){img.src=avatar(Number(face));img.dataset.face=face}
      card.querySelector('bdi')!.textContent=p?.name||'车手'
      card.querySelector('small')!.textContent=(i?'白方':'黑方')+(p?.id===s.self?' · 我':'')+(!p?.online?' · 离线':'')
    }
    const winner=b.winner===s.self?'你赢了':(b.winner===b.black?'黑方':'白方')+'获胜'
    const again=s.table.again,mine=again===s.self
    get('.five-turn small').textContent=(playing?'对弈中':'本局结束')+' · '+count+' 手'
    get('.five-turn strong').textContent=playing?(!both?'等待重连':canMove?'轮到你了':(blackTurn?'黑方':'白方')+'落子'):
      b.status==='draw'?'和棋':winner
    get('.five-turn p').textContent=playing?(!both?'已保留当前棋局':count?'上一步　'+notation(b.moves[count-1]):'黑先白后 · 五子连线胜'):
      again!==undefined?(watching?'等待再战':mine?'等待对方回应':'对方想再来一局'):b.status==='resigned'?'认输结束':b.status==='draw'?'棋盘已满':'五子连线'
    btn('Resign').hidden=watching||!playing||confirming
    btn('Confirm').hidden=btn('Keep').hidden=!confirming
    btn('Leave').hidden=!watching
    btn('Return').hidden=btn('Rematch').hidden=watching||playing
    btn('Rematch').disabled=mine||!both
    btn('Rematch').textContent=mine?'等待回应':again!==undefined?'接受再战':'换先再来'
    if(!chess)chess=mountBoard(get('.five-field'),cell=>{
      const board=s?.table.board
      if(board?.status==='playing')send({op:'move',cell,ply:board.moves.length})
    })
    chess.update(b,canMove)
  }
  function update(room?:RoomViewState){
    const last=s?.table.board,prev=s?.vote?.active,manager=s?.manager
    s=room?.screen==='room'&&room.kind==='private'?room:undefined
    if(!s)choosing=false
    else if(s.vote?.active&&prev?.id!==s.vote.active.id)choosing=true
    else if(prev&&!s.vote?.active){
      choosing=false
      const reason=s.vote?.reason
      if(reason)notice(reason==='timeout'?'投票已超时':reason==='changed'?'成员变化，投票已结束':'提议未通过，留在当前房间')
    }
    if(s&&manager!==s.manager)notice(s.manager?player(s.manager)?.name+' 已成为管理者':'房主已收回管理权限')
    if(s&&last&&!s.table.board){
      if(last.status==='offer')notice('邀请已结束')
      else if(last.status==='playing')notice('对弈已结束，已返回竞速房')
    }
    paint()
  }
  function cancel(){
    if(choosing){hidePicker();return true}
    const b=s?.table.board
    if(!b||!s||!atTable(b,s.self))return false
    if(b.status==='offer')send({op:s.self===b.black?'close':'decline'})
    else if(b.status==='playing'){confirming=!confirming;paint()}
    else send({op:'close'})
    return true
  }
  return {update,cancel,pick}
}
function notation(n:number){return String.fromCharCode(65+n%15)+(1+Math.floor(n/15))}
