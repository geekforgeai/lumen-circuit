// Host owns the wall and hands. All seats (including computer players) act
// through the same choices and receive only their own projection of the table.
export type Tile=number // 0..8 萬, 9..17 筒, 18..26 条
export type Action=
  |{type:'exchange',tiles:Tile[]}
  |{type:'ding',suit:number}
  |{type:'discard',tile:Tile}
  |{type:'kong',tile:Tile}
  |{type:'hu'}|{type:'pass'}|{type:'pong'}
export type Meld={type:'pong'|'kong'|'added'|'hidden',tile:Tile}
type Last={seat:number,tile:Tile,kind:'discard'|'added'}
type Phase='exchange'|'ding'|'play'|'claim'|'over'
type Common={phase:Phase,rev:number,turn:number,dealer:number,exchange:number,
  last:Last|null,log:string[],reason:string}
type Public={missing:number,discards:Tile[],melds:Meld[],score:number,won:boolean,result:string}
const categories=['胡牌','杠分','呼叫转移','查花猪','查大叫','退税'] as const
type Category=typeof categories[number]
type Payment={name:Category,to:number,from:number[],points:number,moved?:boolean}
type Player=Public&{hand:Tile[],sent:Tile[],received:Tile[],declined:number,winning:Tile}
export type Game=Common&{players:Player[],wall:Tile[],draw:Tile,afterKong:boolean,payments:Payment[],answers:(Action|null)[]}
export type View=Common&{
  me:number,left:number,hand:Tile[],draw:Tile,received:Tile[],actions:Action[],
  players:(Public&{count:number,ready:boolean,reveal:Tile[],breakdown?:{name:Category,points:number}[]})[]
}

const seats=[0,1,2,3],suits=[0,1,2]
const wind=(seat:number)=>'东南西北'[seat]+'家'
const suit=(tile:Tile)=>Math.floor(tile/9)
const same=(hand:Tile[],tile:Tile)=>hand.filter(t=>t===tile).length
const ascending=(a:number,b:number)=>a-b
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
function range(n:unknown,max:number,min=0):n is number{
  return typeof n==='number'&&Number.isInteger(n)&&n>=min&&n<=max
}
const valid=(t:unknown):t is Tile=>range(t,26)
export function tileName(t:Tile){return valid(t)?'一二三四五六七八九'[t%9]+'万筒条'[suit(t)]:'暗牌'}
function note(g:Game,s:string){
  g.log.push(s)
  if(g.log.length>8)g.log.shift()
}

export function createGame(random:()=>number=Math.random,dealer=0):Game{
  if(!range(dealer,3))throw new RangeError('Invalid dealer')
  const pick=(n:number)=>Math.min(n-1,Math.max(0,Math.floor(random()*n)||0))
  const wall=Array.from({length:108},(_,i)=>i%27)
  for(let i=wall.length-1;i>0;i--){
    const j=pick(i+1)
    ;[wall[i],wall[j]]=[wall[j],wall[i]]
  }
  const players:Player[]=seats.map(s=>({
    hand:wall.splice(0,s===dealer?14:13).sort(ascending),received:[],sent:[],missing:-1,
    discards:[],melds:[],score:0,won:false,result:'',declined:0,winning:-1
  }))
  return {phase:'exchange',rev:0,turn:-1,dealer,exchange:1+pick(3),players,wall,
    draw:-1,last:null,afterKong:false,payments:[],answers:[],log:[wind(dealer)+'坐庄 · 换三张'],reason:''}
}

// Exchange directions are fixed before any choices, disclosed after the last
// submission. Prefer a short suit, preserving pairs and adjacent ranks in ties.
function suggestedExchange(hand:Tile[]){
  const groups=suits.map(s=>hand.filter(t=>suit(t)===s)).filter(a=>a.length>=3)
  const smallest=groups.sort((a,b)=>a.length-b.length)[0]
  const weight=(t:Tile)=>smallest.reduce((v,x)=>v+([5,3,1][Math.abs(x-t)]||0),0)
  return smallest.sort((a,b)=>weight(a)-weight(b)).slice(0,3).sort(ascending)
}

