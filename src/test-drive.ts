import type {createDrive,DriveInput} from './drive'
import type {Circuit} from './track-layout'
import {onShortcut} from './tour'
import {autoSpray} from './bindings'

type Drive=ReturnType<typeof createDrive>
const deg=180/Math.PI
const km=(speed:number)=>Math.round(speed*3.6)
const signed=(x:number)=>(x>0?'+':'')+x.toFixed(1)

// Each control is held for the specified number of ordinary 60 Hz ticks.
// Only local, unranked, manually submitted segments use this form. Course
// geometry is read by the instruments alone, never to generate any inputs.
export function steppingPad(track:Circuit,d:Drive,record:(i:DriveInput)=>void,draw:(seconds:number)=>void){
  const pad=document.createElement('form')
  pad.style.cssText='position:absolute;top:24%;left:2%;max-width:39%;max-height:62%;overflow:auto;background:#031832ee;color:#fff;border-left:3px solid #32e8ff;border-radius:5px;padding:.8em;line-height:1.6;font:600 clamp(11px,1.1vw,16px)/1.5 Arial;pointer-events:auto'
  pad.innerHTML='<b style="color:#6df2ff">雪鸮 62 · 大角度 · 分段试驾 · 不计成绩</b>'+
    '<div style="white-space:pre-line;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;margin:.4em 0"></div>'+
    '<span style="color:#aacbe8">60 帧/秒　自动油门　S 按住漂移　X 刹车<br>N 氮气　P 小喷　W 直行　A/D 转向　Q/E 漂移</span>'+
    '<p style="display:flex;gap:.3em;margin:.5em 0"></p>'+
    '<input aria-label="手动按键和帧数" placeholder="按键 + 帧数" spellcheck="false" autocomplete="off" maxlength="96" style="width:72%;padding:.4em;font:inherit;color:white;background:#14365d;border:1px solid #3d6988;user-select:text">'+
    '<button type="submit" style="padding:.7em;color:#082348;background:#ffdb24">行驶</button>'
  const note=pad.querySelector('div')!,field=pad.querySelector('input')!
  const bends=track.segments.filter(b=>b.k)
  const entries:(number|string)[]=[],events:string[]=[]
  let hits=0,grazes=0,brakes=0,peak=0,prior='等待按键'
  const describe=()=>{
    const road=bends.filter(b=>b.s+b.distance>d.raceDistance).slice(0,3).map(b=>
      (b.k>0?'右':'左')+Math.round(Math.abs(b.k)*b.distance*deg)+'° R'+Math.round(1/Math.abs(b.k))+
      '　'+Math.round(b.s)+'–'+Math.round(b.s+b.distance)+' m')
    const c=track.shortcut
    if(c && c.end>=d.raceDistance && c.start-d.raceDistance<220)
      road.push('近道 '+Math.round(c.start)+'–'+Math.round(c.end)+' m　中心 '+signed(c.center))
    note.textContent=[
      d.raceDistance.toFixed(1)+' / '+Math.round(track.length)+' m　'+km(d.speed)+' km/h',
      '右为正　偏移 '+signed(d.offset)+' m　行进 '+signed(d.travelYaw*deg)+'°',
      '侧滑 '+signed(d.slipAngle*deg)+'°　转向输入 '+d.steer.toFixed(2),
      '碰撞 '+hits+'　轻擦 '+grazes+'　刹车 '+brakes+' 帧',
      ...road,'上次 '+prior
    ].join('\n')
  }
  function run(value:string){
    const text=value.toLowerCase().replace(/\s+/g,'')
    const moves=Array.from(text.matchAll(/([qweasdxnp])(\d{1,3})/g))
    if(!text||moves.map(m=>m[0]).join('')!==text||moves.some(m=>!Number(m[2]))||
       moves.reduce((n,m)=>n+Number(m[2]),0)>600){
      field.setCustomValidity('请输入按键和正整数帧数，单次合计不超过 600 帧。')
      field.reportValidity()
      return
    }
    let ticks=0
    for(const [,key,time] of moves){
      const input:DriveInput={throttle:key!=='x',brake:key==='x',steer:'qa'.includes(key)?-1:'ed'.includes(key)?1:0,
        drift:'qse'.includes(key),nitro:key==='n',spray:key==='p',autoSpray:autoSpray()}
      for(let i=0;i<Number(time)&&d.lap===1;i++){
        const before=d.hit,brushing=d.brushing
        d.step(input)
        record(input)
        ticks++
        if(input.brake)brakes++
        if(d.hit>before){hits++;events.push('撞'+Math.round(d.raceDistance))}
        if(d.brushing&&!brushing){grazes++;events.push('擦'+Math.round(d.raceDistance))}
        peak=Math.max(peak,Math.abs(d.slipAngle)*deg)
        const bend=bends[entries.length]
        if(bend && d.raceDistance>=bend.s){
          const bypass=onShortcut(track.shortcut,d.s,d.offset)
          entries.push(bypass?'近道':km(d.speed))
        }
      }
    }
    field.setCustomValidity('')
    prior=text
    field.value=''
    field.focus({preventScroll:true})
    describe()
    draw(ticks/60)
  }
  field.oninput=()=>field.setCustomValidity('')
  pad.onkeydown=e=>{if(e.key!=='Escape')e.stopPropagation()}
  pad.onsubmit=e=>{e.preventDefault();run(field.value)}
  const actions=pad.querySelector('p')!
  for(const [key,title] of [['q','左漂'],['a','左'],['w','直行'],['d','右'],['e','右漂']]){
    const button=document.createElement('button')
    button.type='button'
    button.style.cssText='flex:1;padding:.65em .2em;background:#166a9b;border-radius:3px'
    button.textContent=title
    button.onclick=()=>run(key+duration.value)
    actions.append(button)
  }
  const duration=document.createElement('select')
  duration.setAttribute('aria-label','按键帧数')
  for(const n of [1,3,6,12,24,36,60,120,180])duration.add(new Option(n+' 帧',String(n),false,n===12))
  actions.append(duration)
  document.getElementById('race')!.append(pad)
  describe()
  return {
    show(active:boolean){pad.hidden=!active},
    close(){pad.remove()},
    report(){
      return '<p>极速 '+km(d.topSpeed)+' km/h　最大侧滑 '+peak.toFixed(1)+'°　刹车 '+brakes+' 帧</p>'+
        '<p>碰撞 '+hits+' 次　轻擦 '+grazes+' 次　'+events.join(' ')+'</p>'+
        '<p>依次入弯速度（km/h）<br>'+entries.join(' · ')+'</p>'
    }
  }
}
