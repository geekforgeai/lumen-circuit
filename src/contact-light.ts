import {DataTexture,Group,LinearFilter,MathUtils,Mesh,MeshBasicMaterial,PlaneGeometry,Color} from 'three'
import type {CourseId} from './catalog.ts'
import {colors} from './custom.ts'

// Vehicle-local metres, rear toward +Z. Bake all three falloffs once; on
// the road the contact patch still uses just one texture and one draw.
const width=96,height=192,span=4,depth=7.8,centre=.84
const fade=(v:number)=>1-MathUtils.smoothstep(v,0,1)
export function footprint(frontAxle:number){
  const pixels=new Uint8Array(width*height*4)
  for(let j=0;j<height;j++){
    const z=centre+(.5-(j+.5)/height)*depth
    const axle=Math.min(Math.abs(z-frontAxle),Math.abs(z-1.36))
    for(let i=0;i<width;i++){
      const x=Math.abs(((i+.5)/width-.5)*span)
      const tyre=fade(Math.hypot((x-.86)/.31,axle/.48))
      const edge=Math.hypot(Math.max(x-.74,0),Math.max(Math.abs(z)-1.8,0))
      const core=fade(edge/.58)
      const shade=.38*fade(edge/1.2)+.44*core
      // A soft band beneath the lamps and a longer pair of tapered
      // highlights following the two exhausts. They never reach the borders.
      const tail=fade(Math.hypot((x-.7)/.65,(z-2.19)/1.28))
      const jet=fade(Math.hypot((x-.30)/(.56+.12*z),(z-2.76)/1.83))
      const offset=(j*width+i)*4
      pixels[offset]=Math.round(255*Math.min(.96,shade+tyre*.38))
      pixels[offset+1]=Math.round(255*tail)
      pixels[offset+2]=Math.round(255*jet)
      pixels[offset+3]=255
    }
  }
  return pixels
}

export function contactLight(root:Group,course:CourseId|'practice',flame:number,wet:boolean){
  const plane=root.getObjectByName('shadow') as Mesh<PlaneGeometry,MeshBasicMaterial>
  const front=root.children.find(o=>o.name==='wheel'&&o.position.z<0)
  const tex=new DataTexture(footprint(front?.position.z??-1.36),width,height)
  tex.magFilter=tex.minFilter=LinearFilter
  tex.needsUpdate=true
  plane.scale.set(span/plane.geometry.parameters.width,depth/plane.geometry.parameters.height,1)
  plane.position.z=centre
  const material=plane.material
  material.map?.dispose()
  material.map=tex
  material.color.setHex(0x050b1c)
  const dark=course==='bridge'||course==='neon'||course==='aurora'
  const dusk=course==='port'||course==='hanami'||course==='bazaar'||course==='caldera'
  const light={value:0}
  const tint=new Color(colors[flame]??colors[0])
  // Rain already reflects the brake lights on the bridge.
  const lamp=dark?(wet?.045:.24):dusk?.15:.065
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{jetStrength:light,jetTint:{value:tint},lampStrength:{value:lamp}})
    shader.fragmentShader='uniform float jetStrength,lampStrength; uniform vec3 jetTint;\n'+
      shader.fragmentShader.replace('#include <map_fragment>',`
        vec3 patchLight=texture2D(map,vMapUv).rgb;
        float red=patchLight.g*lampStrength;
        float jet=patchLight.b*jetStrength;
        float strength=red+jet;
        float shade=patchLight.r*(1.-strength);
        diffuseColor.a=shade+strength;
        diffuseColor.rgb=(diffuseColor.rgb*shade+vec3(1.,.028,.008)*red+jetTint*jet)/max(.001,diffuseColor.a);
      `)
  }
  return (altitude:number,boost:number)=>{
    plane.visible=altitude<.04
    light.value=MathUtils.clamp(boost,0,1)*(dark?.48:.34)
  }
}
