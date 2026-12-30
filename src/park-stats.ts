import type {Board} from './gomoku.ts'
import type {MahjongState} from './room-mahjong.ts'

type Game='mahjong'|'gomoku'
type Seat={id:number,name:string,uid?:string,avatar?:number,car?:number}
type Room={players:Seat[],self:number,table:{board?:Board},mahjong:Pick<MahjongState,'view'|'ids'|'bots'|'session'>}
type Sink={
  activity:(game?:Game)=>void
  notePlayers:(players:readonly Seat[])=>void
  played:(game:Game,won:boolean)=>void
}

// Snapshots also arrive on pings, likes and reconnects. Board and hand IDs
// are local to a room, and spectators must never gain a game or a win.
export function trackActivities(sink:Sink){
  const seen=new Set<string>()
  let current:Game|undefined,last='',hand=-1,board=-1
  function activity(next?:Game){
    if(current===next)return
    current=next
    sink.activity(next)
  }
  return (s?:Room)=>{
    if(!s){
      activity()
      seen.clear()
      last=''
      hand=board=-1
      return
    }
    const {players,self}=s
    const {view,ids,bots,session}=s.mahjong
    const b=s.table.board
    function remember(game:Game,id:number,seats:number[]){
      const key=game+id
      if(last!==key){seen.clear();last=key}
      // Player IDs can arrive after the first hand or move. Only insert
      // each newly identified opponent once, even across partial rosters.
      const fresh=players.filter(p=>p.id!==self&&seats.includes(p.id)&&p.uid&&!seen.has(p.uid))
      if(fresh.length){
        fresh.forEach(p=>seen.add(p.uid!))
        sink.notePlayers(fresh)
      }
    }
    if(view&&ids[view.me]===s.self&&!bots[view.me]){
      const over=view.phase==='over'
      remember('mahjong',session,ids.filter((_,i)=>!bots[i]))
      if(over&&session!==hand){
        hand=session
        sink.played('mahjong',view.players[view.me].won)
      }
      activity(over?undefined:'mahjong')
    }else if(b&&b.status!=='offer'&&(b.black===s.self||b.white===s.self)){
      remember('gomoku',b.id,[b.black,b.white])
      if(b.status!=='playing'&&board!==b.id){
        board=b.id
        sink.played('gomoku',b.winner===s.self)
      }
      activity(b.status==='playing'?'gomoku':undefined)
    }else activity()
  }
}
