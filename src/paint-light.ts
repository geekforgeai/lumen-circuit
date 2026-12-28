import {DoubleSide, MathUtils, MeshPhysicalMaterial, MeshStandardMaterial} from 'three'

// The clear layer uses the scene's existing sky / studio reflection. Only
// the local hero gets the second specular lobe, never the traffic grid.
export function coachworkFinish(id:number,compact:boolean){
  const pearl=[39,28,35,53,81].includes(id)
  const base={vertexColors:true,side:DoubleSide,roughness:pearl?.206:.26,metalness:pearl?.156:.08}
  return compact?new MeshStandardMaterial(base):new MeshPhysicalMaterial({
    ...base,clearcoat:.86,clearcoatRoughness:.085,
  })
}

// Local, visual-only suspension. The wheels remain children of the road
// frame. Traffic snapshots without a travel heading use their drift amount.
export function suspension(){
  const pose={steering:0,roll:0,pitch:0,heave:0}
  const {clamp,damp}=MathUtils
  let lastSpeed=0,distance=0
  return (dt:number,speed:number,steer:number,boost:number,drift:number,slip?:number)=>{
    const velocity=Math.abs(speed)
    const pace=Math.min(1,velocity/31)
    const slide=slip===undefined?drift:clamp(slip/.85,-1,1)
    const load=Math.abs(slide)
    const lock=clamp(.41*slide-steer*(.33-.2*load),-.53,.53)
    const lean=(steer*.022*(1-load)+.035*slide)*pace
    // Teleports, zero-delta draws and respawns don't imply a braking impulse.
    const delta=velocity-lastSpeed
    const accel=dt>0&&Math.abs(delta)<6?clamp(delta/dt/22,-1,1):0
    const pitch=.009*boost+accel*(accel<0?.014:.007)
    lastSpeed=velocity
    distance=(distance+velocity*dt)%(Math.PI*20)
    pose.steering=dt?damp(pose.steering,lock,18,dt):lock
    pose.roll=dt?damp(pose.roll,lean,9,dt):lean
    pose.pitch=dt?damp(pose.pitch,pitch,10,dt):pitch
    pose.heave=pace*(.0025*Math.sin(.7*distance)+.0013*Math.sin(1.3*distance))
    return pose
  }
}
