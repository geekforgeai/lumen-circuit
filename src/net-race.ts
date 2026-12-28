import {createDrive,type DriveInput,type Handling,type Track} from './drive.ts'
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
const HISTORY=GRACE*3
// A relayed command and its authoritative echo cross the relay twice.
// Extend only local buffers. Never enlarge packets or accept future input.
const RELAY_GRACE=72
const RELAY_HISTORY=132
const LIMIT=10*60*HZ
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
  const skip=new Set(['track','profile','carId','tune','splits','coast','burstKind'])
  const keys=Object.keys(d).filter(k=>!skip.has(k) &&
    ['number','boolean'].includes(typeof Reflect.get(d,k))).sort()
  const flags=keys.map(k=>typeof Reflect.get(d,k)==='boolean')
  const bursts=['','single','double','combo'] as const
  function save(car:Drive){
    const values=keys.map(k=>Number(Reflect.get(car,k)))
    const coast=Reflect.get(car,'coast')
    return {values,burst:bursts.indexOf(car.burstKind),splits:car.splits.slice(),
      coast:coast?[coast.elapsed,coast.duration,coast.drift,coast.load] as number[]:[]}
  }
  function valid(data:unknown):data is ReturnType<typeof save>{
    if(!object(data))return false
    const {values,burst,splits,coast}=data
    return Array.isArray(values) && values.length===keys.length &&
      keys.every((_,i)=>flags[i]?integer(values[i],0,1):finite(values[i],-1e6,1e6)) &&
      integer(burst,0,bursts.length-1) && Array.isArray(splits) && splits.length<=2 &&
      splits.every(v=>finite(v,0,LIMIT/HZ)) && Array.isArray(coast) &&
      (!coast.length || coast.length===4 && coast.every(v=>finite(v,-1000,1000)) && coast[1]>0)
  }
  function restore(car:Drive,data:ReturnType<typeof save>){
    keys.forEach((k,i)=>Reflect.set(car,k,flags[i]?!!data.values[i]:data.values[i]))
    car.burstKind=bursts[data.burst]
    car.splits=data.splits.slice()
    const [elapsed,duration,drift,load]=data.coast
    Reflect.set(car,'coast',duration?{elapsed,duration,drift,load}:undefined)
  }
  return {save,valid,restore}
}

