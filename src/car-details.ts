import type {Parts} from './car.ts'

const {sin,cos,PI}=Math
const graphite=0x343d52,satin=0x95abc5,black=0x080d18

// The sidewall, bead and diamond-cut rim are open radial strips. None of
// the hidden inner faces of a stack of rings need to be drawn.
export function wheelBarrel(wheel:Parts,lip:number,edge:number){
  const band=(color:number,x:number,r:number,dx:number,dr:number)=>{
    wheel.patch(color,32,1,(u,v)=>{
      const angle=2*PI*u,radius=r+dr*v
      return [x+dx*v,radius*cos(angle),radius*sin(angle)]
    })
  }
  wheel.patch(0x191f2a,32,3,(u,v)=>{
    const a=v*PI*.5,radius=.325+.041*cos(a)
    return [.122+.031*sin(a),radius*cos(u*2*PI),radius*sin(u*2*PI)]
  })
  band(0x20222c,.153,.325,-.009,-.034)
  // Shoulder sipes roll onto the sidewall instead of floating on its face.
  // These share the near wheel buffer and are skipped on compact cars.
  for(let i=0;i<24;i++){
    wheel.patch(0x080b13,1,2,(u,v)=>{
      const a=v*1.36,r=.325+.0425*cos(a),t=PI*i/12+.014*u+.09*v*v
      return [.122+.032*sin(a),r*cos(t),r*sin(t)]
    })
  }
  band(0x43404a,.144,.291,.002,-.006)
  band(edge,.146,.285,.013,-.006)
  band(lip,.159,.279,.002,-.014)
  band(0x596072,.161,.265,-.021,-.012)
  band(black,.14,.253,-.002,-.033)
  // The bright inner lip and scored braking surface sit below the caliper.
  band(satin,.138,.22,.001,-.005)
  band(0x495164,.144,.203,0,-.011)
  band(0x4b5366,.145,.14,0,-.014)
}

// Forged spokes widen at the hub. Two facets in the leading edge catch the
// light as the wheel rotates. Keep the hollow back clear of the brake.
export function spoke(wheel:Parts,angle:number,rake:number,width:number,finish:number){
  const dy=cos(angle),dz=sin(angle)
  const facet=(color:number,l:number,r:number,x1:number,x2:number)=>{
    wheel.patch(color,1,3,(u,v)=>{
      const radius=.056+.214*v
      const offset=(l+(r-l)*u)*width*(1-.37*sin(PI*v*.85))+(v-.43)*rake
      const height=x1+(x2-x1)*u+.011*sin(PI*v)
      return [height,radius*dy-offset*dz,radius*dz+offset*dy]
    },true)
  }
  facet(graphite,-.5,-.38,.157,.171)
  facet(finish,-.38,.19,.171,.176)
  facet(0xc3ceda,.19,.35,.176,.17)
  facet(graphite,.35,.5,.17,.157)
}

function arc(parts:Parts,color:number,x:number,y:number,z:number,r:number,width:number,
             start=0,span=2*PI,depth=0){
  parts.patch(color,Math.ceil(24*span/(2*PI)),1,(u,v)=>{
    const a=start+span*u,radius=r+width*v
    return [x+radius*cos(a),y+radius*sin(a),z+depth*v]
  },z>0)
}

/** Four inset projectors on the 07, with a recessed red lens at the rear. */
export function projector(trim:Parts,light:Parts,x:number,y:number,face:number){
  const rear=face>0
  trim.cyl(graphite,[x,y,face*2.153],.115,.018)
  arc(trim,0x667286,x,y,face*2.17,.101,.013,0,2*PI,-.008*face)
  arc(trim,rear?0x6c0712:0x8d837d,x,y,face*2.173,.069,.032)
  arc(light,rear?0xff1718:0xfff5da,x,y,face*2.179,.074,.024)
  arc(light,rear?0xff9783:0xffffff,x,y,face*2.181,.081,.008)
  arc(trim,rear?0x59101e:0x63647a,x,y,face*2.18,.052,.02,0,2*PI,-.007*face)
  trim.cyl(rear?0x18081b:0x27304b,[x,y,face*2.166],.053,.021)
  arc(light,rear?0xcd3942:0xd4faff,x,y,face*2.18,.036,.009,.19*PI,.49*PI)
  if(!rear){
    arc(trim,0xcacdd8,x,y,-2.182,.1,.005,.12*PI,.71*PI)
    light.cyl(0xb0cde1,[x-.011,y+.013,-2.18],.008,.005)
  }
}

