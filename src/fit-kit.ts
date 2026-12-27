import * as T from 'three'
import {createRimGeometry} from './car'
import {colors,stock,type Kit} from './custom'

// Object-space vinyl follows the painted surfaces even while the suspension
// moves. Keep glazing, door numbers and lighting clear of the roof stripes.
function wrap(mesh:T.Mesh,style:number){
  const mat=mesh.material as T.MeshStandardMaterial
  mat.customProgramCacheKey=()=> 'lumen-wrap-'+style
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 wrapPosition;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nwrapPosition=position;')
    shader.fragmentShader='varying vec3 wrapPosition;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 p=wrapPosition;
      float x=abs(p.x);
      float z=p.z;
      if(p.y>.49 && x<.79 || p.y>.23 && p.y<.36 && x>.84) {
        float u=x>.84?(p.y-.23)*4.:x;
        ${style===1?`
        if(u<.205)diffuseColor.rgb=vec3(.94,.97,1.);
        if(u>.228 && u<.267)diffuseColor.rgb=vec3(.004,.12,.72);`
        :style===2?`
        if(u<.38){
          float checker=mod(floor(p.x*5.3)+floor(z*5.3),2.);
          diffuseColor.rgb=mix(vec3(.006,.014,.034),vec3(.98),checker);
        }`
        :style===3?`
        float edge=fract((z-.7*u)*1.35);
        if(u<.54 && edge<.33)diffuseColor.rgb=mix(vec3(.98,.23,.014),vec3(1.,.85,.03),edge*3.);
        if(u<.54 && edge>.34 && edge<.4)diffuseColor.rgb=vec3(.028,.012,.032);`
        :`
        float edge=u+.055*sin(11.*z);
        if(edge<.28)diffuseColor.rgb=vec3(.012,.017,.042);
        if(abs(edge-.32)<.028)diffuseColor.rgb=vec3(.02,.93,.88);`}
      }`)
  }
}

function foil(chassis:T.Object3D,style:number){
  const {width,y,z}=chassis.userData.wingMount as {width:number,y:number,z:number}
  const group=new T.Group()
  const carbon=new T.MeshStandardMaterial({color:0x141d30,roughness:.29,metalness:.43})
  const tip=new T.MeshStandardMaterial({color:[0,0xffc931,0x3be9ff,0xf53b46,0xe6ebf7][style],roughness:.22,metalness:.28})
  const block=(x:number,h:number,d:number,w:number,a:number,l:number,m:T.Material,angle=0)=>{
    const b=new T.Mesh(new T.BoxGeometry(w,a,l),m)
    b.position.set(x,h,d)
    b.rotation.x=angle
    group.add(b)
  }
  const span=Math.max(width,1.7)+[0,.04,.16,.22,.08][style]
  const rise=[0,.14,.265,.385,.23][style]
  for(const side of [-1,1]){
    block(.46*side,rise/2,.035,.046,rise+.06,.11,carbon,.28)
    if(style===4){
      block(.33*span*side,rise+.016,0,span*.37,.055,.29,carbon,-.12)
      block(.33*span*side,rise+.043,.136,span*.38,.028,.04,tip)
    }else{
      const h=style===1?.11:.21
      block(.5*span*side,rise-.014,0,.036,h,.34,tip,-.1)
    }
  }
  if(style!==4){
    block(0,rise,.025,span,.052,style===1?.19:.29,carbon,-.12)
    block(0,rise+.02,.17,span,.029,.042,tip)
    if(style===3)block(0,rise-.122,-.036,span,.032,.21,carbon,-.145)
  }
  group.position.set(0,y,z)
  chassis.add(group)
}

export function fitKit(root:T.Group,kit:Kit=stock,compact=false){
  const chassis=root.getObjectByName('chassis')!
  if(kit.rim){
    const rim=createRimGeometry(kit.rim,compact)
    const wheels=root.children.filter(c=>c.name==='wheel') as T.Mesh[]
    wheels[0]?.geometry.dispose()
    for(const wheel of wheels)wheel.geometry=rim
  }
  if(kit.wing)foil(chassis,kit.wing)
  if(kit.decal)wrap(root.getObjectByName('paint') as T.Mesh,kit.decal)
  if(kit.flame){
    const color=new T.Color(colors[kit.flame])
    const jet=root.getObjectByName('jets')!.children[0] as T.Mesh
    const attr=jet.geometry.getAttribute('color')
    for(let i=0;i<attr.count;i++){
      const intensity=attr.getX(i)>.5?.72:0
      attr.setXYZ(i,color.r+intensity,color.g+intensity,color.b+intensity)
    }
    attr.needsUpdate=true
    chassis.traverse(o=>{
      if(o instanceof T.Sprite && o.material.color.b>o.material.color.r)o.material.color.copy(color)
    })
  }
}
export function placeShadow(root:T.Group,height:number){
  const shadow=root.children.find(o=>o instanceof T.Mesh&&o.geometry.type==='PlaneGeometry')
  if(shadow)shadow.visible=height<.04
}
