import {Box3,Camera,Frustum,Material,Matrix4,Mesh,MeshBasicMaterial,Scene,Vector3,type BufferGeometry} from 'three'

// Scenery is baked in track order, often into one mesh for an entire lap.
// Keep its original indices and depth ordering. A short list of draw ranges
// omits the biggest stretches outside the view without streaming a new buffer.
const stride=96*3
const maxGaps=3
function bounds(geometry:BufferGeometry){
  const positions=geometry.getAttribute('position'),indices=geometry.index!.array
  const boxes:Box3[]=[],v=new Vector3()
  for(let start=0;start<indices.length;start+=stride){
    const box=new Box3()
    const end=Math.min(indices.length,start+stride)
    for(let i=start;i<end;i++)box.expandByPoint(v.fromBufferAttribute(positions,indices[i]))
    boxes.push(box.expandByScalar(.05))
  }
  return boxes
}

export function partitionScenery(mesh:Mesh<BufferGeometry,MeshBasicMaterial>){
  const g=mesh.geometry,index=g.index
  if(!index||index.count<stride*128||g.groups.length||g.drawRange.start||Number.isFinite(g.drawRange.count))return
  const boxes=bounds(g)
  // Array materials select Three's grouped path. All groups share the same
  // material, attributes, index buffer and shader program.
  const grouped:Mesh=mesh
  grouped.material=[mesh.material]
  const groups=Array.from({length:maxGaps+1},()=>({start:0,count:0,materialIndex:0}))
  const gaps=Array.from({length:maxGaps},()=>({start:0,end:0,size:0}))
  const chunkThreshold=Math.max(12,Math.ceil(boxes.length*.06))
  return (frustum:Frustum)=>{
    let first=-1,last=-1
    for(const gap of gaps)gap.size=0
    for(let i=0;i<boxes.length;i++){
      if(!frustum.intersectsBox(boxes[i]))continue
      if(first<0)first=i
      else if(i-last-1>=chunkThreshold){
        let smallest=gaps[0]
        for(let j=1;j<maxGaps;j++)if(gaps[j].size<smallest.size)smallest=gaps[j]
        if(i-last-1>smallest.size){
          smallest.start=last+1
          smallest.end=i
          smallest.size=i-last-1
        }
      }
      last=i
    }
    g.groups.length=0
    if(first<0)return
    let cursor=first
    for(let n=0;n<maxGaps+1;n++){
      let stop=last+1,next=stop
      for(const gap of gaps){
        if(gap.size&&gap.start>=cursor&&gap.start<stop){
          stop=gap.start
          next=gap.end
        }
      }
      const group=groups[n]
      group.start=cursor*stride
      group.count=Math.min(index.count,stop*stride)-group.start
      g.groups.push(group)
      if(next>last)break
      cursor=next
    }
  }
}

export function courseVisibility(scene:Scene){
  const frustum=new Frustum(),view=new Matrix4(),local=new Matrix4()
  const batches:{mesh:Mesh,update:(frustum:Frustum)=>void}[]=[]
  const gates:{geo:BufferGeometry,start:number}[]=[]
  for(const mesh of scene.children){
    if(!(mesh instanceof Mesh)||!(mesh.material instanceof MeshBasicMaterial))continue
    const start=mesh.userData.finishStart
    if(typeof start==='number')gates.push({geo:mesh.geometry,start})
    const m=mesh.material
    // Never cull shaders which can displace the source vertices (snow,
    // gondolas, etc.), translucent layers, cars, instances or dynamic FX.
    if(!m.vertexColors||m.transparent||m.map||m.onBeforeCompile!==Material.prototype.onBeforeCompile||
      'isInstancedMesh' in mesh||'isSkinnedMesh' in mesh||!mesh.frustumCulled)continue
    const update=partitionScenery(mesh)
    if(update)batches.push({mesh,update})
  }
  let cropped=false
  return (camera:Camera,photo=false)=>{
    // Three intersects drawRange with the regular frustum groups.
    if(cropped!==photo){
      for(const {geo,start} of gates)geo.setDrawRange(0,photo?start:Infinity)
      cropped=photo
    }
    view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    for(const {mesh,update} of batches){
      mesh.updateWorldMatrix(true,false)
      local.multiplyMatrices(view,mesh.matrixWorld)
      update(frustum.setFromProjectionMatrix(local))
    }
  }
}
