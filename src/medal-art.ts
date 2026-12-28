import type {CourseId} from './catalog'
import type {MedalTier} from './medal'

// The skyline of each circuit is minted into the same die. All coordinates
// are local to the centre of the blue enamel, inside a 93-unit radius.
const landmark:Record<CourseId,string>={
  harbor:'M-29 47l9-68h40l9 68H14V28H-2v19zm-2-78h62v9h-62zm8-28h46v25h-46zm8 7v12H-4v-12zm19 0v12h11v-12zm-34-10L-3-75v-8h6v8l27 13zm-3 17-51-9v20zm66 0 51-9v20z',
  cape:'M-5-13h10l4 66H-9zM-6-29l-6-11L0-86l6 55zm14 5 13 1 34 34-55-23zM-8-22l-5 13-41 21 41-36zm8-5a8 8 0 1 0 .1 0M-56 18h6l3 35h-11zM53 13h6l3 35H51z',
  port:'M-77-33H72v8H-77zm10 10h11v59h-11zm28 0h10v59h-10zm-29-13 26-32h15l70 32H25l-55-25v25h-8v-25l-19 25zM33-25h4v25h-4zM-2 0h72v35H-2zm9 7v21h4V7zm13 0v21h4V7zm13 0v21h4V7zm13 0v21h4V7zm13 0v21h4V7z',
  bridge:'M-60 48-12-74h10l-9 44h22L2-74h10L60 48H36L15-18h-30l-21 66zm-43-68 91-50-1 4-90 50zm0 26 85-61-1 4-84 61zm10 21 68-65-1 5-67 65zm13 14 48-59-1 6-47 58zM103-20 12-70l1 4 90 50zm0 26L18-55l1 4 84 61zm-10 21L25-38l1 5 67 65zM80 41 32-18l1 6 47 58z',
  sakura:'M0-24C-28-44-20-71-6-79l6 9 6-9C20-71 28-44 0-24M-10-17Q-21-55-68-43l6 9-13 4Q-57 2-10-17M10-17Q21-55 68-43l-6 9 13 4Q57 2 10-17M-9-5Q-50-8-51 30l12-2 3 11Q-9 32-9-5M9-5Q50-8 51 30L39 28l-3 11Q9 32 9-5M-6-13a6 6 0 1 0 12 0a6 6 0 1 0-12 0',
  citrus:'M-50 26a54 54 0 1 1 100 0H39a44 44 0 1 0-78 0zM-2-53V-9l-28-30Q-18-53-2-53M3-53V-9l28-30Q19-53 3-53M-36-34l29 30h-35q-2-15 6-30M36-34 7-4h35q2-15-6-30M-40 2h34l-21 24q-9-6-13-24m80 0H6l21 24q9-6 13-24M9-67Q33-88 60-71Q30-58 9-67',
  bazaar:'M-70 50V-40h8v-9h9v9h9v-9h9v9h6v90h-12V-8h-15v58zm140 0V-40h-8v-9h-9v9h-9v-9h-9v9h-6v90h12V-8h15v58zM-32-32Q0-48 0-74Q1-49 32-32v74H19V6Q19-7 0-17Q-19-7-19 6v36h-13z',
  frost:'M-97 44-42-42-28-21 1-79l34 66 13-21 50 82H59L47-7 32 14 3-39-10-6l-6-8-11 26-15-23-27 59ZM-5-49l6-15 12 25-12-7z',
  neon:'M-69 40v-55h17v44h7v-65h17v55h6v-73L-3-79v95h6v-46h14v48h8v-68l10-14 9 14v76h5v-43h19v59zM-90 22Q6-3 88 13Q21 11-90 38z',
  hanami:'M-24-51-4-76h8l20 25H13L0-66l-13 15zM-48 35v-70q0-12 16-12h64q16 0 16 12v70zM-37-33v32H-5v-32zm42 0v32h32v-32zM-36 14a6 6 0 1 0 12 0a6 6 0 1 0-12 0m60 0a6 6 0 1 0 12 0a6 6 0 1 0-12 0M-37 36h10l-11 17h-12zm74 0H27l11 17h12z',
  aurora:'M-55-23Q-8 7 15-32T88-56Q46-56 22-16T-55-23M-79-14Q-19 26 20-4T90-22Q53-18 21 10T-79-14M-20-84l5 20 19 5-19 5-5 20-5-20-19-5 19-5zM51-7l4 15 15 4-15 4-4 15-4-15-15-4 15-4z',
  skyway:'M-91 6h53L0-44 38 6h53L30 17 0-16-30 17zM-79 22h44L0-8l35 30h44L28 34 0 14-28 34zM-70-17q-2-17 18-17 0-23 23-20 11 1 13 10l-21 27zm140 0q2-17-18-17 0-23-23-20-11 1-13 10l21 27z',
  caldera:'M-91 52l47-48 22-36h44l22 36 47 48H67L25 19 11-20H0L14 3-4 12l13 25-32-28L1 0l-10-20h-5l-20 35-33 37zM-8-40l-4-26 10-19 5 23-6 22zm19 0 15-32 19 3zm-27-3-30-24-17 11z',
  spine:'M-83-2l25-47 22 33 19-36L0-79l25 44 22-15L83-3 45-29 22-8 0-45-40 17-60-15zM21-24q64 15 4 30Q-31 18 4 25l63 14-28 16Q-79 28-20 9Q-9 4 27-4q29-9-6-20z'
}
const metals=[
  ['#632110','#bd5b31','#f99458','#ffc18a','#fff0d7'],
  ['#243456','#637798','#a2b5d6','#dce9ff','#fff'],
  ['#703000','#bd6700','#ffac0d','#ffe475','#fffce1'],
  ['#003491','#097be3','#54dafa','#bff4ff','#fff']
]
const wave='M-92 20Q-60 43-8 26Q54 5 94 28V44Q54 22-6 43Q-56 62-92 38ZM-72 51Q-44 65 6 47Q56 30 74 48Q48 44 12 61Q-30 80-72 60Z'
let serial=0

