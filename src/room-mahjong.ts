import {act,createGame,isView,view,type Action,type Game,type View} from './mahjong.ts'
import {bot} from './mahjong-bot.ts'
import {capacity,cleanName,object} from './net-protocol.ts'

// Negotiate only this private-room activity; old clients can still race.
export const mahjongVersion=3
type Rounds=4|8
type Series={rounds:Rounds,handNo:number,totals:number[],ids:number[]}
export type MahjongCommand={op:'start'|'again',rounds?:Rounds}|{op:'rounds',rounds:Rounds}|{op:'close'|'finish'}|{op:'action',action:Action}|{op:'like',seat:number}
export type MahjongState=Series&{
  allowed:boolean
  reason:string
  host:boolean
  session:number
  pending?:boolean
  names:string[]
  bots:boolean[]
  likes:number[]
  liked:boolean[]
  view:View|null
}
type Member={id:number,name:string,online:boolean,supported:boolean,inRoom:boolean}
type Frame={seq:number,session:number,seat?:Series&{token:number,names:string[],bots:boolean[],view:View,likes?:number[],liked?:number}}
type Move={session:number,token:number,action:Action}

export function mahjongReason(players:Member[]){
  if(!players.length||players[0].id!==0)return '请先创建好友房'
  if(players.length>4)return '麻将最多 4 人，请等房间人数减少'
  if(players.some(p=>!p.online))return '等待掉线好友重连'
  if(players.some(p=>!p.supported))return '请让好友刷新游戏到最新版'
  if(players.some(p=>!p.inRoom))return '等待好友返回房间'
  return ''
}

function state(frame:Frame,host:boolean,reason:string):MahjongState{
  const {session,seat}=frame
  return {host,session,allowed:!reason,reason,view:seat?.view??null,
    rounds:seat?.rounds??4,handNo:seat?.handNo??0,totals:seat?.totals??[],ids:seat?.ids??[],
    names:seat?.names??[],bots:seat?.bots??[],likes:seat?.likes??[0,0,0,0],
    liked:[0,1,2,3].map(i=>!!((seat?.liked??0)&(1<<i)))}
}

const validRounds=(n:unknown):n is Rounds=>n===4||n===8
function validSeries({rounds,handNo,totals,ids,names,bots,view,likes,liked}:NonNullable<Frame['seat']>){
  if(!validRounds(rounds)||!Number.isInteger(handNo)||handNo<1||handNo>rounds||
     !Array.isArray(totals)||totals.length!==4||!Array.isArray(ids)||ids.length!==4||ids[0]!==0)return false
  if(view.phase==='over'){
    if(!Array.isArray(likes)||likes.length!==4||liked===undefined||!Number.isInteger(liked)||
       liked<0||liked>15||liked&(1<<view.me))return false
  }else if(likes!==undefined||liked!==undefined)return false
  const humans=likes?ids.filter(id=>id!==-1).length:0
  const seen=new Set<number>()
  for(let i=0;i<4;i++){
    const id=ids[i],name=names[i]
    if(typeof bots[i]!=='boolean'||!name||name!==cleanName(name))return false
    const thisHand=view.phase==='over'?view.players[i].score:0
    if(!Number.isSafeInteger(totals[i])||Math.abs(totals[i]-thisHand)>256*(handNo-1))return false
    if(likes&&liked!==undefined){
      const mine=liked>>i&1
      const max=id===-1?0:humans-1-(i!==view.me&&!mine?1:0)
      if(!Number.isInteger(likes[i])||likes[i]<mine||likes[i]>max)return false
    }
    if(id===-1&&bots[i])continue
    if(!Number.isInteger(id)||id<0||id>=capacity||seen.has(id))return false
    seen.add(id)
  }
  return totals.reduce((a,b)=>a+b,0)===0
}

