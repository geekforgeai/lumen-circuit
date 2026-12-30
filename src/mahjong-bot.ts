import {listening,visible,type Action,type Meld,type Tile,type View} from './mahjong.ts'

const suit=(t:Tile)=>Math.floor(t/9)
const without=(tiles:Tile[],t:Tile,n=1)=>{
  const copy=tiles.slice()
  while(n-->0)copy.splice(copy.indexOf(t),1)
  return copy
}
function count(tiles:Tile[]){
  const c:number[]=Array(27).fill(0)
  for(const t of tiles)c[t]++
  return c
}

// For each number of complete sets and availability of a pair, retain the
// most two-tile groups. A pair can be used as the eyes or as a partial pung.
// Cache just the suit fragments seen during this decision.
type Part={sets:number,pair:boolean,groups:number}
function parts(c:number[],cache:Map<string,Part[]>):Part[]{
  const i=c.findIndex(n=>n>0)
  if(i<0)return [{sets:0,pair:false,groups:0}]
  const key=c.join('')
  const saved=cache.get(key)
  if(saved)return saved
  c[i]--
  const best:Part[]=[]
  function take(j=-1,k=-1){
    if(j>=0&&!c[j])return
    if(j>=0)c[j]--
    if(k<0||c[k]){
      if(k>=0)c[k]--
      for(const p of parts(c,cache)){
        const sets=p.sets+Number(k>=0)
        const pair=p.pair||(j===i&&k<0)
        const groups=p.groups+Number(j>=0&&k<0)
        const slot=sets*2+Number(pair)
        if(!best[slot]||groups>best[slot].groups)best[slot]={sets,pair,groups}
      }
      if(k>=0)c[k]++
    }
    if(j>=0)c[j]++
  }
  take();take(i,i);take(i+1,i+2);take(i);take(i+1);take(i+2)
  c[i]++
  const result=best.filter(Boolean)
  cache.set(key,result)
  return result
}

// Number of improvements needed to reach a ready hand. Quads count as two
// pairs in Sichuan seven pairs. Never count the declared missing suit.
function distance(c:number[],open:number,missing:number,cache:Map<string,Part[]>){
  const a=missing===0?9:0,b=missing===2?9:18
  const left=parts(c.slice(a,a+9),cache),right=parts(c.slice(b,b+9),cache)
  let best=open?8:6-c.reduce((n,x,t)=>n+(suit(t)===missing?0:Math.floor(x/2)),0)
  for(const x of left)for(const y of right){
    const need=4-open-x.sets-y.sets
    const groups=Math.min(need+Number(x.pair||y.pair),x.groups+y.groups)
    best=Math.min(best,2*need-groups)
  }
  return best
}

export function bot(v:View):Action|undefined{
  const {actions,players,me,hand}=v
  if(!actions.length)return
  const win=actions.find(a=>a.type==='hu'||a.type==='exchange')
  if(win)return win
  const mine=players[me]
  const cache=new Map<string,Part[]>()
  if(v.phase==='ding'){
    const c=count(hand)
    function loss(s:number){
      return distance(c,0,s,cache)*10+hand.filter(t=>suit(t)===s).length
    }
    return actions.filter(a=>a.type==='ding').sort((a,b)=>loss(a.suit)-loss(b.suit))[0]
  }

  const seen=visible(v),missing=mine.missing
  // Opponents cannot win on their missing suit. Value safer discards more
  // near the end and watch for exposed sets suggesting a costly pure hand.
  function danger(tile:Tile){
    let risk=0
    for(const [s,p] of players.entries()){
      if(s===me||p.won||p.missing===suit(tile))continue
      const pure=p.melds.length>=2&&p.melds.every(m=>m.tile>=0&&suit(m.tile)===suit(tile))
      risk+=(pure?2:1)*(1+.2*p.melds.length)*(p.discards.includes(tile)?.55:1)
    }
    return risk*(1-.075*Math.abs(tile%9-4))*(1-.08*seen[tile])*(v.left<9?2:v.left<24?.75:.2)
  }

  function score(tiles:Tile[],melds:Meld[]){
    const c=count(tiles)
    const steps=distance(c,melds.length,missing,cache)
    if(steps===0){
      let value=0
      const waits=listening(tiles,melds,missing)
      for(const {tile,points} of waits)value+=Math.max(0,4-seen[tile])*(2+.4*Math.log2(points))
      // A dead wait can still avoid the no-ready penalty on the last draws.
      if(value||v.left<=6&&waits.length)return value
      return -62
    }
    // Count the actual unseen tiles improving this hand, not just patterns.
    let outs=0
    for(let tile=0;tile<27;tile++)if(suit(tile)!==missing&&seen[tile]<4){
      c[tile]++
      if(distance(c,melds.length,missing,cache)<steps)outs+=4-seen[tile]
      c[tile]--
    }
    return -72*steps+outs
  }
  function discarded(tiles:Tile[],melds:Meld[],tile:Tile){
    return score(without(tiles,tile),melds)-danger(tile)+.01*Math.abs(tile%9-4)
  }

  let best=actions.find(a=>a.type==='pass') as Action|undefined
  let value=best?score(hand,mine.melds):-Infinity
  for(const a of actions)if(a.type==='discard'){
    const current=discarded(hand,mine.melds,a.tile)
    if(current>value){value=current;best=a}
  }
  for(const a of actions){
    if(a.type==='pong'&&v.last){
      const tile=v.last.tile,rest=without(hand,tile,2)
      const forced=rest.some(t=>suit(t)===missing)
      const melds:Meld[]=[...mine.melds,{type:'pong',tile}]
      for(const t of new Set(rest)){
        if(forced&&suit(t)!==missing)continue
        const current=discarded(rest,melds,t)
        if(current>value){value=current;best=a}
      }
    }else if(a.type==='kong'){
      const tile=a.tile
      const added=mine.melds.some(m=>m.type==='pong'&&m.tile===tile)
      const type=added?'added':v.phase==='claim'?'kong':'hidden'
      const rest=without(hand,tile,added?1:type==='kong'?3:4)
      const melds:Meld[]=[...mine.melds.filter(m=>m.tile!==tile),{type,tile}]
      const benefit=type==='hidden'?4:added?2-danger(tile):2
      const current=score(rest,melds)+benefit
      if(current>value){value=current;best=a}
    }
  }
  return best
}
