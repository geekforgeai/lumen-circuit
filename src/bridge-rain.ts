import * as T from 'three'
import type { buildCourse } from './courses.ts'
import { seeded } from './harbor.ts'
import { bridgeTowers } from './course-bridge.ts'

// The bridge deck is level. Intersect a mirrored view ray with the heights
// of the cyan handrail, lilac ribbon and amber studs. The asphalt texture
// and a small mipmapped noise tile break up the highlights at grazing angles.
const wetDeck=`
  vec2 delta=roadPoint.xz-cameraPosition.xz;
  vec2 across=normalize(dFdx(roadPoint.xz)*dFdy(vMapUv.y)-dFdy(roadPoint.xz)*dFdx(vMapUv.y));
  float lateral=dot(across,delta)/max(.35,cameraPosition.y);
  vec2 metres=vec2((vMapUv.x-.5)*20.,vMapUv.y*20.);
  vec2 noise=texture2D(rainTile,metres*vec2(.083,.26)).rg-.5;
  float roughness=noise.x*.37+noise.y*.11;
  float x=metres.x+roughness*1.6;
  float blue=abs(abs(x+lateral)-10.13);
  float pink=abs(abs(x+lateral*.42)-9.96);
  float gold=abs(abs(x+lateral*.17)-9.91);
  // Thin sheets of water alternate with dark, rough asphalt. Reuse the
  // droplet texture at a second scale only on the high detail path.
  float film=.62;
  if(rainDetail>.5){
    float pool=texture2D(rainTile,metres*vec2(.004,.002)).r;
    film=smoothstep(.18,.84,pool+noise.y*.26);
  }
  float glint=clamp(.45+.36*film+noise.y*.88+noise.x*.58,.09,1.);
  float stud=abs(fract(vMapUv.y*4.+.5)-.5);
  float beacon=1.-smoothstep(.02,.37,stud);
  beacon=mix(beacon,.39,smoothstep(.2,.7,fwidth(vMapUv.y)*4.));
  float range=length(delta);
  float fresh=1.-smoothstep(32.,115.,range);
  vec3 neon=vec3(.055,.53,1.)/(1.+blue*blue*6.);
  neon+=vec3(.66,.10,.74)/(1.+pink*pink*8.);
  neon+=vec3(.88,.40,.07)*beacon/(1.+gold*gold*8.);
  vec3 wet=diffuseColor.rgb*vec3(.52,.65,.80)+vec3(.008,.019,.066)*glint;
  wet+=neon*glint;

  // Distant city lights reflect along the view direction. Sample fixed
  // world bearings so the colours stay stable when the camera turns.
  vec2 bearing=delta/max(range,.1);
  vec2 windows=textureLod(rainTile,bearing*.78+noise*.004,0.).rg;
  float streak=smoothstep(.68,.93,windows.x)*smoothstep(.38,.85,glint);
  vec3 lights=mix(vec3(.06,.34,.96),vec3(.9,.34,.15),smoothstep(.55,.74,windows.y));
  wet+=lights*streak*.55*smoothstep(2.,9.,range)*(1.-smoothstep(18.,53.,range));

  // Mirror the nearest actual bridge tower about the deck. Intersect
  // the reflected eye ray with the plane across the road at the pylon.
  if(rainDetail>.5&&towerFade>0.&&range<39.){
    vec2 along=rainTower.zw;
    vec2 toTower=rainTower.xy-roadPoint.xz;
    float reach=dot(delta,along);
    float k=dot(toTower,along)/max(.05,reach);
    float h=k*cameraPosition.y;
    vec2 right=vec2(-along.y,along.x);
    float d=abs(dot(delta*k-toTower,right)+roughness*2.);
    float beam=abs(d-(12.06-.342*h));
    float portal=1.-smoothstep(.12,.9,abs(h-28.)+max(0.,d-3.));
    float mask=smoothstep(.1,1.,reach)*smoothstep(.3,2.,h)*(1.-smoothstep(27.,32.,h));
    wet+=vec3(.13,.53,.92)*towerFade*mask*glint*(.46+.54*film)*
         (1./(1.+beam*beam*3.)+portal*.68);
  }

  // The rear lights cast short, broken cones towards the camera. Work in
  // the car's own basis so they follow yaw and don't stick to the lane.
  vec2 back=rainAxle.zw;
  vec2 rel=roadPoint.xz-rainAxle.xy;
  float depth=dot(rel,back);
  float acrossCar=dot(rel,vec2(back.y,-back.x));
  vec2 viewer=cameraPosition.xz-rainAxle.xy;
  float rear=dot(viewer,back);
  float parallax=dot(viewer,vec2(back.y,-back.x))/max(1.,rear);
  float tail=abs(abs(acrossCar-depth*parallax+roughness*.70)-.71);
  float glow=smoothstep(-.1,.46,depth)*(1.-smoothstep(.8,4.7,depth));
  glow*=smoothstep(0.,2.,rear);
  wet+=vec3(1.15,.023,.042)*glow*glint/(1.+tail*tail*18.);
  if(rainDetail>.5 && range<19.){
    vec2 cell=roadPoint.xz*.91;
    vec2 seed=textureLod(rainTile,(floor(cell)+.5)/128.,0.).rg;
    float age=fract(rainClock*1.32+seed.x+seed.y);
    float radius=length(fract(cell)-.22-.56*seed);
    float ring=1.-smoothstep(.002,.013,abs(radius-age*.20));
    wet+=vec3(.10,.17,.29)*ring*(1.-age)*step(.52,seed.x)*(1.-smoothstep(7.,19.,range));
  }
  diffuseColor.rgb=mix(diffuseColor.rgb,wet,fresh);
`

