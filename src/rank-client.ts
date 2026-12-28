import {vehicles,type CourseId} from './catalog'
import {social} from './social'
import {cleanName,object} from './net-protocol'
import {weeklyCar,weeklyChallenge,type RankBoard,type RankEntry,type RankKind} from './rank'
import {replayGhost} from './rank-replay'
import type {Handling} from './drive'

type Scope={course:CourseId,kind:RankKind,week?:number}
export type RankedLap=Scope & {car:number,profile:Handling,time:number,tape:string}
const unavailable='榜单数据异常，请刷新后重试'
const expired='本周挑战已结束，请返回查看新挑战'
const errors:Record<string,string>={
  invalid:'未通过单圈复算，请重新挑战',expired,missing:'目标已更新或撤下，请刷新榜单',
  busy:'榜单更新中，请稍后重试',rate:'操作太频繁，请稍后再试',quota:'免费额度已用尽，请稍后再试',
  full:'当前榜单已满，请稍后再试'
}
function entry(v:unknown,scope:Scope):RankEntry{
  if(!object(v)||typeof v.uid!=='string'||!/^[1-9]\d{7}$/.test(v.uid)||!cleanName(v.name)||
    typeof v.car!=='number'||!vehicles.some(c=>c.id===v.car)||typeof v.rank!=='number'||!Number.isSafeInteger(v.rank)||v.rank<1||
    typeof v.avatar!=='number'||!Number.isInteger(v.avatar)||v.avatar<0||v.avatar>=6||
    typeof v.time!=='number'||!(v.time>0&&v.time<=600)||typeof v.ghost!=='boolean'||
    (v.profile!=='deep'&&v.profile!=='sport'&&v.profile!=='assist')||
    (scope.kind==='assist')!==(v.profile==='assist')||scope.week!==undefined&&(weeklyCar(scope.week)!==v.car||v.profile!=='deep'))throw Error(unavailable)
  return {uid:v.uid,name:cleanName(v.name),avatar:v.avatar,car:v.car,profile:v.profile,rank:v.rank,time:v.time,ghost:v.ghost}
}
function parseBoard(raw:Record<string,unknown>,scope:Scope):RankBoard{
  if(raw.course!==scope.course||raw.kind!==scope.kind||scope.week!==undefined&&raw.week!==scope.week||
    typeof raw.serverTime!=='number'||!Array.isArray(raw.rows)||raw.rows.length>50||
    !Array.isArray(raw.friends)||raw.friends.length>33)throw Error(unavailable)
  const row=(v:unknown)=>entry(v,scope)
  return {...scope,serverTime:raw.serverTime,rows:raw.rows.map(row),friends:raw.friends.map(row),
    me:raw.me?row(raw.me):undefined,above:raw.above?row(raw.above):undefined,
    previous:raw.previous?row(raw.previous):undefined,improved:raw.improved===true}
}

// A file:// build has no driver service. Keep one local ghost for each
// category, replacing the weekly slot in place. Never promote it online.
function slot(s:Scope){return 'lumen.rank.v1.'+(s.kind==='weekly'?'weekly':s.course+'.'+s.kind)}
function practice(s:Scope){
  let raw
  try{raw=JSON.parse(localStorage.getItem(slot(s))||'null')}catch{return}
  if(!object(raw)||raw.week!==s.week||raw.course!==s.course||typeof raw.tape!=='string'||raw.tape.length>12000)return
  try{return {me:entry(raw.me,s),tape:raw.tape}}catch{return}
}
function offline(s:Scope,lap?:RankedLap):RankBoard{
  const previous=practice(s)?.me
  let me=previous
  if(lap&&(!me||lap.time<me.time)){
    const {avatar,name}=social.state.me
    me={uid:'10000000',name,avatar,car:lap.car,profile:lap.profile,time:lap.time,rank:1,ghost:true}
    try{localStorage.setItem(slot(s),JSON.stringify({course:s.course,week:s.week,me,tape:lap.tape}))}
    catch{throw Error('本机存储不可用，未保存这圈成绩')}
  }
  const rows=me?[me]:[]
  return {...s,rows,friends:rows,serverTime:Date.now(),me,previous,improved:!!lap&&previous!==me}
}

export function createRankClient(){
  const cache=new Map<string,{board:RankBoard,until:number,identity:string}>()
  let offset=0,revision=0
  const weekly=()=>weeklyChallenge(Date.now()+offset)
  const identity=()=>{
    const {me,friends,blocked}=social.state
    return JSON.stringify([me.uid,me.name,me.avatar,friends.map(p=>p.uid),blocked.map(p=>p.uid)])
  }
  function scope(course:CourseId,kind:RankKind):Scope{
    if(kind!=='weekly')return {course,kind}
    const current=weekly()
    if(current.course!==course)throw Error(expired)
    return {course,kind,week:current.week}
  }
  async function request(s:Scope,data:Record<string,unknown>){
    const raw=await social.rankRequest({...s,...data})
    if(!object(raw))throw Error(unavailable)
    if(typeof raw.serverTime==='number'&&Number.isSafeInteger(raw.serverTime))offset=raw.serverTime-Date.now()
    if(typeof raw.error==='string')throw Error(errors[raw.error]||unavailable)
    return raw
  }
  async function load(course:CourseId,kind:RankKind,force=false){
    const s=scope(course,kind)
    if(!social.state.available)return offline(s)
    const id=slot(s),cached=cache.get(id)
    if(!force&&cached&&cached.until>Date.now()&&s.week===cached.board.week&&cached.identity===identity())return cached.board
    const token=++revision
    const board=parseBoard(await request(s,{action:'list'}),s)
    if(token===revision)cache.set(id,{board,until:Date.now()+30000,identity:identity()})
    return board
  }
  async function ghost(s:Scope,rival:RankEntry){
    const raw=social.state.available?await request(s,{action:'ghost',target:rival.uid}):undefined
    const target=raw?entry(raw.entry,s):rival
    const tape=raw?raw.tape:practice(s)?.tape
    const ghost=typeof tape==='string'?replayGhost(s.course,target.car,target.profile,tape):null
    if(!ghost||target.uid!==rival.uid||Math.abs(ghost.time-target.time)>.01||rival.time!==target.time)
      throw Error('幽灵已更新或不可用，请刷新榜单')
    return ghost
  }
  async function remove(course:CourseId,kind:RankKind){
    const s=scope(course,kind)
    revision++
    cache.delete(slot(s))
    if(social.state.available)return parseBoard(await request(s,{action:'remove'}),s)
    try{localStorage.removeItem(slot(s))}catch{throw Error('本机存储不可用，无法移除成绩')}
    return offline(s)
  }
  async function submit(lap:RankedLap,initial:RankBoard){
    const {course,kind,week,car,profile,tape}=lap,s={course,kind,week}
    if(week!==undefined&&week!==weekly().week)throw Error(expired)
    if(!social.state.available)return offline(s,lap)
    // A slower lap cannot improve our time. Refresh the standings without
    // sending any inputs or using the server's simulation/write budget.
    const skip=(me?:RankEntry)=>me&&(me.time<lap.time||me.time===lap.time&&(me.ghost||me.rank>10))
    if(skip(initial.me)){
      const board=await load(course,kind,true)
      if(skip(board.me))return {...board,previous:board.me,improved:false}
    }
    revision++
    cache.delete(slot(s))
    return parseBoard(await request(s,{action:'submit',car,profile,tape}),s)
  }
  return {load,weekly,ghost,remove,submit}
}
