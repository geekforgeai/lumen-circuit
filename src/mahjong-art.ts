// The table carries one small sprite sheet. A draw, discard or regroup only
// inserts a <use> node, even for the patterned one of circles and the bird.
const ink='#102854',red='#cc1731',green='#00805a',blue='#123e93',cream='#fffae5'
const names='一二三四五六七八九',suits='万筒条'
const face=(n:number)=>Number.isInteger(n)&&n>=0&&n<27

export function tileName(n:number){
  return face(n)?names[n%9]+suits[Math.floor(n/9)]:'牌背'
}

export function tileArt(n:number){
  const valid=face(n)
  return `<span class="mj-tile${valid?'':' mj-back'}" role="img" aria-label="${tileName(n)}"><svg viewBox="0 0 80 100" aria-hidden="true"><use href="#mj-art-${valid?n:'back'}"/></svg></span>`
}

// Outlines rather than a system font keep the strokes thick on a 20px tile.
const ranks=[
  'M10 24Q35 24 62 19L71 26Q65 29 58 28Q34 28 14 32Z',
  'M17 14L54 10L63 16Q62 18 54 18L21 21ZM9 36L61 31L70 37L68 40L13 43Z',
  'M14 10L56 7L64 13L62 15L19 17ZM20 23L51 20L58 26L54 27L23 30ZM8 39L61 34L70 40L67 43L12 46Z',
  'M12 11L21 13L58 9L68 13L65 42L56 44L56 41L23 43L22 46L15 45ZM22 19L23 37L57 35L58 16L50 17L50 26L57 26L56 32L47 32Q42 32 42 26L43 17L38 18Q37 32 24 35L22 33Q30 26 30 18Z',
  'M14 10L56 7L64 13L62 15L43 16L40 22L54 20L61 24L58 36L64 35L71 41L67 43L13 46L8 39L24 38L29 29L21 30L17 24L31 23L33 17L18 18ZM37 28L33 38L50 37L51 27Z',
  'M31 6Q44 5 48 13L41 17L61 15L70 21L67 23L13 28L9 20L37 18ZM25 27L35 31Q25 42 10 46L8 43Q20 35 25 27ZM46 29L50 26Q66 30 70 41L62 46Q56 37 46 29Z',
  'M28 6L39 8L37 19L61 13L69 19L67 22L36 27L36 34Q36 39 48 37L57 36L61 26L68 38Q65 45 48 45Q27 48 27 36L27 29L13 33L8 25L28 21Z',
  'M24 16L35 20Q30 37 9 46L6 43Q21 31 24 16ZM39 10L48 7Q57 28 75 37L65 44Q48 32 39 10Z',
  'M27 6L38 8L36 17L49 14L57 17L52 34Q49 41 60 37L64 26L71 39Q67 46 52 45Q40 45 43 35L46 22L34 24Q28 42 9 47L7 44Q20 37 24 26L15 28L10 20L26 18Z'
]
// 牌面用繁体「萬」。草头、田、下框与中竖共用同一组路径，避免小字号依赖系统字体。
const wan=`<g id="mj-wan" fill="${red}" transform="translate(14 47) scale(.52 .495)">
  <path d="M3 12L85 7L96 12L93 15L11 20Z M25 3L38 5L40 23L32 25Z M64 1L77 3L66 22L59 24Z"/>
  <path fill-rule="evenodd" d="M15 26L25 28L74 24L84 28L78 56L68 55L22 59L19 55Z
    M27 34L29 52L68 49L71 31Z"/>
  <path d="M26 40L72 37L73 43L27 46Z M45 30L56 29L54 82L45 84Z
    M6 62L17 64L82 59L94 64L91 90Q90 99 81 100L70 91L80 91L81 67L19 71L18 97L11 99Z
    M23 83L63 78L59 72Q73 74 74 86L68 89L65 84L30 92Z"/>
</g>`

