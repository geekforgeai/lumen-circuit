import {earned,medalLabels,medalTicks,medalTime,nextTier,type MedalContext,type MedalResult,type MedalTier,type OfficialRun} from './medal.ts'
import type {RankEntry} from './rank.ts'

export type Challenge=RankEntry|MedalTier

// Public rankings use exact times, medals use visible hundredths.
export function challenges({board,course,kind,best}:MedalContext,runs:readonly OfficialRun[],self='',blocked:readonly string[]=[]):Challenge[]{
  const official=nextTier(runs,best)
  if(!board||board.kind!==kind||board.course!==course||!(best>0&&Number.isFinite(best)))return [official]
  const seen=new Set([...blocked,self,board.me?.uid])
  const rivals:RankEntry[]=[]
  const pool=[...board.rows,...board.friends,board.above]
  for(const row of pool){
    if(!row?.ghost||seen.has(row.uid)||!(row.time>0&&row.time<best)||best-row.time>2)continue
    if(kind==='assist'?row.profile!=='assist':row.profile!=='deep'&&row.profile!=='sport')continue
    seen.add(row.uid)
    rivals.push(row)
  }
  // Prefer a 0.5–2 s improvement, then near ties. Do not reorder the board.
  const near=(p:RankEntry)=>Number(best-p.time<.5)
  rivals.sort((a,b)=>near(a)-near(b)||b.time-a.time||a.rank-b.rank)
  return [...rivals,official]
}

// Use the same hundredths for medals, their next targets and progress.
// Tiny differences in leaderboard times must never read “快 0.00 秒”.
export function difference(a:number,b:number){
  if(a===b)return '同分'
  const ticks=Math.abs(medalTicks(a)-medalTicks(b))
  return ticks?(ticks/100).toFixed(2)+' 秒':'不足 0.01 秒'
}

export function medalProgress(data:MedalResult,runs:readonly OfficialRun[]){
  const {time,best,previous,tier}=data
  const achieved=earned(runs,time)
  const previousTier=earned(runs,previous)
  const next=nextTier(runs,best)
  const first=achieved!==undefined&&(previousTier===undefined||achieved>previousTier)
  const improved=previous!==undefined&&time<previous
  const heading=first?'首获'+medalLabels[achieved]:improved?'刷新个人纪录':
    achieved!==undefined&&achieved>=tier?'挑战完成':'单圈完成'
  const delta=improved?'快了 '+difference(previous,time):!previous?'首次完赛':
    previous===time?'追平个人纪录':'个人最佳 '+medalTime(best)
  const gap=earned(runs,best)===3?'已获最高奖牌':'距'+medalLabels[next]+' '+difference(best,runs[next].time)
  return {achieved,first,heading,delta,next,gap}
}
