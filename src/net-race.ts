import {createDrive,wallLimit,type DriveInput,type Handling,type Track} from './drive.ts'
import {capacity,object} from './net-protocol.ts'
import type {Kit} from './custom.ts'

type Drive=ReturnType<typeof createDrive>
type Pose=Pick<Drive,'s'|'offset'|'speed'|'heading'|'steer'|'drift'|'boost'|'airHeight'|'airPitch'>
export type NetPlayer={id:number,name:string,car:number,paint?:number,kit?:Kit,profile:Handling,uid?:string,avatar?:number}
export type NetStanding=NetPlayer & {
  state:Pose,lap:number,times:number[],total:number,finish:number,dnf:boolean,distance:number
}

const HZ=60
const GRACE=15 // frames of jitter before a missing command becomes neutral
const BUFFER=2.5 // Keep side-by-side cars visible at 200 km/h.
const COAST=6 // At most 100 ms of visual prediction if no new packet arrives.
const SETTLE=4 // Recover a short dropout over up to 67 ms.
const HISTORY=GRACE*3
// A relayed command and its authoritative echo cross the relay twice.
// Extend only local buffers. Never enlarge packets or accept future input.
const RELAY_GRACE=72
const RELAY_HISTORY=132
const LIMIT=10*60*HZ
const FINISH_WINDOW=10
const RESET=1<<11

// A lobby RTT can contain a long WebGL stall. If the route improves before
// GO, the local clock must still stay inside the host's future-frame limit.
export function startCompensation(ping:number){
  return Math.min(140,ping/2)
}

// Even a completely idle keyboard has a manual spray binding. Omitting
// these flags would select the offline AI's automatic single-spray path.
const neutral:DriveInput={throttle:false,brake:false,steer:0,drift:false,nitro:false,spray:false,autoSpray:false}

// Inputs are digital, including the key-down edges from the existing input queue.
// Steering uses two bits. A zero word is neutral, including on lost packets.
export function pack(i:DriveInput,reset:boolean){
  return (i.steer<0?1:i.steer>0?2:0) | (i.throttle?4:0) | (i.brake?8:0) |
    (i.drift?16:0) | (i.nitro?32:0) | (i.spray?64:0) | (i.autoSpray?128:0) |
    (i.sprayTap?256:0) | (i.driftTap?512:0) | (i.nitroTap?1024:0) | (reset?RESET:0)
}
export function unpack(n:number):DriveInput{
  if(!n)return neutral
  return {steer:n&1?-1:n&2?1:0,throttle:!!(n&4),brake:!!(n&8),
    drift:!!(n&16),nitro:!!(n&32),spray:!!(n&64),autoSpray:!!(n&128),
    sprayTap:!!(n&256),driftTap:!!(n&512),nitroTap:!!(n&1024)}
}
const finite=(n:unknown,min:number,max:number):n is number=>
  typeof n==='number' && Number.isFinite(n) && n>=min && n<=max
const integer=(n:unknown,min:number,max:number):n is number=>finite(n,min,max)&&Number.isInteger(n)
const sum=(times:number[])=>times.reduce((s,v)=>s+v,0)