function contains(hand:Tile[],tiles:unknown):tiles is Tile[]{
  if(!Array.isArray(tiles)||tiles.length!==3||!valid(tiles[0]))return false
  const rest=hand.slice()
  for(const t of tiles){
    if(!valid(t)||suit(t)!==suit(tiles[0]))return false
    const i=rest.indexOf(t)
    if(i<0)return false
    rest.splice(i,1)
  }
  return true
}

function remove(hand:Tile[],tile:Tile,count=1){
  for(let i=0;i<count;i++)hand.splice(hand.indexOf(tile),1)
}

function exchange(g:Game){
  for(const [s,p] of g.players.entries()){
    for(const t of p.sent)remove(p.hand,t)
    p.received=g.players[(s+4-g.exchange)%4].sent.slice()
    p.hand.push(...p.received)
    p.hand.sort(ascending)
  }
  g.phase='ding'
  note(g,'换给'+['','下家','对家','上家'][g.exchange]+' · 请定缺')
}

function counts(tiles:Tile[]){
  const c=new Uint8Array(27)
  for(const t of tiles)c[t]++
  return c
}

// Try both possible uses for the lowest remaining tile. Restore counts on
// return as the caller may still need to try a different pair or score roots.
const terminal=(t:Tile)=>t%9===0||t%9===8
function sets(c:Uint8Array,i=0,ends=false):boolean{
  while(i<27&&!c[i])i++
  if(i===27)return true
  if(c[i]>=3&&(!ends||terminal(i))){
    c[i]-=3
    const ok=sets(c,i,ends)
    c[i]+=3
    if(ok)return true
  }
  if(i%9>6||!c[i+1]||!c[i+2]||(ends&&i%9!==0&&i%9!==6))return false
  c[i]--;c[i+1]--;c[i+2]--
  const ok=sets(c,i,ends)
  c[i]++;c[i+1]++;c[i+2]++
  return ok
}

function standard(c:Uint8Array,ends=false){
  for(let i=0;i<27;i++)if(c[i]>=2&&(!ends||terminal(i))){
    c[i]-=2
    const ok=sets(c,0,ends)
    c[i]+=2
    if(ok)return true
  }
  return false
}

function shape(c:Uint8Array,closed:boolean){
  if(closed&&c.every(n=>n%2===0))return '七对'
  if(c.every(n=>n===0||n===3||n===2)&&c.filter(n=>n===2).length===1)return '碰碰胡'
  return standard(c)?'平胡':''
}

export function complete(hand:Tile[],melds:number,missing:number):boolean{
  if(!range(melds,4)||hand.length!==14-3*melds||hand.some(t=>!valid(t)||suit(t)===missing))return false
  const c=counts(hand)
  return !c.some(n=>n>4)&&!!shape(c,!melds)
}

// Scoring the shape is independent of how the tile arrived. Wall settlement
// and the bot both use the same legal waits, without situational bonuses.
function pattern(hand:Tile[],melds:Meld[],missing:number){
  if(hand.length!==14-3*melds.length||hand.some(t=>suit(t)===missing))return
  const c=counts(hand)
  const kind=shape(c,!melds.length)
  if(!kind)return
  const ends=kind!=='七对'&&melds.every(m=>terminal(m.tile))&&standard(c,true)
  const pure=hand.every(t=>suit(t)===suit(hand[0]))&&melds.every(m=>suit(m.tile)===suit(hand[0]))
  for(const m of melds){
    if(!valid(m.tile)||suit(m.tile)===missing)return
    c[m.tile]+=m.type==='pong'?3:4
  }
  if(c.some(n=>n>4))return
  const roots=c.filter(n=>n===4).length
  const generals=kind==='碰碰胡'&&c.every((n,t)=>!n||t%3===1)
  const single=melds.length===4
  const kongs=single&&melds.every(m=>m.type!=='pong')
  const base=generals?'将对':ends?'带幺九':kind==='七对'&&roots?'龙七对':kind
  const fan=(pure?2:0)+(generals?3:ends||kind==='七对'?2:kind==='碰碰胡'?1:0)+Number(single)+roots
  const labels=[pure?'清一色':'',base,kongs?'十八罗汉':single?'金钩钓':'',roots?roots+'根':'']
  return {fan,labels}
}

