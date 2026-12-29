import {tracks,type CourseId} from './catalog'
import {earned,medalLabels,medalTicks,medalTime,nextTier,type MedalActions,type MedalKind,type MedalTier} from './medal'
import {medalIcon} from './medal-art'
import {officialRuns} from './medal-runs'
import {rankCar,rankCourse} from './rank'
import {scenes} from './showroom'
import {thumbnails} from './course-thumbnails'
import {carThumbnail} from './showroom-model'

type Page='collection'|'goals'|'ghost'
const tiers=[0,1,2,3] as const
const arrow='<svg aria-hidden="true" viewBox="0 0 32 32"><path d="M25 4H15L4 16l11 12h10L14 16Z"/></svg>'
const primary=(action:string,text:string)=>`<button data-medal="${action}" class="show-race">
  <svg aria-hidden="true" viewBox="0 0 36 28"><use href="#chevrons"/></svg><span>${text}</span></button>`

// Colour the existing car thumbnail once, preserving its actual silhouette,
// wheel details and livery. High-contrast edges light up under the scan lines.
function ghostCar(car:number){
  const width=Math.min(1100,Math.max(440,Math.round(innerWidth*devicePixelRatio*.67)))
  const canvas=carThumbnail(car,undefined,undefined,width)
  const ctx=canvas.getContext('2d')!
  const w=canvas.width,h=canvas.height,image=ctx.getImageData(0,0,w,h),pixels=image.data
  const light=new Uint8Array(w*h)
  for(let i=0;i<light.length;i++){
    const p=i*4
    if(pixels[p+3]>170)light[i]=42+(pixels[p]+pixels[p+1]*2+pixels[p+2])*.19
  }
  for(let i=0;i<light.length;i++){
    const p=i*4
    if(!light[i]){pixels[p+3]=0;continue}
    const edge=Math.min(1,(Math.abs(light[i+1]-light[i-1])+Math.abs(light[i+w]-light[i-w]))/80)
    pixels[p]=light[i]*.12+edge*180
    pixels[p+1]=light[i]*.65+29+edge*182
    pixels[p+2]=light[i]*.54+103+edge*120
    pixels[p+3]=171+edge*84
  }
  ctx.putImageData(image,0,0)
  return canvas
}

