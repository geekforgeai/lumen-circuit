import type {CourseId} from './catalog.ts'
import {object,validRace} from './net-protocol.ts'

export type Choice={game:'race'}|{game:'gomoku',seat:number}|{game:'mahjong',rounds:4|8}
type Ballot={id:number,by:number,choice:Choice,yes:number[],until:number}
export type VoteState={
  seq:number,eligible:boolean,manager?:number,active?:Ballot,
  reason?:'declined'|'timeout'|'changed'
}
type Request={op:'propose',choice:Choice}|{op:'answer',id:number,yes:boolean}|
  {op:'delegate',seat:number}|{op:'config',course:CourseId,laps:number}|
  {op:'start'}|{op:'tiles',rounds:4|8}
export type VoteAction={op:'vote',request:Request}
type Seat={id:number,online:boolean}
const duration=15_000
const idle=():VoteState=>({seq:0,eligible:false})

function choiceOf(x:unknown,ids:number[]):Choice|undefined{
  if(!object(x))return
  if(x.game==='race')return {game:'race'}
  if(x.game==='gomoku'&&typeof x.seat==='number'&&x.seat>0&&ids.includes(x.seat))
    return {game:'gomoku',seat:x.seat}
  if(x.game==='mahjong'&&ids.length<=4&&(x.rounds===4||x.rounds===8))
    return {game:'mahjong',rounds:x.rounds}
}

// The host owns both the deadline and the electorate. Votes and management
// rights are attached to admitted seats, never to names or client-supplied IDs.
export function createRoomVote(){
  let state=idle(),ids:number[]=[]
  function reset(){state=idle();ids=[]}
  function commit(patch:Partial<VoteState>){
    state={...state,reason:undefined,...patch,seq:state.seq+1}
  }
  function sync(seats:Seat[],supported:(id:number)=>boolean,inRoom:(id:number)=>boolean){
    const next=seats.map(s=>s.id)
    const eligible=next.length>1&&seats.every(s=>s.online&&(!s.id||supported(s.id)&&inRoom(s.id)))
    const manager=state.manager&&seats.some(s=>s.id===state.manager&&s.online&&supported(s.id))?state.manager:undefined
    if(eligible===state.eligible&&manager===state.manager&&ids.join()===next.join())return
    ids=next
    commit({eligible,manager,active:undefined,reason:state.active?'changed':state.reason})
  }
  function expire(time:number){
    if(!state.active||state.active.until>time)return false
    commit({active:undefined,reason:'timeout'})
    return true
  }
  function request(seat:number,seq:unknown,x:unknown,time:number):Choice|undefined{
    if(expire(time)||!ids.includes(seat)||!object(x))return
    const a=state.active
    if(a){
      // Other players may have voted concurrently. Check the immutable vote
      // ID here, not the snapshot sequence, to accept simultaneous replies.
      if(x.op!=='answer'||x.id!==a.id||typeof x.yes!=='boolean')return
      if(!x.yes){commit({active:undefined,reason:'declined'});return}
      if(a.yes.includes(seat))return
      const yes=[...a.yes,seat]
      if(yes.length===ids.length){commit({active:undefined});return a.choice}
      commit({active:{...a,yes}})
      return
    }
    if(seq!==state.seq)return
    if(x.op==='delegate'&&seat===0&&typeof x.seat==='number'&&ids.includes(x.seat)&&(!x.seat||state.eligible)){
      commit({manager:x.seat||undefined})
    }else if(x.op==='propose'&&state.eligible){
      const choice=choiceOf(x.choice,ids)
      if(choice)commit({active:{id:state.seq+1,by:seat,choice,yes:[seat],until:time+duration}})
    }
  }
  // Delegation never changes the transport host, either board's owner,
  // another driver's ready flag or the right to accept an invitation.
  function managed(seat:number,seq:unknown,x:unknown){
    if(!seat||seat!==state.manager||state.active||seq!==state.seq||!state.eligible||!object(x))return
    if(x.op==='config'&&validRace(x.course,x.laps))
      return {op:'config',course:x.course as CourseId,laps:Number(x.laps)} as const
    if(x.op==='tiles'&&ids.length<=4&&(x.rounds===4||x.rounds===8))return {op:'tiles',rounds:x.rounds} as const
    if(x.op==='start')return {op:'start'} as const
  }
  // A periodic lobby snapshot doubles as a repair packet. Monotonic clocks
  // differ across devices, so only remaining milliseconds cross the wire.
  function frame(time:number){
    const a=state.active
    return {...state,active:a&&{...a,until:Math.max(0,Math.ceil(a.until-time))}}
  }
  function stale(raw:unknown){
    return object(raw)&&typeof raw.seq==='number'&&raw.seq<state.seq
  }
  function receive(raw:unknown,seats:Seat[],time:number){
    if(!object(raw)||typeof raw.seq!=='number'||!Number.isSafeInteger(raw.seq)||raw.seq<=state.seq||
       typeof raw.eligible!=='boolean')return false
    const {seq,eligible,manager,reason}=raw
    if(eligible&&(seats.length<2||seats.some(s=>!s.online)))return false
    if(manager!==undefined&&(typeof manager!=='number'||!manager||!seats.some(s=>s.id===manager&&s.online)))return false
    if(reason!==undefined&&reason!=='declined'&&reason!=='changed'&&reason!=='timeout')return false
    let active:Ballot|undefined
    if(raw.active!==undefined){
      if(!object(raw.active)||!eligible||reason)return false
      const {id,by,until,yes}=raw.active,next=seats.map(s=>s.id)
      const choice=choiceOf(raw.active.choice,next)
      if(!choice||typeof id!=='number'||!Number.isInteger(id)||id<1||id>seq||
        typeof by!=='number'||!next.includes(by)||typeof until!=='number'||!Number.isInteger(until)||until<0||until>duration||
        !Array.isArray(yes)||yes.length>=next.length||new Set(yes).size!==yes.length||!yes.includes(by)||!yes.every(v=>next.includes(v)))return false
      const expires=time+until
      active={id,by,choice,yes:[...yes],until:state.active?.id===id?Math.min(expires,state.active.until):expires}
    }
    state={seq,eligible,manager,reason,active}
    return true
  }
  return {get state(){return state},reset,sync,expire,request,managed,frame,receive,stale}
}
