import {editTouchLayout} from './touch-editor.ts'
import {parseLayout, type Hand, type TouchLayout} from './touch-layout.ts'

export type Action = 'throttle' | 'brake' | 'left' | 'right' | 'drift' | 'nitro' | 'reset' | 'pause'

// Reversing direction on the keyboard or touch pad often overlaps the two
// buttons. Give the newer press priority, including taps between two ticks.
export function steeringAxis(left:boolean,right:boolean,latest:number,tapped=false){
  if(tapped || (left && right))return latest
  return Number(right)-Number(left)
}
type Pair = [string, string]
type Settings = { keys: Record<Action, Pair>, southpaw: boolean, autoSpray: boolean, layout?:TouchLayout }
type Slot = { action: Action, index: 0 | 1 }

type KeyIdentity = Pick<KeyboardEvent, 'code' | 'key' | 'location' | 'keyCode'>

// Some embedded browsers supply the Shift location but omit the physical
// code. Only interpret the modifier itself here, never a shifted letter.
export function keyboardCode({code='', key, location, keyCode}: KeyIdentity) {
  if (code && code !== 'Unidentified' && code !== 'Shift') return code
  if (key !== 'Shift' && code !== 'Shift' && ![16, 160, 161].includes(keyCode)) return code
  if (location === 2 || keyCode === 161) return 'ShiftRight'
  if (location === 1 || keyCode === 160) return 'ShiftLeft'
  return 'Shift'
}

export function releaseKey(keys: Set<string>, event: KeyIdentity & Pick<KeyboardEvent, 'shiftKey'>) {
  const code = keyboardCode(event)
  // With two Shifts held, an unsided keyup cannot tell us which was
  // released. Keep the shared action active until the last Shift is up.
  if (code !== 'Shift') keys.delete(code)
  if (!event.shiftKey) {
    keys.delete('Shift')
    if (code === 'Shift' || code === 'ShiftLeft' || code === 'ShiftRight') {
      keys.delete('ShiftLeft')
      keys.delete('ShiftRight')
    }
  }
}

const names: Record<Action, string> = {
  throttle: '加速', brake: '刹车 / 倒车', left: '左转', right: '右转',
  drift: '漂移', nitro: '氮气', reset: '复位', pause: '暂停',
}
const actions = Object.keys(names) as Action[]
const storageKey = 'lumen.controls.v1'
const labels: Record<string, string> = {
  ArrowUp:'↑', ArrowDown:'↓', ArrowLeft:'←', ArrowRight:'→', ShiftLeft:'左 Shift', ShiftRight:'右 Shift',
  Space:'空格', Enter:'回车', Escape:'Esc', Minus:'-', Equal:'=', BracketLeft:'[', BracketRight:']',
  Semicolon:'分号', Quote:'引号', Comma:',', Period:'.', Slash:'/', Backslash:'\\', Backquote:'反引号',
  NumpadEnter:'Num ↵', NumpadAdd:'Num +', NumpadSubtract:'Num −', NumpadMultiply:'Num ×',
  NumpadDivide:'Num ÷', NumpadDecimal:'Num .',
}
export function label(code: string) {
  if (/^Key[A-Z]$|^Digit[0-9]$/.test(code)) return code.slice(-1)
  if (/^Numpad[0-9]$/.test(code)) return 'Num ' + code.slice(-1)
  return Object.hasOwn(labels,code) ? labels[code] : ''
}

export function defaults(): Settings {
  return {
    southpaw:false, autoSpray:false,
    keys:{
      throttle:['KeyW','ArrowUp'], brake:['KeyS','ArrowDown'],
      left:['KeyA','ArrowLeft'], right:['KeyD','ArrowRight'],
      drift:['ShiftLeft','ShiftRight'], nitro:['KeyE','Space'],
      reset:['KeyR',''], pause:['Escape',''],
    },
  }
}

export function restoreBindings(raw:string | null): Settings {
  if(!raw) return defaults()
  try {
    const value = JSON.parse(raw)
    const next = defaults()
    const used = new Set<string>()
    if (typeof value?.southpaw !== 'boolean') return defaults()
    for (const action of actions) {
      const pair = value.keys?.[action]
      if (!Array.isArray(pair) || pair.length!==2 || !pair[0]) return defaults()
      for (const code of pair) {
        if (code==='') continue
        if (typeof code!=='string' || !label(code) || used.has(code) || (code==='Escape' && action!=='pause')) return defaults()
        used.add(code)
      }
      next.keys[action]=[pair[0],pair[1]]
    }
    // The old guide recommended swapping F and W for W-sprays. Restore the
    // original throttle pair for that preset. Ignore the obsolete spray slot.
    if (next.keys.throttle[0]==='KeyF' && next.keys.throttle[1]==='ArrowUp' &&
        value.keys.spray?.[0]==='KeyW' && !used.has('KeyW')) next.keys.throttle[0]='KeyW'
    next.southpaw=value.southpaw
    next.autoSpray=value.autoSpray===true
    const layout=parseLayout(value.layout)
    if(Object.keys(layout).length)next.layout=layout
    return next
  } catch { return defaults() }
}

