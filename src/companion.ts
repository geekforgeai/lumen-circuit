import type {Events,Link,Packet} from './link.ts'
import {object,randomKey} from './net-protocol.ts'

// The LAN helper only pairs two explicitly consenting browsers. It never
// chooses an Internet destination. Only the phone starts a PeerJS connection.
type Start=(code:string,host:boolean,events:Events,lan:boolean)=>()=>void
type Send=(packet:Packet)=>void
type Session={receive:(p:Packet)=>void,stop:()=>void,fail:()=>void}
let game:Session|undefined,paired:Send|undefined,release:(()=>void)|undefined
export const assisted=()=>!!paired
export function unpair(){release?.()}

function wire(role:'game'|'phone',key:string,ready:(send:Send)=>void,receive:(p:Packet)=>void,closed:()=>void){
  let done=false,connected=false
  const ws=new WebSocket('ws://'+location.host+'/lumen/companion')
  const timer=setTimeout(end,125000)
  let heartbeat:ReturnType<typeof setInterval>|undefined
  let last=performance.now()
  function end(){
    if(done)return
    done=true;clearTimeout(timer);clearInterval(heartbeat)
    ws.close()
    closed()
  }
  function send(packet:Packet){
    if(done)return
    if(ws.readyState!==WebSocket.OPEN||ws.bufferedAmount>512*1024){end();return}
    try{ws.send(JSON.stringify(packet))}catch{end()}
  }
  ws.onopen=()=>send({type:'pair',role,key})
  ws.onclose=ws.onerror=end
  ws.onmessage=e=>{
    if(done)return
    let p:unknown
    try{p=JSON.parse(e.data)}catch{return end()}
    if(!object(p))return end()
    if(!connected){
      if(p.type==='waiting')return
      if(p.type!=='paired')return end()
      clearTimeout(timer);connected=true
      last=performance.now()
      // A suspended phone can still answer native WebSocket pings. Verify
      // that the foreground JS event loop can actually forward race data.
      heartbeat=setInterval(()=>{
        if(role==='phone')send({type:'status',alive:true})
        else if(performance.now()-last>20000)end()
      },3000)
      ready(send)
    }else{
      last=performance.now()
      if(p.type!=='status'||p.alive!==true)receive(p)
    }
  }
  return end
}

export function startPair(key:string,update:(connected:boolean)=>void){
  unpair()
  const end=wire('game',key,send=>{paired=send;update(true)},p=>game?.receive(p),()=>{
    release=undefined;paired=undefined
    const current=game
    game=undefined
    update(false)
    current?.fail()
  })
  release=end
  return end
}

export function assistedLink(code:string,host:boolean,events:Events){
  const transmit=paired
  if(!transmit)throw Error('Phone not paired')
  const links=new Map<number,Link>()
  const epoch=randomKey()
  const send=(p:Packet)=>transmit({...p,epoch})
  const stop=()=>{
    if(game!==session)return
    game=undefined
    links.clear()
    send({type:'stop'})
  }
  const session:Session={
    stop,fail:()=>events.fail('手机已断开，请重新配对后加入好友房'),
    receive(p){
      if(p.epoch!==epoch)return
      if(p.type==='opened'){events.opened();return}
      if(p.type==='fail'){events.fail(p.collision?'房间号已占用':'手机直连失败，请确认网络和房间码',p.collision===true);return}
      if(p.type==='status'){events.status(p.waiting?'手机正在重连…':'');return}
      const id=p.id
      if(typeof id!=='number'||!Number.isSafeInteger(id)||id<1)return
      const link=links.get(id)
      if(p.type==='connected'&&!link&&links.size<8){
        const live:Link={
          send(packet){if(links.get(id)===live)send({type:'send',id,packet})},
          close(){if(links.get(id)===live)send({type:'drop',id})}
        }
        links.set(id,live);events.connected(live)
      }else if(p.type==='closed'&&link){
        links.delete(id);events.closed(link)
      }else if(p.type==='packet'&&link&&object(p.packet)&&typeof p.packet.t==='string'){
        events.packet(link,p.packet)
      }
    }
  }
  game?.stop()
  game=session
  send({type:'start',code,host})
  return stop
}

