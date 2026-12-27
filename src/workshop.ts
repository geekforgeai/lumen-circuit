import type {vehicles} from './catalog'
import {colors,stock,type Kit} from './custom'
import studio from './assets/workshop.webp'
import showroom from './assets/showroom.webp'

type Vehicle=(typeof vehicles)[number]
const parts=['paint','decal','rim','wing','flame'] as const
type Part=typeof parts[number]
const labels=['车漆','拉花','轮毂','尾翼','喷焰']
const names={
  paint:['原厂','珍珠','火红','鲜黄','碧蓝'],
  decal:['原厂','双线','方格旗','焰纹','脉冲'],
  rim:['原厂','石墨六辐','银色 Y 辐','金色网辐','白色涡轮'],
  wing:['原厂','短翼','巡航','双层','分体'],
  flame:['冰蓝','烈橙','星紫','薄荷','绯红']
}
const icons=[
  'M3 7h16v6h-8l-3 9H4l3-9H3Zm3-5h10v4H6Zm15 5h3v2h-3Zm1 4h3v2h-3Z',
  'M3 23H1L6 2h2L5 15Zm6-20h5v5H9Zm5 5h5v5h-5Zm5-5h5v5h-5ZM9 13h5v5H9Zm10 0h5v5h-5Z',
  'M12 1a11 11 0 1 0 0 22A11 11 0 0 0 12 1m-1 3h2v5h-2zm-6 4 4 3-1 2-4-3zm14 0 1 2-4 3-1-2zm-7 6-3 5-2-1 3-5zm2-1 3 5-2 1-3-5z',
  'M1 6h22l-3 6H2Zm5 7h3l-1 6H5Zm11 0h3l-1 6h-3Z',
  'M11 22C-3 19 10 9 12 2c4 4 5 7 4 10l4-4c5 12-4 14-6 14 3-5-2-5-1-10-6 6-1 9-2 10'
]
const hex=(color:number)=>'#'+color.toString(16).padStart(6,'0')
function badge(part:Part,i:number,paints:Vehicle[]){
  if(part==='paint')return '<i class="enamel" style="--tint:'+hex(paints[i].color)+'"></i>'
  if(part==='flame')return '<i class="torch" style="--tint:'+hex(colors[i])+'"></i>'
  if(!i)return '<b aria-hidden="true">↺</b>'
  if(part==='rim'){
    const spokes=[0,6,5,10,12][i],color=['','#8e9db5','#f7fcff','#ffbb31','#f0f6ff'][i]
    const path=['','M-3 0 -5-17H5L3 0Z','M-2 0 -2-8 -9-16 -6-17 0-11 6-17 9-16 2-8 2 0Z',
      'M-1 0 -1-5 -7-16 -5-16 0-8 5-16 7-16 1-5 1 0Z','M-2 0Q-3-11 4-17H10Q1-9 1 0Z'][i]
    return `<svg viewBox="-22 -22 44 44"><circle r="19" fill="#131d31" stroke="${color}" stroke-width="3"/>
      ${Array.from({length:spokes},(_,j)=>'<path stroke="none" fill="'+color+'" transform="rotate('+360*j/spokes+')" d="'+path+'"/>').join('')}
      <circle r="4" fill="#ec5712" stroke="${color}" stroke-width="2"/></svg>`
  }
  if(part==='decal')return '<i class="vinyl d'+i+'"></i>'
  return `<svg viewBox="0 0 64 32"><path stroke="#c2d9eb" stroke-width="3" d="M19 28l2 -${9+3*i}M45 28l-2 -${9+3*i}"/>
    <path stroke="${['','#ffce44','#2ce9ff','#ff4646','#f2f6fc'][i]}" stroke-width="5" d="${i===4?'M2 8h23M39 8h23':'M4 '+(19-3*i)+'h56'+(i===3?'M5 18h54':'')}"/></svg>`
}

export function workshop(dialog:HTMLDialogElement,art:HTMLImageElement,
  preview:(paint:number|undefined,kit:Kit,view:string,reset:boolean)=>void,
  save:(paint:number|undefined,kit:Kit)=>void,back:()=>void){
  const get=(s:string)=>dialog.querySelector<HTMLElement>(s)!
  get('.show-safe').insertAdjacentHTML('beforeend',`
    <section id="tuner" hidden>
      <div class="parts" role="group" aria-label="改装部位">
        ${parts.map((key,i)=>'<button data-part="'+key+'"><svg viewBox="0 0 26 24" aria-hidden="true"><path fill-rule="evenodd" d="'+icons[i]+'"/></svg>'+labels[i]+'</button>').join('')}
      </div>
      <div class="kit-summary"><span aria-live="polite"></span><button id="kitReset">恢复原厂</button></div>
      <div class="kit-options" role="group" aria-label="选择配件"></div>
      <button class="show-race" id="kitSave" title="保存改装并选择出战"><svg aria-hidden="true" viewBox="0 0 36 28"><use href="#chevrons"/></svg>保存改装</button>
    </section>`)
  const panel=get('#tuner'),title=get('#showroomTitle'),options=get('.kit-options')
  const tabs=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-part]'))
  let palette:Vehicle[]=[],draft={...stock},part:Part='rim',tint=0
  const color=()=>tint?palette[tint].color:undefined
  const index=()=>part==='paint'?tint:draft[part]
  function refresh(reset=false){
    const v=palette[0]
    get('.kit-summary span').textContent=v.name+' '+String(v.id).padStart(2,'0')+'　/　'+
      (part==='paint'&&tint?hex(palette[tint].color).toUpperCase():names[part][index()])
    Array.from(options.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index())))
    preview(color(),draft,part,reset)
  }
  function select(i:number){
    if(part==='paint')tint=i
    else draft[part]=i
    refresh()
  }
  function change(next:Part){
    part=next
    tabs.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.part===part)))
    options.replaceChildren()
    names[part].forEach((label,i)=>{
      const button=document.createElement('button')
      button.dataset.choice=String(i)
      const name=part==='paint'&&i?hex(palette[i].color).toUpperCase():label
      button.innerHTML=badge(part,i,palette)+'<small>'+name+'</small>'
      button.onclick=()=>select(i)
      options.append(button)
    })
    refresh(true)
  }
  tabs.forEach((b,i)=>b.onclick=()=>change(parts[i]))
  get('#kitReset').onclick=()=>{draft={...stock};tint=0;refresh()}
  get('#kitSave').onclick=()=>save(color(),draft)
  return {
    enter(swatches:Vehicle[],paint:number|undefined,kit:Kit){
      palette=swatches
      tint=paint===undefined?0:Math.max(0,palette.findIndex(c=>c.color===paint))
      draft={...kit}
      panel.hidden=false
      dialog.classList.add('tuning')
      title.textContent='改装车库'
      art.src=studio
      change('rim')
      tabs[2].focus({preventScroll:true})
    },
    active:()=>!panel.hidden,
    cancel(){
      panel.hidden=true
      dialog.classList.remove('tuning')
      title.textContent='我的车库'
      art.src=showroom
      back()
      get('#customize').focus()
    },
    key(e:KeyboardEvent){
      if(e.key!=='ArrowLeft' && e.key!=='ArrowRight')return
      e.preventDefault()
      const next=(index()+(e.key==='ArrowLeft'?4:1))%5
      select(next)
      ;(options.children[next] as HTMLElement).focus()
    }
  }
}
