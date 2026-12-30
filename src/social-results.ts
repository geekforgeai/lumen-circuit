import {tracks,vehicles,type CourseId} from './catalog'
import {clock,el} from './hud'
import type {NetStanding} from './net-race'
import {scenes} from './showroom'
import {carThumbnail} from './showroom-model'
import {social} from './social'
import {mountRoomChat,type RoomChat} from './room-chat'

type ResultsOptions={
  result:NetStanding[]
  self:number
  course:CourseId
  laps:number
  quick:boolean
  chat?:RoomChat
  back:()=>void
  again:()=>void
  leave:()=>void
}

const icon=(body:string)=>`<svg viewBox="0 0 32 32" aria-hidden="true">${body}</svg>`
const like=icon('<path d="M3 14h6v14H3zm6 1c3-2 6-6 7-12 7 0 3 9 3 9h8q4 0 2 7l-2 6q-1 3-5 3H9Z"/>')
const person='<circle cx="12" cy="9" r="6"/><path d="M17 28H2c0-9 8-14 16-9"/>'
const add=icon(person+'<path d="M25 17v12m-6-6h12"/>')
const accepted=icon(person+'<path d="m20 24 4 4 7-10"/>')
const pending=icon(person+'<circle cx="25" cy="23" r="6"/><path d="M25 20v3l2 1"/>')
const cup=icon('<use href="#trophy"/>')
const flag=icon('<use href="#trackIcon"/>')
const arrows=icon('<use href="#chevrons"/>')
const laurel=icon('<path d="M28 30Q9 25 10 5" fill="none" stroke="currentColor"/>'+
  '<path d="M10 11Q6 7 10 1Q14 6 10 11M12 18Q5 16 4 10Q10 12 12 18M16 24Q9 24 6 19Q13 19 16 24M24 29Q18 32 13 27Q18 25 24 29M12 17Q11 10 17 8Q17 13 12 17M16 23Q14 17 20 14Q20 19 16 23M23 28Q18 24 24 20Q26 25 23 28"/>')

// Each row keeps its DOM identity through service refreshes, including touch
// targets and keyboard focus. Names come from the room, never from HTML.
function standing(driver:NetStanding,place:number,mine:boolean,notify:(s:string)=>void){
  const {uid='',name,finish,times}=driver
  const row=document.createElement('div')
  row.className='scoreLine'+(mine?' player':'')+(finish&&place===1?' winner':'')
  row.innerHTML=`
    <b class="result-place">${finish?place:'–'}</b>
    <button class="result-person"><img alt=""><span><bdi class="driverName"></bdi>${mine?'<em>我</em>':''}</span></button>
    <div class="result-time">${finish?clock(finish):'未完赛'}</div>
    <div class="result-interact"></div>`
  const profile=row.querySelector('button')!
  row.querySelector('img')!.src=social.avatar(driver.avatar??driver.id)
  row.querySelector('bdi')!.textContent=name
  const vehicle=vehicles.find(v=>v.id===driver.car)
  const label=(vehicle?.name??'')+' '+String(driver.car).padStart(2,'0')
  const best=times.length?clock(Math.min(...times)):'—'
  const time=row.querySelector('.result-time')!
  profile.title=name+' · '+label
  profile.setAttribute('aria-label',name+'的车手名片')
  profile.disabled=!uid||!social.state.available
  profile.onclick=()=>{if(uid)social.openCard(uid)}
  const car=document.createElement('small'),lap=document.createElement('small')
  car.textContent=label
  lap.textContent='单圈 '+best
  profile.querySelector('span')!.append(car)
  if(times.length>1||!finish&&times.length)time.append(lap)
  const actions=row.querySelector('.result-interact')!
  if(mine||!uid||!social.state.available||uid===social.state.me.uid){
    actions.innerHTML=mine&&finish?cup:'—'
    return {row}
  }
  const heart=document.createElement('button')
  heart.dataset.like=uid
  heart.innerHTML=like
  const friend=document.createElement('button')
  friend.dataset.friend=uid
  actions.append(heart,friend)

  let busy=false
  function refresh(){
    const {friends,requests,outgoing,liked,blocked}=social.state
    const hidden=blocked.some(p=>p.uid===uid)
    const known=friends.some(p=>p.uid===uid)
    const sent=outgoing.includes(uid)
    const received=requests.some(p=>p.uid===uid)
    const done=liked.includes(uid)
    heart.disabled=hidden||busy||done
    heart.setAttribute('aria-pressed',String(done))
    heart.title=hidden?'已屏蔽':done?'已点赞':'点赞'
    heart.setAttribute('aria-label',heart.title+' · '+name)
    friend.disabled=hidden||busy||known||sent
    friend.innerHTML=known?accepted:sent?pending:add
    friend.classList.toggle('incoming',received)
    friend.title=hidden?'已屏蔽':known?'已是好友':sent?'已申请':received?'同意申请':'加好友'
    friend.setAttribute('aria-label',friend.title+' · '+name)
  }
  async function interact(op:'like'|'request'|'accept'){
    if(busy||!uid)return
    busy=true
    refresh()
    try{
      const error=await social.action(op,uid)
      notify(error||(op==='like'?'已点赞':op==='request'?'已发送好友申请':'已成为好友'))
    }catch{notify('暂时无法连接，请稍后重试')}
    finally{busy=false;refresh()}
  }
  heart.onclick=()=>void interact('like')
  friend.onclick=()=>void interact(social.state.requests.some(p=>p.uid===uid)?'accept':'request')
  return {row,refresh}
}

