import assert from 'node:assert/strict'
import test from 'node:test'
import {challenges,difference,medalProgress} from '../src/recommend.ts'
import type {MedalContext,MedalResult,OfficialRun} from '../src/medal.ts'
import type {RankBoard,RankEntry} from '../src/rank.ts'

const runs:OfficialRun[]=[60,54,50,48].map(time=>({car:7,profile:'deep',time,tape:''}))
const racer=(n:number,time:number,extras:Partial<RankEntry>={}):RankEntry=>({
  uid:String(n+10000000),name:'车手'+n,avatar:3,profile:'deep',time,rank:n,ghost:true,car:7,...extras
})
const makeBoard=(rows:RankEntry[]):RankBoard=>({course:'bridge',kind:'manual',serverTime:0,friends:[],rows})
const context:MedalContext={kind:'manual',course:'bridge',best:50}
const finish:MedalResult={...context,best:49.86,time:49.86,previous:50.68,car:62,tier:2,saved:true}

test('suggestions prefer a manageable improvement, include near rivals and leave the board intact',()=>{
  const far=racer(1,47.99),edge=racer(2,48),mid=racer(3,48.7),close=racer(4,49.5)
  const near=racer(5,49.82,{profile:'sport'}),tied=racer(6,50),slow=racer(7,50.01)
  const rows=[far,edge,mid,close,near,tied,slow],board=makeBoard(rows)
  const frozen=structuredClone(board)
  assert.deepEqual(challenges({...context,board},runs),[close,mid,edge,near,3])
  assert.deepEqual(board,frozen)
})

test('suggestions only expose other reachable drivers with available ghosts in the right group',()=>{
  const mine=racer(1,49),self=racer(2,49.03),blocked=racer(3,49.2)
  const assist=racer(4,49.3,{profile:'assist'}),none=racer(5,49.4,{ghost:false})
  const other=racer(6,49.6),friend=racer(7,49.7)
  const board={...makeBoard([mine,self,blocked,assist,none,other]),me:mine,friends:[other,friend],above:other}
  assert.deepEqual(challenges({...context,board},runs,self.uid,[blocked.uid]),[friend,other,3])
  assert.deepEqual(challenges({...context,board},runs,self.uid,[blocked.uid,other.uid]),[friend,3])
  const auxiliary={...context,kind:'assist' as const,board:{...board,kind:'assist' as const}}
  assert.deepEqual(challenges(auxiliary,runs),[assist,3])
  for(const mismatched of [{...board,course:'cape' as const},auxiliary.board,{...board,kind:'weekly' as const}]){
    assert.deepEqual(challenges({...context,board:mismatched},runs),[3])
  }
})

test('offline or sparse boards provide the next official tier, with a replay option after platinum',()=>{
  for(const [best,tier] of [[0,0],[61,0],[58,1],[50.68,2],[49.86,3],[48,3],[46,3]]){
    assert.deepEqual(challenges({...context,best},runs),[tier])
    assert.deepEqual(challenges({...context,best,board:makeBoard([])},runs),[tier])
  }
  assert.deepEqual(challenges({...context,best:50.68,board:makeBoard([racer(1,48)])},runs),[2])
  const night=racer(1,49.35)
  assert.deepEqual(challenges({...finish,board:makeBoard([night])},runs),[night,3])
})

test('settlement celebrates only newly earned awards and keeps progress tied to the best lap',()=>{
  assert.deepEqual(medalProgress(finish,runs),{
    achieved:2,first:true,heading:'首获金牌',delta:'快了 0.82 秒',next:3,gap:'距白金 1.86 秒'
  })
  const slower=medalProgress({...finish,time:68,previous:49.86},runs)
  assert.equal(slower.first,false)
  assert.equal(slower.achieved,undefined)
  assert.equal(slower.delta,'个人最佳 00:49.86')
  assert.equal(slower.gap,'距白金 1.86 秒')
  assert.equal(medalProgress({...finish,time:50.006,best:50.006},runs).heading,'首获金牌')
  assert.equal(medalProgress({...finish,previous:49.86},runs).delta,'追平个人纪录')
  assert.equal(medalProgress({...finish,time:47,best:47},runs).gap,'已获最高奖牌')
  assert.equal(medalProgress({...finish,time:62,best:62,previous:undefined},runs).gap,'距铜牌 2.00 秒')
  assert.equal(difference(49.861,49.86),'不足 0.01 秒')
  assert.equal(difference(49.86,49.86),'同分')
})
