import * as T from 'three'
import type {Circuit} from './courses'
import type {TrainingFrame} from './training-replay'

// Build strips from the measured car centres. The body can be pointing far
// away from the direction of motion, so use successive positions for width.
export function createTraces(scene:T.Scene,track:Circuit){
  function strip(color:number,halfWidth:number,height:number){
    const geometry=new T.BufferGeometry()
    // Leave room for 20 s of incremental appends beyond the rolling window.
    const xyz=new T.BufferAttribute(new Float32Array(12000*12),3).setUsage(T.DynamicDrawUsage)
    geometry.setAttribute('position',xyz)
    const indices=[]
    for(let i=0;i<xyz.count;i+=4)indices.push(i,i+1,i+2,i+1,i+2,i+3)
    geometry.setIndex(indices)
    const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({
      color,side:T.DoubleSide,transparent:true,opacity:.92,depthWrite:false,
    }))
    mesh.renderOrder=height*100
    mesh.frustumCulled=false
    mesh.visible=false
    scene.add(mesh)
    let source:readonly TrainingFrame[]|undefined,baseTime=0,done=0
    function point(f:TrainingFrame){
      const p=track.sample(f.s,f.offset)
      return {x:p.x-p.tz*f.offset,z:p.z+p.tx*f.offset,y:(p.y??0)+height}
    }
    function update(frames:readonly TrainingFrame[],count=frames.length){
      mesh.visible=count>1
      if(!mesh.visible)return
      let skip=Math.round((frames[0].time-baseTime)*60)
      if(source!==frames || skip<0 || skip+frames.length>xyz.count/4){
        source=frames
        baseTime=frames[0].time
        skip=done=0
      }
      const end=skip+frames.length-1
      if(done<end){
        const from=Math.max(skip,done)
        let p=point(frames[from-skip])
        for(let i=from;i<end;i++){
          const q=point(frames[i+1-skip]),dx=q.x-p.x,dz=q.z-p.z
          const length=Math.hypot(dx,dz)
          const scale=length<.00001||length>4?0:halfWidth/length
          const x=-dz*scale,z=dx*scale
          xyz.setXYZ(i*4,p.x+x,p.y,p.z+z)
          xyz.setXYZ(i*4+1,p.x-x,p.y,p.z-z)
          xyz.setXYZ(i*4+2,q.x+x,q.y,q.z+z)
          xyz.setXYZ(i*4+3,q.x-x,q.y,q.z-z)
          p=q
        }
        xyz.clearUpdateRanges()
        xyz.addUpdateRange(from*12,(end-from)*12)
        xyz.needsUpdate=true
        done=end
      }
      geometry.setDrawRange(skip*6,Math.min(count-1,frames.length-1)*6)
    }
    return {update,hide:()=>{mesh.visible=false}}
  }
  let current:ReturnType<typeof strip>|undefined,previous:ReturnType<typeof strip>|undefined
  function show(frames:readonly TrainingFrame[],baseline:readonly TrainingFrame[],time:number){
    current??=strip(0x00edff,.15,.087)
    if(baseline.length){
      previous??=strip(0xffaa13,.30,.058)
      previous.update(baseline)
    }else previous?.hide()
    current.update(frames,Math.floor(time*60+.001)+1)
  }
  return {show,hide(){current?.hide();previous?.hide()}}
}