/** Inline independent SVGs. Prefix paint servers so the same course can be
 * shown in a results overlay and the underlying list without ID collisions. */
export function medalIcon(course:CourseId,tier:MedalTier):string{
  const id='mint'+(++serial)
  const scale=metals[tier]
  const paint=(key:string)=>'url(#'+id+key+')'
  const gradient=(key:string,angles:string,colors:number[])=>`<linearGradient id="${id+key}" ${angles}>${
    colors.map((c,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${scale[c]}"/>`).join('')
  }</linearGradient>`
  return `<svg class="medal-icon" viewBox="0 0 240 264" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
    <defs>
      ${gradient('rim','x1="12%" y1="0%" x2="90%" y2="100%"',[1,4,2,3,0,4,2,3,1,0])}
      ${gradient('relief','x1="0%" y1="0%" x2="100%" y2="34%"',[0,3,4,2,3,1,3,4,2])}
      <radialGradient id="${id}field" cx="33%" cy="15%" r="90%">
        <stop stop-color="#224b94"/><stop offset=".63" stop-color="#0a204e"/><stop offset="1" stop-color="#030c27"/>
      </radialGradient>
      <linearGradient id="${id}silk" x2="0%" y2="100%">
        <stop stop-color="#ffe"/><stop offset=".12" stop-color="#2671ff"/><stop offset=".5" stop-color="#002193"/><stop offset="1" stop-color="#010932"/>
      </linearGradient>
      <clipPath id="${id}edge"><circle r="93"/></clipPath>
      <g id="${id}die" fill-rule="evenodd"><path d="${landmark[course]}"/><path d="${wave}"/></g>
    </defs>
    <g transform="translate(120 146)">
      <rect x="-37" y="-142" width="74" height="44" rx="7" fill="${paint('silk')}" stroke="#1475ff" stroke-width="1.4"/>
      <path d="M-32-139v27m64-27v27" stroke="#b6d9ee" stroke-dasharray="2 1"/>
      <circle cy="3" r="113" fill="${scale[0]}"/>
      <circle r="112" fill="${paint('rim')}" stroke="${scale[4]}" stroke-width="1.6"/>
      <circle r="104" fill="none" stroke="${tier===3?scale[4]:scale[0]}" stroke-opacity="${tier===3?.7:.4}" stroke-width="${tier===3?10:4}" pathLength="120" stroke-dasharray="${tier===3?'2 3':'1 9'}"/>
      <circle r="99" fill="${scale[0]}" stroke="${scale[4]}" stroke-width="1.8"/>
      <circle r="95" fill="${paint('field')}" stroke="${paint('rim')}" stroke-width="2.2"/>
      <g clip-path="${paint('edge')}">
        <circle r="87" fill="none" pathLength="240" stroke="${scale[3]}" stroke-width="5" stroke-dasharray="1 9"/>
        <use href="#${id}die" fill="#010d2b" y="6" stroke="${scale[0]}" stroke-width="1.8"/>
        <use href="#${id}die" fill="${scale[1]}" y="3"/>
        <use href="#${id}die" fill="${paint('relief')}" stroke="${scale[4]}" stroke-width=".92" stroke-linejoin="round"/>
      </g>
      ${tier===3?`<path fill="${paint('relief')}" stroke="white" d="M0 69 9 91 31 99 9 106 0 117-9 106-31 99-9 91Z"/>
        <path fill="#0071bb" d="M0 69V99L9 91ZM31 99H0L9 106ZM0 117V99L-9 106ZM-31 99H0L-9 91Z"/>`:''}
      <path fill="white" d="M-82-96l3 17 17 3-17 3-3 17-3-17-17-3 17-3zm178 125 2 9 9 2-9 2-2 9-2-9-9-2 9-2z"/>
    </g>
  </svg>`
}
