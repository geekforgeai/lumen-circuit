import {tracks,vehicles,type CourseId} from './catalog'
import {getCourse} from './courses'
import {mountCar} from './showroom-model'
import garageImage from './assets/showroom.webp'
import harbor from './assets/harbor.webp'
import cape from './assets/cape.webp'
import port from './assets/port.webp'
import bridge from './assets/bridge.webp'
import sakura from './assets/sakura.webp'
import citrus from './assets/citrus.webp'
import bazaar from './assets/bazaar.webp'
import frost from './assets/frost.webp'
import neon from './assets/neon.webp'
import hanami from './assets/hanami.webp'
import aurora from './assets/aurora.webp'
import skyway from './assets/skyway.webp'
import caldera from './assets/caldera.webp'
import spine from './assets/spine.webp'
import {workshop} from './workshop'
import {stock,type Builds,type Kit} from './custom'

export {drawGarageCar} from './showroom-model'

export const scenes:Record<CourseId,string>={harbor,cape,port,bridge,sakura,citrus,bazaar,frost,neon,hanami,aurora,skyway,caldera,spine}
const chevrons='<svg aria-hidden="true" viewBox="0 0 36 28"><use href="#chevrons"/></svg>'
const swatchNames:Record<number,string>={7:'珍珠白',12:'珊瑚红',23:'柠檬黄',31:'海湾青',56:'日落橙',88:'星夜紫',39:'绯樱粉',16:'薄荷绿',46:'沙丘米',62:'冰川白',99:'曜石黑',28:'翠鸟青',53:'绛月红',81:'钴星蓝',35:'熔铜橙'}
const plate=(id:number)=>String(id).padStart(2,'0')
const hex=(color:number)=>'#'+color.toString(16).padStart(6,'0')

function screen(id:string,title:string,body:string,back:()=>void,settings:()=>void){
  const dialog=document.createElement('dialog')
  dialog.id=id
  dialog.className='show-screen'
  dialog.setAttribute('aria-labelledby',id+'Title')
  dialog.innerHTML=`
    <img class="show-art" draggable="false" alt="">
    <div class="show-safe">
      <header class="show-head">
        <button class="show-back" aria-label="返回" title="返回 (Esc)">
          <svg viewBox="0 0 32 32"><path d="M25 4H15L4 16l11 12h10L14 16Z"/></svg>
        </button>
        <h2 id="${id}Title">${title}</h2>
        <button class="show-settings" aria-label="按键设置" title="按键设置">
          <svg viewBox="0 0 36 36"><path fill-rule="evenodd" d="M15 2h6l1 4 3 1 4-2 4 5-3 3 1 3 4 1v5l-4 1-2 3 2 3-4 4-4-3-3 1-1 4h-5l-1-4-3-2-4 2-3-5 3-3-1-3-4-1v-5l4-1 2-3-2-4 4-3 4 3ZM18 11a7 7 0 1 0 .001 14A7 7 0 1 0 18 11Z"/></svg>
        </button>
      </header>
      ${body}
    </div>
    <div class="show-portrait">请横屏查看${title}</div>`
  const get=(selector:string)=>dialog.querySelector<HTMLElement>(selector)!
  get('.show-back').onclick=back
  get('.show-settings').onclick=settings
  dialog.oncancel=e=>{e.preventDefault();back()}
  document.body.append(dialog)
  dialog.showModal()
  return {dialog,get,art:dialog.querySelector('img')!,close(){dialog.close();dialog.remove()}}
}

function mark(buttons:HTMLButtonElement[],index:number){
  buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)))
  buttons[index].scrollIntoView({block:'nearest',inline:'nearest'})
}

