import * as T from 'three'

/** Both nozzles share one indexed mesh. Each successive shell extends
 * beyond the last, leaving a short white core and a cooler transparent tip.
 * Keep red > .5 reserved for the core in fitKit's custom flame colours. */
export function createPlumeGeometry(compact:boolean){
  const points:number[]=[],colours:number[]=[],indices:number[]=[]
  const around=compact?8:10,along=compact?6:12
  const widths=[.054,.105,.148,.203]
  const lengths=[.31,.58,.72,.79]
  const opacity=[.96,.72,.35,.11]
  for(const side of [-1,1])for(let layer=0;layer<(compact?2:4);layer++){
    const core=layer===0
    for(let j=0;j<=along;j++){
      const t=j/along,z=t*lengths[layer]
      const cool=T.MathUtils.smoothstep(z,.06,.38)
      const shock=Math.cos(6*Math.PI*t)
      const flare=1+.28*Math.sin(t*Math.PI)-.94*t
      const radius=widths[layer]*flare*(.93+.07*shock)*Math.min(1,.088/widths[layer]+4*t)
      const intensity=opacity[layer]*(1-t*t)*(.89+.11*shock)
      const centre=side*(.29+.17*z*z)
      const start=points.length/3
      for(let k=0;k<around;k++){
        const a=k*Math.PI*2/around
        const r=radius*(1+.085*t*Math.sin(3*a+t*6))
        points.push(centre+Math.cos(a)*r,Math.sin(a)*r+.018*z,z)
        if(core)colours.push(.84,.99,1,intensity)
        else colours.push(.26*cool,(layer===1?.78:.45)*(1-.96*cool),1,intensity)
        if(j<along){
          const u=start+k,v=start+(k+1)%around
          indices.push(u,v,u+around,v,v+around,u+around)
        }
      }
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colours,4))
  geometry.setIndex(indices)
  return geometry
}

// One indexed mesh surrounds the existing jets. Draw ranges switch off the
// asphalt glow in flight and the finer eddies on fill-rate limited devices.
export function createWake(car:T.Group, color:number){
  const positions:number[]=[],colors:number[]=[],indices:number[]=[]
  const tint=new T.Color(color)
  const white=new T.Color(1,1,1)
  const air=tint.clone().lerp(white,.55)
  const core=tint.clone().lerp(white,.38)
  const sides=[-1,1]

  // Feather both edges to zero, keeping the luminous centreline crisp.
  function row(x:number,y:number,z:number,w:number,h:number,rgb:T.Color,alpha:number,start:boolean){
    const i=positions.length/3
    positions.push(x-w,y-h,z, x,y,z, x+w,y+h,z)
    for(let k=-1;k<=1;k++)colors.push(rgb.r,rgb.g,rgb.b,k===0?alpha:0)
    if(!start)for(let k=i;k<i+2;k++)indices.push(k-3,k-2,k,k,k-2,k+1)
  }
  function streamline(detail:boolean){
    for(const side of sides)for(let i=0;i<=28;i++){
      const t=i/28,fade=Math.sin(Math.PI*t)
      const swell=Math.sin(Math.PI*t*1.66)
      const x=1.02+.48*t+.16*fade+(detail?.07:0)
      const y=.58+.29*swell+.1*t+(detail?.1*fade:0)
      const width=detail?.012:.054
      row(side*x,y,-1.16+4.85*t,width,.32*side*width,air,(detail?.31:.16)*fade,i===0)
    }
  }
  streamline(true)
  const base=indices.length
  streamline(false)
  const airOnly=indices.length
  // Glancing light along the asphalt behind each exhaust. Keep the dark
  // centre gap between nozzles to make the two lobes readable at speed.
  for(const side of sides)for(let i=0;i<=18;i++){
    const t=i/18,fade=Math.sin(t*Math.PI)
    const x=side*(.29+.19*t),z=2+2.92*t
    row(x,.03,z,.22+.23*fade,0,tint,.34*fade,i===0)
  }
  const ground=indices.length
  for(const side of sides)for(let i=0;i<=18;i++){
    const t=i/18
    row(side*(.29+.16*t),.034,2.15+2.36*t,.19,0,core,.23*Math.sin(t*Math.PI),i===0)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,4))
  geo.setIndex(indices)
  const mat=new T.MeshBasicMaterial({
    transparent:true,vertexColors:true,blending:T.AdditiveBlending,depthWrite:false,
    side:T.DoubleSide,forceSinglePass:true,
  })
  const mesh=new T.Mesh(geo,mat)
  mesh.name='slipstream'
  mesh.visible=false
  car.add(mesh)
  function update(speed:number,boost:number,flash:number,slip:number,airborne:boolean,detail:boolean){
    const rush=T.MathUtils.smoothstep(speed,49,79)
    const load=Math.max(boost,flash)
    // Let tyre effects take over in a slide. Simple flow remains visible
    // on the shoulders during a high-speed turn or a sustained nitro run.
    mat.opacity=Math.min(1,rush*.34+load*.76+flash*.4)*(1-.85*slip)
    mesh.visible=mat.opacity>.04
    if(!mesh.visible)return
    const from=detail?0:base
    const end=airborne||load<.05?airOnly:detail?indices.length:ground
    geo.setDrawRange(from,end-from)
  }
  return {update,reset(){mesh.visible=false}}
}
