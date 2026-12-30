import {avatar} from './social-art'
import {tileArt,tileDefs,tileName} from './mahjong-art'
import {waitForecast,type View,type Action} from './mahjong'
import {createMahjongAudio} from './mahjong-audio'
import {mountMahjongGestures} from './mahjong-gesture'
import {mountMahjongChat} from './mahjong-chat'
import type {RoomChat} from './room-chat'
import {tableEffects} from './mahjong-effects'
import felt from './assets/mahjong-felt.webp'
import park from './assets/park-panda.webp'
import {bot} from './mahjong-bot'
import {createSolo,type MahjongCommand,type MahjongState} from './room-mahjong'

const winds='东南西北',suits='万筒条'
const signed=(n:number)=>n>0?'+'+n:String(n)
const suit=(tile:number)=>Math.floor(tile/9)
const flat=(tile:number)=>'<i class="mj-flat" data-tile="'+tile+'">'+tileArt(tile)+'</i>'
const pack=(tiles:number[])=>tiles.map(flat).join('')
const actionTitle={pong:'碰',kong:'杠',pass:'过',hu:'胡',discard:'出牌',exchange:'换三张',ding:'定缺'}
const thumb=`<svg viewBox="0 0 32 32" aria-hidden="true">
  <path d="M3 14h5v14H3zM10 14c4-3 6-6 6-10 0-2 5-2 5 3l-1 5h6q5 0 3 5l-3 9q-.6 2-3 2h-8l-5-1z"/>
</svg>`
const laurel='<path d="M14 36Q3 33 6 24q9 4 8 12m4 8Q5 45 5 36q10 2 13 8m6 7Q11 56 9 47q9-1 15 4m7 6q-9 8-15 1 8-4 15-1m9 3q-6 9-15 5 7-6 15-5"/>'
const cup=`<svg class="mj-cup" aria-hidden="true" viewBox="0 0 96 72" fill="#ffbf2e">
  <g fill="#ffd455">${laurel}<g transform="translate(96 0) scale(-1 1)">${laurel}</g></g>
  <path fill="none" stroke="#ffd55c" stroke-width="3.2" d="M28 14H15q0 20 18 22m35-22h13q0 20-18 22"/>
  <path stroke="#fff1ab" stroke-width="1.8" d="M24 7q24-4 48 0-1 39-24 43Q25 46 24 7Z"/>
  <path fill="#fff7bc" d="M26 8q19-3 36-1L36 41q-9-5-10-33Z" opacity=".73"/>
  <path fill="#ffe171" d="M44 48h8v8l9 5H35l9-5Z"/>
  <rect x="32" y="60" width="32" height="6" rx="3" stroke="#ffea8a"/>
</svg>`
const rules=`<ol>
  <li><b>换三张</b>　从万、筒、条中选同一门的三张牌。全桌随机按同一方向交换。</li>
  <li><b>定缺</b>　选定一门，手里有这门牌时必须先打完。可以碰、杠，不能吃。</li>
  <li><b>血战到底</b>　四组顺子或刻子加一对将，或七对。可自摸、点炮、一炮多响、抢补杠。过胡后到下次摸牌前，只可胡更高分的牌。胡牌后其余人接着打，三人胡牌或牌墙摸完结算。</li>
  <li><b>听牌</b>　轻点选牌可预览听口，复点、上滑松手或按出牌确认。滑回手牌区取消。预估番数按普通自摸计算，不含杠上花、海底等临场加番。余张按每种 4 张扣除自己的手牌与桌面可见牌估算，包括别家手里的暗牌。余 0 张仍算有叫。</li>
  <li><b>本桌计分</b>　平胡 1 分，每番翻倍，四番封顶 16 分。碰碰胡 1 番，金钩钓再加 1 番。将对 3 番，不叠加碰碰胡。七对、清一色、带幺九各 2 番。每根 1 番，龙七对含根。自摸、抢杠、杠上花、杠上炮、海底各 1 番。天地胡封顶。</li>
  <li><b>杠与赔付</b>　点炮者付分，自摸由其余未胡者各付。直杠由点杠者付 2 分，暗杠、补杠由其余未胡者各付 2、1 分。杠后立即点炮，另把最近一次杠收入全额赔给每位胡家。</li>
  <li><b>牌尽</b>　未胡者之间查花猪、查大叫。未打完缺门的每家赔每位非花猪 16 分。其余无叫者按有叫者最大可胡牌型赔付，不计自摸等额外番。无叫者含花猪退还未转移的杠分。</li>
  <li><b>连续对局</b>　每局轮庄，打满四局或八局后按总分排名。退出牌桌将清空本桌战绩，积分不兑换任何物品。</li>
</ol>`
const back='<svg viewBox="0 0 32 32"><path d="M28 16H4M15 5 4 16l11 11"/></svg>'
const historyIcon='<svg viewBox="0 0 32 32"><path d="M5 13a12 12 0 1 1 2 11M5 5v8h8M16 9v8l5 3"/></svg>'
const markup=()=>`${tileDefs()}<div class="mj-safe">
  <div class="mj-rail" aria-hidden="true">${'<svg viewBox="0 0 48 48"><path d="M1 34V14H38V7H14V38H7V23H23V1H48"/></svg>'.repeat(4)}</div>
  <header class="mj-header">
    <button id="mjExit" aria-label="退出牌局">${back}</button>
    <div><h2 id="mjTitle">四川麻将</h2><span>血战到底 <b id="mjRound"></b></span></div>
  </header>
  <nav class="mj-nav">
    <button id="mjHistory" aria-label="牌局记录">${historyIcon}</button>
    <button id="mjVoice" aria-label="四川话播报" title="四川话播报"><svg viewBox="0 0 32 32"><path d="M4 11h5l8-6v22l-8-6H4Z"/><path class="mj-speak" d="M21 11q5 5 0 10M25 7q8 9 0 18"/><path class="mj-silent" d="m21 13 7 7m0-7-7 7"/></svg></button>
    <button id="mjHelp" aria-label="玩法说明">?</button>
  </nav>
  <div class="mj-compass" aria-label="剩余牌数">
    <div class="mj-rose"></div><div class="mj-wall"><span>余牌</span><b></b></div>
    <div class="mj-winds"></div>
  </div>
  ${[0,1,2,3].map(i=>`
    <div class="mj-player mj-pos${i}">
      <img alt=""><div><bdi></bdi><span></span></div><i></i>
    </div>
    ${i?'<div class="mj-rack mj-pos'+i+'"></div>':''}
    <div class="mj-river mj-pos${i}"></div>`).join('')}
  <section id="mjOpening">
    <div class="mj-kicker">血战到底</div>
    <div class="mj-rounds" role="group" aria-label="选择局数" hidden><button id="mjSolo4">四局</button><button id="mjSolo8">八局</button></div>
    <h3></h3><p></p><div class="mj-opening-picks"></div>
  </section>
  <div class="mj-status" role="status" aria-live="polite"></div>
  <div class="mj-controls"></div>
  <div class="mj-waits" hidden>
    <button id="mjListen" aria-expanded="true"><svg viewBox="0 0 36 42"><path d="M5 17C2-2 33-3 31 16c-.6 8-9 9-10 15-2 11-13 10-13 3M12 23c4-4-5-10 3-13 6-3 11 4 7 8"/></svg><b>听牌</b></button>
    <div id="mjOuts"></div>
    <div id="mjFan" title="预估普通自摸番数，不含临场加番"></div>
    <button id="mjWaitMore" aria-label="查看全部听牌">•••</button>
  </div>
  <div class="mj-hand" role="group" aria-label="我的手牌"></div>
  <button id="mjHint">提示</button>
  <section id="mjResult" hidden></section>
</div>
<dialog id="mjSheet" aria-labelledby="mjQuestion">
  <header><h3 id="mjQuestion"></h3><button aria-label="关闭">×</button></header>
  <div class="mj-copy"></div><footer></footer>
</dialog>`

