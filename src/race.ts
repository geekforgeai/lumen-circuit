import { createDrive, wallLimit, type DriveInput, type Track } from './drive.ts'
import { gridCar } from './catalog.ts'
import {onShortcut} from './tour.ts'
import type { createCourse } from './harbor.ts'

export type Difficulty = 'easy' | 'normal' | 'hard'
type Course = ReturnType<typeof createCourse> & Pick<Track,'divider'|'shortcut'>
type Drive = ReturnType<typeof createDrive>
export type Racer = {
  id:number
  name:string
  d:Drive
  total:number
  times:number[]
  finish:number
}

const NAMES = ['你', '流星', '阿澈', '柚子', '北辰', '海盐']
export const GRID = [[-26,0],[-17,-4.7],[-14,4.7],[-9,0],[-4,6],[0,-5.2]] as const
const LAPS = 3
const clamp = (x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x))
// Wrap physical gaps (a lapped car is still an obstacle), never race standings.
function gap(a:Drive, b:Drive, length:number) {
  const dx=b.s-a.s
  return dx-Math.round(dx/length)*length
}

/** Run each driver against the same snapshot. Inputs obey the player's physics. */
function driver(track:Course, r:Racer, level:Difficulty, seed:number) {
  const {id,d}=r
  const tier = {easy:0,normal:1,hard:2}[level]
  const talent=[0,.95,.52,.76,.21,.42][id]
  const lane=[0,-4.1,3.8,.3,5.2,-2.2][id] + .85*Math.sin(seed*id)
  const pace=[37,48,53][tier]+talent*[6,8,5][tier]
  const lead=[1.5,3.5,5.5][tier]+talent
  const reaction=(1-talent)*.3+.1*(2-tier)
  const segments=track.segments
  const corners=segments.filter(seg=>seg.k)
  const clear=track.halfWidth-2.8
  return (pack:Racer[]):DriveInput=>{
    const {s,speed,offset}=d
    const short=onShortcut(track.shortcut,s,offset)
    const index=short?-1:corners.findIndex(c=>s>=c.s-lead && s<c.s+c.distance-7)
    const bend=corners[index]
    const side=Math.sign(bend?.k??0)
    const next=corners.find(c=>c.s>s)??corners[0]
    const clearRoad=(next.s-s+track.length)%track.length
    // Each racer picks a repeatable set of corners to attack on successive laps.
    const roll=((id*13+index*7+d.lap*17+seed)%23)/23
    const attack=!!bend && roll<[.08,.34,.69][tier]+[.12,.26,.31][tier]*talent
    const late=!!bend && s > bend.s + bend.distance-20
    const racingLine=side*(attack?5.6:2.7)
    let target=bend ? lane*.35 + racingLine : lane
    if(!bend && clearRoad<50) target=lane*.5 - Math.sign(next.k)*(1.4+tier*.6)
    let blocked=false
    let closest=Infinity
    for(const o of pack) {
      if(o===r||o.finish)continue
      const metres=gap(d,o.d,track.length)
      if(metres< -4 || metres>Math.max(12, (speed-o.d.speed)*.86+13) || metres>closest) continue
      const separation=offset-o.d.offset
      if(Math.abs(separation)>4 && Math.abs(target-o.d.offset)>3.6)continue
      closest=metres
      // Hold a clear passing lane until our rear bumper has cleared.
      let pass=Math.abs(separation)>.25 ? Math.sign(separation) : (id%2?1:-1)
      if(Math.abs(o.d.offset+pass*3.9)>clear && Math.abs(separation)<2.6)pass=-pass
      target=o.d.offset+pass*4.25
      blocked=metres>0 && metres<9 && Math.abs(separation)<2.5 && o.d.speed+3<speed
    }
    const fork=track.divider
    if(fork && s>fork.start-88 && s<fork.end+3){
      // Choose the narrow inside line early, then stay in the chosen lane.
      const c=track.shortcut
      const inner=s<fork.start-3 ? (c?c.side*lane>2:lane>3) :
        c?(offset-c.split)*c.side>0:offset>(fork.left+fork.right)/2
      const side=c?.side??1
      target=inner?(c?.center??6.5):side*clamp(side*target,-6.5,-2)
    }
    target=clamp(target,-clear,clear)
    if(fork && s>fork.start-35 && s<fork.end+3){
      // A stopped car must not block an entire branch. Keep the passing
      // target on this side of the median until the rear bumper is clear.
      const mid=(fork.left+fork.right)*.5
      const inner=target>mid
      const lo=inner?fork.right+1.2:-track.halfWidth+1.4
      const hi=inner?track.halfWidth-1.2:fork.left-1.2
      let distance=Infinity
      for(const o of pack){
        if(o===r || o.finish || o.d.speed>12 || (o.d.offset>mid)!==inner)continue
        const ahead=gap(d,o.d,track.length)
        if(ahead< -5 || ahead>Math.max(12,speed*.9) || ahead>=distance)continue
        distance=ahead
        target=o.d.offset<(lo+hi)/2?hi:lo
        closest=Math.min(closest,ahead)
      }
    }
    const err=target-offset
    // Counter the road curvature before applying lane error in the local frame.
    const feed = side * (attack?.54:.71) * Math.min(1.14,Math.abs(bend?.k??0)*95) * (.6+speed*.008)
    const steer=clamp(feed+err*(closest<16?.19:bend?.133:.09),-1,1)
    const drift=attack && !blocked && !late && (side*steer>.14 || !!d.drift) && !d.hit
    const cornerPace=pace-[7,5,0][tier]-3*roll
    const limit=bend||clearRoad<[30,19,6][tier] ? cornerPace : pace
    // Ease off before slower corners. Fast racers save gas for corner exits.
    const brake=blocked || (speed>limit+4 && tier<2 && !d.mini && !d.nitro)
    const useBoost=(!bend||late) && clearRoad>[133,98,68][tier] && (d.mini>0 || tier===2 || (s>300 && speed>pace-3))
    const nitro=!brake && !blocked && speed>32 && d.gas>=1 && !d.nitro && useBoost
    return {throttle:d.elapsed+r.total>=reaction && speed<limit,brake,steer,drift,nitro}
  }
}

