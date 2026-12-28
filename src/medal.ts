import type {CourseId} from './catalog.ts'
import type {Handling} from './drive.ts'
import type {RankBoard,RankEntry} from './rank.ts'

export type MedalKind='manual'|'assist'
export type MedalTier=0|1|2|3
export type OfficialRun={car:number,profile:Handling,time:number,tape:string}
export const medalLabels=['铜牌','银牌','金牌','白金'] as const

// Judge the same hundredths that the driver sees, including a tie.
// The online leaderboard still compares unrounded fractional seconds.
export const medalTicks=(time:number)=>Math.floor(time*100)
export function medalTime(time:number){
  const ticks=medalTicks(time)
  const two=(n:number)=>String(n).padStart(2,'0')
  return two(Math.floor(ticks/6000))+':'+two(Math.floor(ticks/100)%60)+'.'+two(ticks%100)
}
export function earned(runs:readonly OfficialRun[],time?:number):MedalTier|undefined{
  if(time===undefined||!Number.isFinite(time)||time<=0)return
  for(const tier of [3,2,1,0] as const){
    if(medalTicks(time)<=medalTicks(runs[tier].time))return tier
  }
}
export function nextTier(runs:readonly OfficialRun[],time?:number):MedalTier{
  const tier=earned(runs,time)
  return tier===undefined?0:tier===3?3:(tier+1) as MedalTier
}
export type MedalActions={
  best(course:CourseId,kind:MedalKind):number|undefined
  start(course:CourseId,kind:MedalKind,tier:MedalTier):Promise<void>
  leave():void
}
export type MedalContext={course:CourseId,kind:MedalKind,best:number,board?:RankBoard}
export type MedalResult=MedalContext & {car:number,time:number,previous?:number,tier:MedalTier,saved:boolean,rival?:RankEntry}
export type MedalResultActions={
  load(course:CourseId,kind:MedalKind):Promise<RankBoard|undefined>
  start(course:CourseId,kind:MedalKind,target:MedalTier|RankEntry):Promise<void>
  back():void
}