// A single instanced batch for sparse rain streaks and a fan of spray
// leaving each contact patch. All motion runs on the GPU, no per-frame
// uploads of vertex data or extra reflection pass.
function showers(scene:T.Scene,clock:T.IUniform<number>,axle:T.IUniform<T.Vector4>){
  const count=1184
  const random=seeded(),data=new Float32Array(count*4)
  for(let i=0;i<count;i++){
    const side=i%5===0?(i%10===0?1:-1):0
    data.set([random(),random(),random(),side],4*i)
  }
  const geometry=new T.InstancedBufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3))
  geometry.setIndex([0,1,2,2,1,3])
  geometry.setAttribute('drop',new T.InstancedBufferAttribute(data,4))
  geometry.instanceCount=count
  const flow={value:0}
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{rainClock:clock,rainAxle:axle,flow},
    vertexShader:`
      attribute vec4 drop;
      uniform float rainClock,flow;
      uniform vec4 rainAxle;
      varying vec2 loc;
      varying float alpha;
      void main(){
        loc=position.xy;
        vec4 view;
        if(drop.w==0.){
          vec3 box=vec3(28.,12.,28.);
          vec3 origin=cameraPosition-vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z)*10.;
          vec3 relative=mod(drop.xyz*box+vec3(2.2,-14.,.7)*rainClock-origin,box)-.5*box;
          view=viewMatrix*vec4(origin+relative,1.);
          float depth=-view.z;
          alpha=.34*smoothstep(1.8,5.,depth)*(1.-smoothstep(9.,14.,length(relative.xz)));
          view.xy+=vec2(loc.x*.00132*depth-loc.y*.026,loc.y*.145);
        }else{
          float t=fract(drop.x+rainClock*(3.5+drop.y));
          vec2 side=vec2(rainAxle.w,-rainAxle.z)*drop.w;
          vec2 p=rainAxle.xy+side*(.85+t*(.19+drop.z*.98))
                  +rainAxle.zw*(-.58+t*(1.3+3.4*flow));
          float h=.04+t*(1.-t)*(.28+drop.y*1.68)*flow;
          view=viewMatrix*vec4(p.x,h,p.y,1.);
          bool mist=fract(drop.x*9.)<.32;
          float radius=mist?.085+t*.36:.009+drop.y*.016;
          view.xy+=loc*radius*vec2(1.,mist?.55:1.);
          alpha=flow*(1.-t)*(mist?.21:.83);
        }
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`
      varying vec2 loc;
      varying float alpha;
      void main(){
        gl_FragColor=vec4(.60,.78,1.,alpha*max(0.,1.-dot(loc,loc)));
        #include <colorspace_fragment>
      }`
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.frustumCulled=false
  mesh.name='bridge-shower'
  mesh.renderOrder=4
  scene.add(mesh)
  return {mesh,flow,count}
}

export function createBridgeRain(scene:T.Scene,camera:T.PerspectiveCamera,
                                 track:ReturnType<typeof buildCourse>,car:T.Group){
  const pavement=scene.getObjectByName('road-surface')
  if(!(pavement instanceof T.Mesh)||!(pavement.material instanceof T.MeshBasicMaterial))
    throw Error('Missing bridge deck')
  const deck=pavement.material
  const before=deck.onBeforeCompile
  const clock={value:0},axle={value:new T.Vector4()},detail={value:1}
  const towers=bridgeTowers.map(s=>track.sample(s))
  const tower={value:new T.Vector4()},fade={value:0}
  const {mesh,flow,count}=showers(scene,clock,axle)
  const pixels=new Uint8Array(128*128*2),random=seeded()
  for(let i=0;i<pixels.length;i++)pixels[i]=random()*256
  const noise=new T.DataTexture(pixels,128,128,T.RGFormat)
  noise.wrapS=noise.wrapT=T.RepeatWrapping
  noise.generateMipmaps=true
  noise.magFilter=T.LinearFilter
  noise.minFilter=T.LinearMipmapLinearFilter
  noise.needsUpdate=true
  deck.onBeforeCompile=function(shader,renderer){
    before.call(this,shader,renderer)
    Object.assign(shader.uniforms,{rainTile:{value:noise},rainClock:clock,rainAxle:axle,rainDetail:detail,
      rainTower:tower,towerFade:fade})
    shader.fragmentShader=`uniform sampler2D rainTile;
      uniform vec4 rainAxle,rainTower;
      uniform float rainDetail,rainClock,towerFade;
    `+shader.fragmentShader.replace('#include <alphamap_fragment>',wetDeck+'\n#include <alphamap_fragment>')
  }
  deck.needsUpdate=true
  const mobile=typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches
  function update(dt:number,speed:number,scale:number){
    const low=mobile||scale<.9
    mesh.geometry.instanceCount=low?Math.floor(count*.46):count
    detail.value=low?0:1
    fade.value=0
    if(!low){
      // No overlap at this range. Fade before switching to another tower.
      for(const p of towers){
        const dx=p.x-camera.position.x,dz=p.z-camera.position.z
        const dist=dx*dx+dz*dz
        if(dist>=74*74)continue
        tower.value.set(p.x,p.z,p.tx,p.tz)
        fade.value=1-T.MathUtils.smoothstep(dist,53*53,74*74)
        break
      }
    }
    clock.value+=dt
    const s=Math.sin(car.rotation.y),c=Math.cos(car.rotation.y)
    axle.value.set(car.position.x+s*2,car.position.z+c*2,s,c)
    flow.value=Math.min(1,Math.abs(speed)/37)
    mesh.visible=camera.position.y<track.halfWidth*2
  }
  function reset(){clock.value=0;flow.value=0}
  function dispose(){
    deck.onBeforeCompile=before
    deck.needsUpdate=true
    mesh.removeFromParent()
    mesh.geometry.dispose()
    mesh.material.dispose()
    noise.dispose()
  }
  return {update,reset,dispose}
}