const pointsFor=(fan:number)=>2**Math.min(4,fan)
export function listening(hand:Tile[],melds:Meld[],missing:number){
  const found:{tile:Tile,points:number}[]=[]
  if(hand.length!==13-3*melds.length||hand.some(t=>suit(t)===missing))return found
  const test=[...hand,0]
  for(let tile=0;tile<27;tile++)if(suit(tile)!==missing){
    test[hand.length]=tile
    const shape=pattern(test,melds,missing)
    if(shape)found.push({tile,points:pointsFor(shape.fan)})
  }
  return found
}

// Only public information plus this seat's tiles. A shared winning discard
// is in the river once; reveal[count] is just a reference to that copy.
export function visible(v:View){
  const seen=counts(v.hand)
  for(const [s,p] of v.players.entries()){
    for(const t of p.discards)seen[t]++
    for(const m of p.melds)if(valid(m.tile))seen[m.tile]+=m.type==='pong'?3:4
    if(s!==v.me)for(const t of p.reveal.slice(0,p.count))seen[t]++
  }
  if(v.phase==='claim'&&v.last?.kind==='added'&&v.last.seat!==v.me)seen[v.last.tile]++
  return seen
}

// Normal self draw only. Do not reveal hidden tiles or assume a kong / last draw.
export function waitForecast(v:View,discard?:Tile){
  const p=v.players[v.me]
  if((v.phase!=='play'&&v.phase!=='claim')||p.won)return []
  const hand=v.hand.slice()
  if(discard!==undefined){
    if(!hand.includes(discard)||!v.actions.some(a=>a.type==='discard'&&a.tile===discard))return []
    remove(hand,discard)
  }
  const seen=visible(v)
  return listening(hand,p.melds,p.missing).map(({tile,points})=>({
    tile,left:Math.max(0,4-seen[tile]),fan:Math.min(4,Math.log2(points)+1)
  }))
}

export function waits(v:View,discard?:Tile){
  return waitForecast(v,discard).map(({tile,left})=>({tile,left}))
}

function win(g:Game,p:Player,extra?:Tile){
  const self=extra===undefined
  const scored=pattern(self?p.hand:[...p.hand,extra],p.melds,p.missing)
  if(!scored)return
  const rob=!self&&g.last?.kind==='added'
  const first=self&&!p.discards.length&&g.players.every(x=>!x.won&&!x.melds.length)
  const heaven=first&&p===g.players[g.dealer]&&g.draw===-1
  const earth=first&&p!==g.players[g.dealer]&&g.draw>=0
  const title=self?(g.afterKong?'杠上花':'自摸'):rob?'抢杠胡':g.afterKong?'杠上炮':'胡'
  const fan=scored.fan+Number(self)+Number(rob||g.afterKong)+Number(g.wall.length===0)
  const labels=[title+(self?'':tileName(extra)),heaven?'天胡':earth?'地胡':'',...scored.labels,g.wall.length===0?'海底':'']
  return {points:pointsFor(heaven||earth?4:fan),result:labels.filter(Boolean).join(' · ')}
}

function choices(g:Game,s:number):Action[]{
  const p=g.players[s]
  if(p.won||g.phase==='over')return []
  if(g.phase==='exchange')return p.sent.length?[]:[{type:'exchange',tiles:suggestedExchange(p.hand)}]
  if(g.phase==='ding')return p.missing<0?suits.map(suit=>({type:'ding',suit})):[]
  const a:Action[]=[]
  if(g.phase==='claim'){
    if(s===g.turn||g.answers[s])return []
    const {tile,kind}=g.last!
    if(suit(tile)===p.missing)return []
    const possible=win(g,p,tile)
    if(possible&&possible.points>p.declined)a.push({type:'hu'})
    if(kind==='discard'&&g.wall.length){
      const count=same(p.hand,tile)
      if(count===3)a.push({type:'kong',tile})
      if(count>=2)a.push({type:'pong'})
    }
    if(a.length)a.push({type:'pass'})
    return a
  }
  if(g.turn!==s)return []
  const forced=p.hand.some(t=>suit(t)===p.missing)
  const picked=g.draw>=0||(!g.last&&p.melds.length===0)
  if(picked&&win(g,p))a.push({type:'hu'})
  for(const tile of new Set(p.hand)){
    if(picked&&g.wall.length&&suit(tile)!==p.missing&&
      (same(p.hand,tile)===4||p.melds.some(m=>m.type==='pong'&&m.tile===tile)))a.push({type:'kong',tile})
    if(!forced||suit(tile)===p.missing)a.push({type:'discard',tile})
  }
  return a
}