export function openGarage(id:number,paint:number|undefined,builds:Builds,select:(id:number,paint:number|undefined,kit:Kit)=>void,settings:()=>void){
  const ui=screen('showroom','我的车库',`
    <button id="customize"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M23 3a7 7 0 0 0-9 9L4 21a2.6 2.6 0 0 0 4 4l9-10a7 7 0 0 0 9-9l-5 5-3-3Z"/></svg>改装车库</button>
    <div class="show-stage">
      <svg class="spin-arrow" viewBox="0 0 144 22" aria-hidden="true">
        <path d="M5 8Q72 20 139 8" stroke="white" stroke-width="4" fill="none"/>
        <path fill="white" d="m0 7 20-6-7 8 4 10zM144 7l-20-6 7 8-4 10z"/>
      </svg>
    </div>
    <section class="car-spec">
      <h3 aria-live="polite"><span class="car-name"></span> <b class="car-number"></b></h3>
      <span class="car-style"></span>
      <div class="car-meters">
        ${['极速','加速','转向','漂移'].map(label=>`<div>${label}<span role="meter" aria-valuemin="0" aria-valuemax="100" aria-label="${label}"><i></i></span></div>`).join('')}
      </div>
      <div class="car-paints" role="group" aria-label="车漆"></div>
    </section>
    <div class="car-lineup" role="group" aria-label="选择赛车">
      ${vehicles.map(v=>`<button data-car="${v.id}" aria-label="${v.name} ${plate(v.id)}" title="${v.name} ${plate(v.id)}">${v.name}</button>`).join('')}
    </div>
    <button class="show-race" id="carConfirm">${chevrons}选择出战</button>`,()=>{if(tuner.active())tuner.cancel();else finish(false)},settings)
  const {dialog,get}=ui
  ui.art.src=garageImage
  const tiles=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-car]'))
  const paints=Array.from({length:5},(_,i)=>{
    const button=document.createElement('button')
    button.dataset.paint=String(i)
    button.onclick=()=>applyPaint(i)
    get('.car-paints').append(button)
    return button
  })
  let model:ReturnType<typeof mountCar>|undefined
  try{
    model=mountCar(get('.show-stage'),tiles)
  }catch(error){
    console.warn('无法加载车辆模型',error)
    get('.show-stage').textContent='需要 WebGL 2 才能预览赛车'
  }
  const choices=new Map<number,number>()
  for(const v of vehicles){
    const saved=builds[v.id]?.paint
    if(saved!==undefined)choices.set(v.id,saved)
  }
  if(paint!==undefined)choices.set(id,paint)
  let current=0
  let palette:typeof vehicles=[]
  function applyPaint(i:number,reset=false){
    const v=vehicles[current]
    if(i===0)choices.delete(v.id)
    else choices.set(v.id,palette[i].color)
    mark(paints,i)
    model?.display(v.id,choices.get(v.id),reset,false,builds[v.id]?.kit)
  }
  function show(index:number){
    current=(index+vehicles.length)%vehicles.length
    const v=vehicles[current]
    mark(tiles,current)
    get('.car-name').textContent=v.name
    get('.car-number').textContent=plate(v.id)
    get('.car-style').textContent=v.style
    dialog.querySelectorAll<HTMLElement>('.car-meters i').forEach((bar,i)=>{
      bar.style.width=v.stats[i]+'%'
      bar.parentElement!.setAttribute('aria-valuenow',String(v.stats[i]))
    })
    palette=[v,...vehicles.filter(c=>c.id!==v.id && c.id!==(v.id===56?23:56))].slice(0,paints.length)
    paints.forEach((b,i)=>{
      const title=(i?'':'原厂 · ')+swatchNames[palette[i].id]
      b.title=title
      b.setAttribute('aria-label',title)
      b.style.setProperty('--paint',hex(palette[i].color))
    })
    applyPaint(Math.max(0,palette.findIndex(c=>c.color===choices.get(v.id))),true)
  }
  const tuner=workshop(dialog,ui.art,(paint,kit,view,reset)=>{
    model?.display(vehicles[current].id,paint,reset,false,kit,view)
  },(paint,kit)=>finish(true,kit,paint),()=>show(current))
  get('#customize').onclick=()=>{
    const car=vehicles[current]
    tuner.enter(palette,choices.get(car.id),builds[car.id]?.kit??stock)
  }
  function finish(confirm:boolean,kit?:Kit,customPaint?:number){
    model?.close()
    ui.close()
    const v=vehicles[current]
    if(confirm)select(v.id,kit?customPaint:choices.get(v.id),kit??builds[v.id]?.kit??stock)
  }
  tiles.forEach((tile,i)=>tile.onclick=()=>show(i))
  get('#carConfirm').onclick=()=>finish(true)
  dialog.onkeydown=e=>{
    e.stopPropagation()
    if(tuner.active()){tuner.key(e);return}
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault()
      const step=e.key==='ArrowLeft'?-1:1
      const i=paints.indexOf(e.target as HTMLButtonElement)
      if(i!==-1){
        const next=(i+step+paints.length)%paints.length
        applyPaint(next)
        paints[next].focus()
      }else{
        show(current+step)
        tiles[current].focus()
      }
    }else if(e.key==='Enter' && (e.target===tiles[current] || e.target===get('#showCar'))){
      e.preventDefault()
      finish(true)
    }
  }
  show(Math.max(0,vehicles.findIndex(c=>c.id===id)))
  tiles[current].focus({preventScroll:true})
}