// Game and the wall never cross the transport. Room IDs may have gaps after
// someone leaves the racing grid. Keep the seat map fixed until the table closes.
export function createMahjongTable(changed:()=>void){
  let game:Game|undefined,session=0,seq=0
  let rounds:Rounds=4,handNo=0,totals=[0,0,0,0]
  // Four target bits per voter. Each seat only receives its own votes and public counts.
  const votes=[0,0,0,0]
  let ids:number[]=[],names:string[]=[],bots:boolean[]=[],tokens:number[]=[]
  let timer:ReturnType<typeof setTimeout>|undefined
  function reset(){
    clearTimeout(timer)
    game=undefined
    ids=[];names=[];bots=[];tokens=[]
    session=seq=handNo=0
    totals=[0,0,0,0]
    votes.fill(0)
  }
  function frame(id:number):Frame{
    const i=ids.indexOf(id)
    if(!game||i<0)return {seq,session}
    const results=game.phase==='over'?{liked:votes[i],likes:names.map((_,j)=>votes.reduce((n,v)=>n+(v>>j&1),0))}:undefined
    return {seq,session,seat:{token:tokens[i],names:[...names],bots:[...bots],view:view(game,i),...results,
      rounds,handNo,totals:[...totals],ids:names.map((_,i)=>ids[i]??-1)}}
  }
  // A revision per *decision*, not per packet. When three players choose
  // simultaneously, answering one must not invalidate the other two replies.
  function advance(acted=-1,newWindow=false){
    seq++
    const g=game!
    tokens=names.map((_,i)=>!view(g,i).actions.length?0:
      newWindow||acted===i||!tokens[i]?seq:tokens[i])
  }
  function play(i:number,action:unknown){
    if(!game||!tokens[i])return false
    const phase=game.phase
    if(!act(game,i,action))return false
    // The final legal move is the sole scoring edge. Reconnects, duplicate
    // snapshots and the next-hand button cannot apply its scores again.
    if(game.phase==='over')totals=game.players.map((p,n)=>totals[n]+p.score)
    advance(i,phase!==game.phase)
    return true
  }
  function schedule(){
    clearTimeout(timer)
    const g=game
    if(!g)return
    const tickets=tokens.map((n,i)=>bots[i]?n:0)
    if(!tickets.some(Boolean))return
    // Simultaneous exchanges and claims take one pause each, not one per CPU.
    const delay=g.phase==='play'?680:g.phase==='claim'?490:380
    timer=setTimeout(()=>{
      if(g!==game)return
      let dirty=false
      for(const [i,n] of tickets.entries()){
        if(!n||tokens[i]!==n||!bots[i])continue
        const choice=bot(view(g,i))
        if(choice&&play(i,choice))dirty=true
      }
      if(dirty)notify()
    },delay)
  }
  function notify(){
    schedule()
    changed()
  }
  function deal(length?:Rounds){
    if(length){
      rounds=length
      handNo=0
      totals=[0,0,0,0]
    }
    session++
    votes.fill(0)
    game=createGame(Math.random,handNo%4)
    handNo++
    advance(-1,true)
    notify()
  }
  function start(players:Member[],length:Rounds=4){
    if(game||!validRounds(length)||mahjongReason(players)||new Set(players.map(p=>p.id)).size!==players.length||
       players.some(({id})=>!Number.isInteger(id)||id<0||id>=capacity))return false
    ids=players.map(p=>p.id)
    names=['小满','青禾','阿岚','小川'].map((cpu,i)=>cleanName(players[i]?.name)||cpu)
    bots=names.map((_,i)=>i>=ids.length)
    deal(length)
    return true
  }
  function like(from:number,to:unknown){
    if(game?.phase!=='over'||bots[from]||typeof to!=='number'||!Number.isInteger(to)||
       to<0||to>=ids.length||bots[to]||from===to||votes[from]&(1<<to))return false
    votes[from]|=1<<to
    seq++
    changed()
    return true
  }
  function command(cmd:MahjongCommand){
    if(!game)return
    if(cmd.op==='close'){
      game=undefined;seq++
      notify()
    }else if(cmd.op==='rounds'&&ids.length===1&&handNo===1&&game.phase==='exchange'){
      if(!validRounds(cmd.rounds)||rounds===cmd.rounds)return
      // The first solo hand has already been dealt. Keep selections, CPU
      // timers and decision tokens intact while choosing the series length.
      rounds=cmd.rounds
      changed()
    }else if(cmd.op==='again'&&game.phase==='over'){
      if(cmd.rounds!==undefined&&!validRounds(cmd.rounds))return
      deal(handNo===rounds?cmd.rounds??rounds:undefined)
    }else if(cmd.op==='finish'&&ids.length===1&&game.players[0].won){
      // Only the remaining CPUs play out their normal decisions, without
      // inter-turn delays. A human opponent can never be skipped.
      for(let n=0;n<256&&game.phase!=='over';n++){
        const i=tokens.findIndex((token,i)=>!!token&&bots[i])
        if(i<0)break
        const a=bot(view(game,i))
        if(!a||!play(i,a))break
      }
      notify()
    }else if(cmd.op==='like')like(0,cmd.seat)
    else if(cmd.op==='action'&&play(0,cmd.action))notify()
  }
  function move(id:number,raw:unknown){
    const i=ids.indexOf(id)
    if(!game||i<=0||bots[i]||!object(raw)||raw.session!==session)return false
    if('like' in raw)return like(i,raw.like)
    if(!tokens[i]||raw.token!==tokens[i]||!object(raw.action))return false
    // act validates both the shape and legality, using the link's seat.
    if(!play(i,raw.action))return false
    notify()
    return true
  }
  function online(id:number,connected:boolean){
    const i=ids.indexOf(id)
    if(!game||i<=0||bots[i]!==connected)return
    bots[i]=!connected
    advance(i)
    notify()
  }
  return {get active(){return !!game},get seq(){return seq},
    state:(reason='')=>state(frame(0),true,reason),frame,command,start,move,online,reset}
}