// One ledger per round. Record exact payers at the time of each kong, as a
// subsequent winner no longer pays but is still owed any applicable refund.
function pay(g:Game,name:Category,to:number,from:number[],points:number){
  for(const s of from)g.players[s].score-=points
  g.players[to].score+=points*from.length
  g.payments.push({name,to,from,points})
}

function payers(g:Game,to:number,from=-1){
  return seats.filter(s=>s!==to&&!g.players[s].won&&(from<0||s===from))
}

function breakdown(g:Game,s:number){
  return categories.flatMap(name=>{
    let points=0
    for(const p of g.payments)if(p.name===name){
      if(p.to===s)points+=p.points*p.from.length
      if(p.from.includes(s))points-=p.points
    }
    return points?[{name,points}]:[]
  })
}

function settleWall(g:Game){
  const live=seats.filter(s=>!g.players[s].won)
  const statuses=live.map(s=>{
    const p=g.players[s]
    const pig=p.hand.some(t=>suit(t)===p.missing)
    const value=Math.max(0,...listening(p.hand,p.melds,p.missing).map(w=>w.points))
    p.result=pig?'花猪':value?'有叫 · '+value+'分':'无叫'
    return {s,pig,value}
  })
  for(const {s,pig,value} of statuses){
    if(value)continue
    for(const other of statuses){
      if(pig&&!other.pig)pay(g,'查花猪',other.s,[s],16)
      if(!pig&&other.value)pay(g,'查大叫',other.s,[s],other.value)
    }
    let refunded=0
    for(const fee of g.payments.filter(p=>p.name==='杠分'&&p.to===s&&!p.moved)){
      for(const payer of fee.from)pay(g,'退税',payer,[s],fee.points)
      refunded+=fee.points*fee.from.length
    }
    if(refunded)g.players[s].result+=' · 退税'+refunded+'分'
  }
}

function award(g:Game,s:number,from=-1){
  const p=g.players[s]
  const tile=from<0?undefined:g.last!.tile
  const {points,result}=win(g,p,tile)!
  pay(g,'胡牌',s,payers(g,s,from),points)
  p.won=true
  p.result=result
  p.winning=tile??-1
  note(g,wind(s)+result+' · '+points+'分'+(from<0?'/家':''))
}

function draw(g:Game,s:number,afterKong:boolean){
  g.turn=s
  g.phase='play'
  g.draw=g.wall.pop()!
  g.afterKong=afterKong
  const p=g.players[s]
  p.declined=0
  p.hand.push(g.draw)
  p.hand.sort(ascending)
}

function next(g:Game){
  const live=g.players.filter(p=>!p.won).length
  if(live<2||!g.wall.length){
    g.phase='over';g.turn=-1;g.draw=-1
    g.reason=live<2?'三家已胡':'牌墙摸尽'
    if(live>=2)settleWall(g)
    note(g,g.reason+' · 本局结束')
    return
  }
  let s=g.turn
  do{s=(s+1)%4}while(g.players[s].won)
  draw(g,s,false)
}

function kong(g:Game,s:number,type:'kong'|'added'|'hidden',tile:Tile){
  const p=g.players[s]
  if(type==='added'){
    p.melds.find(m=>m.tile===tile&&m.type==='pong')!.type=type
    remove(p.hand,tile)
  }else{
    remove(p.hand,tile,type==='hidden'?4:3)
    p.melds.push({type,tile})
  }
  pay(g,'杠分',s,payers(g,s,type==='kong'?g.turn:-1),type==='added'?1:2)
  note(g,wind(s)+(type==='hidden'?'暗杠':(type==='added'?'补杠':'明杠')+tileName(tile)))
  g.last=null
  draw(g,s,true)
}

