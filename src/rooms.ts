import type { CourseId } from './catalog'
import type { createDrive, DriveInput, Track } from './drive'
import { createNetRace, startCompensation, type NetPlayer, type NetStanding } from './net-race'
import { canLaunch, capacity, cleanName, invite, parseLobby, player, randomKey, roomCode, roomVersion, type Lobby, type PublicRoutes } from './net-protocol'
import { networkMode, openLink, type Link, type Packet } from './link'
import { createDirectory, type Pair, type RoomKind } from './directory'
import { allowGobe,onlineHost,relayHost } from './endpoint'
import { directSupport,relayJoinDeadline,type Route } from './transport'
import { probeRelay } from './relay-probe'
import { createRoomView } from './room-view'
import { createRoomChat,roomChatAccess } from './room-chat'
import {createRoomVote,type VoteAction} from './room-vote'
import {createTable,shouldRepair,type TableAction} from './room-table'
import {createMahjongGuest,createMahjongTable,mahjongReason,mahjongVersion,type MahjongCommand} from './room-mahjong'
import type { social } from './social'

type Hooks={
  social?:typeof social
  readInput?:()=>DriveInput
  home:()=>void
  selected:()=>Pick<NetPlayer,'car'|'paint'|'kit'|'profile'> & {course:CourseId}
  garage:(picked:()=>void)=>void
  warm:()=>void
  progress:(ready:number,total:number,local:boolean)=>void
  load:(course:CourseId,active:()=>boolean)=>Promise<{drive:ReturnType<typeof createDrive>,track:Track}|undefined>
  begin:()=>void
  finish:(result:NetStanding[])=>void
}
type Phase='off'|'home'|'connecting'|'lobby'|'loading'|'race'|'results'
type Slot={voting:boolean,canPlay:boolean,mahjong:boolean,gridRound?:number,lastRepair?:number,lastTileRepair?:number,key:string,link?:Link,offlineAt:number,pingAt:number}
type Game=ReturnType<typeof createNetRace>
const now=()=>performance.now()
const idle=()=>({throttle:false,brake:false,steer:0,drift:false,nitro:false})
const failures:Record<string,string>={
  mahjong:'好友正在打麻将，等牌局结束后再加入',
  full:'房间已满，最多 6 人',started:'比赛已开始，请在结算后再加入',closed:'房主已解散房间',
  version:'游戏版本不一致，请刷新后重试',invalid:'好友信息无效，请检查昵称并重试'
}

