import * as T from 'three'
import type { CourseId } from './catalog.ts'

// Directional sun glitter at the docks and a broken city-light reflection
// under the bridge. No reflection camera or extra offscreen render target.
export function sea(scene:T.Scene,id:Exclude<CourseId,'harbor'>){
  const time={value:0}
  const material=new T.ShaderMaterial({
    defines:{[id==='citrus'||id==='frost'?'CAPE':id==='bazaar'?'PORT':id.toUpperCase()]:1},uniforms:{time},
    vertexShader:`
      varying vec3 surface;
      void main(){
        surface=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(surface,1.);
      }
    `,
    fragmentShader:`
      varying vec3 surface;
      uniform float time;
      float hash(vec2 v){return fract(52.982*fract(dot(v,vec2(.06711056,.00583715))));}
      void main(){
        vec2 uv=surface.xz;
        vec3 ray=normalize(surface-cameraPosition);
        float d=distance(surface,cameraPosition);
        float wave=.46*sin(dot(uv,vec2(.27,1.31))+time)
                   +.49*cos(dot(uv,vec2(1.82,-.13))-time*.93);
        float sparkle=hash(floor(uv*vec2(1.,3.)+time*.41));
        float light=smoothstep(.3,1.3,sparkle+.52*wave);
        #ifdef CAPE
          vec3 sky=vec3(.45,.73,.98);
          float bank=.45+.32*sin(uv.x*.02+uv.y*.06)+.18*wave;
          vec3 rgb=mix(vec3(.003,.22,.62),vec3(.02,.79,.82),bank);
          rgb+=smoothstep(.86,1.,light);
        #elif defined(HANAMI)
          vec3 sky=vec3(.81,.58,.57);
          float sun=max(0.,dot(ray.xz,normalize(vec2(-.36,-1.))));
          vec3 rgb=mix(vec3(.018,.21,.38),vec3(.047,.48,.7),light);
          rgb+=vec3(.82,.34,.19)*pow(sun,9.)*(.52+.76*light);
          rgb+=vec3(1.,.86,.56)*pow(sun,71.)*light;
        #elif defined(PORT)
          vec3 sky=vec3(1.,.45,.22);
          float sun=max(0.,dot(ray.xz,normalize(vec2(-.36,-1.))));
          vec3 rgb=mix(vec3(.084,.057,.15),vec3(.62,.24,.28),light);
          rgb+=vec3(1.,.39,.035)*pow(sun,10.)*(.6+.65*light);
          rgb+=vec3(1.,.82,.27)*pow(sun,52.)*light;
        #elif defined(AURORA)
          vec3 sky=vec3(.032,.21,.36);
          vec2 stripe=ray.xz+.015*vec2(sparkle,wave);
          float city=hash(floor(64.*stripe));
          vec3 rgb=mix(vec3(.002,.016,.061),vec3(.013,.095,.26),light);
          rgb+=mix(vec3(.76,.07,.36),vec3(.14,.9,1.),city)*light*smoothstep(.42,1.,city);
        #else
          vec3 sky=vec3(.20,.10,.32);
          vec2 stripe=ray.xz+.012*vec2(sparkle,wave);
          float city=hash(floor(42.*stripe));
          vec3 rgb=mix(vec3(.002,.006,.047),vec3(.012,.057,.24),light);
          vec3 lamps=mix(vec3(1.,.22,.50),vec3(.2,.58,1.),city);
          rgb+=lamps*light*light*smoothstep(.55,.99,city);
        #endif
        gl_FragColor=vec4(mix(rgb,sky,smoothstep(85.,775.,d)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const water=new T.Mesh(new T.PlaneGeometry(4000,4000),material)
  water.position.y=id==='hanami'?-22:id==='aurora'?-20:id==='cape'||id==='neon'||id==='frost'?-34:
    id==='citrus'?-12:id==='bazaar'?-5:id==='port'?-4:-6
  water.rotation.x=-Math.PI/2
  scene.add(water)
  return (seconds:number)=>{time.value=seconds}
}
