import bridge from './assets/bridge-grid.webp'
import {mountBoard} from './gomoku-board'
import {chooseMove,type Level} from './gomoku-ai'
import {avatar} from './social-art'
import {helmet} from './helmet'
import {humanSeat,computer,levels,firstBoard,turn,undoAt,undo,point,explain,put,type Side} from './practice'

const names={easy:'入门',standard:'标准',hard:'高手'}
const delay={easy:450,standard:560,hard:710}
const arrow='<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M28 16H4M15 5 4 16l11 11"/></svg>'
const bulb='<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M12 23c0-4-6-6-6-11a10 10 0 0 1 20 0c0 5-6 7-6 11ZM13 27h6m-5 3h4M16 23v-8l3-3m-3 3-3-3"/></svg>'
const back='<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M12 6 4 14l8 8M5 14h13q9 0 9 8t-9 7h-3"/></svg>'
const circle='<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 11a12 12 0 1 1 0 10M5 4v8h8"/></svg>'

function layout(){
  return `<div class="practice-safe">
    <header class="pc-head">
      <button id="practiceExit" aria-label="返回大厅" title="返回大厅">${arrow}</button>
      <h2 id="pcTitle">五子棋</h2>
    </header>
    <div class="pc-seats">
      <div class="pc-seat" id="pcHuman">
        <img alt=""><div><b>我</b><span></span></div><i></i>
      </div>
      <div class="pc-seat" id="pcComputer">
        ${helmet(1)}<div><b>电脑陪练</b><span></span></div><i></i>
      </div>
    </div>
    <div class="pc-setting">
      <div role="group" aria-label="陪练难度">
        ${levels.map(l=>`<button data-level="${l}">${names[l]}</button>`).join('')}
      </div>
      <div role="group" aria-label="选择先后手">
        <button data-human="black">先手</button><button data-human="white">后手</button>
      </div>
    </div>
    <div class="pc-field"><i id="practiceMark" hidden></i></div>
    <div class="pc-call" role="status" aria-live="polite" aria-atomic="true">
      <small></small><strong></strong><span></span>
    </div>
    <div class="pc-tools">
      <button id="practiceTip">${bulb}<span>提示一步</span></button>
      <button id="practiceUndo">${back}悔棋</button>
      <button id="practiceNew">${circle}<span>重新开始</span></button>
    </div>
  </div>
  <dialog id="pcCheck" aria-labelledby="pcQuestion">
    <h3 id="pcQuestion"></h3><p>当前棋局不会保留</p>
    <footer>
      <button id="practiceCancel" autofocus>继续下棋</button>
      <button id="practiceConfirm"></button>
    </footer>
  </dialog>`
}

