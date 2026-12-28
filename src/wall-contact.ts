function ease(t:number){
  return t*t*(3-2*t)
}

// impact is the forward velocity fraction pointing into the barrier.
// Only a first forward touch can soften. Repeats and reverse keep the
// normal collision cost, even at a very shallow angle.
export function wallContact(impact:number,isolated:boolean){
  const retained=Math.max(.38,.86-impact*.96)
  const rebound=Math.max(.075,Math.min(.24,.36*impact))
  if(!isolated || impact>=.14)return {brush:false,retained,rebound,slip:0}
  if(impact<.04){
    return {brush:true,retained:.975+.01*(1-(impact/.04)**2),rebound:.035,slip:1}
  }
  // Build separation sooner than speed loss so the rear quarter clears
  // the rail even as the driver keeps most of their speed and body angle.
  const slip=Math.min(1,(.14-impact)/.10)
  const exitSpeed=retained+(.96-retained)*slip
  const exitAngle=rebound+.015*slip
  const loss=ease((impact-.04)/.10)
  const push=ease(Math.min(1,(impact-.04)/.04))
  return {brush:false,retained:exitSpeed+(.975-exitSpeed)*(1-loss),
    rebound:exitAngle+(.035-exitAngle)*(1-push),slip}
}