function melds(player:View['players'][number]){
  return player.melds.map(m=>'<div class="mj-set" title="'+
    ({pong:'碰',kong:'直杠',added:'补杠',hidden:'暗杠'}[m.type])+'">'+
    pack(Array(m.type==='pong'?3:4).fill(m.tile))+'</div>').join('')
}

// Tile selection refers to positions, not values. Keep the drawn tile
// separate so two matching copies remain independently selectable.
function rack(v:View){
  const mine=v.players[v.me]
  if(mine.won)return mine.reveal.slice()
  const hand=v.hand.slice()
  const pos=hand.lastIndexOf(v.draw)
  if(pos>=0)hand.push(...hand.splice(pos,1))
  return hand
}
function indices(hand:number[],tiles:number[]){
  const picked=new Set<number>()
  for(const tile of tiles){
    const n=hand.findIndex((value,i)=>value===tile&&!picked.has(i))
    if(n>=0)picked.add(n)
  }
  return [...picked]
}

export function mahjongTable(send:(cmd:MahjongCommand)=>void,leave:()=>void,solo=false,chatRoom?:RoomChat,switchGame?:()=>void){
  let state:MahjongState,v:View,faces:number[]=[],online=true
  let session=-1,frame='',choices='',selected:number[]=[],advice='',confirmExit=false
  let audio:ReturnType<typeof createMahjongAudio>,fx:ReturnType<typeof tableEffects>
  let gestures:ReturnType<typeof mountMahjongGestures>
  let chat:ReturnType<typeof mountMahjongChat>|undefined
  let folded=false
  let box:HTMLDialogElement,sheet:HTMLDialogElement
  const el=<T extends HTMLElement=HTMLElement>(query:string)=>box.querySelector<T>(query)!
  const btn=(query:string)=>el<HTMLButtonElement>(query)
  const name=(n:number)=>n===v.me?'我':state.names[n]
  const seat=(offset:number)=>(v.me+offset)%4
  function mount(){
    box=document.createElement('dialog')
    box.id='mahjongDialog'
    box.style.setProperty('--mj-felt','url("'+felt+'")')
    if(!solo)box.style.setProperty('--mj-park','url("'+park+'")')
    box.setAttribute('aria-labelledby','mjTitle')
    box.innerHTML=markup()
    document.body.append(box)
    sheet=el<HTMLDialogElement>('#mjSheet')
    audio=createMahjongAudio()
    fx=tableEffects(box)
    gestures=mountMahjongGestures(box,i=>{
      selected=i===undefined?[]:[i]
      advice=''
      paintChoices()
    },(i,ghost)=>play({type:'discard',tile:rack(v)[i]},ghost))
    chat=chatRoom?mountMahjongChat(box,chatRoom,text=>audio.say(text)):undefined
    const voice=btn('#mjVoice')
    voice.setAttribute('aria-pressed',String(audio.voice))
    voice.onclick=()=>{
      audio.setVoice(!audio.voice)
      if(!audio.voice)fx.silence()
      voice.setAttribute('aria-pressed',String(audio.voice))
    }
    btn('#mjListen').onclick=()=>{folded=!folded;paintWaits()}
    for(const rounds of [4,8] as const)btn('#mjSolo'+rounds).onclick=()=>send({op:'rounds',rounds})
    box.oncancel=e=>{e.preventDefault();if(!chat?.cancel())exit()}
    sheet.oncancel=e=>{e.preventDefault();e.stopPropagation();sheet.close()}
    btn('#mjSheet header button').onclick=()=>sheet.close()
    btn('#mjHistory').onclick=()=>showSheet('牌局记录',v.log)
    btn('#mjHelp').onclick=()=>showSheet('玩法说明')
    btn('#mjExit').onclick=exit
    btn('#mjHint').onclick=hint
    box.addEventListener('click',audio.gesture,true)
    box.onkeydown=e=>{
      audio.gesture()
      e.stopPropagation()
      if(sheet.open||e.repeat||(e.target as Element).closest('input,textarea,[contenteditable]'))return
      if(!state?.pending&&online&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){
        const all=Array.from(box.querySelectorAll<HTMLButtonElement>('.mj-hand button:enabled'))
        if(!all.length)return
        e.preventDefault()
        const i=all.indexOf(document.activeElement as HTMLButtonElement)
        all[i===-1?0:(i+(e.key==='ArrowLeft'?-1:1)+all.length)%all.length].focus()
      }
    }
    box.showModal()
    box.focus({preventScroll:true})
  }
  function showSheet(title:string,lines?:string[],confirm?:()=>void){
    confirmExit=!!confirm
    el('#mjQuestion').textContent=title
    const copy=el('.mj-copy'),foot=el('#mjSheet footer')
    copy.replaceChildren()
    if(lines)for(const text of lines){
      const p=document.createElement('p')
      p.textContent=text
      copy.append(p)
    }else copy.innerHTML=rules
    copy.scrollTop=0
    foot.replaceChildren()
    foot.hidden=!confirm
    if(confirm){
      button(foot,'继续',()=>sheet.close())
      button(foot,'确认退出',()=>{sheet.close();confirm()},true)
    }
    sheet.showModal()
  }
  function quit(){
    if(!state.host)leave()
    else send({op:'close'})
  }
  function exit(){
    if(v.phase==='over'&&state.host){quit();return}
    showSheet(solo?'退出本局？':state.host?'结束牌局？':'离开房间？',
      [solo?'退出后本局进度将丢失。':state.host?'所有人将返回原好友房，本局不结算。':'你的位置将由电脑接手。'],quit)
  }
  function button(at:HTMLElement,text:string,cb:()=>void,accent=false){
    const b=document.createElement('button')
    b.className='mj-action'+(accent?' mj-primary':'')
    b.textContent=text
    b.onclick=cb
    at.append(b)
    return b
  }
  function play(a:Action,from?:HTMLElement){
    if(state.pending||!online)return
    if(a.type==='discard')fx.fromHand(from??el('.mj-hand button[aria-pressed=true]'))
    send({op:'action',action:a})
  }
  function pick(i:number){
    if(!online||state.pending)return
    audio.pick()
    const tile=rack(v)[i]
    advice=''
    if(v.phase==='exchange'){
      if(selected.includes(i))selected=selected.filter(j=>j!==i)
      else if(selected.length&&suit(v.hand[selected[0]])!==suit(tile))selected=[i]
      else selected=[...selected.slice(-2),i]
    }else if(selected[0]===i){
      play({type:'discard',tile})
      return
    }else selected=[i]
    paintChoices()
  }
  function hint(){
    audio.pick()
    const a=bot(v)
    if(!a)return
    if(a.type==='exchange')selected=indices(rack(v),a.tiles)
    if(a.type==='discard')selected=indices(rack(v),[a.tile])
    advice=a.type==='discard'?'建议打出 '+tileName(a.tile):
      a.type==='exchange'?'已选三张，可调整':a.type==='ding'?'建议缺'+suits[a.suit]:'建议'+actionTitle[a.type]
    paintChoices()
  }
  function hands(wonDraw?:number){
    const hand=rack(v),player=v.players[v.me],draw=v.draw>=0&&hand.includes(v.draw)
    if(player.won&&wonDraw!==undefined&&hand.includes(wonDraw))hand.push(...hand.splice(hand.lastIndexOf(wonDraw),1))
    const received=v.phase==='ding'?indices(hand,v.received):[]
    const field=el('.mj-hand')
    field.innerHTML=melds(player)
    for(const [i,tile] of hand.entries()){
      const b=document.createElement('button')
      b.className='mj-card'
      b.dataset.tile=String(tile)
      b.setAttribute('aria-label',tileName(tile))
      b.disabled=!v.actions.some(a=>a.type==='exchange'||a.type==='discard'&&a.tile===tile)
      b.classList.toggle('mj-drawn',draw&&i===hand.length-1)
      b.classList.toggle('mj-in',received.includes(i))
      b.classList.toggle('mj-prize',player.won&&i===hand.length-1&&(player.reveal.length>player.count||wonDraw!==undefined))
      b.classList.toggle('mj-muted',v.phase==='play'&&v.turn===v.me&&b.disabled)
      b.innerHTML=tileArt(tile)
      b.onclick=()=>pick(i)
      field.append(b)
    }
  }
  function table(){
    el('.mj-wall b').textContent=String(v.left)
    const windsEl=el('.mj-winds')
    windsEl.replaceChildren()
    for(let i=0;i<4;i++){
      const id=seat(i),p=v.players[id],active=id===v.turn
      const wind=document.createElement('span')
      wind.className='mj-pos'+i
      wind.classList.toggle('on',active)
      wind.textContent=winds[id]
      windsEl.append(wind)
      const q='.mj-pos'+i,card=el('.mj-player'+q)
      card.classList.toggle('on',active)
      card.classList.toggle('won',p.won)
      const img=card.querySelector('img')!
      const key=faces[id]??((faces[0]??0)+id)%6
      if(img.dataset.id!==String(key)){img.src=avatar(key);img.dataset.id=String(key)}
      card.querySelector('bdi')!.textContent=name(id)
      card.querySelector('span')!.textContent=winds[id]+(id===v.dealer?'庄':'')+
        (state.bots[id]?' · 电脑':'')+'  '+signed(p.score)
      const tag=card.querySelector('i')!
      tag.textContent=p.won?'胡':p.missing>=0?suits[p.missing]:p.ready?'✓':''
      tag.hidden=!tag.textContent
      tag.title=p.won?p.result:p.missing>=0?'缺'+suits[p.missing]:''
      if(i){
        const other=el('.mj-rack'+q)
        const revealed=p.reveal.length?p.reveal:Array(p.count).fill(-1)
        const key=JSON.stringify([p.melds,revealed])
        if(other.dataset.key!==key){
          other.dataset.key=key
          other.innerHTML=melds(p)+pack(revealed)
        }
      }
      const river=el('.mj-river'+q)
      const latest=v.last?.kind==='discard'&&v.last.seat===id&&v.last.tile===p.discards.at(-1)
      const key2=p.discards.join(',')+(latest?'*':'')
      if(river.dataset.key!==key2){
        river.dataset.key=key2
        river.innerHTML=pack(p.discards)
        river.classList.toggle('latest',latest)
        river.style.setProperty('--rows',String(Math.max(3,Math.ceil(p.discards.length/7))))
      }
    }
  }
  function opening(){
    const options=el('.mj-opening-picks')
    options.replaceChildren()
    const exchange=v.phase==='exchange',waiting=!v.actions.length
    const choose=solo&&exchange&&!waiting&&state.handNo===1
    el('#mjOpening .mj-rounds').hidden=!choose
    el('.mj-kicker').hidden=choose
    if(choose)for(const n of [4,8])btn('#mjSolo'+n).setAttribute('aria-pressed',String(state.rounds===n))
    el('#mjOpening h3').textContent=waiting?'等待其他玩家':exchange?'换三张':'选择定缺'
    el('#mjOpening p').textContent=waiting?'你已选好 · '+v.players.filter(p=>p.ready).length+' / 4':
      exchange?'选出同一花色的三张牌':'已换给'+['','下家','对家','上家'][v.exchange]+' · 亮起的三张为换入牌'
    if(waiting)return
    if(exchange){
      for(let i=0;i<3;i++){
        const n=selected[i]
        const slot=button(options,'',()=>pick(n))
        slot.disabled=n===undefined
        if(!slot.disabled){
          slot.innerHTML=tileArt(v.hand[n])
          slot.setAttribute('aria-label','移除'+tileName(v.hand[n]))
        }
      }
    }else{
      for(const a of v.actions){
        if(a.type!=='ding')continue
        const count=v.hand.filter(t=>suit(t)===a.suit).length
        const option=button(options,'',()=>play(a))
        option.dataset.mj='ding'
        option.dataset.suit=String(a.suit)
        option.innerHTML=flat([0,9,18][a.suit])+'<span>缺'+suits[a.suit]+'<small>'+count+' 张</small></span>'
      }
    }
  }
  // A preview never reads hidden hands. In a claim prompt keep the offered
  // tile visible and leave the decision buttons in their usual positions.
  function paintWaits(){
    const strip=el('.mj-waits'),status=el('.mj-status')
    const preview=selected[0]!==undefined
    const outs=online&&!state.pending&&(v.phase==='play'||v.phase==='claim'&&!v.actions.length)
      ?waitForecast(v,preview?rack(v)[selected[0]]:undefined):[]
    strip.hidden=!outs.length
    if(!outs.length)return
    status.hidden=true
    const toggle=btn('#mjListen')
    toggle.setAttribute('aria-expanded',String(!folded))
    el('#mjListen b').textContent=folded?'听 '+outs.length+' 种':preview?'打后听':'听牌'
    const list=el('#mjOuts')
    list.hidden=folded
    const live=outs.filter(o=>o.left>0)
    const fans=live.map(o=>o.fan)
    const lo=Math.min(...fans),hi=Math.max(...fans)
    const fan=el('#mjFan')
    fan.hidden=folded||!live.length||!v.left
    fan.innerHTML=fan.hidden?'':`预估自摸<br><b>${lo===hi?lo:lo+'–'+hi} 番</b>`
    const limit=box.classList.contains('mj-many-actions')?1:2
    list.innerHTML=outs.slice(0,limit).map(({tile,left})=>
      `<div${left?'':' class="empty"'}>${flat(tile)}<span>${tileName(tile)}<br>余 <b>${left}</b> 张</span></div>`).join('')
    btn('#mjWaitMore').hidden=folded||outs.length<=limit&&(fan.hidden||lo===hi)
    btn('#mjWaitMore').onclick=()=>showSheet('全部听牌',outs.map(o=>tileName(o.tile)+'　余 '+o.left+' 张'+(o.left&&v.left?'　自摸约 '+o.fan+' 番':'')))
  }
  function chooseKong(choices:Extract<Action,{type:'kong'}>[]){
    showSheet('选择要杠的牌',[])
    const row=document.createElement('div')
    row.className='mj-kongs'
    for(const a of choices){
      const b=button(row,'',()=>{sheet.close();play(a)})
      b.dataset.kong=String(a.tile)
      b.innerHTML=flat(a.tile)+tileName(a.tile)
    }
    el('.mj-copy').append(row)
  }
  function paintChoices(){
    const controls=el('.mj-controls'),status=el('.mj-status')
    const inSetup=v.phase==='exchange'||v.phase==='ding'
    const blocked=!online||state.pending
    const me=v.players[v.me],hand=rack(v)
    const select=selected[0],ready=v.actions.length>0
    const missing=hand.some(t=>suit(t)===me.missing)
    el('#mjOpening').hidden=!inSetup
    if(inSetup)opening()
    for(const node of [el('#mjOpening'),el('.mj-hand')])node.toggleAttribute('inert',!!blocked)
    for(const [i,card] of el('.mj-hand').querySelectorAll('button').entries()){
      card.setAttribute('aria-pressed',String(selected.includes(i)))
    }
    controls.replaceChildren()
    btn('#mjHint').hidden=!!blocked||!ready||v.phase==='over'
    btn('#mjHint').textContent=v.phase==='exchange'?'推荐':'提示'
    let message=''
    if(blocked){
      message=online?'已提交，等待确认':'连接中断 · 正在重连'
    }else if(!ready){
      if(!inSetup)message=me.won?'已胡牌 · '+me.result:v.log.at(-1)||''
      if(solo&&me.won&&v.phase!=='over')button(controls,'快速结算',()=>send({op:'finish'}),true)
    }else if(v.phase==='exchange'){
      const b=button(controls,'换三张',()=>play({type:'exchange',tiles:selected.map(i=>hand[i])}),true)
      b.id='mjExchange'
      b.disabled=selected.length!==3
      message=selected.length===0?'点击手牌选择，也可以点「推荐」':'已选 '+selected.length+' / 3'
    }else if(v.phase==='ding')message='选定后，优先打完这一门'
    else{
      if(v.phase==='claim'&&v.last){
        message=winds[v.last.seat]+'家'+(v.last.kind==='added'?'补杠':'打出')+' '+tileName(v.last.tile)
      }else if(select!==undefined)message='再次点击打出 '+tileName(hand[select])
      else message=missing?'请先打完'+suits[me.missing]+'牌':'上滑出牌，或点两次'
      const kongs=v.actions.filter(a=>a.type==='kong')
      const grouped=kongs.length>1
      for(const a of v.actions){
        if(a.type==='discard'||a.type==='exchange'||a.type==='ding')continue
        if(a.type==='kong'&&grouped&&a!==kongs[0])continue
        const long=a.type==='kong'&&!grouped&&v.phase==='play'&&!v.actions.some(a=>a.type==='hu')
        const title=long?tileName(a.tile)+' 杠':actionTitle[a.type]
        const b=button(controls,title,()=>a.type==='kong'&&grouped?chooseKong(kongs):play(a),a.type==='hu')
        b.dataset.mj=a.type
      }
      if(v.actions.some(a=>a.type==='discard')){
        const b=button(controls,'出牌',()=>play({type:'discard',tile:hand[select]}),true)
        b.disabled=select===undefined
        b.dataset.mj='discard'
      }
    }
    status.replaceChildren()
    if(!blocked&&v.last&&(v.phase==='claim'||v.phase==='play'&&!me.won&&select===undefined&&!advice))
      status.innerHTML=flat(v.last.tile)
    status.append(document.createTextNode(advice||message))
    status.hidden=v.phase==='over'||!message&&!advice
    controls.hidden=!controls.childElementCount
    box.classList.toggle('mj-has-actions',!controls.hidden)
    box.classList.toggle('mj-many-actions',controls.childElementCount>=3)
    paintWaits()
    gestures.sync()
  }
  function details(){
    showSheet('本局明细',[])
    const copy=el('.mj-copy')
    for(const [i,p] of v.players.entries()){
      const row=document.createElement('section')
      row.className='mj-detail'
      const head=document.createElement('b'),fees=document.createElement('div'),cards=document.createElement('div')
      head.textContent=winds[i]+' · '+name(i)+'　'+(p.result||'未胡')+'　'+signed(p.score)
      fees.textContent=p.breakdown?.map(b=>b.name+' '+signed(b.points)).join('　')||'本局无收支'
      cards.className='mj-show'
      cards.innerHTML=melds(p)+pack(p.reveal)
      row.append(head,fees,cards)
      copy.append(row)
    }
  }
  // Acknowledgements can arrive while the results are being read. Keep the
  // score rows, scroll position, keyboard focus and open details intact.
  function refreshLikes(){
    for(const mark of box.querySelectorAll<HTMLElement>('[data-applause]')){
      const i=Number(mark.dataset.applause),count=state.likes?.[i]??0
      const mine=!!state.liked?.[i]
      if(mark instanceof HTMLButtonElement){
        mark.disabled=!online||mine
        mark.setAttribute('aria-pressed',String(mine))
        mark.setAttribute('aria-label',(mine?'已点赞 ':'点赞 ')+name(i)+'，共 '+count+' 赞')
      }
      mark.querySelector('small')!.textContent=count?String(count):''
      mark.classList.toggle('has-likes',count>0)
    }
  }
  function results(){
    const panel=el('#mjResult')
    panel.hidden=v.phase!=='over'
    for(const q of ['.mj-header','.mj-nav'])el(q).inert=!panel.hidden
    if(panel.hidden)return
    const {handNo,rounds,totals}=state,final=handNo===rounds,length=rounds===4?'四局':'八局'
    const social=!solo&&state.bots.some((bot,i)=>!bot&&i!==v.me)
    const celebrate=final&&!solo
    panel.classList.toggle('mj-celebrate',celebrate)
    panel.classList.toggle('mj-social',social)
    panel.classList.toggle('mj-final',final)
    panel.innerHTML=`<h3>${final?solo?'对局战绩':'好友战绩':'本局结算'}</h3>
      <p></p><button id="mjDetails">明细 ›</button>
      <div class="mj-scores">
        <div class="mj-columns"><span>名次</span><span>${celebrate?'好友':'玩家'}</span><span>本局</span><span>总分</span>${social?'<span>点赞</span>':''}</div>
      </div><footer></footer>`
    panel.querySelector('p')!.textContent=final?length+'结束':'第 '+handNo+' / '+rounds+' 局 · '+v.reason
    if(celebrate){
      const title=panel.querySelector('p')!
      title.prepend('四川麻将 · ')
      title.insertAdjacentHTML('afterbegin','<i class="mj-icon" aria-hidden="true">萬</i>')
    }
    btn('#mjDetails').onclick=details
    chat?.result(panel)
    const scores=final?totals:v.players.map(p=>p.score)
    const order=[0,1,2,3].sort((a,b)=>scores[b]-scores[a])
    for(const i of order){
      const row=document.createElement('div'),p=v.players[i]
      const rank=1+order.findIndex(j=>scores[j]===scores[i])
      row.className='mj-score'
      row.classList.toggle('mine',i===v.me)
      row.dataset.rank=String(rank)
      row.innerHTML=`<em>${celebrate&&rank<4?cup:''}${rank}</em><div class="mj-identity"><img alt=""><div><bdi></bdi><span></span></div></div>
        <strong></strong><b></b><div class="mj-show"></div>`
      row.querySelector('img')!.src=el<HTMLImageElement>('.mj-pos'+((i+4-v.me)%4)+'.mj-player img').src
      const who=row.querySelector('bdi')!
      who.textContent=celebrate?state.names[i]:winds[i]+' · '+name(i)
      if(celebrate){
        who.title=state.names[i]
        if(state.bots[i]||i===v.me){
          const tag=document.createElement('small')
          tag.textContent=state.bots[i]?'电脑':'我'
          who.after(tag)
        }
      }
      row.querySelector('span')!.textContent=p.result||'未胡'
      for(const [field,n] of [['strong',p.score],['b',totals[i]]] as const){
        const cell=row.querySelector(field)!
        cell.textContent=signed(n)
        cell.classList.add(n>0?'positive':n<0?'negative':'even')
      }
      row.querySelector('.mj-show')!.innerHTML=melds(p)+pack(p.reveal)
      if(social){
        const peer=i!==v.me&&!state.bots[i]
        const mark=document.createElement(peer?'button':'div')
        mark.className=peer?'mj-like':'mj-received'
        if(!state.bots[i]){
          mark.dataset.applause=String(i)
          mark.innerHTML=thumb+'<small></small>'
        }
        if(peer){
          mark.dataset.like=String(i)
          mark.onclick=()=>{if(online&&!state.liked?.[i])send({op:'like',seat:i})}
        }else if(i===v.me){
          if(celebrate&&rank===1)mark.insertAdjacentHTML('beforeend',cup)
          mark.setAttribute('aria-live','polite')
          mark.setAttribute('aria-label','我收到的赞')
        }
        row.querySelector('.mj-show')!.before(mark)
      }
      el('.mj-scores').append(row)
    }
    if(social)refreshLikes()
    const foot=panel.querySelector('footer')!
    if(celebrate){
      const back=button(panel,state.host?'返回好友房':'离开房间',exit)
      back.id='mjExitResult'
      const swap=button(foot,state.host?'换个游戏':'提议换游戏',()=>{
        if(!state.host){chat?.invite('换个游戏吧！');return}
        quit()
        switchGame?.()
      })
      swap.id='mjSwitch'
      swap.disabled=!state.host&&(!online||!chat)
    }else button(foot,solo?'返回大厅':state.host?'返回好友房':'离开房间',state.host?quit:exit)
    if(state.host){
      const again=button(foot,final?'再来'+length:'下一局',()=>send({op:'again'}),true)
      again.id='mjAgain'
      if(final)again.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 32 32"><path d="M27 14a11 11 0 0 0-20-4m20-3v7h-7M5 18a11 11 0 0 0 20 4M5 25v-7h7"/></svg>')
    }else if(chat){
      const ask=button(foot,final?'约再来'+length:'约下一局',()=>chat?.invite(final?'再来'+length+'吧！':'下一局继续吧！'),true)
      ask.id='mjAskAgain'
      ask.disabled=!online
    }else foot.append('等待房主选择')
  }
  function update(next?:MahjongState,portraits:number[]=[],connected=true){
    if(!next?.view){
      if(box?.isConnected){
        audio.dispose()
        gestures.dispose()
        fx.dispose()
        chat?.dispose()
        chat=undefined
        sheet.close()
        box.close()
        box.remove()
      }
      session=-1;frame=choices=''
      return
    }
    if(!box?.isConnected){faces=portraits;mount()}
    const wonDraw=session===next.session&&v?.draw>=0&&!v.players[v.me].won&&next.view.players[next.view.me].won?v.draw:undefined
    state=next
    v=next.view
    online=connected
    faces=portraits
    chat?.update(state,faces)
    const key=JSON.stringify([next.session,v.rev,next.rounds,next.bots,next.names,faces,online,next.pending])
    if(frame===key){
      if(!solo&&v.phase==='over')refreshLikes()
      return
    }
    if(session!==next.session||confirmExit&&v.phase==='over'||
      sheet.open&&sheet.querySelector('.mj-kongs')&&(!online||v.phase!=='play'||v.turn!==v.me))sheet.close()
    session=next.session
    frame=key
    // The same sorted hand can recur after a missed turn, with a different
    // last draw and therefore a different on-screen order. A confirmation
    // must always belong to the current turn and live connection.
    const decision=v.phase==='play'&&v.turn===v.me?[v.rev,online]:null
    const id=JSON.stringify([session,v.phase,v.me,decision,v.draw,v.hand,v.players[v.me].reveal,v.actions])
    if(id!==choices){
      selected=[]
      advice=''
      choices=id
      hands(wonDraw)
    }
    Object.assign(box.dataset,{phase:v.phase,turn:v.turn,me:v.me,rev:v.rev,
      bots:state.bots.filter(Boolean).length,mode:solo?'solo':'room'})
    el('#mjRound').textContent=state.handNo+'/'+state.rounds
    table()
    paintChoices()
    results()
    audio.update(v,session)
    fx.update(v,session,audio.voice)
  }
  return {update}
}

export function openMahjong(face:number){
  const desk=mahjongTable(cmd=>solo.command(cmd),()=>solo.dispose(),true)
  const solo=createSolo('我',s=>{
    desk.update(s,[face])
    if(!s.view)solo.dispose()
  })
  solo.command({op:'start'})
}
