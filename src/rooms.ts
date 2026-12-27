import type { CourseId } from './catalog'
import type { createDrive, DriveInput, Track } from './drive'
import { createNetRace, startCompensation, type NetPlayer, type NetStanding } from './net-race'
import { canLaunch, capacity, cleanName, invite, parseLobby, player, randomKey, roomCode, version, type Lobby } from './net-protocol'
import { networkMode, openLink, type Link, type Packet } from './link'
import { createDirectory, type Pair, type RoomKind } from './directory'
import { onlineHost,relayHost } from './endpoint'
import { directSupport } from './transport'
import { probeRelay } from './relay-probe'
import { createRoomView } from './room-view'

type Hooks={
  readInput?:()=>DriveInput
  home:()=>void
  selected:()=>Pick<NetPlayer,'car'|'paint'|'kit'|'profile'> & {course:CourseId}
  garage:(picked:()=>void)=>void
  load:(course:CourseId)=>Promise<{drive:ReturnType<typeof createDrive>,track:Track}>
  begin:()=>void
  finish:(result:NetStanding[])=>void
}
type Phase='off'|'home'|'connecting'|'lobby'|'loading'|'race'|'results'
type Slot={key:string,link?:Link,offlineAt:number,pingAt:number}
type Game=ReturnType<typeof createNetRace>
const now=()=>performance.now()
const idle=()=>({throttle:false,brake:false,steer:0,drift:false,nitro:false})
const failures:Record<string,string>={
  full:'房间已满，最多 6 人',started:'比赛已开始，请在结算后再加入',closed:'房主已解散房间',
  version:'游戏版本不一致，请刷新后重试',invalid:'好友信息无效，请检查昵称并重试'
}