/** Exchange occupied keys atomically, never leave an action without its primary key. */
export function bindKey(config:Settings, slot:Slot, code:string) {
  const {action,index} = slot
  const old = config.keys[action][index]
  if ((!code && index===0) || (code && !label(code)) || (code==='Escape' && action!=='pause'))
    return {ok:false, note:'这个键不可用，请按字母、数字、方向键或 Shift。'}
  if (code && code!==old) {
    for (const owner of actions) {
      const i = config.keys[owner].indexOf(code)
      if (i<0) continue
      if ((!old && i===0) || (old==='Escape' && owner!=='pause')) {
        return {ok:false, note:label(code)+' 已用于「'+names[owner]+'」，请先更换该按键。'}
      }
      config.keys[owner][i]=old
      config.keys[action][index]=code
      return {ok:true, note:old?'已交换 '+label(old)+' 和 '+label(code)+'。':'已将 '+label(code)+' 移至「'+names[action]+'」。'}
    }
  }
  config.keys[action][index]=code
  return {ok:true, note:code?'「'+names[action]+'」已设为 '+label(code)+'。':'已清除「'+names[action]+'」的副键。'}
}

let current = defaults()
if (typeof document!=='undefined') {
  try { current=restoreBindings(localStorage.getItem(storageKey)) } catch { /* Session-only controls. */ }
}
function hand(settings:Settings):Hand{return settings.southpaw?'right':'left'}
export function touchSettings(){return {layout:current.layout??{},hand:hand(current)}}
let open=false
export function editing(){return open}
export function autoSpray():boolean {return current.autoSpray}
export function applySprayMode(auto:boolean):void {
  saveBindings({...current,autoSpray:auto})
}
function saveBindings(next:Settings) {
  current=next
  if(typeof document==='undefined')return
  try {localStorage.setItem(storageKey,JSON.stringify(current))}
  catch {
    const message=document.createElement('div')
    message.className='binding-toast'
    message.setAttribute('role','status')
    message.textContent='当前浏览器无法保存设置，本次游戏中有效。'
    document.body.append(message)
    setTimeout(()=>message.remove(),2600)
  }
}
export function actionFor(code:string):Action|undefined {
  return boundAction(current, code)
}
function boundAction(config:Settings, code:string):Action|undefined {
  // If no side was reported, only use an unambiguous shared binding.
  if (code==='Shift') return actions.find(action=>{
    const pair=config.keys[action]
    return pair.includes('ShiftLeft') && pair.includes('ShiftRight')
  })
  if(code) return actions.find(action=>config.keys[action].includes(code))
}
export function keyLabel(action:Action,all=false):string {
  const [a,b]=current.keys[action]
  if(all) return [a,b].filter(Boolean).map(label).join(' / ')
  if(a==='ShiftLeft'&&b==='ShiftRight') return 'Shift'
  return label(a)
}
export function throttleLabels(){return current.keys.throttle.map(label)}

// Follow the last physical accelerator so a player using the arrow keys
// gets arrow prompts. Never suggest a key that has been remapped.
export function drivingKey(action:Action, throttle:string):string {
  if(action==='throttle' && throttle && current.keys.throttle.includes(throttle))return label(throttle)
  if(throttle==='ArrowUp' && (action==='left'||action==='right'||action==='brake')){
    const arrow=action==='left'?'ArrowLeft':action==='right'?'ArrowRight':'ArrowDown'
    if(current.keys[action].includes(arrow))return label(arrow)
  }
  return keyLabel(action)
}