export function showSocialResults({result,self,course,laps,quick,back,again,leave,chat}:ResultsOptions){
  const overlay=el('overlay'),panel=el('panel'),content=el('content'),choices=el('choices')
  const rank=result.findIndex(r=>r.id===self)
  const me=result[rank]
  const track=tracks.find(t=>t.id===course)!
  panel.className='results friend-results'
  panel.scrollTop=0
  el('heading').textContent='比赛结算'
  content.innerHTML=`
    <img class="result-track" alt="">
    <div class="result-course">${flag}${track.name} · ${laps} 圈</div>
    <div class="result-showcase"></div>
    <div class="result-award">${me.finish?`第 <strong>${rank+1}</strong> 名`:'未完赛'}</div>
    <div class="result-table">
      <div class="scoreLine titles"><span>名次</span><span>车手</span><span>用时</span><span>互动</span></div>
      <div class="result-body"></div>
      <div class="result-caption">
        <div class="result-hint">${like}点赞 <i></i> ${add}加好友</div>
        <div class="result-tip" role="status"></div>
      </div>
    </div>`
  content.querySelector<HTMLImageElement>('.result-track')!.src=scenes[course]
  if(rank===0&&me.finish){
    const award=content.querySelector('.result-award')!
    award.insertAdjacentHTML('afterbegin',laurel)
    award.insertAdjacentHTML('beforeend',laurel)
  }
  const hero=content.querySelector('.result-showcase')!
  // Use the actual paint, body kit and opponent of this round. The preview
  // shares the garage renderer and does not start an additional render loop.
  try{
    const other=result.find(p=>p!==me&&p.finish)
    const car=carThumbnail(me.car,me.paint,me.kit,Math.min(840,Math.max(320,Math.round(innerWidth*.46))))
    car.className='result-car'
    hero.append(car)
    if(other){
      const rival=carThumbnail(other.car,other.paint,other.kit)
      rival.className='result-rival'
      hero.append(rival)
    }
  }catch{/* A lost WebGL context should not prevent the rematch. */}
  const clearChat=chat?.context().active?mountRoomChat(content,chat):undefined
  const rows=content.querySelector<HTMLElement>('.result-body')!
  const tip=content.querySelector<HTMLElement>('.result-tip')!
  const hint=content.querySelector<HTMLElement>('.result-hint')!
  let inactive=false,timer:number|undefined,confirmLeave:number|undefined
  function notify(text:string){
    if(inactive)return
    window.clearTimeout(timer)
    hint.hidden=true
    tip.textContent=text
    timer=window.setTimeout(()=>{tip.textContent='';hint.hidden=false},2700)
  }
  const entries=result.map((r,i)=>standing(r,i+1,r===me,notify))
  rows.style.setProperty('--drivers',String(result.length))
  rows.parentElement!.classList.toggle('duel',result.length===2)
  rows.parentElement!.classList.toggle('trio',result.length===3)
  rows.append(...entries.map(e=>e.row))
  if(!rows.querySelector('[data-like]'))hint.textContent='本场暂无可互动的车手'
  const refresh=()=>entries.forEach(e=>e.refresh?.())
  refresh()
  const unsub=social.subscribe(refresh)
  choices.innerHTML=`
    <button id="resultBack" class="big">${quick?'返回大厅':'返回房间'}</button>
    ${quick?'':`<button id="resultLeave" class="big">返回大厅</button>
    <button id="resultAgain" class="big yellow">${arrows}<span>再来一局<small>${self===0?'全员准备后发车':'回房并准备'}</small></span></button>`}`
  el('resultBack').onclick=back
  if(!quick){
    el('resultAgain').onclick=again
    const exit=el('resultLeave')
    exit.onclick=()=>{
      if(self===0&&confirmLeave===undefined){
        exit.textContent='确认解散'
        notify('返回大厅将解散房间')
        confirmLeave=window.setTimeout(()=>{exit.textContent='返回大厅';confirmLeave=undefined},3000)
      }else leave()
    }
  }
  function keydown(e:KeyboardEvent){
    if(e.defaultPrevented||document.querySelector('dialog[open]')||e.altKey||e.metaKey||e.ctrlKey)return
    if(e.repeat&&e.key==='Enter'&&document.activeElement?.id==='resultAgain'){
      e.preventDefault()
    }else if(e.code==='Escape'){
      e.preventDefault()
      if(!e.repeat)back()
    }else if(e.code==='Tab'){
      const buttons=[...panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled,#crewLog')].filter(b=>b.getClientRects().length)
      const index=buttons.indexOf(document.activeElement as HTMLElement)
      if(buttons.length){
        e.preventDefault()
        buttons[(index+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus({preventScroll:true})
      }
    }
  }
  window.addEventListener('keydown',keydown)
  overlay.hidden=false
  el(quick?'resultBack':'resultAgain').focus({preventScroll:true})
  return ()=>{
    if(inactive)return
    inactive=true
    window.removeEventListener('keydown',keydown)
    window.clearTimeout(timer)
    window.clearTimeout(confirmLeave)
    clearChat?.()
    unsub()
    if(panel.classList.contains('friend-results')){
      overlay.hidden=true
      panel.className=''
      content.replaceChildren()
      choices.replaceChildren()
    }
  }
}