// Guests receive the latest complete public table plus their private hand.
// Missing a packet requires no history. A heartbeat can repair either direction.
export function createMahjongGuest(){
  let latest:Frame={seq:0,session:0}
  let pending:Move|undefined,retries=0
  const pendingLikes=new Map<number,number>()
  function reset(){
    latest={seq:0,session:0}
    pending=undefined
    retries=0
    pendingLikes.clear()
  }
  function receive(raw:unknown,self?:number){
    if(!object(raw))return false
    const {seq,session,seat}=raw as Frame
    if(!Number.isSafeInteger(seq)||seq<=latest.seq||!Number.isSafeInteger(session)||
        session<1||session<latest.session||session>seq)return false
    if(seat!==undefined){
      if(!object(seat)||!isView(seat.view)||seat.view.me===0||
        !Number.isSafeInteger(seat.token)||seat.token<0||seat.token>seq||
        !!seat.token!==!!seat.view.actions.length||
        !Array.isArray(seat.names)||seat.names.length!==4||
        !Array.isArray(seat.bots)||seat.bots.length!==4||
        seat.bots[0]||seat.bots[seat.view.me]||
        !validSeries(seat)||seat.handNo>session||seat.view.dealer!==(seat.handNo-1)%4||
        self!==undefined&&seat.ids[seat.view.me]!==self)return false
    }
    for(const to of pendingLikes.keys()){
      if(session!==latest.session||!seat||seat.bots[to]||(seat.liked??0)&(1<<to))pendingLikes.delete(to)
    }
    latest={seq,session,seat}
    if(pending&&(pending.session!==session||pending.token!==seat?.token))pending=undefined
    return true
  }
  function submit(action:Action){
    const {session,seat}=latest
    // Keep the first tap and its payload until acknowledged. A second tap
    // must never replace a legal move while a relay is retrying it.
    if(!seat?.token||pending)return
    pending={session,token:seat.token,action}
    retries=2
    return pending
  }
  function like(to:number){
    const {session,seat}=latest
    if(seat?.liked===undefined||!Number.isInteger(to)||to<0||to>=4||seat.bots[to]||
       seat.view.me===to||seat.liked&(1<<to)||pendingLikes.has(to))return
    pendingLikes.set(to,2)
    return {session,like:to}
  }
  function retry(){
    if(pending){
      if(retries>0){retries--;return pending}
      pending=undefined
    }
    for(const [to,left] of pendingLikes){
      // Rotate targets so one delayed echo never holds up the others.
      pendingLikes.delete(to)
      if(!left)continue
      pendingLikes.set(to,left-1)
      return {session:latest.session,like:to}
    }
  }
  return {get active(){return !!latest.seat},get seq(){return latest.seq},
    get waiting(){return !!pending||pendingLikes.size>0},
    state:(reason:string)=>({...state(latest,false,reason),pending:!!pending}),receive,submit,like,retry,reset}
}

export function createSolo(name:string,changed:(s:MahjongState)=>void){
  let disposed=false
  const table=createMahjongTable(()=>changed(table.state()))
  function command(cmd:MahjongCommand){
    if(disposed)return
    if(cmd.op==='start')table.start([{id:0,name:cleanName(name)||'我',supported:true,inRoom:true,online:true}],cmd.rounds)
    else table.command(cmd)
  }
  return {command,dispose(){disposed=true;table.reset()}}
}