export function editBindings(done:()=>void, mobile:boolean):void {
  if(open) return
  open=true
  let draft=restoreBindings(JSON.stringify(current))
  let target:Slot|undefined
  let arranging=false
  const dialog=document.createElement('dialog')
  dialog.id='bindingDialog'
  dialog.setAttribute('aria-labelledby','bindingHeading')
  dialog.innerHTML=`
    <div class="strip"></div>
    <div class="bind-head">
      <h2 id="bindingHeading">按键设置</h2>
      <div class="bind-tabs" role="group" aria-label="输入设备">
        <button data-device="touch" type="button">手机触控</button>
        <button data-device="keyboard" type="button">键盘</button>
      </div>
    </div>
    <div class="bind-phone">
      <div class="bind-hand" role="group" aria-label="触屏转向">
        <span>触屏转向</span>
        <button data-hand="left" type="button">左手</button>
        <button data-hand="right" type="button">右手</button>
      </div>
      <button type="button" id="bindingLayout">自定义按键布局 <span>位置 · 大小 · 透明度　›</span></button>
    </div>
    <div class="bind-grid"></div>
    <div class="bind-info" role="status" aria-live="polite"></div>
    <div class="bind-foot">
      <button class="big" id="bindingDefault" type="button">恢复默认</button>
      <button class="big" id="bindingCancel" type="button">取消</button>
      <button class="big yellow" id="bindingSave" type="button">保存设置</button>
    </div>`
  const grid=dialog.querySelector<HTMLElement>('.bind-grid')!
  const phone=dialog.querySelector<HTMLElement>('.bind-phone')!
  const layoutButton=dialog.querySelector<HTMLButtonElement>('#bindingLayout')!
  const devices=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-device]'))
  const note=dialog.querySelector<HTMLElement>('.bind-info')!
  const hands=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-hand]'))
  const mode=document.createElement('div')
  mode.className='bind-row bind-spray'
  mode.setAttribute('role','group')
  mode.setAttribute('aria-label','小喷触发方式')
  mode.innerHTML=`
    <span>出弯喷射</span>
    <button type="button" data-spray-mode="manual">油门小喷</button>
    <button type="button" data-spray-mode="auto">自动小喷</button>`
  const sprayTip=document.createElement('div')
  sprayTip.className='bind-row bind-tip'
  const modes=Array.from(mode.querySelectorAll<HTMLButtonElement>('button'))
  const fields:{slot:Slot,button:HTMLButtonElement}[]=[]
  const removes=new Map<Action,HTMLButtonElement>()
  const hint='直接按 Shift 可测试左右键。选中键位后按新键可改键。'
  const phoneHint='自动油门开启。按住漂移，另一根手指在左右方向键之间滑动即可换向。'

  function refresh(message=mobile?phoneHint:hint) {
    note.textContent=message
    const [first,second]=draft.keys.throttle.map(label)
    sprayTip.textContent=draft.autoSpray?'松漂后自动释放已攒的小喷'
      :second?'松开再按油门，或按住 '+second+' 点 '+first:'松开再按 '+first+' 小喷，回按两次双喷'
    if (target?.action==='pause') {
      const useEsc=document.createElement('button')
      useEsc.type='button'
      useEsc.textContent='绑定 Esc'
      useEsc.onclick=()=>{
        if(!target)return
        const result=bindKey(draft,target,'Escape')
        const field=fields.find(v=>v.slot===target)
        if(result.ok)target=undefined
        refresh(result.note)
        field?.button.focus({preventScroll:true})
      }
      note.append(useEsc)
    }
    fields.forEach(({slot,button})=>{
      const {action,index}=slot
      const key=label(draft.keys[action][index])
      button.classList.toggle('listening',target===slot)
      button.textContent=target===slot?'请按键':(key||'+')
      button.setAttribute('aria-label',names[action]+(index===0?'主键':'副键')+' '+(key||'未绑定'))
    })
    for(const [action,button] of removes)button.disabled=!draft.keys[action][1]
    for(const button of hands)button.setAttribute('aria-pressed',String(draft.southpaw===(button.dataset.hand==='right')))
    for(const button of modes)button.setAttribute('aria-pressed',String(draft.autoSpray===(button.dataset.sprayMode==='auto')))
  }
  for (const group of [actions.slice(0,4),actions.slice(4)]) {
    const column=document.createElement('div')
    column.className='bind-group'
    column.innerHTML='<div class="bind-row bind-caption"><span>操作</span><span>主键</span><span>副键</span></div>'
    grid.append(column)
    for(const action of group) {
      const row=document.createElement('div')
      row.className='bind-row'
      const title=document.createElement('span')
      title.textContent=names[action]
      row.append(title)
      for(const index of [0,1] as const) {
        const button=document.createElement('button')
        const slot={action,index}
        button.type='button'
        button.className='bind-key'
        button.dataset.action=action
        button.dataset.slot=String(index)
        button.onclick=()=>{
          target=target===slot?undefined:slot
          refresh(target?'请按「'+names[action]+'」的新键，按 Esc 取消。':hint)
        }
        fields.push({slot,button})
        row.append(button)
      }
      const clear=document.createElement('button')
      clear.className='bind-clear'
      clear.type='button'
      clear.textContent='×'
      clear.title='清除'+names[action]+'副键'
      clear.setAttribute('aria-label',clear.title)
      clear.onclick=()=>{
        target=undefined
        const result=bindKey(draft,{action,index:1},'')
        refresh(result.note)
        fields.find(v=>v.slot.action===action&&v.slot.index===1)!.button.focus({preventScroll:true})
      }
      removes.set(action,clear)
      row.append(clear)
      column.append(row)
    }
  }
  grid.lastElementChild!.append(sprayTip)
  function showDevice(isTouch:boolean){
    target=undefined
    mobile=isTouch
    grid.hidden=mobile
    phone.hidden=!mobile
    for(const button of devices)button.setAttribute('aria-pressed',String(mobile===(button.dataset.device==='touch')))
    if(mobile)phone.insertBefore(mode,layoutButton)
    else grid.firstElementChild!.append(mode)
    modes[0].textContent=mobile?'手动小喷':'油门小喷'
    refresh()
  }
  for(const button of devices)button.onclick=()=>showDevice(button.dataset.device==='touch')
  layoutButton.onclick=()=>{
    arranging=true
    editTouchLayout(hand(draft),draft.layout??{},updated=>{
      arranging=false
      if(!updated)return
      draft.layout=updated
      saveBindings(draft)
      close()
    })
  }
  function close() {
    if(!open)return
    open=false
    window.removeEventListener('keydown',onKey,true)
    dialog.close()
    dialog.remove()
    done()
  }
  function cancel() {
    if(target){target=undefined;refresh()}
    else close()
  }
  function onKey(event:KeyboardEvent){
    if(arranging)return
    const code=keyboardCode(event)
    if(code==='Escape'){
      event.preventDefault()
      event.stopImmediatePropagation()
      if(!event.repeat)cancel()
      return
    }
    if(!target){
      if(!mobile && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && (label(code)||code==='Shift')){
        const action=boundAction(draft,code)
        const name=code==='Shift'?'Shift（未区分左右）':label(code)
        const usage=action==='throttle'&&!draft.autoSpray?'加速 / 小喷':action?names[action]:'未绑定'
        note.textContent='已识别 '+name+'　·　'+usage
      }
      return
    }
    if(code==='Tab'){
      target=undefined
      refresh()
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    if(event.repeat)return
    if(code==='Shift'){
      refresh('浏览器未区分左右 Shift，请换一个键或保留原绑定。')
      return
    }
    if(!code||event.metaKey||event.ctrlKey||event.altKey||(event.shiftKey&&!code.startsWith('Shift'))){
      refresh('请选择单个按键，不支持组合快捷键。')
      return
    }
    const result=bindKey(draft,target,code)
    if(result.ok)target=undefined
    refresh(result.note)
  }
  dialog.oncancel=e=>{e.preventDefault();cancel()}
  for(const button of hands)button.onclick=()=>{
    target=undefined
    draft.southpaw=button.dataset.hand==='right'
    refresh(draft.southpaw?'右手转向，左手刹车、漂移和喷射。':'左手转向，右手刹车、漂移和喷射。')
  }
  for(const button of modes)button.onclick=()=>{
    target=undefined
    draft.autoSpray=button.dataset.sprayMode==='auto'
    refresh(draft.autoSpray?'漂移结束后，自动释放可用的小喷。':mobile?'松漂后点小喷，攒好双喷时可以连点两次。':'键盘回按加速键，每按一次喷一次。触屏点小喷键。')
  }
  dialog.querySelector<HTMLButtonElement>('#bindingDefault')!.onclick=()=>{
    target=undefined
    if(mobile){draft.southpaw=false;delete draft.layout}
    else draft.keys=defaults().keys
    draft.autoSpray=false
    refresh('已恢复'+(mobile?'触控布局':'键盘按键')+'和手动小喷，保存后生效。')
  }
  dialog.querySelector<HTMLButtonElement>('#bindingCancel')!.onclick=close
  dialog.querySelector<HTMLButtonElement>('#bindingSave')!.onclick=()=>{
    saveBindings(draft)
    close()
  }
  showDevice(mobile)
  document.body.append(dialog)
  dialog.showModal()
  window.addEventListener('keydown',onKey,true)
}
