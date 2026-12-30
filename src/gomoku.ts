export type Board={
  id:number
  black:number
  white:number
  moves:number[]
  status:'offer'|'playing'|'won'|'resigned'|'draw'
  winner?:number
  line?:number[]
}
export type BoardAction={op:'accept'|'decline'|'resign'|'rematch'|'close'}|{op:'move',cell:number,ply:number}

const size=15,area=size*size
const directions=[[1,0],[0,1],[1,1],[1,-1]]
const integer=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)
const validSeat=(n:unknown):n is number=>integer(n)&&n>=0&&n<6
const validCell=(n:unknown):n is number=>integer(n)&&n>=0&&n<area
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)

export function offer(id:number,inviter:number,target:number):Board{
  if(!integer(id)||id<=0||!validSeat(inviter)||!validSeat(target)||inviter===target)
    throw new RangeError('Invalid Gomoku invitation')
  return {id,black:inviter,white:target,moves:[],status:'offer'}
}

// Check both halves of each axis from the last stone. Column bounds stop a
// run at the edge of a row even when the next array index is still in range.
function winningLine(grid:Uint8Array,cell:number){
  const x=cell%size,y=Math.floor(cell/size)
  function count(dx:number,dy:number){
    let i=0,u=x+dx,v=y+dy
    while(u>=0&&v>=0&&u<size&&v<size&&grid[v*size+u]===grid[cell]){
      i++;u+=dx;v+=dy
    }
    return i
  }
  for(const [dx,dy] of directions){
    const back=count(-dx,-dy),length=back+1+count(dx,dy)
    if(length>=5)return Array.from({length},(_,i)=>cell+(i-back)*(dx+dy*size))
  }
}

// Reconstruct the position from at most 225 moves. Both host actions and
// spectator snapshots use the same win, overline and draw rules.
function replay(board:Board,moves:unknown[]):Board|undefined{
  const grid=new Uint8Array(area)
  for(let i=0;i<moves.length;i++){
    const cell=moves[i]
    if(!validCell(cell)||grid[cell])return
    grid[cell]=1+i%2
    board.moves.push(cell)
    const line=winningLine(grid,cell)
    if(line){
      if(i!==moves.length-1)return
      return {...board,status:'won',winner:i%2?board.white:board.black,line}
    }
  }
  return {...board,status:moves.length===area?'draw':'playing'}
}

export function parseBoard(raw:unknown):Board|undefined{
  if(!object(raw))return
  const {id,black,white,status,moves,winner}=raw
  if(!integer(id)||id<=0||!validSeat(black)||!validSeat(white)||black===white||
    !Array.isArray(moves)||moves.length>area)return
  const initial=offer(id,black,white)
  if(status==='offer')return moves.length?undefined:initial
  const board=replay(initial,moves)
  if(!board)return
  if(status==='resigned'&&board.status==='playing'&&(winner===black||winner===white))
    return {...board,status,winner}
  return board.status===status?board:undefined
}

// The link supplies the seat. An invalid action is ignored (undefined),
// whereas a deliberate dismissal returns everyone to the room (null).
export function play(board:Board,seat:number,action:unknown):Board|null|undefined{
  const {black,white,moves,id,status}=board
  if((seat!==black&&seat!==white)||!object(action))return
  const {op,cell,ply}=action
  if(status==='offer'){
    if(seat===white&&op==='accept')return {...board,status:'playing'}
    if(seat===white&&op==='decline'||seat===black&&op==='close')return null
    return
  }
  if(status==='playing'){
    if(op==='resign')return {...board,status:'resigned',winner:seat===black?white:black}
    if(op!=='move'||ply!==moves.length||seat!==(moves.length%2?white:black)||!validCell(cell))return
    return replay(offer(id,black,white),[...moves,cell])
  }
  if(op==='close')return null
  if(op==='rematch'&&id<Number.MAX_SAFE_INTEGER)return {...offer(id+1,white,black),status:'playing'}
}
