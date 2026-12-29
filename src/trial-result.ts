import {el} from './hud'
import {medalTicks} from './medal'

type TrialSummary={course:string,time:number,previous:number,onChallenge:()=>void}

const icon=(path:string)=>`<svg aria-hidden="true" viewBox="0 0 32 32"><path d="${path}"/></svg>`

// Keep the original buttons and ghost-save message alive while the replay
// temporarily hides the result. No duplicate handlers, clocks or scores.
export function decorateTrial({course,time,previous,onChallenge}:TrialSummary){
  const app=el('app'),content=el('content'),heading=el('heading'),choices=el('choices')
  const close=el('close')
  const [retry,home,replay]=choices.querySelectorAll('button')
  const tools=document.createElement('div')
  tools.id='trialTools'
  tools.innerHTML=`<button type="button" id="trialDetails" aria-expanded="false" aria-controls="trialStats">
    ${icon('M6 26V15m10 11V5m10 21V11')}成绩详情</button>
    <div id="trialStats" hidden></div><div id="trialStatus" role="status"></div>`
  const stats=tools.querySelector<HTMLElement>('#trialStats')!
  const toggle=tools.querySelector('button')!
  const status=tools.querySelector<HTMLElement>('#trialStatus')!
  toggle.onclick=()=>{
    stats.hidden=!stats.hidden
    toggle.setAttribute('aria-expanded',String(!stats.hidden))
  }
  // Both storage failure notices stay visible even with the lap details folded.
  stats.append(...content.querySelectorAll('.row'))
  status.append(...content.querySelectorAll('p'))
  const caption=document.createElement('div')
  caption.id='trialCourse'
  caption.textContent=course+' · 计时挑战'
  heading.before(caption)
  heading.insertAdjacentHTML('afterbegin','<svg aria-hidden="true"><use href="#trackIcon"/></svg>')
  const delta=document.createElement('strong')
  delta.id='trialDelta'
  const change=medalTicks(previous)-medalTicks(time)
  delta.textContent=!previous?'首次完赛':change===0?'追平个人最佳':
    (change>0?'快了 ':'距最佳 ')+(Math.abs(change)/100).toFixed(2)+' 秒'
  content.append(delta)

  // The home button replaces the generic dialog X. Its action is unchanged.
  close.remove()
  home.className='trialHome'
  home.setAttribute('aria-label','返回大厅')
  home.title='返回大厅'
  home.insertAdjacentHTML('afterbegin',icon('M3 15 16 3l13 12M7 12v16h18V12'))
  retry.insertAdjacentHTML('afterbegin',icon('M16 6a11 11 0 1 0 9 5M13 1l6 5-6 5'))
  replay.className='trialReplay'
  replay.insertAdjacentHTML('afterbegin',icon('M5 26V6l13 10zm18-20v20m5-20v20'))
  tools.prepend(replay)
  const next=document.createElement('button')
  next.type='button'
  next.id='trialTarget'
  next.innerHTML='挑战下一目标'+icon('M4 16h23M18 7l9 9-9 9')
  next.onclick=onChallenge
  choices.append(next,tools)
  app.classList.add('trialDone')
  return ()=>{
    app.classList.remove('trialDone')
    caption.remove()
    heading.querySelector('svg')?.remove()
    heading.after(close)
    next.remove()
    tools.remove()
  }
}
