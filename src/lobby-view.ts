import {tracks} from './catalog'
import type {DirectoryState} from './directory'
import {capacity} from './net-protocol'
import {thumbnails} from './course-thumbnails'

type Listing=DirectoryState['rooms'][number]

function card(code:string,join:(code:string)=>void){
  const node=document.createElement('button')
  node.dataset.join=code
  node.className='listing'
  node.innerHTML=`
    <span class="listing-preview"><img alt="" loading="lazy"><small></small></span>
    <span class="listing-info"><span><strong></strong><i></i></span><bdi></bdi></span>
    <span class="listing-count">
      <svg aria-hidden="true" viewBox="0 0 32 32"><use href="#people"/></svg><b></b>
    </span>
    <span class="listing-go">加入<svg aria-hidden="true" viewBox="0 0 36 28"><use href="#chevrons"/></svg></span>`
  node.onclick=()=>join(code)
  const img=node.querySelector('img')!
  const stars=node.querySelector('small')!
  const title=node.querySelector('strong')!
  const laps=node.querySelector('i')!
  const owner=node.querySelector('bdi')!
  const size=node.querySelector('b')!
  function update(room:Listing){
    const track=tracks.find(t=>t.id===room.course)??tracks[0]
    if(title.textContent!==track.name){
      img.src=thumbnails[track.id]
      title.textContent=track.name
      stars.textContent='★'.repeat(track.stars)
      stars.setAttribute('aria-label','难度 '+track.stars+' 星')
    }
    if(owner.textContent!==room.name)owner.textContent=room.name
    const count=room.count+' / '+capacity
    if(size.textContent!==count)size.textContent=count
    const length=room.laps+' 圈'
    if(laps.textContent!==length)laps.textContent=length
    node.setAttribute('aria-label','加入 '+room.name+' 的房间 · '+track.name+' · '+length+' · '+count+' 人')
  }
  return {node,update}
}

export function createRoomList(section:HTMLElement,join:(code:string)=>void){
  section.innerHTML=`
    <div class="directory-head">
      <h3>公开房间</h3><b></b>
      <span class="directory-wait"></span>
      <button id="roomRefresh"><svg aria-hidden="true" viewBox="0 0 32 32"><use href="#reset"/></svg>刷新</button>
    </div>
    <div class="directory-content">
      <div class="directory-empty">
        <svg aria-hidden="true" viewBox="0 0 32 32"><use href="#trackIcon"/></svg>
        <strong></strong>
        <span></span>
      </div>
      <div class="directory-list" role="group" aria-label="可加入的公开房间"></div>
    </div>`
  const count=section.querySelector('b')!
  const waiting=section.querySelector<HTMLElement>('.directory-wait')!
  const list=section.querySelector<HTMLElement>('.directory-list')!
  const empty=section.querySelector<HTMLElement>('.directory-empty')!
  const title=empty.querySelector('strong')!
  const hint=empty.querySelector('span')!
  const entries=new Map<string,ReturnType<typeof card>>()

  // Keep live updates from interrupting scrolling, keyboard focus or a tap.
  return (directory:DirectoryState)=>{
    const {status,rooms,message}=directory
    const online=status==='online'
    const visible=online?rooms.filter(r=>r.count<capacity):[]
    count.textContent=online?String(visible.length).padStart(2,'0'):'—'
    waiting.textContent=online?directory.waiting+' 人匹配中':''
    empty.hidden=visible.length>0
    list.hidden=!empty.hidden
    if(!empty.hidden){
      title.textContent=directory.sleeping?'列表已暂停':online?'还没有公开房间':status==='connecting'?'正在连接大厅':'暂时无法连接大厅'
      hint.textContent=message||(online?'创建公开房，或者快速匹配其他车手':status==='connecting'?'正在获取最新房间…':'点刷新重试，或使用好友房间码')
    }
    const current=new Set(visible.map(r=>r.code))
    for(const [code,entry] of entries){
      if(current.has(code))continue
      entry.node.remove()
      entries.delete(code)
    }
    for(const [i,r] of visible.entries()){
      let entry=entries.get(r.code)
      if(!entry){
        entry=card(r.code,join)
        entries.set(r.code,entry)
      }
      entry.update(r)
      if(entry.node!==list.children[i])list.insertBefore(entry.node,list.children[i]??null)
    }
  }
}