// This UI is only mounted for a LAN pairing QR. The key stays in the URL
// fragment, is removed before connecting, and never enters a game invitation.
export function mountPhone(start:Start){
  const key=/^#companion=([0-9a-f]{32})$/.exec(location.hash)?.[1]
  if(!key)return
  history.replaceState(null,'',location.pathname+location.search)
  const modal=document.createElement('dialog')
  modal.id='phoneAssist'
  modal.innerHTML=`<small>逐光环线　/　好友竞速</small><h2>手机辅助联机</h2>
    <p>请确认二维码来自自己的电脑。手机将替电脑与好友直连并转发比赛数据，对方可能看到手机的网络地址。</p>
    <p class="device-state" role="status">请保持同一可信 Wi-Fi，配对期间勿锁屏或切换应用。</p>
    <button id="companionConfirm">确认连接电脑</button>
    <button id="companionEnd">结束并返回</button>`
  document.body.append(modal)
  const label=modal.querySelector<HTMLElement>('.device-state')!
  const confirm=modal.querySelector<HTMLButtonElement>('#companionConfirm')!
  const write=(line:string)=>{label.textContent=line}
  let disconnect:(()=>void)|undefined,cancel:(()=>void)|undefined
  let send:Send=()=>{},serial='',index=0
  const links=new Map<number,Link>()
  function reset(){serial='';cancel?.();cancel=undefined;links.clear()}
  function receive(p:Packet){
    const epoch=p.epoch
    if(typeof epoch!=='string'||!/^[a-f0-9]{32}$/.test(epoch))return
    if(p.type==='start'){
      if(typeof p.code!=='string'||!/^\d{6}$/.test(p.code)||typeof p.host!=='boolean')return
      reset();serial=epoch
      const post=(packet:Packet)=>{if(serial===epoch)send({...packet,epoch})}
      const idFor=(link:Link)=>[...links].find(([,entry])=>link===entry)?.[0]
      write('正在连接好友房间，请保持前台…')
      cancel=start(p.code,p.host,{
        opened(){post({type:'opened'});write('已接入好友赛，请保持本页在前台。')},
        connected(link){
          if(serial!==epoch||links.size>=8){link.close();return}
          const id=++index
          links.set(id,link);post({type:'connected',id})
          write('正在转发比赛数据，请保持本页在前台。')
        },
        closed(link){const id=idFor(link);if(id){links.delete(id);post({type:'closed',id})}},
        packet(link,packet){const id=idFor(link);if(id)post({type:'packet',id,packet})},
        status(msg){post({type:'status',waiting:!!msg})},
        fail(reason,collision){post({type:'fail',collision});write(reason)}
      },false)
    }else if(epoch===serial){
      const link=typeof p.id==='number'?links.get(p.id):undefined
      if(p.type==='stop'){reset();write('已连接电脑，可在电脑上创建或加入好友房。')}
      else if(p.type==='drop')link?.close()
      else if(p.type==='send'&&object(p.packet)&&typeof p.packet.t==='string')link?.send(p.packet)
    }
  }
  confirm.onclick=()=>{
    confirm.disabled=true
    write('正在连接电脑…')
    disconnect=wire('phone',key,tx=>{
      send=tx;confirm.hidden=true
      write('已连接电脑，请在电脑上创建或加入好友房。保持手机亮屏。')
    },receive,()=>{reset();write('配对已结束。请在电脑上重新生成二维码。')})
  }
  modal.querySelector<HTMLButtonElement>('#companionEnd')!.onclick=()=>modal.close()
  modal.onclose=()=>{disconnect?.();modal.remove()}
  window.addEventListener('pagehide',()=>disconnect?.(),{once:true})
  modal.showModal()
}