// A guest needs all drift/jet timers to resume, even midway through a double
// spray. Only locally defined primitive fields are writable. The wire carries
// no property names, methods, car tuning, track objects or prototype keys.
function checkpoints(d:Drive){
  // Pad rollback and R10 preload stay local. R12 also needs the load
  // sampled on entry, fractional distance under lock and the coast type.
  const skip=new Set(['track','profile','carId','tune','splits','coast','burstKind',
    'padHeading','padTravel','preloadTicks','rollingLoad'])
  const keys=Object.keys(d).filter(k=>!skip.has(k) &&
    ['number','boolean'].includes(typeof Reflect.get(d,k))).sort()
  const flags=keys.map(k=>typeof Reflect.get(d,k)==='boolean')
  const bursts=['','single','double','combo'] as const
  // Subtracting two accumulated headings can leave a full-lock slide just past ±π.
  const angleLimit=Math.PI+1e-9
  function save(car:Drive){
    const values=keys.map(k=>Number(Reflect.get(car,k)))
    const coast=Reflect.get(car,'coast')
    return {values,burst:bursts.indexOf(car.burstKind),splits:car.splits.slice(),
      coast:coast?[coast.elapsed,coast.duration,coast.drift,coast.load,coast.angle,Number(coast.trimmed)] as number[]:[]}
  }
  function valid(data:unknown):data is ReturnType<typeof save>{
    if(!object(data))return false
    const {values,burst,splits,coast}=data
    return Array.isArray(values) && values.length===keys.length &&
      keys.every((key,i)=>key==='arcTurn' ? finite(values[i],0,4)
        : key==='entrySpeed' ? finite(values[i],0,100)
        : key==='carveTicks' ? finite(values[i],0,180)
        : key==='pressure' || key==='bendLoad' ? finite(values[i],0,1)
        : flags[i]?integer(values[i],0,1):finite(values[i],-1e6,1e6)) &&
      integer(burst,0,bursts.length-1) && Array.isArray(splits) && splits.length<=2 &&
      splits.every(v=>finite(v,0,LIMIT/HZ)) && Array.isArray(coast) &&
      (!coast.length || coast.length===6 &&
        finite(coast[0],-1000,1000) && finite(coast[1],0,1000) && coast[1]>0 &&
        finite(coast[2],-1000,1000) && finite(coast[3],-1000,1000) &&
        finite(coast[4],-angleLimit,angleLimit) && integer(coast[5],0,1))
  }
  function restore(car:Drive,data:ReturnType<typeof save>){
    keys.forEach((k,i)=>Reflect.set(car,k,flags[i]?!!data.values[i]:data.values[i]))
    car.burstKind=bursts[data.burst]
    car.splits=data.splits.slice()
    const [elapsed,duration,drift,load,angle,trimmed]=data.coast
    Reflect.set(car,'coast',duration?{elapsed,duration,drift,load,angle,trimmed:!!trimmed}:undefined)
  }
  return {save,valid,restore}
}

