import type {MeshStandardMaterial,Texture} from 'three'
import type {CourseId} from './catalog.ts'

// A clear highlight over the existing paint, vinyl and glass. Stay in the
// original PBR draw, borrowing the same sky as the track. The rim is narrow
// on the body and a little broader on the curved windscreen.
const finish=(studio:boolean)=>`
  {
    vec3 r=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
    float edge=1.-saturate(dot(normal,geometryViewDir));
    float grazing=edge*edge;
    // Follow the crown of the wheel arches into the flatter door panel.
    // The reflection bends continuously across seams and painted numbers.
    float side=smoothstep(.71,.90,abs(coatPoint.x))*(1.-coatGlass);
    float heightOnDoor=coatPoint.y-.47-.05*coatPoint.z*coatPoint.z;
    r.y+=side*clamp(.82*heightOnDoor,-.23,.29);
    outgoingLight*=mix(.74,1.,smoothstep(.12,.76,coatPoint.y));
    float horizon=abs(r.y-.09);
    float glint=1.-smoothstep(.012,.085,horizon);
    vec3 tint;
    if(coatLight>1.5){
      // Luminous guard rail and the higher blue strip over the glass.
      float ribbon=abs(r.y-.34-.21*r.x*r.z);
      float strip=1.-smoothstep(.008,.047,ribbon);
      tint=vec3(.13,.44,1.)*(.18+.64*strip)+vec3(.80,.19,.79)*glint;
      if(coatDetail>.5){
        // Two diagonal highlights separate as the viewing angle changes.
        float cable=abs(abs(r.x+.49*r.z)-.45*r.y-.20);
        tint+=vec3(.42,.89,1.)*(1.-smoothstep(.005,.032,cable))*smoothstep(.12,.28,r.y);
      }
    }else{
      vec3 key=coatLight>.5?vec3(1.,.48,.20):vec3(.54,.81,1.);
      tint=key*(glint+.17);
      if(coatDetail>.5){
        // Inverse of the painted sphere's UV remap in world.lightScene.
        float azimuth=atan(r.z,-r.x)*RECIPROCAL_PI+.11;
        float height=(asin(clamp(r.y,-1.,1.))+.058)/.81;
        vec3 sky=texture2D(coatSky,vec2(azimuth,height)).rgb;
        if(coatLight>.5)sky=mix(vec3(.28,.13,.53),vec3(1.,.65,.28),sky.r);
        tint+=(sky+.28*sky*sky)*smoothstep(.01,.14,r.y);
      }
    }
    float strength=coatGlass>.5?.21+.32*grazing:.09+.37*grazing;
    // Keep the darkest shadowed edges and the colour of light liveries.
    float spec=strength*smoothstep(-.42,.02,r.y);
    outgoingLight+=tint*spec*(1.-saturate(outgoingLight));
    // Darken the lower edge of the cabin where the parcel shelf blocks
    // the sky. Leave the clear highlight across the roofline intact.
    if(coatGlass>.5)outgoingLight*=mix(.46,1.,smoothstep(.85,1.39,coatPoint.y));
    ${studio?studioFinish:''}
  }
`

// The marina has horizontal roof lights, an open bay and diagonal roof
// supports. Their reflections move with the viewing angle, including while
// the driver rotates the car. Fold them into the existing showroom program.
const studioFinish=`
    vec3 skyLight=coatLight>.5?vec3(1.,.53,.31):vec3(.78,.91,1.);
    float beam=r.x+.46*r.z+.31*r.y;
    if(coatGlass>.5){
      float openBay=smoothstep(-.14,.19,r.y);
      float strut=abs(fract(beam*2.1+.16)-.5);
      float panes=smoothstep(.067,.078,strut);
      float window=openBay*panes*(1.-smoothstep(.48,.9,r.y));
      float sky=1.-smoothstep(.0,.24,abs(r.y-.52-.1*r.x));
      vec3 reflection=mix(vec3(.032,.090,.29),skyLight,sky*.58);
      outgoingLight=outgoingLight*.63+reflection*window*(.22+.43*grazing);
    }else{
      // A narrow key across the flared shoulders over a broader softbox.
      float rail=abs(r.y-.29-.13*r.x*r.z);
      float key=1.-smoothstep(.005,.032,rail);
      float fill=1.-smoothstep(.012,.16,rail);
      float band=smoothstep(.32,.96,abs(r.x))+.2;
      outgoingLight*=.82+.18*smoothstep(.32,.91,coatPoint.y);
      outgoingLight+=skyLight*band*(.21+grazing)*(.62*key+.24*fill);
    }
`

export function raceReflections(body:MeshStandardMaterial,glass:MeshStandardMaterial,studio=false){
  const mobile=typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches
  const light={value:0},detail={value:0},sky={value:null as Texture|null}
  let scale=1,installed=false
  function setQuality(value:number){
    scale=value
    detail.value=!mobile&&scale>=.9&&sky.value?1:0
  }
  function install(material:MeshStandardMaterial,isGlass:boolean){
    // Install after fitKit. The vinyl has its own program cache key and
    // injects the decal colour before the material's lighting calculation.
    const prior=material.onBeforeCompile,key=material.customProgramCacheKey()
    material.customProgramCacheKey=()=>key+(studio?'-lumen-studio':'-lumen-coat')
    const lighting=finish(studio)
    material.onBeforeCompile=function(shader,renderer){
      prior.call(this,shader,renderer)
      Object.assign(shader.uniforms,{coatSky:sky,coatLight:light,coatDetail:detail,coatGlass:{value:isGlass?1:0}})
      shader.vertexShader='varying vec3 coatPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ncoatPoint=position;')
      shader.fragmentShader='varying vec3 coatPoint;\nuniform sampler2D coatSky;\nuniform float coatLight,coatDetail,coatGlass;\n'+
        shader.fragmentShader.replace('#include <opaque_fragment>',lighting+'\n#include <opaque_fragment>')
    }
    material.needsUpdate=true
  }
  function setEnvironment(course:CourseId|'practice',texture?:Texture|null){
    const night=course==='bridge'||course==='neon'||course==='aurora'
    const sunset=course==='port'||course==='bazaar'||course==='hanami'||course==='caldera'
    light.value=night?2:sunset?1:0
    sky.value=texture??null
    setQuality(scale)
    if(installed)return
    installed=true
    install(body,false)
    install(glass,true)
  }
  return {setEnvironment,setQuality}
}