export function createMedalView(actions:MedalActions){
  const dialog=document.createElement('dialog')
  dialog.id='medalView'
  dialog.className='show-screen'
  dialog.setAttribute('aria-labelledby','medalTitle')
  document.body.append(dialog)
  const get=<T extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<T>(s)!
  let course:CourseId,kind:MedalKind,tier:MedalTier,page:Page
  let busy=false,revision=0
  const runs=()=>officialRuns(course,kind)
  const best=()=>actions.best(course,kind)
  const bestText=(time?:number)=>`个人最佳 <b>${time===undefined?'—':medalTime(time)}</b>`
  const gap=()=>{
    const time=best()
    return time===undefined?undefined:medalTicks(time)-medalTicks(runs()[tier].time)
  }
  function collection(){
    let count=0
    const cards=tracks.map(({id,name})=>{
      const level=earned(officialRuns(id,kind),actions.best(id,kind))
      if(level!==undefined)count++
      return `<button data-medal="track" data-course="${id}" aria-label="${name} ${level===undefined?'未获奖牌':medalLabels[level]}">
        <div class="course-art"><img alt="" draggable="false"></div>
        <span>${name}</span><i>${level===undefined?'':medalIcon(id,level)}</i></button>`
    })
    return {
      progress:`<div class="mv-count"><svg aria-hidden="true" viewBox="0 0 32 32"><use href="#trophy"/></svg>
        已获奖牌 <b>${count} / ${tracks.length}</b></div>`,
      content:`<div class="course-list" role="group" aria-label="选择赛道">${cards.join('')}</div>
        <div class="mv-showcase" aria-live="polite"></div>${primary('goals','查看目标')}`
    }
  }
  function showCourse(reveal=false){
    const time=best(),level=earned(runs(),time)
    get<HTMLImageElement>('.show-art').src=scenes[course]
    get('.mv-showcase').innerHTML=`<div class="mv-prize">${medalIcon(course,level??0)}
      ${level===undefined?'<small>铜牌目标</small>':''}</div>
      <h3>${rankCourse(course)}</h3><div>${bestText(time)}</div>`
    for(const b of dialog.querySelectorAll<HTMLButtonElement>('[data-medal=track]')){
      const current=course===b.dataset.course
      b.setAttribute('aria-pressed',String(current))
      b.tabIndex=current?0:-1
      if(current&&reveal)b.scrollIntoView({block:'nearest',inline:'nearest'})
    }
  }
  function goals(){
    const time=best(),won=earned(runs(),time)
    return `<div class="mv-best">${bestText(time)}</div>
      <div class="mv-row" role="group" aria-label="奖牌目标">${tiers.map(i=>{
        const done=won!==undefined&&i<=won
        return `<button data-medal="tier" data-tier="${i}" data-won="${done}">
          <div class="mv-award">${medalIcon(course,i)}
          ${done?'<i role="img" aria-label="已获得"></i>':''}</div>
          <strong>${medalLabels[i]}</strong><b>${medalTime(runs()[i].time)}</b></button>`
      }).join('')}</div>
      <div class="mv-gap" aria-live="polite"></div>${primary('ghost','')}`
  }
  function showTier(){
    for(const b of dialog.querySelectorAll<HTMLButtonElement>('[data-medal=tier]')){
      b.setAttribute('aria-pressed',String(tier===Number(b.dataset.tier)))
    }
    const diff=gap(),label=medalLabels[tier]
    get('.mv-gap').innerHTML=diff===undefined?'选择奖牌，挑战官方幽灵':diff<=0?'已获得 '+label:
      `距${label} <b>${(diff/100).toFixed(2)}</b> 秒`
    get('[data-medal=ghost] span').textContent='挑战'+label
  }
  function ghost(){
    return `<div class="mv-ghost">
      <h3>${rankCourse(course)}</h3>
      <div class="mv-picker">
        <button data-medal="prev" aria-label="上一个难度">${arrow}</button>
        <strong aria-live="polite"></strong>
        <button data-medal="next" aria-label="下一个难度">${arrow}</button>
      </div>
      <b class="mv-target"></b><div class="mv-split"></div>
      <small>官方示范不参与排名</small>
    </div><div class="mv-hologram"></div>${primary('start','开始挑战')}`
  }
  function showGhost(){
    const {car,time}=runs()[tier],diff=gap()
    const mark=get('.mv-picker strong')
    mark.dataset.tier=String(tier)
    mark.innerHTML=medalIcon(course,tier)+medalLabels[tier]
    get('.mv-target').textContent=medalTime(time)
    get('.mv-split').textContent=diff===undefined?'首次挑战':diff===0?'与最佳持平':
      (diff>0?'比你快 ':'比你慢 ')+(Math.abs(diff)/100).toFixed(2)+' 秒'
    const holder=get('.mv-hologram')
    if(holder.dataset.car===String(car))return
    holder.dataset.car=String(car)
    holder.setAttribute('role','img')
    holder.setAttribute('aria-label','官方幽灵 · '+rankCar(car))
    try{holder.replaceChildren(ghostCar(car))}catch{holder.textContent=rankCar(car)}
  }

  function display(next:Page){
    page=next
    dialog.dataset.page=next
    const title=page==='collection'?'赛道奖牌':page==='goals'?rankCourse(course):'官方幽灵'
    const album=page==='collection'?collection():undefined
    dialog.innerHTML=`<img class="show-art" fetchpriority="high" draggable="false" alt="">
      <div class="show-safe">
        <header class="show-head">
          <button data-medal="back" aria-label="返回" title="返回 (Esc)">${arrow}</button>
          <h2 id="medalTitle" tabindex="-1">${title}</h2>
          <label class="mv-mode"><select data-medal="kind" aria-label="驾驶模式">
            <option value="manual">手动</option><option value="assist">辅助</option>
          </select></label>
          ${album?.progress??`<button data-medal="home" aria-label="返回大厅" title="返回大厅">
            <svg viewBox="0 0 32 32"><path d="M2 15 16 3l14 12-3 3-2-2v13h-7v-9h-4v9H7V16l-2 2Z"/></svg>
          </button>`}
        </header>
        ${album?.content??(page==='goals'?goals():ghost())}
        <div role="alert" class="mv-error"></div>
      </div>`
    get<HTMLSelectElement>('.mv-mode select').value=kind
    if(!dialog.open)dialog.showModal()
    get('#medalTitle').focus({preventScroll:true})
    if(page==='collection'){
      const images=dialog.querySelectorAll<HTMLImageElement>('.course-art img')
      images.forEach((img,i)=>img.src=thumbnails[tracks[i].id])
      showCourse(true)
    }else{
      get<HTMLImageElement>('.show-art').src=scenes[course]
      if(page==='goals')showTier()
      else showGhost()
    }
  }
  function open(id:CourseId,mode:MedalKind,next:Page='collection',selected?:MedalTier){
    revision++
    busy=false
    dialog.removeAttribute('aria-busy')
    course=id
    kind=mode
    tier=selected??nextTier(runs(),best())
    display(next)
  }
  function close(){
    revision++
    busy=false
    dialog.close()
    dialog.replaceChildren()
  }
  function back(home=false){
    if(busy)return
    if(home||page==='collection'){close();actions.leave()}
    else display(page==='ghost'?'goals':'collection')
  }
  async function start(){
    const token=++revision
    busy=true
    dialog.setAttribute('aria-busy','true')
    try{await actions.start(course,kind,tier)}
    catch(e){
      if(token===revision)get('.mv-error').textContent=e instanceof Error?e.message:'幽灵加载失败，请重试'
    }finally{
      if(token===revision){dialog.removeAttribute('aria-busy');busy=false}
    }
  }
  function chooseTrack(id:CourseId,reveal=false){
    course=id
    tier=nextTier(runs(),best())
    showCourse(reveal)
  }
  function cycle(step:number){
    if(page==='collection'){
      const index=tracks.findIndex(t=>t.id===course)
      chooseTrack(tracks[(index+step+tracks.length)%tracks.length].id,true)
      get('[data-medal=track][aria-pressed=true]').focus({preventScroll:true})
    }else{
      tier=tiers[(tier+step+4)%4]
      if(page==='ghost')showGhost()
      else{
        showTier()
        get('[data-medal=tier][aria-pressed=true]').focus({preventScroll:true})
      }
    }
  }
  dialog.onclick=e=>{
    const b=(e.target as Element).closest<HTMLButtonElement>('button[data-medal]')
    if(!b||busy)return
    get('.mv-error').textContent=''
    switch(b.dataset.medal){
      case 'back':back();break
      case 'home':back(true);break
      case 'track':chooseTrack(b.dataset.course as CourseId);break
      case 'goals':display('goals');break
      case 'tier':tier=Number(b.dataset.tier) as MedalTier;showTier();break
      case 'ghost':display('ghost');break
      case 'prev':cycle(-1);break
      case 'next':cycle(1);break
      case 'start':void start();break
    }
  }
  dialog.onchange=e=>{
    const mode=e.target as HTMLSelectElement
    if(busy){mode.value=kind;return}
    kind=mode.value==='assist'?'assist':'manual'
    tier=nextTier(runs(),best())
    display(page)
    get('select').focus({preventScroll:true})
  }
  dialog.oncancel=e=>{e.preventDefault();back()}
  dialog.onkeydown=e=>{
    e.stopPropagation()
    if(busy||e.target instanceof HTMLSelectElement||e.ctrlKey||e.metaKey||e.altKey)return
    if(e.key==='ArrowLeft'||e.key==='ArrowUp'){e.preventDefault();cycle(-1)}
    if(e.key==='ArrowRight'||e.key==='ArrowDown'){e.preventDefault();cycle(1)}
    if(e.key==='Enter'&&(e.target as Element).matches('#medalTitle,[data-medal=track],[data-medal=tier]')){
      e.preventDefault()
      if(!e.repeat)get('.show-race').click()
    }
  }
  return {open,close,visible:()=>dialog.open}
}