export function createRooms(hooks:Hooks){
  let phase:Phase='off', host=false, self=0, code='', name='', message=''
  let lobby:Lobby={players:[],course:'harbor',laps:1}
  let stop:(()=>void)|undefined,upstream:Link|undefined,watch:number|undefined
  let game:Game|undefined,round=0,go=0,lastBroadcast=0,waitingSince=0,loadAt=0
  let finalState:ReturnType<Game['snapshot']>|undefined,raceLaps=1
  let kind:RoomKind='private',quickCourse:CourseId|'any'='any'
  let pair:Pair|undefined,queuedSince=0,avoid='',deadline=0,countdown=0
  let queueClock:number|undefined,failedPairs=0
  let warming:AbortController|undefined
  const directory=createDirectory(assignment)
  let companion=false,sealed=false
  const routes=new Set<'direct'|'relay'>()
  let retiring=false
  let ticket='',lastPing=0,revision=0
  const loaded=new Set<number>(),guests=new Map<number,Slot>()
  const member=(id:number)=>lobby.players.find(p=>p.id===id)
  const me=()=>member(self)
  const pending=new Set<Link>()
  const view=createRoomView({
    assist(active){
      companion=active
      if(phase==='home'){message=active?'手机已连接，现在可以使用公网好友房间码':'';show()}
    },
    host:n=>connect(n),join:(c,n)=>connect(n,c),leave:()=>leave(),
    publish:n=>connect(n,undefined,0,'public'),
    quick(n,course){
      if(phase!=='home'||kind==='quick'||directory.state.status!=='online')return
      name=cleanName(n)
      if(!name)return
      try{localStorage.setItem('lumen.friend.name',name)}catch{}
      queuedSince=now();quickCourse=course;kind='quick';message='';code=''
      // A relay-only player cannot meet the quick-match host deadline
      // during a cold start. Wait outside the queue and allow cancellation.
      const relay=networkMode()==='online'?relayHost():''
      if(relay&&!onlineHost()&&directSupport()){
        const probe=new AbortController()
        warming=probe
        message='正在连接中转，首次唤醒约需 1 分钟，就绪后自动匹配'
        void probeRelay(relay,probe.signal,75000).then(ms=>{
          if(probe.signal.aborted)return
          warming=undefined
          if(ms===undefined){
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
      if(kind==='quick')return
      if(phase!=='lobby'||!me()?.online||(!host&&me()?.ready))return
      hooks.garage(()=>{
        if(phase!=='lobby')return
        if(host){
          const {car,paint,kit}=hooks.selected()
          Object.assign(me()!,{car,paint,kit})
          publish()
        }else upstream?.send({t:'car',p:myInfo()})
      })
    },
    config(course,laps){
      if(kind==='quick'||!host || phase!=='lobby' || (lobby.course===course&&lobby.laps===laps))return
      lobby.course=course;lobby.laps=laps;revision++
      resetReady()
      publish()
    },
    ready(ready){
      if(kind!=='quick'&&!host&&phase==='lobby'&&me()?.online)upstream?.send({t:'ready',ready,revision})
    },
    start(){if(kind!=='quick')startRace()}
  })
  function startRace(){
    if(!host||phase!=='lobby'||!canLaunch(lobby))return
    round++;loaded.clear();finalState=undefined
    broadcast({t:'load',round,lobby})
    void load()
  }
  function myInfo():NetPlayer{
    const {car,paint,kit,profile}=hooks.selected()
    return {id:self,name,car,paint,kit,profile}
  }
  function announce(){
    if(warming||companion||sealed||phase==='loading'||phase==='race'||phase==='results'){
      directory.pause()
    }else if(kind==='quick'){
      directory.set({op:'quick',course:quickCourse,code:pair?.code,ready:!!pair?.host&&phase==='lobby',avoid:avoid||undefined})
    }else if(phase==='home')directory.set({op:'watch'})
    else if(phase==='lobby'&&host&&kind==='public'){
      directory.set({op:'publish',code,name,course:lobby.course,laps:lobby.laps,count:lobby.players.length})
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
    announce()
    if(phase==='race'||phase==='results'||phase==='loading')return
    const queued=kind==='quick'&&phase!=='lobby'?(now()-queuedSince)/1000:-1
    const active=new Set([...guests.values()].flatMap(g=>g.link?.route?[g.link.route]:[]))
    const network=host?(active.size>1?'混合联机':active.has('relay')?'服务器中转':active.has('direct')?'玩家直连':
      routes.size===2?'双通道':routes.has('relay')?'服务器中转':routes.has('direct')?'玩家直连':''):
      upstream?.route==='relay'?'服务器中转':upstream?.route==='direct'?'玩家直连':''
    view.show({...lobby,companion,sealed,network,code,self,name,message,kind,quickCourse,countdown,queued,
      directory:directory.state,relay:!!onlineHost(),screen:phase==='lobby'?'room':phase==='home'?'home':'busy'})
  }
  function broadcast(p:Packet){
    for(const g of guests.values())g.link?.send(p)
  }
  function publish(){
    if(host)broadcast({t:'lobby',lobby,revision,countdown,sealed})
    show()
  }
  function resetReady(){
    for(const p of lobby.players)p.ready=p.id===0
  }
  function clear(){
    stop?.();stop=undefined
    clearInterval(watch)
    upstream=undefined
    loaded.clear();guests.clear();pending.clear();routes.clear();sealed=false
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
    if(!host)upstream?.send({t:'bye'})
    clear();endQueue();phase='home';message='';code=''
    hooks.home();show()
  }
  function leave(){
    if(host)broadcast({t:'reject',reason:'closed'})
    else upstream?.send({t:'bye'})
    clear();endQueue();directory.close();phase='off';view.hide(true)
    hooks.home()
    if(invite(location.hash)||location.hash==='#lobby')try{history.replaceState(null,'',location.pathname+location.search)}catch{}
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
  function open(){
    if(phase!=='off')return
    directory.open()
    code=invite(location.hash)
    try{name=cleanName(localStorage.getItem('lumen.friend.name'))}catch{}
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
    try{localStorage.setItem('lumen.friend.name',name)}catch{}
    host=!join;code=match?.code||join||roomCode();ticket=randomKey()
    phase='connecting';waitingSince=now()
    message=match?'已匹配，正在连接…':host?'正在创建房间…':'正在连接房主…'
    show()
    stop=openLink(code,host,{
      seal(){
        if(!guests.size&&phase!=='loading'&&phase!=='race'&&phase!=='results')return false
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
          link.send({t:'join',v:version,key:ticket,match:pair?.key,p:myInfo()})
        }
      },
      closed(link){
        if(host){
          pending.delete(link)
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
    },directory.token)
    watch=window.setInterval(pulse,50)
  }
  function reject(link:Link,reason:string){
    link.send({t:'reject',reason})
    window.setTimeout(link.close,300)
  }
  function admit(link:Link,p:Packet){
    if(p.t!=='join'||p.v!==version)return reject(link,'version')
    if(typeof p.key!=='string'||!/^[a-f0-9]{32}$/.test(p.key))return reject(link,'invalid')
    if(kind==='quick'?(!pair||p.match!==pair.key):p.match!==undefined)return reject(link,'invalid')
    const known=[...guests.entries()].find(([,g])=>g.key===p.key)
    if(!known&&sealed)return reject(link,'closed')
    if(!known && phase!=='lobby' && phase!=='results')return reject(link,'started')
    if(!known && lobby.players.length>=capacity)return reject(link,'full')
    const id=known?.[0]??Array.from({length:capacity-1},(_,i)=>i+1).find(i=>!member(i))!
    const person=player(p.p,id)
    if(!person)return reject(link,'invalid')
    const old=known?.[1].link
    guests.set(id,{key:p.key,link,offlineAt:0,pingAt:0})
    old?.close()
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
    lobby.players.sort((a,b)=>a.id-b.id)
    link.send({t:'welcome',id,lobby,revision,kind,sealed,countdown,time:now(),round,playing:phase==='race',go,
      result:known?finalState:undefined})
    if(phase==='race'&&game)link.send({t:'state',round,data:game.snapshot(id)})
    message=''
    publish()
    ping(id,now())
  }
  function drop(id:number,quit:boolean){
    const slot=guests.get(id),p=member(id)
    if(!slot||!p)return
    const old=slot.link
    slot.link=undefined;slot.offlineAt=now()
    p.online=p.ready=false
    if(quit){
      old?.close()
      if(phase==='race'){game?.retire(id);slot.key=''}
      else{guests.delete(id);lobby.players=lobby.players.filter(m=>m.id!==id)}
    }
    if(phase==='loading')abort()
    else publish()
  }
  function hostPacket(link:Link,p:Packet){
    if(pending.delete(link)){admit(link,p);return}
    const entry=[...guests.entries()].find(([,g])=>g.link===link)
    if(!entry)return
    const [id,slot]=entry
    const m=member(id)!
    if(p.t==='bye'){drop(id,true);return}
    if(p.t==='pong' && slot.pingAt===p.time){
      m.ping=Math.round(Math.max(0,now()-slot.pingAt));return
    }
    if(phase==='lobby'||phase==='results'){
      if(kind==='quick')return
      if(p.t==='ready'&&typeof p.ready==='boolean' && revision===p.revision){
        m.ready=p.ready;publish()
      }else if(p.t==='car'&&!m.ready){
        const next=player(p.p,id)
        if(next){m.car=next.car;m.paint=next.paint;m.kit=next.kit;publish()}
      }
      return
    }
    if(p.round!==round)return
    if(phase==='loading'){
      if(p.t==='loaded'){loaded.add(id);launch()}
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
    return link?.route==='relay'&&networkMode()==='online'&&!!relayHost()
  }
  function guestPacket(p:Packet){
    if(p.t==='reject'){
      fail(typeof p.reason==='string'&&Object.hasOwn(failures,p.reason)?failures[p.reason]:'无法加入此房间')
      return
    }
    if(p.t==='welcome'){
      if(typeof p.id!=='number'||!Number.isInteger(p.id)||p.id<=0||p.id>=capacity)return fail('房间信息异常')
      self=p.id
      const room=parseLobby(p.lobby,self)
      if(!room||typeof p.time!=='number'||!Number.isFinite(p.time))return fail('房间信息异常')
      if((p.kind==='quick')!==!!pair || pair&&room.course!==pair.course)return fail('房间不匹配')
      kind=pair?'quick':p.kind==='public'?'public':'private'
      sealed=p.sealed===true
      lobby=room;waitingSince=0;message=''
      revision=Number(p.revision)||0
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
        phase='lobby'
      }
      show();return
    }
    if(p.t==='ping' && typeof p.time==='number' && Number.isFinite(p.time)){
      upstream?.send({t:'pong',time:p.time})
      return
    }
    if(p.t==='lobby'){
      const room=parseLobby(p.lobby,self)
      if(room){
        sealed=p.sealed===true
        lobby=room;revision=Number(p.revision)||0
        if(typeof p.countdown==='number'&&Number.isInteger(p.countdown)&&p.countdown>=0&&p.countdown<=12)countdown=p.countdown
        show()
      }
      return
    }
    if(p.t==='load' && phase==='lobby' && typeof p.round==='number' && Number.isSafeInteger(p.round)){
      const room=parseLobby(p.lobby,self)
      if(!room||!canLaunch(room))return
      lobby=room;round=p.round
      void load()
      return
    }
    if(p.round!==round)return
    if(p.t==='abort'&&phase==='loading'){abort();return}
    if(p.t==='go'&&phase==='loading'&&game&&typeof p.at==='number'&&Number.isFinite(p.at)&&typeof p.sent==='number'&&Number.isFinite(p.sent)){
      // The WebGL warmup may have queued old pings. Start timing from the
      // freshly received launch message and compensate only its transit time.
      go=now()+(p.at-p.sent)-startCompensation(me()!.ping)
      if(Math.abs(go-now())>15000)return fail('发车时间不同步，请重新入房')
      launch()
    }else if(p.t==='state'&&phase==='race'&&game){
      if(!game.apply(p.data))return
      if(game.done){complete();return}
      // A loaded main thread can also delay GO itself. Catch up to the
      // host's freshest clock sample, never move backwards on late packets.
      if(typeof p.elapsed==='number' && p.elapsed>=-3500 && p.elapsed<=600500){
        const lag=p.elapsed-(now()-go)
        if(lag>45)go-=lag
      }
    }
  }

  async function load(){
    const current=round,key=ticket
    phase='loading';loadAt=now();retiring=false;view.hide();announce()
    try{
      const world=await hooks.load(lobby.course)
      if(phase!=='loading'||round!==current||ticket!==key)return
      raceLaps=lobby.laps
      const relayIds=new Set<number>()
      if(host){
        for(const [id,slot] of guests)if(cloudRelay(slot.link))relayIds.add(id)
      }else if(cloudRelay(upstream))relayIds.add(self)
      game=createNetRace(world.track,lobby.players,self,raceLaps,world.drive,relayIds)
      if(host){loaded.add(0);launch()}
      else upstream?.send({t:'loaded',round})
    }catch(e){
      console.error(e)
      if(phase!=='loading'||round!==current||ticket!==key)return
      if(!host)upstream?.send({t:'failed',round})
      abort()
    }
  }
  function launch(){
    if(phase!=='loading'||!game)return
    if(host){
      if(!lobby.players.every(p=>loaded.has(p.id)))return
      go=now()+3200
      broadcast({t:'go',round,at:go,sent:now()})
    }
    phase='race';lastBroadcast=0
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
    if(host)finalState=game.snapshot()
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
    slot.link?.send({t:'ping',time})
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
    if(!host&&waitingSince&&time-waitingSince>(!self&&relayHost()?82000:20000)){
      fail(self?'房主连接已断开，请重新加入':'没有连到房主，请核对房间码或更换网络')
      return
    }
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
      for(const [id,g] of guests)g.link?.send({t:'state',round,data:final??game.snapshot(id),elapsed:time-go})
      if(game.done)complete()
    }else upstream?.send({t:'input',round,data:game.inputs()})
  }
  function back(){
    if(phase!=='results')return
    if(kind==='quick'){toDirectory();return}
    hooks.home();phase='lobby';message='';show()
  }
  function retire(){
    if(phase!=='race')return
    if(host)game?.retire(self)
    else{retiring=true;upstream?.send({t:'retire',round})}
  }
  window.addEventListener('pagehide',()=>{if(phase!=='off')leave()})
  return {open,back,leave,retire,
    get race(){return phase==='race'?game:undefined},
    get label(){return kind==='quick'?'快速匹配':kind==='public'?'公开赛':'好友赛'},
    get quick(){return kind==='quick'},
    get id(){return self},get laps(){return raceLaps},
    get elapsed(){return now()-go},get roster(){return lobby.players},
    get status(){
      if(!host&&!upstream)return '正在重连…'
      if(lobby.players.some(p=>!p.online))return '车手掉线'
      return host?'房主':(upstream?.route==='relay'&&relayHost()?'中转 ':'')+(me()?.ping??0)+' ms'
    }
  }
}