type Sample={frame:number,distance:number,state:Pose}
type Status=Sample & {id:number,times:number[],dnf:boolean}
type Driver={
  player:NetPlayer,drive:Drive,frame:number,times:number[],commands:Map<number,number>,
  status:Status,trail:Sample[]
  correction?:{frame:number,ds:number,offset:number,heading:number,coast:number,span:number}
}
function pose(d:Drive):Pose{
  const {s,offset,speed,heading,steer,drift,boost,airHeight,airPitch}=d
  return {s,offset,speed,heading,steer,drift,boost,airHeight,airPitch}
}
const yaw=(da:number)=>Math.atan2(Math.sin(da),Math.cos(da))
const bounded=(value:number,limit:number)=>Math.max(-limit,Math.min(limit,value))
// A reversal or a single noisy sample must not set the projected heading.
function trend(previous:number,current:number,limit:number){
  return previous*current<=0?0:bounded(current,Math.min(limit,Math.abs(previous)))
}
const FORK_MARGIN=2.4
function nearFork(track:Track,s:number){
  const f=track.divider
  return f && s>=f.start-FORK_MARGIN && s<=f.end+FORK_MARGIN
}
function sample(r:Driver,status:Status,track:Track,frame:number){
  const prev=r.trail[r.trail.length-1],dt=status.frame-prev.frame
  if(dt<=0)return
  // A reset, a different branch or a reconnect is a cut. Never replay
  // positions across a median or fly back over a gap.
  const a=prev.state,b=status.state,f=track.divider
  const split=f?(f.left+f.right)/2:0
  const cut=dt>GRACE || Math.abs(b.offset-a.offset)>4 ||
    (a.airHeight>0 && prev.distance-status.distance>2.5) ||
    (Math.abs(a.speed)>12 && Math.abs(b.speed)<4) ||
    (nearFork(track,a.s)&&nearFork(track,b.s)&&(a.offset-split)*(b.offset-split)<0)
  // Only reconcile previously extrapolated poses. On-time packets still
  // pass straight through the same 2.5-frame interpolation buffer.
  const before=!cut && prev.frame>0 && frame>prev.frame && !a.airHeight && !b.airHeight
    ?present(r,frame,track):undefined
  r.correction=undefined
  if(cut)r.trail.length=0
  r.trail.push(status)
  if(r.trail.length>BUFFER+4)r.trail.shift()
  if(!before)return
  const after=smooth(r.trail,frame,track)
  const diff=before.s-after.s
  const ds=diff-Math.round(diff/track.length)*track.length
  const offset=before.offset-after.offset,heading=yaw(before.heading-after.heading)
  if(Math.abs(ds)<10 && Math.abs(offset)<2 && Math.abs(heading)<.5 &&
     !nearFork(track,before.s) && !nearFork(track,after.s)){
    // A late 10 Hz stream can spend part of each interval frozen at
    // COAST. Pay back the corresponding distance during those frames,
    // instead of speeding up first and then stopping until the next packet.
    // Only do this when the error matches the expected missing distance.
    const coast=Math.max(0,COAST-(frame-status.frame))
    const gap=dt-coast,travel=(status.distance-prev.distance)/dt
    const paced=dt<=COAST && gap>=1 && Math.abs(ds+gap*travel)<Math.abs(travel)*.25 &&
      Math.abs(offset+gap*(b.offset-a.offset)/dt)<.08 && Math.abs(heading+gap*yaw(b.heading-a.heading)/dt)<.025
    // A missing 10 Hz checkpoint leaves a larger error than ordinary jitter.
    // Spread the catch-up over one normal packet interval. Do not extend
    // prediction, extrapolate through forks, or delay a reset/finish.
    const settle=dt>COAST&&Math.abs(ds)>3?COAST:SETTLE
    r.correction={frame,ds,offset,heading,coast:paced?coast:0,span:paced?dt:settle}
  }
}
function present(r:Driver,frame:number,track:Track):Pose{
  const p=smooth(r.trail,frame,track),c=r.correction
  // Settle only the difference, once per unit of race time. Reading
  // standings twice in one frame must not advance the visible position.
  if(!c || frame>=c.frame+c.span || nearFork(track,p.s))return p
  const age=frame-c.frame
  const weight=Math.min(1,(c.span-age)/(c.span-c.coast))
  const s=(p.s+c.ds*weight+track.length)%track.length
  const offset=p.offset+c.offset*weight,heading=p.heading+c.heading*weight
  if(!nearFork(track,s) && Math.abs(offset)<=wallLimit(track.halfWidth,heading)){
    p.s=s;p.offset=offset;p.heading=heading
  }
  return p
}
function smooth(trail:Sample[],frame:number,track:Track):Pose{
  const {length}=track
  const i=trail.findIndex(c=>c.frame>=frame)
  if(i===0 || trail.length<2)return {...trail[0].state}
  if(i<0){
    const b=trail[trail.length-1],a=trail[trail.length-2]
    const dt=b.frame-a.frame
    const lead=Math.min(COAST,frame-b.frame),speed=Math.abs(b.state.speed)
    const delta=lead*bounded((b.distance-a.distance)/dt,speed/HZ*1.25)
    const p={...b.state,s:(b.state.s+delta+length)%length}
    // Don't coast into a divider while waiting for the driver's lane choice.
    // Hold outside its tip, without backing up past the last confirmed pose.
    const fork=track.divider
    if(fork && nearFork(track,p.s)){
      const width=-wallLimit(0,p.heading)
      if(p.offset>fork.left-width && p.offset<fork.right+width)
        p.s=delta>0?Math.max(b.state.s,fork.start-FORK_MARGIN):Math.min(b.state.s,fork.end+FORK_MARGIN)
      return p
    }
    // At 10 Hz a frozen lateral position makes drifting cars step sideways.
    // Continue only small, grounded turns, clear of walls and split roads.
    const prev=trail[trail.length-3]
    if(prev && speed>4 && !a.state.airHeight && !p.airHeight && !nearFork(track,b.state.s)){
      const span=a.frame-prev.frame
      const offset=p.offset+lead*trend((a.state.offset-prev.state.offset)/span,
        (p.offset-a.state.offset)/dt,Math.min(speed*.5,10)/HZ)
      const heading=p.heading+lead*trend(yaw(a.state.heading-prev.state.heading)/span,
        yaw(p.heading-a.state.heading)/dt,2.4/HZ)
      if(Math.abs(offset)<=wallLimit(track.halfWidth,heading)){p.offset=offset;p.heading=heading}
    }
    return p
  }
  const a=trail[i-1],b=trail[i]
  const t=(frame-a.frame)/(b.frame-a.frame)
  const lerp=(x:number,y:number)=>x+(y-x)*t
  const pos=lerp(a.distance,b.distance)
  const x=a.state,y=b.state,angle=y.heading-x.heading
  const s=((pos%length)+length)%length,heading=x.heading+yaw(angle)*t
  let offset=lerp(x.offset,y.offset)
  const fork=track.divider
  // A chord between two valid samples can clip the nose of the divider.
  // Use the confirmed lane inside it, with the same clearance as separateLanes.
  if(fork && s>=fork.start-2.2 && s<=fork.end+2.2){
    const lane=x.s>=fork.start-2.2 && x.s<=fork.end+2.2?x:y
    const width=-wallLimit(0,heading)
    offset=lane.offset>(fork.left+fork.right)/2
      ?Math.max(offset,fork.right+width):Math.min(offset,fork.left-width)
  }
  return {s,offset,
    speed:lerp(x.speed,y.speed),heading,
    steer:lerp(x.steer,y.steer),drift:lerp(x.drift,y.drift),boost:lerp(x.boost,y.boost),
    airHeight:lerp(x.airHeight,y.airHeight),airPitch:lerp(x.airPitch,y.airPitch)}
}
function advance(r:Driver,word:number){
  const d=r.drive,lap=d.lap
  if(word&RESET)d.respawn()
  d.step(unpack(word))
  if(d.lap!==lap)r.times.push(d.lastLap)
  r.frame++
}

