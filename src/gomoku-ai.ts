import type {Board} from './gomoku.ts'

export type Level='easy'|'standard'|'hard'
const side=15,area=side*side,centre=112
const axes=[[1,0],[0,1],[1,1],[-1,1]]

type Span={start:number,step:number,axis:number,canExtend:boolean}
const spans:Span[]=[]
function prepare(){
  // All 572 ways to make five. The optional sixth point distinguishes
  // an open three from a shape pinned to an edge or an enemy stone.
  const inside=(n:number)=>n>=0&&n<side
  for(const [i,[dx,dy]] of axes.entries()){
    for(let y=0;y<side;y++)for(let x=0;x<side;x++){
      if(!inside(x+4*dx)||!inside(y+4*dy))continue
      spans.push({start:y*side+x,step:dy*side+dx,axis:1<<i,
        canExtend:inside(x+5*dx)&&inside(y+5*dy)})
    }
  }
}

type Shape={value:number,threes:number,fours:number,reply:number,fork:boolean,win:boolean}
const blank=():Shape=>({value:0,threes:0,fours:0,reply:-1,fork:false,win:false})
function shapes(grid:Uint8Array){
  const sides=[[],Array.from({length:area},blank),Array.from({length:area},blank)]
  for(const {start,step,axis,canExtend} of spans){
    let owner=0,count=0,gap=-1,other=-1
    for(let i=0,p=start;i<5;i++,p+=step){
      const stone=grid[p]
      if(!stone){other=gap;gap=p;continue}
      if(owner&&stone!==owner){count=0;break}
      owner=stone
      count++
    }
    if(!count)continue
    const scores=sides[owner]
    if(count===4){scores[gap].win=true;continue}
    const open=count===2&&!grid[start]&&canExtend&&!grid[start+5*step]
    for(let i=0,p=start;i<5;i++,p+=step){
      if(grid[p])continue
      const shape=scores[p]
      shape.value+=count===1?2:count===2?10:20
      if(open&&i>0)shape.threes|=axis
      if(count===3){
        // A move may give several overlapping fours with the same gap.
        // Only distinct winning replies are impossible to cover at once.
        const target=p===gap?other:gap
        if(shape.reply>=0&&shape.reply!==target)shape.fork=true
        shape.reply=target
        shape.fours|=axis
      }
    }
  }
  return sides
}

function threat(s:Shape){
  if(s.win)return 1_000_000
  if(s.fork)return 100_000
  if(s.reply>=0)return (s.threes&~s.fours)?12_000:1_500
  if(s.threes&(s.threes-1))return 8_000
  return s.threes?800:0
}
function distance(p:number){return Math.max(Math.abs(p%side-7),Math.abs(Math.floor(p/side)-7))}

type Move={cell:number,score:number,attack:Shape,defence:Shape}
function candidates(grid:Uint8Array,side:number){
  const scores=shapes(grid),moves:Move[]=[]
  for(let cell=0;cell<area;cell++)if(!grid[cell]){
    const attack=scores[side][cell],defence=scores[3-side][cell]
    const score=threat(attack)+attack.value+.9*(threat(defence)+defence.value)-distance(cell)
    moves.push({cell,score,attack,defence})
  }
  return moves.sort((a,b)=>b.score-a.score)
}

// Search only sequences of fours: each move has exactly one legal reply
// that can avert defeat. Once a fork is found the sequence is decisive.
function winningMove(grid:Uint8Array,side:number,moves:Move[],depth:number,budget:{left:number}):Move|undefined{
  const forced=moves.find(m=>m.defence.win)
  if(forced&&moves.some(m=>m!==forced&&m.defence.win))return
  const attempts=forced?[forced]:moves
  const fork=attempts.find(m=>m.attack.fork)
  if(fork)return fork
  if(!depth)return
  for(const m of attempts){
    const reply=m.attack.reply
    if(reply<0)continue
    if(--budget.left<0)return
    grid[m.cell]=side
    grid[reply]=3-side
    const continuation=winningMove(grid,side,candidates(grid,side),depth-1,budget)
    grid[m.cell]=grid[reply]=0
    if(continuation)return m
  }
}

export function chooseMove(board:Board,level:Level,random:()=>number=Math.random):number|undefined{
  if(board.status!=='playing'||board.moves.length>=area)return
  const grid=new Uint8Array(area)
  for(const [i,p] of board.moves.entries()){
    if(!Number.isInteger(p)||p<0||p>=area||grid[p])return
    grid[p]=1+i%2
  }
  const pick=(n:number)=>Math.max(0,Math.min(n-1,Math.floor(random()*n)||0))
  if(!board.moves.length)return level==='easy'?[centre,111,113,97,127][pick(5)]:centre
  if(!spans.length)prepare()
  const side=1+board.moves.length%2
  const moves=candidates(grid,side)
  const best=moves[0]
  const forced=moves.find(m=>m.attack.win)??moves.find(m=>m.defence.win)??moves.find(m=>m.attack.fork)
  if(forced)return forced.cell
  if(board.moves.length===1||level==='easy'){
    const near=moves.slice(0,level==='easy'?6:4)
    return near[pick(near.length)].cell
  }
  if(level==='standard'){
    // In a quiet opening, a few nearly equal plans keep practice varied.
    if(board.moves.length>6||best.score>=700)return best.cell
    const near=moves.slice(0,4).filter(m=>m.score>=best.score-4)
    return near[pick(near.length)].cell
  }
  // Bound each side independently to 16 positions and four forced pairs.
  const attack=winningMove(grid,side,moves,4,{left:16})
  if(attack)return attack.cell
  const defence=winningMove(grid,3-side,candidates(grid,3-side),4,{left:16})
  return defence?.cell??best.cell
}
