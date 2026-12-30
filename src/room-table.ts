import type {VoteAction} from './room-vote.ts'
import {offer,parseBoard,play,type Board,type BoardAction} from './gomoku.ts'

// Only the room owner advances this state. No clocks, usernames or arbitrary
// client data are reflected to the rest of the room.
export type TableState={seq:number,board?:Board,again?:number}
export type TableAction=VoteAction|BoardAction|{op:'invite',seat:number}
export const atTable=(b:Board,seat:number)=>seat===b.black||seat===b.white

export function createTable(){
  let state:TableState={seq:0}
  let deadline=0
  function reset(){state={seq:0};deadline=0}
  function close(){
    state={seq:state.seq+1}
    deadline=0
  }
  function expire(now:number){
    if(!deadline||deadline>now)return false
    close()
    return true
  }
  function leave(seat:number){
    if(!state.board||!atTable(state.board,seat))return false
    close()
    return true
  }
  function invite(seat:number,now:number){
    if(state.board||!Number.isInteger(seat)||seat<1||seat>5)return false
    const seq=state.seq+1
    state={seq,board:offer(seq,0,seat)}
    deadline=now+30000
    return true
  }
  function act(seat:number,id:unknown,action:unknown){
    const {board,again}=state
    if(!board||board.id!==id||!atTable(board,seat))return false
    const result=play(board,seat,action)
    if(result===undefined)return false
    const seq=state.seq+1
    if(result===null)close()
    else if(result.id!==board.id&&again===undefined)state={seq,board,again:seat}
    else if(result.id!==board.id&&again===seat)return false
    else{
      state={seq,board:result}
      deadline=0
    }
    return true
  }
  // A monotonic sequence protects against earlier moves, invitations and
  // results arriving after a rematch or a return to racing.
  function receive(raw:unknown){
    if(!raw||typeof raw!=='object')return false
    const {seq,board,again}=raw as TableState
    if(!Number.isSafeInteger(seq)||seq<=state.seq)return false
    if(board===undefined){state={seq};return true}
    const parsed=parseBoard(board)
    if(!parsed||parsed.id>seq||!atTable(parsed,0))return false
    if(again!==undefined&&(!atTable(parsed,again)||parsed.status==='playing'||parsed.status==='offer'))return false
    state={seq,board:parsed,again}
    return true
  }
  return {get state(){return state},reset,expire,leave,invite,act,receive}
}

// A slow relay can take longer than one ping interval. Accept recent
// replies, but never fan repeated replies into multiple full snapshots.
export function shouldRepair(sent:number,latest:number,lastRepair:number|undefined,now:number){
  return sent>=now-18_000&&sent<=latest&&now-(lastRepair??-Infinity)>=1500
}
