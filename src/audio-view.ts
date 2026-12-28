import type {Mix as Mixer} from './music'
type AudioActions={read:()=>Mixer,change:(patch:Partial<Mixer>)=>void,leave:()=>void}

const channels=['music','effects'] as const
const labels={music:'背景音乐',effects:'游戏音效'}
const details={music:'大厅 · 追光海岸　赛道 · 全速过弯',effects:'引擎 · 漂移 · 氮气'}
const icons={
  music:'<path d="M11 23V8l16-4v16M11 13l16-4"/><ellipse cx="7" cy="24" rx="4" ry="3"/><ellipse cx="23" cy="21" rx="4" ry="3"/>',
  effects:'<path d="M3 13v6m6-11v16m7-20v24m7-18v12m6-9v6"/>'
}

export function createAudioView(opts:AudioActions){
  const dialog=document.createElement('dialog')
  dialog.id='audioView'
  dialog.setAttribute('aria-labelledby','audioTitle')
  dialog.innerHTML=`<div class="strip"></div>
    <header><h2 id="audioTitle">声音设置</h2>
      <button type="button" data-audio="close" aria-label="关闭">
        <svg viewBox="0 0 32 32" aria-hidden="true"><path d="m6 6 20 20M6 26 26 6"/></svg>
      </button>
    </header>
    ${channels.map(key=>`<div class="audio-channel">
      <label for="${key}Volume"><svg viewBox="0 0 32 32" aria-hidden="true">${icons[key]}</svg>${labels[key]}</label>
      <small>${details[key]}</small>
      <button type="button" data-audio="${key}" role="switch" aria-label="${labels[key]}" aria-checked="true">
        <span aria-hidden="true"></span>
      </button>
      <input id="${key}Volume" data-volume="${key}" type="range" min="0" max="100" step="1" aria-label="${labels[key]}音量">
      <b data-value="${key}" aria-hidden="true"></b>
    </div>`).join('')}
    <button type="button" class="big yellow" data-audio="done">完成</button>`
  document.body.append(dialog)
  const button=(id:string)=>dialog.querySelector<HTMLButtonElement>('[data-audio="'+id+'"]')!
  const paint=channels.map(key=>{
    const level=`${key}Volume` as const
    const toggle=button(key)
    const slider=dialog.querySelector<HTMLInputElement>('#'+level)!
    const value=dialog.querySelector<HTMLElement>('[data-value="'+key+'"]')!
    function draw(state:Mixer){
      const percent=state[level]+'%'
      toggle.setAttribute('aria-checked',String(state[key]))
      toggle.firstElementChild!.textContent=state[key]?'开':'关'
      if(slider.valueAsNumber!==state[level])slider.valueAsNumber=state[level]
      slider.setAttribute('aria-valuetext',percent)
      slider.style.setProperty('--level',percent)
      value.textContent=percent
    }
    function change(patch:Partial<Mixer>){
      opts.change(patch)
      draw(opts.read())
    }
    // Muting preserves the slider value. A new positive setting unmutes
    // this channel only, including when dragged or typed from zero.
    toggle.onclick=()=>change({[key]:!opts.read()[key]})
    slider.oninput=()=>{
      const volume=slider.valueAsNumber
      const patch:Partial<Mixer>={[level]:volume}
      if(volume>0&&!opts.read()[key])patch[key]=true
      change(patch)
    }
    return draw
  })
  function close(){
    if(!dialog.open)return
    dialog.close()
    opts.leave()
  }
  button('close').onclick=button('done').onclick=close
  dialog.oncancel=e=>{e.preventDefault();close()}
  return {
    open(){
      if(dialog.open)return
      const state=opts.read()
      for(const draw of paint)draw(state)
      dialog.showModal()
      dialog.scrollTop=0
    },
    close,visible:()=>dialog.open
  }
}