// Wait for every potential winner (one discard can have several). A pong
// or exposed kong cannot affect the result once anyone has claimed a win.
function resolve(g:Game){
  const winners=seats.filter(s=>g.answers[s]?.type==='hu')
  for(const s of seats){
    const a=choices(g,s)
    if(a.length&&(!winners.length||a.some(x=>x.type==='hu')))return
  }
  const {tile,kind}=g.last!
  const source=g.players[g.turn]
  const caller=seats.find(s=>g.answers[s]?.type==='pong'||g.answers[s]?.type==='kong')
  const exposed=caller!==undefined&&g.answers[caller]?.type==='kong'
  g.answers=[]
  if(winners.length){
    // A shared winning discard remains in its owner's river; the winning
    // hands reference it. Never duplicate physical tiles inside the game.
    if(kind==='added'){
      remove(source.hand,tile)
      source.discards.push(tile)
    }
    // For chained kongs only the most recent successful kong transfers.
    // Robbing a supplement creates neither a new kong fee nor a transfer.
    const fee=g.payments.at(-1)
    for(const s of winners)award(g,s,g.turn)
    if(kind==='discard'&&g.afterKong&&fee?.name==='杠分'&&fee.to===g.turn&&!fee.moved){
      fee.moved=true
      const value=fee.points*fee.from.length
      for(const s of winners)pay(g,'呼叫转移',s,[g.turn],value)
      note(g,wind(g.turn)+'呼叫转移 · '+value+'分/家')
    }
    if(winners.length>1)note(g,'一炮多响 · '+winners.map(wind).join('、')+'胡牌')
    next(g)
  }else if(kind==='added'){
    kong(g,g.turn,'added',tile)
  }else if(caller!==undefined){
    source.discards.pop()
    if(exposed){
      kong(g,caller,'kong',tile)
      return
    }
    const p=g.players[caller]
    remove(p.hand,tile,2)
    p.melds.push({type:'pong',tile})
    note(g,wind(caller)+'碰'+tileName(tile))
    g.phase='play';g.turn=caller;g.last=null;g.draw=-1;g.afterKong=false
  }else next(g)
}

function notify(g:Game,tile:Tile,kind:Last['kind']){
  g.phase='claim'
  g.draw=-1
  g.last={seat:g.turn,tile,kind}
  g.answers=seats.map(()=>null)
  note(g,wind(g.turn)+(kind==='discard'?'打出':'尝试补杠')+tileName(tile))
  resolve(g)
}

function sameAction(a:Action,o:Record<string,unknown>){
  if(a.type!==o.type)return false
  if('tile' in a)return a.tile===o.tile
  if(a.type==='ding')return a.suit===o.suit
  return true
}

// Validate using the host's choices, never store fields from network input.
export function act(g:Game,s:number,action:unknown):boolean{
  if(!range(s,3)||!record(action))return false
  const a=choices(g,s).find(a=>sameAction(a,action))
  if(!a)return false
  const p=g.players[s]
  if(a.type==='exchange'){
    if(!contains(p.hand,action.tiles))return false
    p.sent=action.tiles.slice().sort(ascending)
    if(g.players.every(p=>p.sent.length))exchange(g)
  }else if(a.type==='ding'){
    p.missing=a.suit
    if(g.players.every(p=>p.missing>=0)){
      g.phase='play'
      g.turn=g.dealer
      note(g,'定缺完成 · '+wind(g.turn)+'先出')
    }
  }else if(g.phase==='claim'){
    g.answers[s]=a
    if(a.type!=='hu'){
      const passed=win(g,p,g.last!.tile)
      if(passed)p.declined=Math.max(p.declined,passed.points)
    }
    resolve(g)
  }else if(a.type==='hu'){
    g.last=null
    award(g,s)
    next(g)
  }else if(a.type==='kong'){
    if(same(p.hand,a.tile)===4)kong(g,s,'hidden',a.tile)
    else notify(g,a.tile,'added')
  }else if(a.type==='discard'){
    remove(p.hand,a.tile)
    p.discards.push(a.tile)
    notify(g,a.tile,'discard')
  }else return false
  g.rev++
  return true
}

