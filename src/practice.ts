import {offer,parseBoard,play,type Board} from './gomoku.ts'

export type Side='black'|'white'
export const levels=['easy','standard','hard'] as const
export const humanSeat=0,computer=1
export function firstBoard(human:Side,id:number):Board{
  const black=human==='black'?humanSeat:computer
  return {...offer(id,black,1-black),status:'playing'}
}
export function turn(b:Board){
  return b.status==='playing'?(b.moves.length%2?b.white:b.black):undefined
}
export function put(b:Board,seat:number,cell:number){
  return play(b,seat,{op:'move',cell,ply:b.moves.length})??b
}

// Return to the position immediately before the last human move. This
// preserves a computer opening, and also works before its reply arrives.
export function undoAt(b:Board){
  const count=b.moves.length
  if(!count)return -1
  return count-((count%2?b.black:b.white)===humanSeat?1:2)
}
export function undo(b:Board){
  const index=undoAt(b)
  if(index<0)return b
  return parseBoard({...b,id:b.id+1,status:'playing',moves:b.moves.slice(0,index)})??b
}

export function point(cell:number){
  return String.fromCharCode(65+cell%15)+(1+Math.floor(cell/15))
}

// Describe only lines that the suggested intersection actually touches.
// Counting through the point also catches gaps inside a four.
export function explain(b:Board,cell:number){
  if(!b.moves.length)return '从天元开始，向四周展开'
  const stones=new Map(b.moves.map((move,i)=>[move,i%2?b.white:b.black]))
  const rays=[[1,0],[0,1],[1,1],[1,-1]]
  function longest(seat:number){
    function ray(dx:number,dy:number){
      let x=cell%15+dx,y=Math.floor(cell/15)+dy,n=0
      while(x>=0&&x<15&&y>=0&&y<15&&stones.get(y*15+x)===seat){x+=dx;y+=dy;n++}
      return n
    }
    return Math.max(...rays.map(([x,y])=>1+ray(x,y)+ray(-x,-y)))
  }
  const mine=longest(humanSeat),theirs=longest(computer)
  if(mine>=5)return '落在这里就能连成五子'
  if(theirs>=5)return '堵住对方的连五点'
  if(mine===4)return '连成四子，争取先手'
  if(theirs===4)return '阻止对方连成四子'
  if(mine===3)return '把自己的棋子连成一线'
  if(theirs===3)return '阻止对方连成三子'
  return '靠近已有棋子，留出延伸空间'
}