// Four staggered rows in the curved central mouth. The 12 follows the
// quadratic nose section of its GT bumper. The 07 has a straight valance.
function grille(trim:Parts,gt:boolean){
  const depth=(x:number)=>gt?-2.315+.151*x*x:-2.208
  trim.patch(black,12,1,(u,v)=>{
    const x=(2*u-1)*(gt?.553-.101*v:.497)
    return [x,.151+.272*v,depth(x)]
  })
  const half=.039
  for(let row=0;row<4;row++){
    const count=(gt?13:12)-row%2-(gt&&row>1?2:0)
    for(let col=0;col<count;col++){
      const center=(col-(count-1)*.5)*half*2
      trim.patch(0x404c61,6,1,(u,v)=>{
        const a=PI*(2*u+1/6),r=half*(1.15-.16*v)
        const x=center+r*cos(a)
        return [x,.192+.0675*row+r*sin(a),depth(x)-.007+.004*v]
      })
    }
  }
}

function exhaust(trim:Parts,light:Parts,x:number,r:number,classic:boolean){
  // Two pressed bands break up the cylinder seen during a long drift.
  for(const start of [.193,.261]){
    trim.patch(start>.2?0x535e73:0x242c3e,24,1,(u,v)=>{
      const a=u*2*PI,radius=r+(classic?.011:.018)+.003+.003*v
      return [x+radius*cos(a),.313+radius*sin(a),2+start+.021*v]
    })
  }
  arc(trim,0x282f3c,x,.313,2.318,r-.04,.024,0,2*PI,-.009)
  arc(trim,0xc7d4e0,x,.313,2.319,r-.015,.014,0,2*PI,-.007)
  arc(light,0xe2faff,x,.313,2.321,r-.012,.008,.17*PI,.66*PI)
  arc(trim,0x5c7190,x,.313,2.32,r-.038,.009,1.12*PI,.76*PI)
}

function rearVents(id:number,side:number,trim:Parts){
  // Follow the scallop under the 81's manta lamp and the straight centre
  // of the 99's light bar without crossing the coloured diffuser edging.
  if(id===99||id===81){
    for(let i=0;i<7;i++){
      trim.patch(graphite,1,1,(u,v)=>{
        const x=.045+i*.062+.025*u+.046*v
        const y=id===99?.498+.086*v:.404+.17*x+.065*v
        return [x*side,y,2.152-.092*x*x+.007*u]
      })
    }
  }else if(id===53){
    for(let i=0;i<3;i++){
      trim.patch(graphite,3,1,(u,v)=>{
        const x=.015+u*(.21-.035*i)
        return [side*x,.704-.042*i+.014*v,2.14-.092*x*x-.007*v]
      })
    }
  }
}

/** Cold rolled exhaust edges, intake blades and body-specific rear trim.
 * These are appended to the existing batches before baking the near car. */
export function detailing(id:number,trim:Parts,light:Parts){
  const gt=id===12,classic=id===7
  if(gt||classic)grille(trim,gt)
  for(const side of [-1,1]){
    for(const offset of gt?[.29,.542]:[.29]){
      exhaust(trim,light,offset*side,gt?.102:classic?.121:.128,classic)
    }
    rearVents(id,side,trim)
    if(!gt&&!classic)continue
    for(const end of [-1,1]){
      if(gt&&end>0)continue
      for(let i=0;i<3;i++){
        const y=.206+i*.066
        trim.patch(graphite,3,1,(u,v)=>{
          const x=gt?.661-.023*i+(.135+.018*i)*u:.537+.239*u
          return [side*x,y+.017*v+.017*u,gt?-2.359+.151*x*x+.01*v:end*(2.204-.01*v)]
        })
      }
    }
    if(gt){
      // A stepped running light under the paired beams.
      for(let i=0;i<3;i++){
        const x=.555+.058*i
        light.patch(0xc6eeff,1,1,(u,v)=>{
          const a=x+.036*u+.017*v
          return [a*side,.618+.014*i+.018*v+.009*u,-2.319+.151*a*a]
        },side>0)
      }
    }else{
      // The amber badge, narrow louvres and shoulder line read above the
      // diffuser even from the high chase camera.
      for(let i=-1;i<=1;i++){
        trim.box(graphite,[side*.199,.742+i*.04,2.16],[.178,.011,.01])
      }
      trim.box(satin,[side*.56,1.011,1.799],[.021,.066,.013],0,[.287,0,0])
      trim.box(0x3760aa,[side*.925,1.356,1.99],[.143,.01,.006])
      for(const y of [1.28,1.368]){
        trim.box(graphite,[side*1.019,y,2.009],[.029,.012,.01])
      }
    }
  }
}