/** Soft contacts between rotated car bodies in the road's local tangent frame. */
function contacts(pack:Racer[], ds:number[], track:Course) {
  const max=track.halfWidth
  // Resolve all contact passes on the road selected before the first push.
  // A metre of lap progress represents fewer metres on the inside road.
  const c=track.shortcut
  const short=c?pack.map(({d})=>onShortcut(c,d.s,d.offset)):undefined
  // Two additional passes propagate a squeeze through the pack.
  for(let pass=0;pass<3;pass++){
    let moved=false
    for(let i=0;i<pack.length;i++) for(let j=i+1;j<pack.length;j++) {
      if(pack[i].finish || pack[j].finish)continue
      const a=pack[i].d,b=pack[j].d
      if(Math.abs(a.airHeight-b.airHeight)>1.25)continue
      if(short && short[i]!==short[j])continue
      const ratio=c && short?.[i]?c.ratio:1
      const dz=gap(a,b,track.length)+ds[j]-ds[i]
      if(Math.abs(dz)*ratio>5.4)continue
      const dx=b.offset-a.offset
      const tiltA=Math.abs(Math.sin(a.heading)), tiltB=Math.abs(Math.sin(b.heading))
      const width=2.1+1.38*(tiltA+tiltB)
      if(Math.abs(dx)>=width)continue
      const corner=short?.[i]?undefined:track.segments.find(seg=>seg.s<=a.s && a.s<seg.s+seg.distance)
      const length=4.58/(ratio-(corner?.k??0)*(a.offset+b.offset)/2)
      if(Math.abs(dz)>=length)continue
      moved=true
      const first=dz>0 ? j : i, second=dz>0 ? i : j
      const front=pack[first].d,back=pack[second].d
      const closing=back.speed-front.speed
      if(Math.abs(dx)>width*.61 || Math.abs(dz)<length*.6) {
        const dir=dx>=0?1:-1
        const push=width-Math.abs(dx)
        const ma=wallLimit(max,a.heading),mb=wallLimit(max,b.heading)
        const share=clamp(push*.5, push-(mb-b.offset*dir), ma+a.offset*dir)
        a.offset-=dir*share
        b.offset+=dir*(push-share)
        if(!a.contact&&!b.contact) {
          a.speed*=.986;b.speed*=.986
          a.contact=b.contact=.52
        }
      } else {
        // A rear impact cannot push the leading car across a gate or erase progress.
        const overlap=length-Math.abs(dz)
        const yieldBack=Math.min(Math.max(0,ds[second]),overlap)
        ds[second]-=yieldBack
        ds[first]+=Math.min(Math.max(0,-ds[first]),overlap-yieldBack)
        if(closing>.1){
          // At a standstill, steering into the open lane needs a small lateral
          // response. Otherwise a blocked driven wheel can never pull away.
          if(Math.abs(front.speed)<3 && Math.abs(back.speed)<4 && Math.abs(back.steer)>.12){
            const margin=wallLimit(max,back.heading)
            back.offset=clamp(back.offset+.1*back.steer,-margin,margin)
          }
          back.speed=Math.max(0,front.speed-.15*closing)
          if(front.speed<0)front.speed=0
          if(closing>2)front.contact=back.contact=Math.min(1,.36+closing*.05)
        }
      }
    }
    if(!moved)break
  }
}