export function createRooms(hooks:Hooks){
  const social=hooks.social
  let phase:Phase='off', host=false, self=0, code='', name='', message=''
  let lobby:Lobby={players:[],course:'harbor',laps:1}
  let stop:(()=>void)|undefined,upstream:Link|undefined,watch:number|undefined
  let game:Game|undefined,round=0,go=0,lastBroadcast=0,waitingSince=0,loadAt=0
  let joinDeadline=20000
  let finalState:ReturnType<Game['snapshot']>|undefined,raceLaps=1
  let kind:RoomKind='private',quickCourse:CourseId|'any'='any'
  let pair:Pair|undefined,queuedSince=0,avoid='',deadline=0,countdown=0
  let queueClock:number|undefined,failedPairs=0
  let warming:AbortController|undefined
  const directory=createDirectory(assignment)
  let park=false,companion=false,sealed=false,peerChat=false
  const routes=new Set<Route>()
  let offered:PublicRoutes|undefined
  let lastDomestic=-Infinity,completedRound=-1,finalRetries=0
  const awaitingFinal=new Set<Link>()
  let retiring=false,rematch=false
  let ticket='',lastPing=0,revision=0
  const loaded=new Set<number>(),guests=new Map<number,Slot>()
  let reported=0
  const member=(id:number)=>lobby.players.find(p=>p.id===id)
  const me=()=>member(self)
  const pending=new Set<Link>()
  const chat=createRoomChat(
    ()=>({...roomChatAccess(phase,host||peerChat),privateRoom:kind==='private',self,round,players:lobby.players}),
    packet=>host?broadcast(packet):upstream?.send(packet),
    uid=>!!social?.state.blocked.some(b=>b.uid===uid))
  const votes=createRoomVote()
  let pendingVote:{packet:Packet&{request:VoteAction['request']},until:number}|undefined
  const table=createTable()
  const tiles=createMahjongTable(syncMahjong),tileGuest=createMahjongGuest()
  const atMahjong=()=>host?tiles.active:tileGuest.active
  function tileMembers(){
    return lobby.players.map(({id,name,online})=>{
      const g=guests.get(id)
      return {id,name,online,supported:id===0||!!g?.mahjong,inRoom:id===0||g?.gridRound===round}
    })
  }
  function syncVoters(){
    if(host&&kind==='private')votes.sync(lobby.players,id=>!!guests.get(id)?.voting,id=>phase==='lobby'&&guests.get(id)?.gridRound===round)
  }
  function voteFrame(){
    if(kind!=='private')return
    syncVoters()
    return votes.frame(now())
  }
  function tileState(){
    const reason=kind!=='private'||phase!=='lobby'?'请先进入好友房':
      !host?self!==votes.state.manager?'等待房主开局':!votes.state.eligible?'等待好友回房或更新版本':
      lobby.players.length>4?'麻将最多 4 人':'':table.state.board?'请先结束五子棋':mahjongReason(tileMembers())
    return host?tiles.state(reason):tileGuest.state(reason)
  }
  function tilePacket(id:number){
    return {t:'mahjong',round,frame:tiles.frame(id)}
  }
  function syncMahjong(){
    // Never broadcast a seat's private view, including over the domestic relay.
    for(const [id,g] of guests)if(g.mahjong)g.link?.send(tilePacket(id))
    show()
  }
  function mahjong(cmd:MahjongCommand){
    if(cmd.op==='rounds'||kind!=='private'||phase!=='lobby'||table.state.board||!me()?.online)return
    if(cmd.op==='start'&&votes.state.active)return
    if(!host){
      if(cmd.op==='start'&&self===votes.state.manager){
        requestVote({op:'tiles',rounds:cmd.rounds??4})
        return
      }
      const move=cmd.op==='action'?tileGuest.submit(cmd.action):cmd.op==='like'?tileGuest.like(cmd.seat):undefined
      if(move){
        upstream?.send({t:'tileMove',round,move})
        show()
      }
      return
    }
    if(cmd.op==='start'){
      if(tiles.start(tileMembers(),cmd.rounds)){resetReady();revision++;publish()}
    }else tiles.command(cmd)
  }
  function syncTable(resetGrid=false){
    if(resetGrid){resetReady();revision++}
    broadcast({t:'table',round,state:table.state})
    if(resetGrid)publish()
    else show()
  }
  function actAtTable(seat:number,id:unknown,action:unknown){
    if(!host||kind!=='private'||phase!=='lobby'||!member(seat)?.online)return
    const b=table.state.board
    if(!b)return
    if(table.expire(now())){syncTable();return}
    if((!member(b.black)?.online||!member(b.white)?.online)&&
       !['close','resign','decline'].includes((action as TableAction|undefined)?.op??''))return
    if(table.act(seat,id,action))syncTable()
  }
  function canPlay(g:Slot){
    return g.link&&g.canPlay&&g.gridRound===round
  }
  function configure(course:CourseId,laps:number){
    if(votes.state.active||table.state.board||atMahjong()||kind==='quick'||phase!=='lobby'||(lobby.course===course&&lobby.laps===laps))return
    if(!host){
      if(self===votes.state.manager)requestVote({op:'config',course,laps})
      return
    }
    lobby.course=course;lobby.laps=laps;revision++
    resetReady()
    publish()
  }
  function handleVote(seat:number,seq:unknown,request:unknown){
    if(!host||kind!=='private'||phase!=='lobby'||atMahjong()||table.state.board||!member(seat)?.online)return
    syncVoters()
    const action=votes.managed(seat,seq,request)
    if(action?.op==='config')return configure(action.course,action.laps)
    if(action?.op==='tiles')return mahjong({op:'start',rounds:action.rounds})
    if(action?.op==='start')return startRace()
    const before=votes.state.seq
    const selected=votes.request(seat,seq,request,now())
    if(!selected){
      if(before!==votes.state.seq){
        if(votes.state.active)rematch=false
        publish()
      }
      return
    }
    if(selected.game==='mahjong')mahjong({op:'start',rounds:selected.rounds})
    else if(selected.game==='gomoku'){
      // Both seats have accepted the proposal, including the transport host.
      if(table.invite(selected.seat,now())){
        table.act(selected.seat,table.state.board!.id,{op:'accept'})
        syncTable(true)
      }
    }else{
      for(const p of lobby.players)p.ready=true
      startRace()
    }
  }
  function requestVote(request:VoteAction['request']){
    if(kind!=='private'||phase!=='lobby'||atMahjong()||table.state.board||!me()?.online)return
    const seq=votes.state.seq
    if(host)return handleVote(self,seq,request)
    const packet={t:'vote',round,revision,seq,request}
    upstream?.send(packet)
    if(request.op==='propose'||request.op==='answer')pendingVote={packet,until:now()+3600}
  }
  function tableAction(action:TableAction){
    if(kind!=='private'||phase!=='lobby'||atMahjong()||!me()?.online)return
    if(action.op==='vote')return requestVote(action.request)
    if(votes.state.active)return
    if(action.op==='invite'){
      const other=guests.get(action.seat)
      if(host&&other&&canPlay(other)&&table.invite(action.seat,now()))syncTable(true)
      return
    }
    const id=table.state.board?.id
    if(host)actAtTable(0,id,action)
    else upstream?.send({t:'stone',round,id,action})
  }
  const view=createRoomView({
    park(enabled){
      if(phase==='home'&&kind!=='quick'){park=enabled;show()}
    },
    mahjong,
    table:tableAction,
    chat,invite:()=>social?.openCard(),
    assist(active){
      companion=active
      if(phase==='home'){message=active?'手机已连接，现在可以使用公网好友房间码':'';show()}
    },
    host:n=>connect(n),leave:exitRoom,
    join:(c,n,listed)=>connect(n,c,0,listed||directory.state.rooms.some(r=>r.code===c)?'public':'private'),
    publish:n=>connect(n,undefined,0,'public'),
    quick(n,course){
      if(phase!=='home'||kind==='quick'||directory.state.status!=='online')return
      name=cleanName(n)
      if(!name)return
      social?.rename(name)
      try{localStorage.setItem('lumen.friend.name',name)}catch{}
      queuedSince=now();quickCourse=course;kind='quick';message='';code=''
      // A relay-only player cannot meet the quick-match host deadline
      // during a cold start. Wait outside the queue and allow cancellation.
      const relay=networkMode()==='online'?relayHost():''
      if(relay&&!onlineHost()&&directSupport()){
        const probe=new AbortController()
        warming=probe
        message='正在连接中转，首次唤醒约需 1 分钟，就绪后自动匹配'
        const domestic=allowGobe()
        // Give a cold backup a head start without blocking a working domestic room.
        void probeRelay(relay,probe.signal,domestic?1800:75000).then(ms=>{
          if(probe.signal.aborted)return
          warming=undefined
          if(ms===undefined&&!domestic){
            endQueue()
            message='中转暂无响应，请稍后重试或检查网络诊断'
          }else{
            message=''
            queuedSince=now()
          }
          show()
        })
      }
      queueClock=window.setInterval(()=>{if(phase==='home'||phase==='connecting')show()},1000)
      show()
    },
    cancel:()=>toDirectory(),refresh:directory.refresh,
    car(){
      if(kind==='quick'||table.state.board||atMahjong())return
      if(phase!=='lobby'||!me()?.online||(!host&&me()?.ready))return
      if(rematch){rematch=false;show()}
      hooks.garage(()=>{
        if(phase!=='lobby'||atMahjong())return
        if(host){
          const {car,paint,kit}=hooks.selected()
          Object.assign(me()!,{car,paint,kit})
          publish()
        }else upstream?.send({t:'car',p:myInfo()})
      })
    },
    config:configure,
    ready(ready){
      if(!table.state.board&&!atMahjong()&&kind!=='quick'&&!host&&phase==='lobby'&&me()?.online)upstream?.send({t:'ready',ready,revision,round})
    },
    start(){
      if(!host&&self===votes.state.manager)requestVote({op:'start'})
      else if(rematch){rematch=false;show()}
      else if(kind!=='quick')startRace()
    }
  })
  // A first-time player may enter a room before their public ID arrives.
  // Send the optional card once it is ready, outside the driving loop.
  social?.subscribe(()=>{
    chat.refresh()
    const own=me(),card=social.state.me
    if(phase!=='lobby'||!own||!card.uid||!own.online||
      (own.uid===card.uid&&own.avatar===card.avatar&&own.name===card.name))return
    name=card.name
    if(host){
      Object.assign(own,{uid:card.uid,avatar:card.avatar,name})
      publish()
    }else upstream?.send({t:'card',p:myInfo()})
  })
  function startRace(){
    if(!host||phase!=='lobby'||votes.state.active||table.state.board||atMahjong()||!canLaunch(lobby))return
    rematch=false
    round++;loaded.clear();finalState=undefined;awaitingFinal.clear()
    broadcast({t:'load',round,lobby})
    void load()
  }
  function myInfo():NetPlayer{
    const {car,paint,kit,profile}=hooks.selected()
    const card=social?.state.me
    return {id:self,name,car,paint,kit,profile,...(card?{uid:card.uid||undefined,avatar:card.avatar}:{})}
  }
  function announce(){
    if(warming||companion||sealed||phase==='loading'||phase==='race'||phase==='results'){
      directory.pause()
    }else if(kind==='quick'){
      directory.set({op:'quick',course:quickCourse,code:pair?.code,ready:!!pair?.host&&phase==='lobby',avoid:avoid||undefined})
    }else if(phase==='home')directory.set({op:park?'live':'watch'})
    else if(phase==='lobby'&&host&&kind==='public'){
      directory.set({op:'publish',code,name,course:lobby.course,laps:lobby.laps,count:lobby.players.length,routes:offered})
    }else directory.set({op:'live'})
  }
  function assignment(next?:Pair){
    if(!warming&&kind==='quick'&&directory.state.status==='online'&&
      (phase==='home'||phase==='connecting'||phase==='lobby')){
      // A transient loss of directory presence must not split a connected grid.
      const connected=phase==='lobby'&&(host||upstream&&me()?.online)&&lobby.players.filter(p=>p.online).length>=2
      if(next&&next.key===pair?.key)pair=next
      else if(!connected){
        if(next){
          connect(name,next.host?undefined:next.code,0,'quick',next)
          return
        }
        if(pair){clear();phase='home';code='';message='正在重新匹配…'}
      }
    }
    show()
  }
  function show(){
    if(phase==='off')return
    if(phase==='lobby'||phase==='results')chat.refresh()
    social?.screen(phase==='lobby'?'room':phase==='home'&&kind!=='quick'?'lobby':
      phase==='results'?'results':phase==='race'||phase==='loading'?'racing':'other',
      phase==='lobby'&&canInvite())
    announce()
    if(phase==='race'||phase==='results'||phase==='loading')return
    const queued=kind==='quick'&&phase!=='lobby'?(now()-queuedSince)/1000:-1
    const active=new Set([...guests.values()].flatMap(g=>g.link?.route?[g.link.route]:[]))
    const label=(route?:Route)=>route==='domestic'?'华为国内中转':route==='relay'?'服务器中转':route==='direct'?'玩家直连':''
    const network=host?(active.size>1?'混合联机':active.size?label([...active][0]):
      routes.size===3?'三条线路':routes.size===2?'双通道':label([...routes][0])):label(upstream?.route)
    syncVoters()
    const vote=kind==='private'&&votes.state.seq?votes.state:undefined
    const opponents=host?[...guests].filter(([,g])=>canPlay(g)).map(([id])=>id):
      vote?.eligible?lobby.players.filter(p=>p.id>0).map(p=>p.id):[]
    view.show({...lobby,park,vote,manager:vote?.manager,mahjong:tileState(),table:table.state,
      opponents:kind==='private'&&!atMahjong()?opponents:[],
      rematch,companion,sealed,network,code,self,name,message,kind,quickCourse,countdown,queued,
      directory:directory.state,relay:!!onlineHost(),screen:phase==='lobby'?'room':phase==='home'?'home':'busy'})
  }
  function broadcast(p:Packet){
    const domestic:Link[]=[]
    for(const {link} of guests.values()){
      if(link?.sendGroup)domestic.push(link)
      else link?.send(p)
    }
    domestic[0]?.sendGroup?.(domestic,p)
  }
  function publish(){
    if(host)broadcast({t:'lobby',vote:voteFrame(),round,idle:phase==='lobby',lobby,revision,countdown,sealed})
    show()
  }
  function resetReady(){
    rematch=false
    for(const p of lobby.players)p.ready=p.id===0
  }
  function clear(){
    rematch=false
    votes.reset();pendingVote=undefined
    chat.reset()
    table.reset()
    tiles.reset();tileGuest.reset()
    stop?.();stop=undefined
    clearInterval(watch)
    upstream=undefined
    loaded.clear();guests.clear();pending.clear();routes.clear();offered=undefined;sealed=false;peerChat=false
    awaitingFinal.clear();completedRound=-1
    game=undefined;finalState=undefined;round=go=lastBroadcast=waitingSince=lastPing=revision=0
    lobby={players:[],course:hooks.selected().course,laps:1}
    self=0;host=false;deadline=countdown=0;pair=undefined
  }
  function endQueue(){
    clearInterval(queueClock)
    warming?.abort();warming=undefined
    kind='private';avoid='';failedPairs=0
  }
  function toDirectory(){
    if(host)broadcast({t:'reject',reason:'closed'})
    else upstream?.send({t:'bye'})
    clear();endQueue();phase='home';message='';code=''
    hooks.home();show()
  }
  function exitRoom(){
    if(park&&phase!=='home')toDirectory()
    else leave()
  }
  function leave(){
    if(host)broadcast({t:'reject',reason:'closed'})
    else upstream?.send({t:'bye'})
    clear();endQueue();directory.close();phase='off';park=false;view.hide(true)
    hooks.home()
    if(invite(location.hash)||location.hash==='#lobby'||location.hash==='#park')try{history.replaceState(null,'',location.pathname+location.search)}catch{}
  }
  function fail(reason:string){
    if(kind==='quick'&&phase==='results')return
    if(kind==='quick'&&(phase==='connecting'||phase==='lobby')){
      if(++failedPairs>=3){
        toDirectory();message='多次连接失败，请换个网络或使用局域网联机';show()
        return
      }
      avoid=code
      clear();phase='home';code='';message='连接中断，重新匹配…';show()
      return
    }
    endQueue()
    const oldHost=host
    clear()
    if(oldHost)code=''
    hooks.home();phase='home';message=reason;show()
  }
  function openPark(){
    if(phase!=='off')return
    park=true
    open()
  }
  function open(){
    if(phase!=='off')return
    directory.open()
    code=invite(location.hash)
    try{name=cleanName(localStorage.getItem('lumen.friend.name'))}catch{}
    name=name||social?.state.me.name||''
    phase='home'
    message=code?'房间码已填好，输入昵称后加入':''
    show()
  }
  function connect(n:string,join?:string,retries=0,type:RoomKind='private',match?:Pair){
    clear()
    kind=type;pair=match
    if(match)lobby.course=match.course
    name=cleanName(n)
    if(!name || (join!==undefined && !/^\d{6}$/.test(join))){fail('请检查昵称和六位房间码');return}
    social?.rename(name)
    try{localStorage.setItem('lumen.friend.name',name)}catch{}
    host=!join;code=match?.code||join||roomCode();ticket=randomKey()
    const hint=join&&type==='public'?directory.state.rooms.find(r=>r.code===join)?.routes:undefined
    joinDeadline=!host&&relayHost()?relayJoinDeadline(networkMode()==='online'&&!onlineHost()&&allowGobe()):20000
    phase='connecting';waitingSince=now()
    message=match?'已匹配，正在连接…':host?'正在创建房间…':'正在连接房主…'
    show()
    const joinPacket=(matchKey?:string)=>({t:'join',voting:1,gomoku:1,mahjong:mahjongVersion,v:roomVersion,key:ticket,match:matchKey,p:myInfo()})
    stop=openLink(code,host,{
      publicRoutes(value){offered=value},
      relayJoin:()=>joinPacket(pair?.key),
      seal(){
        if(!guests.size&&!tiles.active&&phase!=='loading'&&phase!=='race'&&phase!=='results')return false
        sealed=true;publish()
        return true
      },
      route(type,available){
        if(available)routes.add(type)
        else routes.delete(type)
        if(phase==='lobby')show()
      },
      opened(){
        if(!host)return
        hooks.warm()
        phase='lobby';message='';waitingSince=0
        lobby.players=[{...myInfo(),ready:true,online:true,ping:0}]
        show()
      },
      connected(link){
        if(host){
          pending.add(link)
          window.setTimeout(()=>{if(pending.delete(link))link.close()},6000)
        }else{
          upstream=link
          if(!link.joinSent)link.send(joinPacket(groupKey(link)))
        }
      },
      closed(link){
        if(host){
          pending.delete(link);awaitingFinal.delete(link)
          for(const [id,slot] of guests)if(slot.link===link)drop(id,false)
        }else if(link===upstream){
          upstream=undefined
          if(!waitingSince)waitingSince=now()
          if(me())me()!.online=false
          message='连接中断，正在重新加入…'
          show()
        }
      },
      packet(link,p){
        if(host)hostPacket(link,p)
        else if(link===upstream)guestPacket(p)
      },
      status(msg){if(phase!=='connecting'||msg)message=msg;show()},
      fail(reason,collision){
        if(!match&&collision&&retries<3)connect(n,undefined,retries+1,type)
        else fail(reason)
      }
    },directory.token,match?{kind:'quick',key:match.key}:type==='public'?{kind:'public',routes:hint}:undefined)
    watch=window.setInterval(pulse,50)
  }
  function reject(link:Link,reason:string){
    link.send({t:'reject',reason})
    window.setTimeout(link.close,300)
  }
  function groupKey(link:Link){
    return link.route==='domestic'?link.quickKey:pair?.key
  }
  function validGroup(link:Link,p:Packet){
    const expected=groupKey(link)
    return kind==='quick'?!!pair&&!!expected&&p.match===expected:p.match===undefined
  }
  function admit(link:Link,p:Packet){
    if(p.t!=='join'||p.v!==roomVersion)return reject(link,'version')
    if(typeof p.key!=='string'||!/^[a-f0-9]{32}$/.test(p.key))return reject(link,'invalid')
    if(!validGroup(link,p))return reject(link,'invalid')
    const known=[...guests.entries()].find(([,g])=>g.key===p.key)
    if(tiles.active&&(!known||p.mahjong!==mahjongVersion))return reject(link,'mahjong')
    if(!known&&sealed)return reject(link,'closed')
    if(!known && phase!=='lobby' && phase!=='results')return reject(link,'started')
    if(!known && lobby.players.length>=capacity)return reject(link,'full')
    const id=known?.[0]??Array.from({length:capacity-1},(_,i)=>i+1).find(i=>!member(i))!
    const person=player(p.p,id)
    if(!person)return reject(link,'invalid')
    rematch=false
    const old=known?.[1].link
    guests.set(id,{voting:p.voting===1&&p.gomoku===1&&p.mahjong===mahjongVersion,
      canPlay:p.gomoku===1,mahjong:p.mahjong===mahjongVersion,gridRound:known?known[1].gridRound:round,
      key:p.key,link,offlineAt:0,pingAt:0})
    old?.close()
    if(known&&p.gomoku!==1&&table.leave(id))syncTable()
    if(known){
      const returning=member(id)!
      returning.online=true
      if(kind==='quick')returning.ready=true
      if(phase!=='race'&&phase!=='loading'&&!returning.ready){
        returning.car=person.car
        returning.paint=person.paint
        returning.kit=person.kit
      }
    }
    else lobby.players.push({...person,ready:kind==='quick',online:true,ping:0})
    const seat=member(id)!
    seat.route=companion?'direct':networkMode()==='lan'?'lan':link.route??(onlineHost()?'relay':'direct')
    seat.ping=0
    lobby.players.sort((a,b)=>a.id-b.id)
    if(known)tiles.online(id,true)
    welcome(link,id,!!known)
    message=''
    publish()
    ping(id,now())
  }
  function welcome(link:Link,id:number,returning:boolean){
    link.send({t:'welcome',vote:voteFrame(),roomChat:true,table:table.state.seq&&kind==='private'?table.state:undefined,id,lobby,revision,kind,sealed,countdown,time:now(),round,playing:phase==='race',go,
      mahjong:tiles.seq&&kind==='private'&&guests.get(id)?.mahjong?tiles.frame(id):undefined,
      loading:phase==='loading'||undefined,result:returning?finalState:undefined})
    if(phase==='race'&&game)link.send({t:'state',round,data:game.snapshot(id)})
  }
  function drop(id:number,quit:boolean){
    const slot=guests.get(id),p=member(id)
    if(!slot||!p)return
    const old=slot.link
    slot.link=undefined;slot.offlineAt=now()
    rematch=false
    p.online=p.ready=false
    delete p.route
    tiles.online(id,false)
    if(quit){
      if(table.leave(id))syncTable()
      old?.close()
      if(phase==='race'){game?.retire(id);slot.key=''}
      else{guests.delete(id);lobby.players=lobby.players.filter(m=>m.id!==id)}
    }
    if(phase==='loading')abort()
    else publish()
  }
  function hostPacket(link:Link,p:Packet){
    const fresh=pending.delete(link)
    const entry=[...guests.entries()].find(([,g])=>g.link===link)
    if(!entry){if(fresh)admit(link,p);return}
    const [id,slot]=entry
    // A local SDK reconnect can replace the guest's upstream without ever
    // disconnecting this host link. Acknowledge only its original ticket.
    // Running admission again could replace a seat or close this same link.
    if(p.t==='join'){
      if(link.route==='domestic'&&p.v===roomVersion&&slot.key&&p.key===slot.key&&validGroup(link,p))
        welcome(link,id,true)
      return
    }
    const m=member(id)!
    // At the finish line the guest may stay on the results page. Only
    // invite a player who has actually returned to this round's room.
    if((slot.canPlay||slot.mahjong)&&slot.gridRound!==round&&kind==='private'&&
       (phase==='lobby'||phase==='results')&&
       (p.t==='onGrid'&&p.round===round||p.t==='pong'&&p.grid===round)){
      slot.gridRound=round
      publish()
    }
    if(p.t==='vote'&&p.round===round&&p.revision===revision&&slot.voting&&slot.gridRound===round){
      handleVote(id,p.seq,p.request)
      return
    }
    if(p.t==='stone'&&p.round===round&&slot.canPlay){actAtTable(id,p.id,p.action);return}
    if(p.t==='tileMove'&&p.round===round&&slot.mahjong&&phase==='lobby'&&kind==='private'){
      tiles.move(id,p.move)
      return
    }
    if(p.t==='say'){chat.receive(id,p);return}
    if(p.t==='card'&&phase==='lobby'){
      const next=player(p.p,id)
      if(next?.uid&&(!m.uid||m.uid===next.uid)){
        Object.assign(m,{name:next.name,uid:next.uid,avatar:next.avatar})
        publish()
      }
      return
    }
    if(p.t==='bye'){drop(id,true);return}
    if(p.t==='received'&&p.round===round){awaitingFinal.delete(link);return}
    if(p.t==='pong'&&typeof p.time==='number'){
      if(slot.pingAt===p.time)m.ping=Math.round(Math.max(0,now()-slot.pingAt))
      const time=now()
      if(phase==='lobby'&&slot.mahjong&&tiles.seq&&p.tileSeq!==tiles.seq&&
         shouldRepair(p.time,slot.pingAt,slot.lastTileRepair,time)){
        slot.lastTileRepair=time
        link.send(tilePacket(id))
      }
      if(phase==='lobby'&&slot.canPlay&&table.state.seq&&p.tableSeq!==table.state.seq&&
         shouldRepair(p.time,slot.pingAt,slot.lastRepair,time)){
        slot.lastRepair=time
        link.send({t:'table',round,state:table.state})
      }
      // RTT can exceed the heartbeat interval. Only the round and loading
      // window matter for readiness, even if another ping is already out.
      if(phase==='loading'&&p.round===round&&p.time>=loadAt&&p.time<=slot.pingAt&&!loaded.has(id)){
        if(p.stage==='ready')markLoaded(id)
        else if(p.stage==='missing')link.send({t:'load',round,lobby})
      }
      return
    }
    if(phase==='lobby'||phase==='results'){
      if(kind==='quick'||table.state.board||atMahjong())return
      if(p.t==='ready'&&typeof p.ready==='boolean' && revision===p.revision){
        if(p.round!==undefined&&p.round!==round)return
        m.ready=p.ready
        if(rematch&&canLaunch(lobby))startRace()
        else publish()
      }else if(p.t==='car'&&!m.ready){
        const next=player(p.p,id)
        if(next){rematch=false;m.car=next.car;m.paint=next.paint;m.kit=next.kit;publish()}
      }
      return
    }
    if(p.round!==round)return
    if(phase==='loading'){
      if(p.t==='loaded')markLoaded(id)
      if(p.t==='failed')abort()
    }else if(phase==='race'){
      if(p.t==='input'){
        catchUp(now())
        game?.receive(id,p.data)
      }
      if(p.t==='retire')game?.retire(id)
    }
  }
  function cloudRelay(link?:Link){
    return link?.route==='domestic'||(link?.route==='relay'&&networkMode()==='online'&&!!relayHost())
  }
  function guestPacket(p:Packet){
    if(p.t==='mahjong'){
      if(kind==='private'&&phase==='lobby'&&p.round===round&&tileGuest.receive(p.frame,self))show()
      return
    }
    if(p.t==='table'){
      if(kind==='private'&&(phase==='lobby'||phase==='results')&&p.round===round&&table.receive(p.state))show()
      return
    }
    if(p.t==='say'&&typeof p.id==='number'){chat.receive(p.id,p);return}
    // A host may already have admitted the seat even if its first welcome
    // was lost. Reply on the selected GOBE link with the original ticket.
    if(p.t==='resumeRoom'&&upstream?.route==='domestic'&&(self>0||phase==='connecting')){
      if(typeof p.challenge==='string'&&/^[a-f0-9]{32}$/.test(p.challenge))
        upstream.send({t:'join',voting:1,gomoku:1,mahjong:mahjongVersion,v:roomVersion,key:ticket,match:groupKey(upstream),p:myInfo(),resume:p.challenge})
      return
    }
    if(p.t==='reject'){
      fail(typeof p.reason==='string'&&Object.hasOwn(failures,p.reason)?failures[p.reason]:'无法加入此房间')
      return
    }
    if(p.t==='welcome'){
      if(typeof p.round!=='number'||!Number.isSafeInteger(p.round)||p.round<round)return
      if(p.loading===true&&phase==='lobby'&&p.round===round)return
      if(typeof p.id!=='number'||!Number.isInteger(p.id)||p.id<=0||p.id>=capacity)return fail('房间信息异常')
      const room=parseLobby(p.lobby,p.id)
      if(!room||typeof p.time!=='number'||!Number.isFinite(p.time))return fail('房间信息异常')
      if((p.kind==='quick')!==!!pair || pair&&room.course!==pair.course)return fail('房间不匹配')
      // A newer private lobby snapshot can overtake the welcome on the same
      // reconnect. Acknowledge this link, without rolling back the roster.
      if(self===p.id&&kind==='private'&&p.kind==='private'&&p.round===round&&
          (votes.stale(p.vote)||Number(p.revision)<revision)){
        if(waitingSince){
          waitingSince=0
          message=''
          show()
        }
        return
      }
      self=p.id
      if(phase==='connecting')hooks.warm()
      kind=pair?'quick':p.kind==='public'?'public':'private'
      sealed=p.sealed===true
      peerChat=p.roomChat===true
      if(kind==='private'){
        table.receive(p.table)
        votes.receive(p.vote,room.players,now())
      }
      if(kind==='private'&&p.round===round)tileGuest.receive(p.mahjong,self)
      lobby=room;waitingSince=0;message=''
      revision=Number(p.revision)||0
      if(upstream?.route==='domestic'&&p.loading===true){
        if(phase==='loading'&&round===p.round&&game)upstream.send({t:'loaded',round})
        else if(phase==='lobby'&&p.round>round&&canLaunch(room)){round=p.round;void load()}
        return
      }
      if(phase==='race' && game && round===p.round && p.result && game.apply(p.result) && game.done){
        complete()
        return
      }
      if(game&&p.playing&&round===p.round&&Number.isFinite(p.go)){
        go=now()+(Number(p.go)-p.time)-startCompensation(me()!.ping)
        if(phase==='loading')launch()
        if(retiring)upstream?.send({t:'retire',round})
      }
      else if(phase!=='results'){
        if(phase==='race'||phase==='loading'){game=undefined;hooks.home()}
        phase='lobby';round=p.round
      }
      show();return
    }
    if(p.t==='ping' && typeof p.time==='number' && Number.isFinite(p.time)){
      // Update the HUD during the race, when the host no longer sends lobby snapshots.
      const member=me()
      if(member&&typeof p.rtt==='number'&&Number.isFinite(p.rtt)&&p.rtt>=0&&p.rtt<=9999)member.ping=Math.round(p.rtt)
      // Recover a missed load or acknowledgement on the existing heartbeat.
      // A delayed heartbeat must never trigger another round by itself.
      const pong:Packet={t:'pong',time:p.time}
      if(pendingVote&&phase==='lobby'&&kind==='private'){
        const {packet,until}=pendingVote
        const {active,seq}=votes.state,{request}=packet
        const waiting=request.op==='answer'?active?.id===request.id&&(!request.yes||!active.yes.includes(self)):packet.seq===seq
        if(waiting&&packet.round===round&&packet.revision===revision&&now()<until)
          upstream?.send(packet)
        else pendingVote=undefined
      }
      if(phase==='lobby'&&kind==='private'&&tileGuest.seq){
        pong.tileSeq=tileGuest.seq
        if(tileGuest.waiting){
          const move=tileGuest.retry()
          if(move)upstream?.send({t:'tileMove',round,move})
          else show()
        }
      }
      if(phase==='lobby'&&kind==='private'&&round)pong.grid=round
      if((phase==='lobby'||phase==='results')&&table.state.seq)pong.tableSeq=table.state.seq
      if(typeof p.round==='number'&&Number.isSafeInteger(p.round)){
        if(phase==='lobby'&&p.round>round)Object.assign(pong,{round:p.round,stage:'missing'})
        if(phase==='loading'&&p.round===round){
          if(game)Object.assign(pong,{round,stage:'ready'})
          if(typeof p.loaded==='number'&&Number.isInteger(p.loaded)&&p.loaded>reported&&p.loaded<=lobby.players.length){
            reported=p.loaded
            hooks.progress(reported,lobby.players.length,!!game)
          }
        }
      }
      upstream?.send(pong)
      return
    }
    if(p.t==='lobby'){
      if(!self||typeof p.round!=='number'||!Number.isSafeInteger(p.round)||p.round<round)return
      const room=parseLobby(p.lobby,self)
      if(room){
        if(kind==='private'){
          if(p.round===round&&(Number(p.revision)<revision||votes.stale(p.vote)))return
          votes.receive(p.vote,room.players,now())
        }
        sealed=p.sealed===true
        lobby=room;revision=Number(p.revision)||0
        if(typeof p.countdown==='number'&&Number.isInteger(p.countdown)&&p.countdown>=0&&p.countdown<=12)countdown=p.countdown
        // A later lobby heartbeat can repair a lost abort, but a delayed
        // snapshot from before launch must never cancel the next load.
        if(p.idle===true&&(phase==='loading'||phase==='lobby')){
          round=p.round
          if(phase==='loading'){abort();return}
        }
        show()
      }
      return
    }
    if(p.t==='load' && phase==='lobby' && typeof p.round==='number' && Number.isSafeInteger(p.round)&&p.round>round){
      const room=parseLobby(p.lobby,self)
      if(!room||!canLaunch(room))return
      lobby=room;round=p.round
      void load()
      return
    }
    if(p.t==='abort'&&(phase==='lobby'||phase==='loading')&&typeof p.round==='number'&&Number.isSafeInteger(p.round)&&p.round>=round){
      round=p.round
      if(phase==='loading'||kind==='quick')abort()
      return
    }
    if(p.round!==round)return
    if(p.t==='state'&&completedRound===round&&upstream?.route==='domestic'){
      upstream.send({t:'received',round})
      return
    }
    if(p.t==='go'&&phase==='loading'&&game&&typeof p.at==='number'&&Number.isFinite(p.at)&&typeof p.sent==='number'&&Number.isFinite(p.sent)){
      // The WebGL warmup may have queued old pings. Start timing from the
      // freshly received launch message and compensate only its transit time.
      go=now()+(p.at-p.sent)-startCompensation(me()!.ping)
      if(Math.abs(go-now())>15000)return fail('发车时间不同步，请重新入房')
      launch()
    }else if(p.t==='state'&&(phase==='race'||phase==='loading')&&game){
      // A validated snapshot also proves the host has started this round.
      // Keep its original clock if the one-shot start message went missing.
      const elapsed=typeof p.elapsed==='number'&&p.elapsed>=-3500&&p.elapsed<=600500?p.elapsed:undefined
      if(phase==='loading'&&elapsed===undefined)return
      if(!game.apply(p.data))return
      if(phase==='loading'&&elapsed!==undefined){
        go=now()-elapsed-startCompensation(me()!.ping)
        launch()
      }
      if(game.done){complete();return}
      // A loaded main thread can also delay GO itself. Catch up to the
      // host's freshest clock sample, never move backwards on late packets.
      if(elapsed!==undefined){
        const lag=elapsed-(now()-go)
        if(lag>45)go-=lag
      }
    }
  }

  async function load(){
    const current=round,key=ticket
    const active=()=>phase==='loading'&&round===current&&ticket===key
    phase='loading';loadAt=now();retiring=false;reported=0;view.hide();announce()
    pendingVote=undefined
    chat.nextRound()
    table.reset()
    tiles.reset();tileGuest.reset()
    hooks.progress(0,lobby.players.length,false)
    social?.screen('racing')
    try{
      const world=await hooks.load(lobby.course,active)
      if(!world||!active())return
      raceLaps=lobby.laps
      const relayIds=new Set<number>()
      if(host){
        for(const [id,slot] of guests)if(cloudRelay(slot.link))relayIds.add(id)
      }else if(cloudRelay(upstream))relayIds.add(self)
      game=createNetRace(world.track,lobby.players,self,raceLaps,world.drive,relayIds)
      if(host)markLoaded(0)
      else{
        hooks.progress(Math.max(1,reported),lobby.players.length,true)
        upstream?.send({t:'loaded',round})
      }
    }catch(e){
      console.error(e)
      if(!active())return
      if(!host)upstream?.send({t:'failed',round})
      abort()
    }
  }
  function markLoaded(id:number){
    if(loaded.has(id))return
    loaded.add(id)
    hooks.progress(loaded.size,lobby.players.length,loaded.has(0))
    launch()
  }
  function launch(){
    if(phase!=='loading'||!game)return
    if(host){
      if(!lobby.players.every(p=>loaded.has(p.id)))return
      go=now()+3200
      broadcast({t:'go',round,at:go,sent:now()})
    }
    phase='race';lastBroadcast=0;lastDomestic=-Infinity
    hooks.begin()
  }
  function abort(){
    if(host){broadcast({t:'abort',round});resetReady()}
    if(kind==='quick'){toDirectory();return}
    phase='lobby';game=undefined
    hooks.home();message='有车手未完成加载，请重新准备'
    publish()
  }
  function complete(){
    if(phase!=='race'||!game)return
    const result=game.standings()
    // Keep the final state for a returning driver's existing ticket. Offline
    // seats still expire on the usual timer, or immediately on explicit exit.
    if(host){
      finalState=game.snapshot()
      finalRetries=5
      for(const {link} of guests.values())if(link?.sendGroup)awaitingFinal.add(link)
    }else if(upstream?.route==='domestic'){
      completedRound=round
      upstream.send({t:'received',round})
    }
    phase='results';game=undefined
    if(host){
      resetReady()
      for(const [id,g] of guests)if(!g.key)drop(id,true)
      publish()
    }
    hooks.finish(result)
  }
  function ping(id:number,time:number){
    const slot=guests.get(id)!
    slot.pingAt=time
    const packet:Packet={t:'ping',time,rtt:member(id)?.ping}
    if(phase==='loading')Object.assign(packet,{round,loaded:loaded.size})
    slot.link?.send(packet)
  }
  function catchUp(time:number){
    if(!game)return
    // Let the local clock, never a packet's frame number, advance physics
    // when a socket callback or timer runs before the next WebGL frame.
    if(document.hidden)game.tick(time-go,idle)
    else if(hooks.readInput&&time-go-game.simulatedMs>65)game.tick(time-go,hooks.readInput)
  }
  function pulse(){
    const time=now()
    if(!host&&waitingSince&&time-waitingSince>(self?20000:joinDeadline)){
      fail(self?'房主连接已断开，请重新加入':'没有连到房主，请核对房间码或更换网络')
      return
    }
    if(host&&phase==='lobby'&&table.expire(time))syncTable()
    if(host&&phase==='lobby'&&votes.expire(time))publish()
    if(host&&kind==='quick'&&phase==='lobby'){
      if(!canLaunch(lobby))deadline=0
      else if(!deadline)deadline=time+8000
      const remaining=deadline?Math.max(1,Math.ceil((deadline-time)/1000)):0
      if(remaining!==countdown){countdown=remaining;publish()}
      // Allow a short grace period for assigned drivers still connecting.
      if(deadline&&time>=deadline&&(time>=deadline+3000||lobby.players.length>=(pair?.size??2)))startRace()
    }
    if(host&&time-lastPing>=1600){
      lastPing=time
      if(finalState&&awaitingFinal.size&&finalRetries>0){
        const recipients=[...awaitingFinal]
        recipients[0].sendGroup?.(recipients,{t:'state',round,data:finalState,elapsed:0})
        if(!--finalRetries)awaitingFinal.clear()
      }
      for(const [id,g] of guests){
        if(g.link)ping(id,time)
        else if(g.key&&time-g.offlineAt>=(phase==='lobby'&&kind==='quick'?6000:18000))drop(id,true)
      }
      if(phase==='lobby'||phase==='results')publish()
    }
    if(phase==='loading' && time-loadAt>35000){
      if(host)abort()
      else fail('赛道加载超时，请重新加入')
    }
    if(phase!=='race'||!game)return
    catchUp(time)
    if(time-lastBroadcast<38)return
    lastBroadcast=time
    if(host){
      const final=game.done?game.snapshot():undefined
      const domestic:Link[]=[]
      let firstId:number|undefined
      for(const [id,g] of guests){
        if(g.link?.sendGroup){firstId??=id;domestic.push(g.link)}
        else g.link?.send({t:'state',round,data:final??game.snapshot(id),elapsed:time-go})
      }
      // One authoritative checkpoint covers all admitted GOBE players.
      // Inputs still travel every 50 ms. Final results bypass the rate timer.
      if(domestic.length&&(final||time-lastDomestic>=96)){
        lastDomestic=time
        const data=final??game.snapshot(domestic.length===1?firstId:undefined)
        domestic[0].sendGroup!(domestic,{t:'state',round,data,elapsed:time-go},!final)
      }
      if(game.done)complete()
    }else{
      const data=game.inputs()
      if(data.words.length)upstream?.send({t:'input',round,data})
    }
  }
  function back(){
    if(phase!=='results')return
    if(kind==='quick'){toDirectory();return}
    hooks.home();phase='lobby';message='';show()
    if(!host&&kind==='private')upstream?.send({t:'onGrid',round})
  }
  function retire(){
    if(phase!=='race')return
    if(host)game?.retire(self)
    else{retiring=true;upstream?.send({t:'retire',round})}
  }
  window.addEventListener('pagehide',()=>{if(phase!=='off')leave()})
  function join(code:string){
    if(phase==='off')open()
    if(phase!=='home'||kind==='quick')return false
    void view.confirmRoute().then(proceed=>{
      if(proceed&&phase==='home')connect(social?.state.me.name||name,code)
    })
    return true
  }
  function canInvite(){
    return kind!=='quick'&&!atMahjong()&&!sealed&&me()?.online===true&&lobby.players.length<capacity
  }
  async function hostInvitation(){
    if(phase==='off')open()
    if(kind==='quick')return
    if(phase==='home'){
      if(!await view.confirmRoute()||phase!=='home')return
      connect(social?.state.me.name||name)
      const start=now()
      while(waitingForRoom()&&now()-start<90000)await new Promise(r=>setTimeout(r,150))
    }
    if(phase==='lobby'&&canInvite())
      return {code,course:lobby.course,laps:lobby.laps}
  }
  function waitingForRoom(){return phase==='connecting'}
  function again(){
    if(phase!=='results'||kind==='quick')return
    // Only the host can arm a rematch, and only by explicitly choosing it.
    // Any change to this grid or race cancels the pending launch.
    rematch=host&&lobby.players.length>1&&lobby.players.every(p=>p.online)
    back()
    if(!host)upstream?.send({t:'ready',ready:true,revision,round})
    else if(rematch&&canLaunch(lobby))startRace()
  }
  return {open,park:openPark,back,leave:exitRoom,retire,join,hostInvitation,again,toDirectory,chat,
    get race(){return phase==='race'?game:undefined},
    get label(){return kind==='quick'?'快速匹配':kind==='public'?'公开赛':'好友赛'},
    get quick(){return kind==='quick'},
    get id(){return self},get laps(){return raceLaps},
    get elapsed(){return now()-go},get roster(){return lobby.players},
    get status(){
      if(!host&&!upstream)return '正在重连…'
      if(lobby.players.some(p=>!p.online))return '车手掉线'
      if(host){
        const slowest=Math.max(0,...lobby.players.map(p=>p.ping))
        return slowest?'房主 · '+slowest+' ms':'房主'
      }
      const route=upstream?.route==='domestic'?'国内 ':upstream?.route==='relay'&&relayHost()?'中转 ':''
      return route+(me()?.ping??0)+' ms'
    }
  }
}
