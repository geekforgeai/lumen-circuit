import type {View} from './mahjong'
import {discardedTile} from './mahjong-audio'
import longPairs from './assets/mahjong-long.webp'
import dragon from './assets/mahjong-dragon.webp'
import panda from './assets/mahjong-panda.webp'
import {tileArt,tileName} from './mahjong-art'
import zimo from './assets/mahjong-zimo.webp'

const center=(r:DOMRect)=>[r.left+r.width/2,r.top+r.height/2]
const reduce=()=>matchMedia('(prefers-reduced-motion:reduce)').matches||document.hidden

// Only animate changes to a player's public view. A reconnect or late
// snapshot must not replay old hands or hold up the next player's input.
export function tableEffects(box:HTMLDialogElement){
  let previous:View|undefined,session=-1,origin:DOMRect|undefined
  const layer=document.createElement('div')
  layer.className='mj-effects'
  layer.setAttribute('aria-hidden','true')
  box.append(layer)
  const live=new Set<Animation>()
  function silence(){
    box.querySelector('.mj-call')?.remove()
  }
  function clear(){
    silence()
    live.forEach(a=>a.cancel())
    live.clear()
    layer.replaceChildren()
    origin=undefined
  }
  function effect(node:HTMLElement,steps:Keyframe[],duration:number,remove=true){
    const a=node.animate(steps,{duration,easing:'linear'})
    live.add(a)
    a.onfinish=()=>{live.delete(a);if(remove)node.remove()}
    return a
  }
  function fly(seat:number,tile:number){
    const end=box.querySelector<HTMLElement>('.mj-river.mj-pos'+seat+' .mj-flat:last-child')
    if(!end)return
    const start=(!seat&&origin)||box.querySelector(seat?'.mj-rack.mj-pos'+seat:'.mj-hand')?.getBoundingClientRect()
    if(!start)return
    const [x,y]=center(end.getBoundingClientRect()),[x0,y0]=center(start)
    const dx=x0-x,dy=y0-y,angle=-90*seat
    const el=document.createElement('div')
    el.className='mj-fly'
    el.innerHTML=tileArt(tile)
    Object.assign(el.style,{left:x+'px',top:y+'px',width:end.offsetWidth+'px',height:end.offsetHeight+'px'})
    layer.append(el)
    const t=(d:number,h:number,r:number,s:number)=>`translate3d(${dx*d}px,${dy*d-h}px,0) rotate(${angle+r}deg) scale(${s})`
    const lift=Math.min(innerHeight*.055,36)
    effect(el,[
      {transform:t(1,0,0,seat?1.2:1.85)},
      {transform:t(.53,lift,9,2.05),offset:.38},
      {transform:t(.12,lift*.45,4,1.43),offset:.71},
      {transform:t(0,0,0,.98),offset:.91},
      {transform:t(0,0,0,1)}
    ],230)
    effect(end,[{opacity:0},{opacity:0}],223,false)
    const glow=document.createElement('div')
    glow.className='mj-spark'
    Object.assign(glow.style,{left:x+'px',top:y+'px',width:2*end.offsetWidth+'px'})
    layer.append(glow)
    effect(glow,[{opacity:0,transform:'scale(.4)'},{opacity:0,offset:.46},{opacity:1,offset:.5},{opacity:0,transform:'scale(1.45)'}],450)
  }
  function call(seat:number,tile:number){
    silence()
    const at=box.querySelector('.mj-player.mj-pos'+seat)
    if(!at||at.querySelector('.mj-pop'))return
    const bubble=document.createElement('aside')
    bubble.className='mj-call'
    bubble.setAttribute('aria-hidden','true')
    const art=new Image()
    art.src=panda
    art.alt=''
    bubble.append(art,tileName(tile))
    at.append(bubble)
    effect(bubble,[{opacity:0,transform:'translateY(10%) scale(.91)'},
      {opacity:1,transform:'none',offset:.14},{opacity:1,offset:.76},
      {opacity:0,transform:'translateY(-7%)'}],690)
  }
  function announce(text:string,details:string,won:boolean,grand=false){
    const badge=document.createElement('div')
    badge.className='mj-burst'+(won?' mj-win':'')
    const glyph=document.createElement('strong'),line=document.createElement('span')
    if(grand){
      const beast=new Image()
      beast.src=dragon
      beast.alt=''
      beast.className='mj-dragon'
      badge.append(beast)
      badge.classList.add('mj-grand')
    }
    if(text==='自摸'||text==='龙七对'){
      const art=new Image()
      art.src=text==='自摸'?zimo:longPairs;art.alt=text
      glyph.append(art)
    }else glyph.textContent=text
    line.textContent=details
    badge.append(glyph,line)
    layer.append(badge)
    return effect(badge,[{opacity:0,transform:'scale(1.34)'},{opacity:1,transform:'scale(.96)',offset:.14},
      {transform:'scale(1)',offset:.23},{opacity:1,offset:.72},{opacity:0,transform:'translateY(-7%) scale(1.04)'}],grand?1390:won?1160:510)
  }
  function update(v:View,id:number,voice:boolean){
    if(id!==session){clear();previous=undefined;session=id}
    if(previous&&previous.rev>=v.rev)return
    const old=previous
    previous=v
    if(!old||reduce()){clear();return}
    // Skipping opponents in solo mode can fast-forward many moves.
    if(v.phase==='over'){
      clear()
      if(v.rev-old.rev>4)return
    }
    const discard=discardedTile(old,v)
    const wins:string[]=[]
    let title='',grand=false
    for(const [i,p] of v.players.entries()){
      const was=old.players[i],seat=(i+4-v.me)%4
      if(p.won&&!was.won){
        const [how,...patterns]=p.result.split(' · ')
        const way=how.startsWith('抢杠胡')?'抢杠胡':how.startsWith('杠上炮')?'杠上炮':how.startsWith('胡')?'胡':how
        const rare=['天胡','地胡','十八罗汉','龙七对','将对','清一色','七对','金钩钓','带幺九'].find(kind=>patterns.includes(kind))
        title=rare||way
        grand=!!rare
        const points=p.score-was.score
        const pure=patterns.includes('清一色')&&rare!=='清一色'
        const own=rare?(pure?'清一色':''):patterns[0]||'平胡'
        const label=seat?'东南西北'[i]+'家':own
        const info=[label,rare?way:''].filter(Boolean).join(' · ')
        wins.push(info+'  '+(points>0?'+':'')+points)
      }else if(discard!==undefined&&v.last?.seat===i){
        fly(seat,discard)
        if(voice)call(seat,discard)
      }else if(p.melds.length>was.melds.length||p.melds.some((m,k)=>m.type!==was.melds[k]?.type)){
        announce(p.melds.at(-1)?.type==='pong'&&p.melds.length>was.melds.length?'碰':'杠','东南西北'[i]+'家',false)
      }
    }
    if(wins.length){
      silence()
      const win=announce(wins.length>1?'一炮多响':title,wins.join('　'),true,grand&&wins.length===1)
      if(v.phase==='over'){
        const panel=box.querySelector<HTMLElement>('#mjResult')!
        panel.classList.add('mj-await-win')
        const reveal=()=>panel.classList.remove('mj-await-win')
        win.finished.then(reveal,reveal)
      }
    }
    if(v.phase==='play'&&v.draw>=0&&v.turn===v.me&&old.left>v.left){
      const drawn=box.querySelector<HTMLElement>('.mj-drawn')
      if(drawn)effect(drawn,[{transform:'translateY(-23%)',opacity:.42},{transform:'translateY(0)',opacity:1}],175,false)
    }
    origin=undefined
  }
  return {update,silence,fromHand:(tile?:HTMLElement)=>{origin=tile?.getBoundingClientRect()},dispose:()=>{clear();layer.remove()}}
}