// Keep solo play outside room and social state. In particular, nothing
// below needs a directory, a WebRTC connection or a separate worker URL.
export function openPractice(face:number,click:()=>void){
  const box=document.createElement('dialog')
  box.id='practiceDialog'
  box.setAttribute('aria-labelledby','pcTitle')
  box.style.setProperty('--practice-scene','url("'+bridge+'")')
  box.innerHTML=layout()
  document.body.append(box)
  const get=<T extends HTMLElement=HTMLElement>(q:string)=>box.querySelector<T>(q)!
  const btn=(which:string)=>get<HTMLButtonElement>('#practice'+which)
  const question=get<HTMLDialogElement>('#pcCheck')
  const mark=get('#practiceMark')
  get<HTMLImageElement>('#pcHuman img').src=avatar(face)
  let level:Level='standard',human:Side='black',b=firstBoard(human,1)
  let tip:number|undefined,pending:(()=>void)|undefined
  let timer:number|undefined,version=0,disposed=false
  const board=mountBoard(get('.pc-field'),cell=>move(humanSeat,cell))
  function invalidate(){
    version++
    clearTimeout(timer)
    timer=undefined
  }
  function move(seat:number,cell:number){
    if(disposed||pending||!box.open||turn(b)!==seat)return
    const next=put(b,seat,cell)
    if(next===b)return
    tip=undefined
    b=next
    click()
    render()
  }
  function schedule(){
    invalidate()
    if(turn(b)!==computer||pending||document.hidden||disposed||!box.open)return
    const expected=version
    timer=window.setTimeout(()=>{
      if(expected!==version||!box.open||pending||document.hidden)return
      const cell=chooseMove(b,level)
      if(cell!==undefined)move(computer,cell)
    },delay[level])
  }
  function render(){
    const seat=turn(b),thinking=seat===computer,over=seat===undefined
    const status=!over?(thinking?'thinking':'human'):b.status==='draw'?'draw':b.winner===humanSeat?'won':'lost'
    Object.assign(box.dataset,{level,human,status,ply:String(b.moves.length)})
    for(const el of box.querySelectorAll<HTMLButtonElement>('button[data-level],button[data-human]')){
      el.setAttribute('aria-pressed',String(el.dataset.level===level||el.dataset.human===human))
    }
    for(const [i,selector] of ['#pcHuman','#pcComputer'].entries()){
      const card=get(selector),black=b.black===i
      card.dataset.color=black?'black':'white'
      card.classList.toggle('is-turn',i===(over?b.winner:seat))
      card.querySelector(':scope > div > span')!.textContent=black?'黑方 · 先手':'白方 · 后手'
    }
    const last=b.moves.at(-1)
    get('.pc-call small').textContent=names[level]+' · '+b.moves.length+' 手'
    get('.pc-call strong').textContent=tip!==undefined?'试试 '+point(tip):
      {thinking:'电脑思考中',human:'轮到你了',won:'你赢了',lost:'电脑获胜',draw:'和棋'}[status]
    get('.pc-call span').textContent=tip!==undefined?explain(b,tip):over?(b.status==='draw'?'棋盘已满':'五子连线'):
      last===undefined?'黑先白后 · 连五获胜':'上一手　'+point(last)
    btn('Undo').disabled=undoAt(b)<0
    btn('Tip').disabled=seat!==humanSeat
    btn('Tip').setAttribute('aria-pressed',String(tip!==undefined))
    get('#practiceTip span').textContent=tip===undefined?'提示一步':'收起提示'
    get('#practiceNew span').textContent=over?'再来一局':'重新开始'
    if(tip===undefined)delete box.dataset.tip
    else{
      box.dataset.tip=String(tip)
      mark.style.left=(tip%15+1)*6.25+'%'
      mark.style.top=(Math.floor(tip/15)+1)*6.25+'%'
    }
    mark.hidden=tip===undefined
    board.update(b,seat===humanSeat&&!pending)
    schedule()
  }
  function restart(side=human,difficulty=level){
    human=side
    level=difficulty
    b=firstBoard(human,b.id+1)
    tip=undefined
    render()
  }
  function ask(title:string,label:string,action:()=>void){
    if(pending||disposed)return
    if(undoAt(b)<0||b.status!=='playing'){action();return}
    pending=action
    invalidate()
    board.update(b,false)
    get('#pcQuestion').textContent=title
    btn('Confirm').textContent=label
    question.showModal()
  }
  function resolve(ok:boolean){
    if(!pending)return
    const action=pending
    pending=undefined
    question.close()
    if(ok)action()
    else render()
  }
  function dispose(){
    if(disposed)return
    disposed=true
    invalidate()
    board.destroy()
    document.removeEventListener('visibilitychange',schedule)
    box.close()
    box.remove()
  }
  function exit(){ask('要结束这次陪练吗？','返回大厅',dispose)}
  btn('Cancel').onclick=()=>resolve(false)
  btn('Confirm').onclick=()=>resolve(true)
  question.oncancel=e=>{e.stopPropagation();e.preventDefault();resolve(false)}
  box.oncancel=e=>{e.preventDefault();exit()}
  box.onclose=dispose
  btn('Exit').onclick=exit
  btn('New').onclick=()=>ask('重新开始这一局？','重新开始',()=>restart())
  btn('Undo').onclick=()=>{
    b=undo(b)
    tip=undefined
    render()
  }
  btn('Tip').onclick=()=>{
    if(turn(b)!==humanSeat)return
    tip=tip===undefined?chooseMove(b,'hard'):undefined
    if(tip!==undefined)board.aim(tip)
    render()
  }
  for(const l of levels)get(`[data-level="${l}"]`).onclick=()=>{
    if(l!==level)ask('切换到'+names[l]+'难度？','开始新局',()=>restart(human,l))
  }
  for(const side of ['black','white'] as const)get(`[data-human="${side}"]`).onclick=()=>{
    if(human!==side)ask('改为'+(side==='black'?'先手':'后手')+'开局？','开始新局',()=>restart(side))
  }
  document.addEventListener('visibilitychange',schedule)
  box.showModal()
  render()
  get('#gomokuBoard').focus({preventScroll:true})
}