export function createRace(track:Course,player:Drive,level:Difficulty,seed=0) {
  const racers:Racer[]=NAMES.map((name,id)=>{
    const d=id?createDrive(track,'assist',gridCar(player.carId,id).id):player
    d.grid(GRID[id][0],GRID[id][1])
    return {id,name,d,total:0,times:[],finish:0}
  })
  const drivers=racers.map(r=>driver(track,r,level,Math.abs(Math.floor(seed))))
  const ds=Array<number>(racers.length).fill(0)
  function standings() {
    return racers.slice().sort((a,b)=>{
      if(a.finish && b.finish) return a.finish-b.finish || a.id-b.id
      if(a.finish || b.finish) return a.finish ? -1 : 1
      return b.d.raceDistance-a.d.raceDistance || a.id-b.id
    })
  }
  function step(input:DriveInput) {
    const choices=racers.map(r=>r.id && !r.finish ? drivers[r.id](racers) : input)
    for(const r of racers)ds[r.id]=r.finish ? 0 : r.d.prepareStep(choices[r.id])
    contacts(racers,ds,track)
    for(const r of racers){
      if(r.finish)continue
      const lap=r.d.lap
      r.d.commitStep(ds[r.id])
      if(r.d.lap!==lap){
        r.times.push(r.d.lastLap)
        r.total+=r.d.lastLap
        if(r.times.length===LAPS)r.finish=r.total
      }
    }
  }
  function respawn() {
    if(racers[0].finish)return
    player.respawn()
    // Use the nearest vacant lane even if another car currently straddles the centre.
    const near=racers.slice(1).filter(r=>!r.finish && Math.abs(gap(player,r.d,track.length))<5.5)
    const fork=track.divider
    const c=track.shortcut
    const spots=c && player.s>=c.start-2.4 && player.s<=c.end+2.4 ?
      onShortcut(c,player.s,player.offset)?[c.center,c.center+1.2,c.center-1.2]:[-4*c.side,-7*c.side,-c.side]:
      fork && player.s>=fork.start-2.4 && player.s<=fork.end+2.4
      ?[-3,-6,6,-8,8,0]:[0,-3,3,-6,6,-8,8]
    const vacancy=(n:number)=>Math.min(...near.map(r=>Math.abs(n-r.d.offset)))
    player.offset=spots.find(n=>vacancy(n)>3)??spots.sort((a,b)=>vacancy(b)-vacancy(a))[0]
  }
  function settle(){
    if(!racers[0].finish)return standings()
    const idle={throttle:false,brake:false,drift:false,nitro:false,steer:0}
    for(let i=0;i<240*60 && racers.some(r=>!r.finish);i++)step(idle)
    return standings()
  }
  return {racers,step,standings,respawn,settle}
}