// Sample the driving route, so moving a corner updates the selection diagram too.
function courseDiagram(id:CourseId){
  const route=getCourse(id)
  const points=Array.from({length:250},(_,i)=>route.sample(i*route.length/250))
  const xs=points.map(p=>p.x),zs=points.map(p=>p.z)
  const x0=Math.min(...xs),z0=Math.min(...zs)
  const w=Math.max(...xs)-x0,h=Math.max(...zs)-z0
  const scale=Math.min(193/w,127/h)
  const path=points.map(p=>[
    (112+(p.x-x0-w/2)*scale).toFixed(1),
    (78+(p.z-z0-h/2)*scale).toFixed(1)
  ])
  const [x,y]=path[0]
  const c=route.shortcut
  const link=c?[0,c.length].map(t=>c.sample(t)).map(p=>[112+(p.x-x0-w/2)*scale,78+(p.z-z0-h/2)*scale]).join('L'):''
  return `<svg viewBox="0 0 224 156" aria-hidden="true">
    <path d="M${path.join('L')}Z" fill="none" stroke="white" stroke-width="6" stroke-linejoin="round"/>
    ${link?'<path d="M'+link+'" fill="none" stroke="#21f6ff" stroke-width="4" stroke-linecap="round"/>':''}
    <g transform="translate(${x} ${y})"><path d="M0 0V-26" stroke="white" stroke-width="3"/>
      <path fill="white" d="M0-27h21v14H0Z"/><path fill="#0b2041" d="M0-27h7v7H0ZM14-27h7v7h-7ZM7-20h7v7H7Z"/>
      <circle r="9" fill="#ffdf00" stroke="#775500" stroke-width=".8"/>
    </g>
  </svg>`
}

export function openTracks(id:CourseId,race:boolean,start:(id:CourseId,race:boolean)=>void,settings:()=>void){
  const ui=screen('courseSelect','选择赛道',`
    <div class="show-events" role="group" aria-label="比赛模式">
      <button data-event="race">六车竞速</button>
      <button data-event="trial">计时挑战</button>
    </div>
    <div class="course-list" role="group" aria-label="选择赛道">
      ${tracks.map(t=>`<button data-course="${t.id}"><div class="course-art"><img alt="" draggable="false"></div><span>${t.name}</span></button>`).join('')}
    </div>
    <div class="course-details" aria-live="polite">
      <div class="course-route"></div>
      <div class="course-description">
        <h3></h3><div class="course-stars" role="img"></div><span class="course-tag"></span>
      </div>
    </div>
    <button class="show-race" id="courseConfirm">${chevrons}<span></span></button>`,()=>ui.close(),settings)
  const {dialog,get}=ui
  const events=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-event]'))
  const tiles=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-course]'))
  let current=0
  function show(index:number){
    current=(index+tracks.length)%tracks.length
    const t=tracks[current]
    mark(tiles,current)
    ui.art.src=scenes[t.id]
    get('.course-route').innerHTML=courseDiagram(t.id)
    get('.course-description h3').textContent=t.name
    get('.course-stars').setAttribute('aria-label','赛道难度 '+t.stars+' / 6')
    get('.course-stars').innerHTML=Array.from({length:6},(_,i)=>i<t.stars?'<i></i>':'<i class="empty"></i>').join('')
    get('.course-tag').textContent=t.tag
  }
  function eventMode(isRace:boolean){
    race=isRace
    mark(events,race?0:1)
    get('#courseConfirm span').textContent=race?'开始竞速':'开始计时'
  }
  function finish(){
    ui.close()
    start(tracks[current].id,race)
  }
  tiles.forEach((tile,i)=>{
    tile.querySelector('img')!.src=scenes[tracks[i].id]
    tile.onclick=()=>show(i)
  })
  events.forEach(button=>button.onclick=()=>eventMode(button.dataset.event==='race'))
  get('#courseConfirm').onclick=finish
  dialog.onkeydown=e=>{
    e.stopPropagation()
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      e.preventDefault()
      show(current+(e.key==='ArrowUp'?-1:1))
      tiles[current].focus()
    }else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault()
      eventMode(e.key==='ArrowLeft')
      tiles[current].focus()
    }else if(e.key==='Enter' && e.target===tiles[current]){
      e.preventDefault()
      finish()
    }
  }
  eventMode(race)
  show(Math.max(0,tracks.findIndex(t=>t.id===id)))
  tiles[current].focus({preventScroll:true})
}