type Sample={frame:number,distance:number,state:Pose}
type Status=Sample & {id:number,times:number[],dnf:boolean}
type Driver={
  player:NetPlayer,drive:Drive,frame:number,times:number[],commands:Map<number,number>,
  status:Status,trail:Sample[]
}
function pose(d:Drive):Pose{
  const {s,offset,speed,heading,steer,drift,boost,airHeight,airPitch}=d
  return {s,offset,speed,heading,steer,drift,boost,airHeight,airPitch}
}
function sample(r:Driver,status:Status){
  r.status=status
  if(status.frame<=r.trail[r.trail.length-1].frame)return
  r.trail.push(status)
  if(r.trail.length>BUFFER+4)r.trail.shift()
}
function smooth(trail:Sample[],frame:number,length:number):Pose{
  const i=trail.findIndex(c=>c.frame>=frame)
  if(i===0 || trail.length<2)return {...trail[0].state}
  if(i<0){
    const b=trail[trail.length-1],a=trail[trail.length-2]
    const dt=b.frame-a.frame
    if(a.state.airHeight && a.distance-b.distance>2.5)return {...b.state}
    if(dt>GRACE || dt<=0 || Math.abs(b.state.offset-a.state.offset)>4)return {...b.state}
    // Bridge a late packet for at most 100 ms, in road coordinates. Never
    // predict a change of lane or write the projected pose into race timing.
    const rate=(b.distance-a.distance)/dt
    const limit=Math.abs(b.state.speed)/HZ*1.25
    const delta=Math.min(6,frame-b.frame)*Math.max(-limit,Math.min(limit,rate))
    return {...b.state,s:(b.state.s+delta+length)%length}
  }
  const a=trail[i-1],b=trail[i]
  const t=(frame-a.frame)/(b.frame-a.frame)
  // A restore or a reset is a cut. Never slide across a divider or a whole lap.
  if(a.state.airHeight && a.distance-b.distance>2.5)return {...b.state}
  if(b.frame-a.frame>GRACE || Math.abs(b.state.offset-a.state.offset)>4)return {...b.state}
  const lerp=(x:number,y:number)=>x+(y-x)*t
  const pos=lerp(a.distance,b.distance)
  const x=a.state,y=b.state,angle=y.heading-x.heading
  return {s:((pos%length)+length)%length,offset:lerp(x.offset,y.offset),
    speed:lerp(x.speed,y.speed),heading:x.heading+Math.atan2(Math.sin(angle),Math.cos(angle))*t,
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
  const finished=(s:Status)=>s.times.length===laps
  const stopped=(r:Driver)=>r.status.dnf||finished(r.status)
  const deadline=()=>Math.min(...grid.map(({status:s})=>finished(s)?sum(s.times)+30:Infinity))
  function retire(id:number){
    const r=grid.find(row=>row.player.id===id)
    if(!host||!r||stopped(r))return
    r.status={...r.status,dnf:true}
    r.commands.clear()
  }
  function tick(elapsedMs:number,input:()=>DriveInput){
    if(!Number.isFinite(elapsedMs)||elapsedMs<0)return
    renderFrame=Math.max(renderFrame,Math.min(LIMIT+GRACE,elapsedMs*HZ/1000))
    const sampledThrough=now
    now=Math.floor(renderFrame+1e-7)
    const end=Math.min(LIMIT,Math.ceil(deadline()*HZ))
    const target=Math.min(now,end)
    for(const r of grid){
      if((!host && r!==me) || stopped(r))continue
      const wait=relayIds.has(r.player.id)?RELAY_GRACE:GRACE
      while(r.frame<target && r.times.length<laps){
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
          if(received===undefined && next>now-wait && now<LIMIT+GRACE)break
          word=received??0
          r.commands.delete(next)
        }
        advance(r,word)
      }
      if(!host)continue
      if(r.frame!==r.status.frame)sample(r,{id:r.player.id,frame:r.frame,state:pose(r.drive),
        distance:r.drive.raceDistance,times:r.times.slice(),dnf:false})
      if(r.frame>=end && !finished(r.status))retire(r.player.id)
    }
  }

  // Repeat recent commands to survive a dropped packet. First input wins,
  // delayed replacements cannot rewrite physics, and queued work is bounded.
  function inputs(){
    const words:number[]=[]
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
    for(let i=0;i<words.length;i++){
      const at=frame-words.length+1+i
      if(at>r.frame && !r.commands.has(at))r.commands.set(at,words[i])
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
    for(const [i,r] of grid.entries()){
      const row=rows[i]
      const {id,frame,distance,state,times,dnf}=row
      sample(r,{id,frame,distance,state,times,dnf})
      if(r!==me)continue
      // Roll back to the host's checkpoint and predict only unacknowledged
      // commands. This also restores a returning guest without replaying a lap.
      const predicted=r.frame
      codec.restore(drive,row.saved)
      r.frame=frame
      r.times=times.slice()
      for(const f of r.commands.keys())if(f<=frame)r.commands.delete(f)
      if(!stopped(r) && predicted-frame<=history){
        while(r.frame<predicted && r.times.length<laps)advance(r,r.commands.get(r.frame+1)??0)
      }
    }
    return true
  }
  function standings():NetStanding[]{
    return grid.map(r=>{
      const s=r.status
      const times=s.times.slice(),total=sum(times)
      const state=r===me?pose(r.drive):smooth(r.trail,renderFrame-BUFFER,track.length)
      return {...r.player,state,distance:s.distance,lap:times.length+1,
        times,total,finish:finished(s)?total:0,dnf:s.dnf}
    }).sort((a,b)=>{
      if(a.finish && b.finish)return a.finish-b.finish || a.id-b.id
      if(a.finish || b.finish)return a.finish?-1:1
      return Number(a.dnf)-Number(b.dnf) || b.distance-a.distance || a.id-b.id
    })
  }
  return {tick,receive,inputs,snapshot,apply,standings,retire,
    respawn(){if(!stopped(me))requestedReset=true},
    get simulatedMs(){return renderFrame*1000/HZ},
    get done(){return grid.every(stopped)},
    get left(){return Math.max(0,deadline()-now/HZ)}}
}
