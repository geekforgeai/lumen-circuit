import {tracks,vehicles,type CourseId} from './catalog.ts'
import type {MedalKind} from './medal.ts'

// The medal book is private to this browser. Times are shared between cars,
// never between assisted and manual controls. Do not rewrite older saves.
type Store=Pick<Storage,'getItem'|'setItem'|'length'|'key'>
const prefix='lumen.medals.v1.'
const slot=(course:CourseId,kind:MedalKind)=>prefix+course+'.'+kind
const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0

export function createMedalBook(storage:()=>Store=()=>localStorage){
  const fastest=new Map<string,number>()
  let imported=false
  function remember(id:string,time:unknown){
    if(valid(time)&&time<(fastest.get(id)??Infinity))fastest.set(id,time)
  }
  function importTrials(store:Store){
    // Only inspect existing keys, rather than probing every car × mode × track.
    for(let i=0;i<store.length;i++){
      const key=store.key(i)
      if(!key)continue
      const trial=/^lumen\.harbor\.trial\.(?:(deep|sport)\.)?v1(?:\.([a-z]+)-(\d+))?$/.exec(key)
      const practice=/^lumen\.rank\.v1\.([a-z]+)\.(assist|manual)$/.exec(key)
      if(!trial&&!practice)continue
      const course=tracks.find(t=>t.id===(practice?.[1]??trial?.[2]??'harbor'))?.id
      if(!course||trial?.[3]&&!vehicles.some(car=>car.id===Number(trial[3])))continue
      const kind=practice?practice[2]==='assist'?'assist':'manual':trial?.[1]?'manual':'assist'
      try{
        const data=JSON.parse(store.getItem(key)??'null')
        if(practice&&data?.course!==course)continue
        remember(slot(course,kind),practice?data.me?.time:data?.best)
      }catch{/* Ignore one corrupt or incomplete historical entry. */}
    }
    imported=true
  }
  function best(course:CourseId,kind:MedalKind){
    const id=slot(course,kind)
    try{
      const store=storage()
      if(!imported)importTrials(store)
      remember(id,Number(store.getItem(id)))
    }catch{/* Private browsing can disable localStorage entirely. */}
    return fastest.get(id)
  }
  function record(course:CourseId,kind:MedalKind,time:number){
    if(!valid(time))throw new RangeError('无效单圈时间')
    const previous=best(course,kind)
    const id=slot(course,kind)
    const value=Math.min(previous??Infinity,time)
    remember(id,value)
    let saved=false
    try{
      const store=storage()
      if(Number(store.getItem(id))!==value)store.setItem(id,String(value))
      saved=true
    }catch{/* The best result is still available for this tab. */}
    return {best:value,previous,saved}
  }
  return {best,record}
}
