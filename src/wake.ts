import * as T from 'three'

// One indexed mesh surrounds the existing jets. Draw ranges switch off the
// asphalt glow in flight and the finer eddies on fill-rate limited devices.
export function createWake(car:T.Group, color:number){
  const positions:number[]=[],colors:number[]=[],indices:number[]=[]
  const tint=new T.Color(color)
  const white=new T.Color(1,1,1)
  const air=tint.clone().lerp(white,.55)
  const core=tint.clone().lerp(white,.83)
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
      const width=detail?.014:.064
      row(side*x,y,-1.16+4.85*t,width,.32*side*width,air,(detail?.54:.29)*fade,i===0)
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
    const x=side*(.29+.29*t),z=1.96+3.25*t
    row(x,.03,z,.28+.43*fade,0,tint,.35*fade,i===0)
  }
  const ground=indices.length
  for(const side of sides)for(let i=0;i<=18;i++){
    const t=i/18
    row(side*(.29+.26*t),.034,2.15+2.66*t,.19,0,core,.18*Math.sin(t*Math.PI),i===0)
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