const colors={g:green,b:blue,r:red}
type Pip=[color:keyof typeof colors,x:number,y:number,angle?:number]
function group(id:string,size:number,points:Pip[]){
  return points.map(([color,x,y,angle=0])=>
    `<use href="#mj-${id}-${color}" transform="translate(${x} ${y}) rotate(${angle}) scale(${size})"/>`
  ).join('')
}
function ornaments(){
  return Object.entries(colors).map(([id,color])=>`
    <g id="mj-pip-${id}" fill="${color}">
      <circle r="10"/>
      <circle r="5.5" fill="none" stroke="${cream}" stroke-width="2.4"/>
      <path d="M-2 -9h4l-2 3ZM-2 9h4l-2 -3ZM-9 -2v4l3 -2ZM9 -2v4l-3 -2Z" fill="${cream}"/>
    </g>
    <g id="mj-bamboo-${id}" fill="${color}">
      <path d="M-5 -13Q0 -16 5 -13L4 -3L6 -2V2L4 3L5 13Q0 16 -5 13L-4 3L-6 2V-2L-4 -3Z"/>
      <path d="M-2 -11v7M-2 4v7" stroke="#fff" opacity=".65" stroke-width="1.65"/>
      <path d="M-5 -9L5 -10M-5 10L5 9" stroke="${cream}" stroke-width="1.25"/>
    </g>`).join('')
}
const ring=Array.from({length:8},(_,i)=>`<path d="M0 -9Q-11 -21 0 -26Q11 -21 0 -9" transform="rotate(${45*i})" fill="${i%2?blue:green}"/>`).join('')
function circles(){
  const six:Pip[]=[['g',24,22],['g',56,22],['r',24,50],['r',56,50],['r',24,78],['r',56,78]]
  return [
    `<g transform="translate(40 50)"><circle r="31" stroke="${ink}" stroke-width="5" fill="none"/>${ring}
      <circle r="10" fill="${red}"/><circle r="4" fill="${cream}"/></g>`,
    group('pip',1.85,[['g',40,27],['b',40,73]]),
    group('pip',1.35,[['g',23,23],['r',40,50],['b',57,77]]),
    group('pip',1.43,[['b',23,30],['g',57,30],['g',23,70],['b',57,70]]),
    group('pip',1.32,[['b',23,23],['g',57,23],['r',40,50],['g',23,77],['b',57,77]]),
    group('pip',1.22,six),
    group('pip',1.06,[['g',17,16],['g',40,27],['g',63,38],['r',26,58],['r',54,58],['r',26,82],['r',54,82]]),
    group('pip',1.02,[['b',26,16],['b',54,16],['b',26,39],['b',54,39],['b',26,62],['b',54,62],['b',26,85],['b',54,85]]),
    group('pip',1,[['g',17,23],['g',40,23],['g',63,23],['r',17,50],['r',40,50],['r',63,50],['b',17,77],['b',40,77],['b',63,77]])
  ]
}

// Long-tailed pheasant on the one of bamboos.
const bird=`
  <path fill="${green}" d="M38 23Q29 12 16 10L33 10L26 4Q48 5 44 22ZM28 40Q52 27 69 52L58 51Q74 63 70 94Q58 66 34 60Z"/>
  <path fill="${red}" d="M22 24L6 32L26 32ZM30 54Q37 80 60 94L53 78L65 86L48 49Z"/>
  <path fill="${ink}" d="M41 56Q53 63 63 90Q45 74 41 56ZM26 59L31 75L21 78L35 80L37 62Z"/>
  <path fill="${blue}" d="M22 33Q14 23 27 17Q44 14 45 33L37 42L48 49Q48 66 31 64Q11 60 13 45Q14 38 22 33Z"/>
  <path fill="${cream}" d="M22 33Q25 37 37 32Q28 49 17 46Z"/>
  <path fill="${red}" d="M15 44Q23 48 33 41L25 60Q12 56 15 44Z"/>
  <circle cx="29" cy="25" r="5" fill="${cream}"/><circle cx="28" cy="25" r="2.6" fill="${ink}"/>
  <path fill="${green}" stroke="${cream}" stroke-width="2" d="M25 55Q32 28 52 39L44 42Q58 41 65 59L55 55L57 64L49 59L48 65Q27 63 25 55Z"/>
  <path d="M31 54Q39 44 51 49M36 55L46 56" fill="none" stroke="${cream}" stroke-width="2.6"/>
`
function bamboos(){
  const row=(y:number,color:keyof typeof colors='g'):Pip[]=>[['g',18,y],[color,40,y],['g',62,y]]
  return [
    bird,
    group('bamboo',1.35,[['g',40,28],['g',40,72]]),
    group('bamboo',1.3,[['g',40,28],['g',24,72],['g',56,72]]),
    group('bamboo',1.29,[['g',23,28],['g',57,28],['g',23,72],['g',57,72]]),
    group('bamboo',1.19,[['g',18,28],['g',62,28],['r',40,50],['g',18,72],['g',62,72]]),
    group('bamboo',1.21,[...row(28),...row(72)]),
    group('bamboo',.93,[['r',40,20],...row(51),...row(82)]),
    group('bamboo',1,[['g',13,28,11],['b',31,28,-11],['b',49,28,11],['g',67,28,-11],
      ['g',13,72,-11],['b',31,72,11],['b',49,72,-11],['g',67,72,11]]),
    group('bamboo',.93,[...row(19,'r'),...row(50,'r'),...row(81,'r')])
  ]
}

let sheet=''
export function tileDefs(){
  if(sheet)return sheet
  const characters=ranks.map(d=>`<path transform="translate(3 0) scale(.925 .94)" d="${d}" fill="${ink}" fill-rule="evenodd"/><use href="#mj-wan"/>`)
  const faces=[...characters,...circles(),...bamboos()]
  sheet=`<svg class="mj-sheet" aria-hidden="true" width="0" height="0"><defs>
    ${ornaments()}
    ${wan}
    <g id="mj-art-back" fill="none" stroke="#b4ffec">
      <rect x="8" y="7" width="64" height="86" rx="5" opacity=".58" stroke-width="2"/>
      <path d="M40 21L62 50L40 79L18 50ZM40 29L56 50L40 71L24 50Z" opacity=".38" stroke-width="2"/>
      <path d="M30 51L40 38H48L38 51H30ZM32 62L42 49H50L40 62Z" stroke="none" fill="#bcffec" opacity=".8"/>
    </g>
    ${faces.map((body,i)=>`<g id="mj-art-${i}">${body}</g>`).join('')}
  </defs></svg>`
  return sheet
}
