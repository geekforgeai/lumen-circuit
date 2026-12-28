import type {Pose,Traffic} from './traffic'

type Shot={distance:number,player:Pose,others:Traffic[]}
export const finishDuration=2300

function copy(p:Pose):Pose{
  const {s,offset,heading,speed,steer,drift,boost,airHeight,airPitch}=p
  return {s,offset,heading,speed,steer,drift,boost,airHeight,airPitch}
}
function interpolate(a:Pose,b:Pose,t:number,length:number):Pose{
  const mix=(u:number,v:number)=>u+(v-u)*t
  const yaw=b.heading-a.heading
  const ds=b.s-a.s-Math.round((b.s-a.s)/length)*length
  return {s:(a.s+ds*t+length)%length,offset:mix(a.offset,b.offset),
    heading:a.heading+Math.atan2(Math.sin(yaw),Math.cos(yaw))*t,
    speed:mix(a.speed,b.speed),steer:mix(a.steer,b.steer),drift:mix(a.drift,b.drift),
    boost:mix(a.boost,b.boost),airHeight:mix(a.airHeight??0,b.airHeight??0),
    airPitch:mix(a.airPitch??0,b.airPitch??0)}
}

// Only keep the approach to the final line. Parameterizing by distance
// allows the same short camera move on a 30 Hz phone or a high-refresh PC.
export class FinishTake {
  private shots:Shot[]=[]
  private readonly length:number
  constructor(length:number){this.length=length}
  reset(){this.shots.length=0}
  capture(distance:number,player:Pose,others:Traffic[],finishers?:()=>Traffic[]){
    if(distance< -36||distance>4)return
    const prev=this.shots.at(-1)
    if(prev){
      if(prev.distance>=0)return
      if(distance<prev.distance-.5||distance-prev.distance>24||Math.abs(player.offset-prev.player.offset)>5)this.reset()
      else if(distance<=prev.distance+.16&&distance<0)return
    }
    const near=others.filter(o=>o.id!==0&&Math.min(o.state.s,this.length-o.state.s)<60)
    // Live traffic removes a racer at the line. Keep only cars already in
    // this take, at their confirmed final pose, never earlier finishers.
    if(finishers&&this.shots.length&&prev?.others.some(r=>!near.some(o=>o.id===r.id))){
      for(const car of finishers()){
        if(prev.others.some(r=>r.id===car.id)&&!near.some(o=>o.id===car.id))near.push(car)
      }
    }
    this.shots.push({distance,player:copy(player),others:near.map(o=>({...o,state:copy(o.state)}))})
  }
  get ready(){
    return this.shots.length>=2 && this.shots[0].distance< -4 && this.shots.at(-1)!.distance>=0
  }
  sample(progress:number){
    const first=this.shots[0],last=this.shots.at(-1)!
    const t=Math.max(0,Math.min(1,progress))
    // Ease towards the timing stripe without inventing any post-finish input.
    const distance=Math.max(-13,first.distance)*(1-t)*(1-.55*t)
    const i=this.shots.findIndex(s=>s.distance>=distance)
    const b=this.shots[i]??last,a=this.shots[Math.max(0,i-1)]
    const k=a===b?0:(distance-a.distance)/(b.distance-a.distance)
    const player=interpolate(a.player,b.player,k,this.length)
    const others=b.others.flatMap(r=>{
      const old=a.others.find(o=>o.id===r.id)
      return old?[{...r,state:interpolate(old.state,r.state,k,this.length)}]:[]
    })
    return {player,others,t,side:last.player.offset>0?-1:1}
  }
}
export type FinishFrame=ReturnType<FinishTake['sample']>