/**
 * Non-contact racing. Both peers predict their own controls immediately.
 * Only the host simulates the other drivers and awards gates and finishes.
 * All clocks passed to tick are milliseconds since the shared GO signal.
 */
export function createNetRace(track:Track,players:NetPlayer[],self:number,laps:number,drive:Drive,
  relayIds:ReadonlySet<number>=new Set()){
  const host=self===0
  const codec=checkpoints(drive)
  const roster=players.slice().sort((a,b)=>a.id-b.id)
  if(!integer(laps,1,3) || !integer(roster.length,2,capacity) || roster[0].id!==0 ||
    roster.some((p,i)=>!integer(p.id,0,capacity-1) || p.id===roster[i-1]?.id) ||
    roster.find(p=>p.id===self)?.car!==drive.carId)throw new Error('Invalid race grid')
  const grid:Driver[]=roster.map((player,i)=>{
    const d=player.id===self?drive:createDrive(track,player.profile,player.car)
    d.profile=player.profile
    d.grid(0,3.2*(i-(roster.length-1)/2))
    const status={id:player.id,frame:0,distance:0,state:pose(d),times:[],dnf:false}
    return {player,drive:d,frame:0,times:[],commands:new Map(),status,trail:[status]}
  })
  const me=grid.find(r=>r.player.id===self)!
  const history=relayIds.has(self)?RELAY_HISTORY:HISTORY
  let now=0,renderFrame=0,requestedReset=false,serial=0
  let deadline=Infinity,refereeFrame=0
  const cutoffFrame=()=>Math.min(LIMIT,Math.ceil(deadline*HZ-1e-7))
  const finished=(s:Status)=>s.times.length===laps
  const stopped=(r:Driver)=>r.status.dnf||finished(r.status)
  function record(r:Driver,status:Status){
    r.status=status
    if(finished(status))deadline=Math.min(deadline,sum(status.times)+FINISH_WINDOW,LIMIT/HZ)
    if(r!==me && !stopped(r))sample(r,status,track,renderFrame-BUFFER)
  }
  function retire(id:number){
    const r=grid.find(row=>row.player.id===id)
    if(!host||!r||stopped(r))return
    r.status={...r.status,dnf:true}
    r.commands.clear()
  }
  function tick(elapsedMs:number,input:()=>DriveInput){
    if(!Number.isFinite(elapsedMs)||elapsedMs<0||grid.every(stopped))return
    renderFrame=Math.max(renderFrame,Math.min(LIMIT+GRACE,elapsedMs*HZ/1000))
    const sampledThrough=now
    now=Math.floor(renderFrame+1e-7)
    // On a long suspension the leader may cross during catch-up. Discover
    // that finish before simulating any other car beyond the new deadline.
    let cursor=sampledThrough
    do{
      const end=cutoffFrame()
      cursor=Math.min(now,end,cursor+FINISH_WINDOW*HZ-RELAY_GRACE)
      simulate(cursor,end,sampledThrough,input)
      if(cursor>=end)break
    }while(cursor<now&&!grid.every(stopped))

    // The official row stays at the line. Only the owner's live car moves,
    // with the same controls and physics, until the room closes the race.
    if(finished(me.status)&&!grid.every(stopped)){
      for(let f=Math.max(me.frame,sampledThrough)+1;f<=cursor;f++){
        if(f>now-GRACE&&requestedReset){drive.respawn();requestedReset=false}
        drive.step(f>now-GRACE?input():neutral)
      }
    }
  }
  function simulate(target:number,end:number,sampledThrough:number,input:()=>DriveInput){
    for(const r of grid){
      if((!host && r!==me) || stopped(r))continue
      const wait=relayIds.has(r.player.id)?RELAY_GRACE:GRACE
      // A guest keeps predicting across the line until the host confirms it.
      while(r.frame<target && (!host||r.times.length<laps)){
        const next=r.frame+1
        let word=0
        if(r===me){
          // A suspended tab cannot spend the elapsed seconds holding a new key.
          if(!host&&next<=sampledThrough){
            // A late checkpoint may rewind past the replay window. Never
            // spend a new tap on a frame we have already simulated.
            word=r.commands.get(next)??0
          }else if(next>now-GRACE){
            word=pack(input(),requestedReset)
            requestedReset=false
          }
          if(!host){
            r.commands.set(next,word)
            r.commands.delete(next-history)
          }
        }else{
          const received=r.commands.get(next)
          // The cutoff freezes target, not the delivery clock. Allow inputs
          // already in transit their usual grace period without extra ticks.
          if(received===undefined && next>now-wait && now<LIMIT+GRACE)break
          word=received??0
          r.commands.delete(next)
        }
        advance(r,word)
      }
      if(!host)continue
      // The line and the cutoff can fall inside the same physics tick.
      if(r.times.length===laps && sum(r.times)>deadline+1e-7)r.times.pop()
      if(r.frame!==r.status.frame)record(r,{id:r.player.id,frame:r.frame,state:pose(r.drive),
        distance:r.drive.raceDistance,times:r.times.slice(),dnf:false})
      if(r.frame>=end && !finished(r.status))retire(r.player.id)
    }
  }

  // Repeat recent commands to survive a dropped packet. First input wins,
  // delayed replacements cannot rewrite physics, and queued work is bounded.
  function inputs(){
    const words:number[]=[]
    if(stopped(me))return {frame:me.status.frame,words}
    for(let i=Math.max(1,me.frame-HISTORY+1,me.status.frame+1);i<=me.frame;i++)words.push(me.commands.get(i)??0)
    return {frame:me.frame,words}
  }
  function receive(id:number,payload:unknown){
    if(!host || !id || !object(payload))return false
    const r=grid.find(row=>row.player.id===id)
    const {frame,words}=payload
    if(!r||stopped(r)||!integer(frame,1,Math.min(now+GRACE,LIMIT))||frame<=r.frame ||
      !Array.isArray(words) || !words.length || words.length>Math.min(HISTORY,frame) ||
      !words.every(n=>integer(n,0,RESET*2-1) && (n&3)!==3))return false
    const end=cutoffFrame()
    if(frame-words.length>=end)return false
    for(let i=0;i<words.length;i++){
      const at=frame-words.length+1+i
      if(at>r.frame && at<=end && !r.commands.has(at))r.commands.set(at,words[i])
    }
    return true
  }
  // Each guest only needs its own prediction checkpoint. Other racers are
  // drawn from poses. Omit the recipient to retain a resumable final state.
  function snapshot(recipient?:number){
    return {serial:++serial,frame:now,rows:grid.map(r=>({...r.status,
      saved:r.player.id && (recipient===undefined || recipient===r.player.id)?codec.save(r.drive):undefined}))}
  }
  function valid(row:unknown,r:Driver,frame:number):row is Status{
    if(!object(row) || row.id!==r.player.id || !integer(row.frame,r.status.frame,frame) ||
      !finite(row.distance,-1e5,1e5) || typeof row.dnf!=='boolean' || !Array.isArray(row.times) ||
      row.times.length>laps || !row.times.every(t=>finite(t,0,LIMIT/HZ)) ||
      sum(row.times)>row.frame/HZ+.001 || (row.id===self && !codec.valid(row.saved)))return false
    const p=row.state
    return object(p) && finite(p.s,0,track.length) && finite(p.speed,-100,100) &&
      finite(p.offset,-track.halfWidth,track.halfWidth) && finite(p.heading,-1e5,1e5) &&
      finite(p.steer,-1,1) && finite(p.drift,-1,1) && finite(p.boost,0,1) &&
      finite(p.airHeight,0,50) && finite(p.airPitch,-1,1)
  }
  function apply(payload:unknown){
    if(host || !object(payload))return false
    const {serial:seq,frame,rows}=payload
    if(!integer(seq,serial+1,Number.MAX_SAFE_INTEGER) || !integer(frame,0,LIMIT+GRACE) ||
      !Array.isArray(rows) || rows.length!==grid.length || !grid.every((r,i)=>valid(rows[i],r,frame)))return false
    serial=seq
    refereeFrame=Math.max(refereeFrame,frame)
    for(const [i,r] of grid.entries()){
      // Later snapshots still carry the finish checkpoint. Restoring it on
      // every packet would pull the locally controlled car back to the line.
      if(stopped(r))continue
      const row=rows[i]
      const {id,frame,distance,state,times,dnf}=row
      record(r,{id,frame,distance,state,times,dnf})
      if(r!==me)continue
      // The confirmation may be older than the input buffer. If both cars
      // already crossed, keep driving locally from the visible position.
      if(finished(r.status)&&r.times.length>=laps){
        r.commands.clear()
        continue
      }
      // Roll back to the host's checkpoint and predict only unacknowledged
      // commands. This also restores a returning guest without replaying a lap.
      const predicted=r.frame
      codec.restore(drive,row.saved)
      r.frame=frame
      r.times=times.slice()
      for(const f of r.commands.keys())if(f<=frame)r.commands.delete(f)
      if(!dnf && predicted-frame<=history){
        while(r.frame<predicted)advance(r,r.commands.get(r.frame+1)??0)
      }
      if(stopped(r))r.commands.clear()
    }
    return true
  }
  function standings():NetStanding[]{
    return grid.map(r=>{
      const s=r.status
      const times=s.times.slice(),total=sum(times)
      const state=stopped(r)?{...s.state}:r===me?pose(r.drive):present(r,renderFrame-BUFFER,track)
      return {...r.player,state,distance:s.distance,lap:times.length+1,
        times,total,finish:finished(s)?total:0,dnf:s.dnf}
    }).sort((a,b)=>{
      if(a.finish && b.finish)return a.finish-b.finish || a.id-b.id
      if(a.finish || b.finish)return a.finish?-1:1
      return Number(a.dnf)-Number(b.dnf) || b.distance-a.distance || a.id-b.id
    })
  }
  return {tick,receive,inputs,snapshot,apply,standings,retire,
    respawn(){if(!me.status.dnf)requestedReset=true},
    get simulatedMs(){return renderFrame*1000/HZ},
    get done(){return grid.every(stopped)},
    get left(){return Math.max(0,deadline-Math.max(now,refereeFrame)/HZ)}}
}