export function view(g:Game,me:number):View{
  if(!range(me,3))throw new RangeError('Invalid seat')
  const {phase,turn,dealer,rev,last,reason}=g
  const local=g.players[me]
  return {phase,turn,dealer,rev,me,reason,last:last?{...last}:null,log:g.log.slice(),
    left:g.wall.length,hand:local.hand.slice(),draw:me===turn?g.draw:-1,
    received:phase==='ding'?local.received.slice():[],exchange:phase==='exchange'?0:g.exchange,
    players:g.players.map((p,s)=>{
      const ready=phase==='exchange'?!!p.sent.length:phase==='ding'?p.missing>=0:false
      const reveal=p.won||phase==='over'?p.hand.slice():[]
      if(p.winning>=0)reveal.push(p.winning)
      const melds=p.melds.map(({type,tile})=>({type,tile:type==='hidden'&&s!==me&&!reveal.length?-1:tile}))
      return {ready,missing:phase==='ding'&&s!==me?-1:p.missing,discards:p.discards.slice(),
        melds,count:p.hand.length,score:p.score,won:p.won,result:p.result,reveal,
        ...(phase==='over'?{breakdown:breakdown(g,s)}:{})}
    }),actions:choices(g,me)}
}

// Incoming projections are data, not authority. Bound every collection
// before iterating; host-side act() separately checks the actual legal move.
function list(v:unknown,max:number,check:(item:unknown)=>boolean){
  if(!Array.isArray(v)||v.length>max)return false
  for(let i=0;i<v.length;i++)if(!check(v[i]))return false
  return true
}
const tiles=(v:unknown,max:number):v is Tile[]=>list(v,max,valid)
const label=(v:unknown)=>typeof v==='string'&&v.length<=80&&/^[\u4e00-\u9fff0-9 ·、/]*$/u.test(v)
function moveData(a:unknown){
  if(!record(a))return false
  switch(a.type){
    case 'exchange':return tiles(a.tiles,3)&&a.tiles.length===3
    case 'ding':return range(a.suit,2)
    case 'kong':case 'discard':return valid(a.tile)
    case 'pong':case 'hu':case 'pass':return true
    default:return false
  }
}

function playerData(p:unknown,over:boolean){
  if(!record(p)||!range(p.count,14)||!range(p.missing,2,-1)||!range(p.score,256,-256)||
    typeof p.won!=='boolean'||typeof p.ready!=='boolean'||!label(p.result)||
    !tiles(p.reveal,14)||!tiles(p.discards,72))return false
  if(p.breakdown!==undefined){
    const used=new Set<string>()
    let total=0
    if(!over||!list(p.breakdown,categories.length,b=>{
      if(!record(b)||!categories.some(n=>n===b.name)||typeof b.name!=='string'||
        used.has(b.name)||!range(b.points,256,-256))return false
      used.add(b.name)
      total+=b.points
      return true
    })||total!==p.score)return false
  }
  return list(p.melds,4,m=>record(m)&&(m.type==='hidden'?range(m.tile,26,-1):
    (m.type==='added'||m.type==='pong'||m.type==='kong')&&valid(m.tile)))
}

export function isView(v:unknown):v is View{
  if(!record(v)||!range(v.me,3)||!range(v.dealer,3)||!range(v.rev,512)||!range(v.left,55)||
    !range(v.draw,26,-1)||!range(v.exchange,3)||!label(v.reason))return false
  const {phase,players,last}=v
  if(phase!=='exchange'&&phase!=='ding'&&phase!=='claim'&&phase!=='play'&&phase!=='over')return false
  if(phase==='claim'||phase==='play'){
    if(!range(v.turn,3))return false
  }else if(v.turn!==-1)return false
  if(last!==null&&(!record(last)||!range(last.seat,3)||!valid(last.tile)||
    (last.kind!=='discard'&&last.kind!=='added')))return false
  if(phase==='claim'&&!last)return false
  if(!Array.isArray(players)||players.length!==4||!list(players,4,p=>playerData(p,phase==='over'))||
    !tiles(v.hand,14)||players[v.me].count!==v.hand.length||!tiles(v.received,3))return false
  return list(v.log,8,label)&&list(v.actions,20,moveData)
}
