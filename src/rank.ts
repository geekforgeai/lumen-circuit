import {tracks,vehicles,type CourseId} from './catalog.ts'
import type {Handling} from './drive.ts'

export type RankKind='manual'|'assist'|'weekly'
export type RankEntry={
  uid:string,name:string,avatar:number,car:number,profile:Handling,time:number,rank:number,ghost:boolean
}
export type RankBoard={
  course:CourseId,kind:RankKind,week?:number,serverTime:number,rows:RankEntry[],friends:RankEntry[],
  me?:RankEntry,above?:RankEntry,improved?:boolean,previous?:RankEntry
}
export type Weekly={course:CourseId,car:number,profile:'deep',week:number,ends:number,now:number}
export type RankActions={
  load(course:CourseId,kind:RankKind,force?:boolean):Promise<RankBoard>
  weekly():Weekly
  start(course:CourseId,kind:RankKind,rival?:RankEntry):Promise<void>
  remove(course:CourseId,kind:RankKind):Promise<RankBoard>
  recommend?(result:RankResult):void
  practice?(course:CourseId,kind:Exclude<RankKind,'weekly'>):void
  leave():void
}
export type RankResult={
  course:CourseId,kind:RankKind,car:number,time:number,rival?:RankEntry,
  board?:RankBoard,error?:string,retry?:()=>Promise<void>
}

// Monday 00:00 in China. The schedule uses integer UTC timestamps in all
// time zones. Freeze the rotation so adding cars never changes a live week.
const first=Date.UTC(2026,11,27,16)
const duration=7*86400000
const circuits:CourseId[]=['bridge','cape','citrus','frost','sakura','port','aurora','bazaar','harbor','skyway','neon','hanami','spine','caldera']
const garage=[62,23,81,39,7,99,88,46,12,53,56,16,35,31,28]
export function weeklyCar(week:number){return garage[(week%garage.length+garage.length)%garage.length]}
export function weeklyChallenge(now:number):Weekly{
  const week=Math.floor((now-first)/duration)
  return {course:circuits[(week%circuits.length+circuits.length)%circuits.length],car:weeklyCar(week),profile:'deep',week,now,ends:first+(week+1)*duration}
}

export function rankCourse(id:CourseId){return tracks.find(t=>t.id===id)!.name}
export function rankCar(id:number){return vehicles.find(v=>v.id===id)!.name+' '+String(id).padStart(2,'0')}
