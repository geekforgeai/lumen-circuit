// Six tiny vector stickers. Cache the local image URLs so a chat transcript
// can repeat a sticker without re-rendering or downloading any texture.
export const reactions=['挥手','点赞','鼓掌','加油','笑哭','爱心'] as const

const heart='M0 5C-15-3-7-12 0-6C7-12 15-3 0 5Z'
const star='M0-10L3-4L10-3L5 2L6 9L0 6L-6 9L-5 2L-10-3L-3-4Z'
const eyes=[
  '<path d="M30 50q5-10 11-1m15-1q6-10 11-1"/>',
  [36,61].map(x=>`<path transform="translate(${x} 47)" fill="url(#gold)" stroke="none" d="${star}"/>`).join(''),
  '<path d="M29 48q5 9 11 0m14-1q5 9 11-1"/>',
  '<path d="m30 42 10 5-9 6m36-12-10 5 9 6"/>',
  '<path d="m30 42 10 5-9 6m36-12-10 5 9 6"/><path fill="#ff6490" stroke="none" d="M41 54Q50 58 58 53Q49 70 41 54"/>',
  [35,61].map(x=>`<path transform="translate(${x} 49) scale(1.13)" fill="url(#rose)" stroke="none" d="${heart}"/>`).join('')
]
const clap='M-10 11Q-19 5-20-7Q-18-11-13-5L-12-16Q-10-20-7-15L-6-9L-5-21Q-2-25 0-20L0-9L3-19Q8-22 8-16L7-5L11-12Q16-13 15-7L10 6Q6 14-10 11Z'
const motions=[
  '<path d="M69 22l4-9m4 14 10-6" stroke="#ffd535" stroke-width="5"/><path fill="url(#glove)" transform="translate(75 61) rotate(26)" d="'+clap+'"/>',
  '<path fill="url(#glove)" d="M64 58q6-5 7-13q1-6 6-3q5 2 2 14l8 1q7 2 3 9q2 5-2 9q0 7-8 8l-14-1q-6-1-6-6V64q0-4 4-6ZM89 66h-9m7 8h-9"/><path fill="url(#gold)" transform="translate(81 24) scale(.87)" d="'+star+'"/>',
  '<path stroke="#ffd535" stroke-width="4" d="M65 32l4-9m4 13 9-6"/><g fill="url(#glove)"><path transform="translate(68 64) rotate(8)" d="'+clap+'"/><path transform="translate(59 70) rotate(42)" d="'+clap+'"/></g>',
  '<path fill="url(#glove)" d="M69 67q-8 0-9-11q-2-6 4-8q0-7 7-6q5-6 10 0q7-1 8 5q7 2 4 10l-5 10q-12 8-19 0ZM68 59q-6-9 3-8l6 3q6 5-1 8l-5 1m7-9 3-10m4 13 3-9"/><path stroke="#ffdb25" stroke-width="5" d="M73 28l2-9m6 12 7-6"/>',
  '<path stroke="#fff" stroke-width="2.4" fill="#20deff" d="M26 48Q-1 66 12 73Q27 81 26 48ZM71 45q24 14 16 23q-14 10-16-23Z"/>',
  '<path transform="translate(60 74) scale(2.15)" fill="url(#rose)" stroke-width="1.1" d="'+heart+'"/><path fill="url(#glove)" d="M31 63q-8 13 5 16l9 2q8-1 2-6l-9-7m44-9q11 8 1 16l-8 4q-7-1-4-6l8-10"/>'
]
function gradient(id:string,colors:string[]){
  return `<linearGradient id="${id}" x2=".2" y2="1">${colors.map((c,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="#${c}"/>`).join('')}</linearGradient>`
}
function paint(i:number){
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>${gradient('shell',['fff','eff6ff','a3c5f9','fcfeff'])}${gradient('visor',['334d83','091b46','030b20'])}
  ${gradient('blue',['60bbff','0752e9','142878'])}${gradient('gold',['fff68e','ffb500'])}
  ${gradient('glove',['fff','fff','becff9'])}${gradient('rose',['ffa2d8','ff3b6b','de005c'])}</defs>
  <g stroke="#0b2054" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.4">
  <g transform="rotate(-6 45 50)">
  <path fill="url(#shell)" d="M7 53C7 2 72-2 79 43L83 65Q78 83 48 83Q10 82 7 53Z"/>
  <path fill="url(#blue)" stroke="none" d="M24 21Q37 18 43 39L60 37Q55 20 41 15Q33 15 24 21M9 50Q12 67 32 70L80 64Q79 80 47 82Q13 81 9 50Z"/>
  <path fill="url(#visor)" d="M17 44Q17 30 64 31Q79 31 78 49L76 58Q56 67 25 61Q17 57 17 44Z"/>
  <path d="M22 41Q36 31 64 35" fill="none" stroke="#80bafa" stroke-width="1.7"/>
  <circle cx="14" cy="51" r="5.5" fill="url(#glove)"/><circle cx="14" cy="51" r="2" fill="#2558b5" stroke="none"/>
  <path d="M33 73Q44 76 56 73" fill="none" stroke="#78dbff" stroke-width="2"/>
  <g fill="none" stroke="#fff" stroke-width="3.7">${eyes[i]}</g></g>${motions[i]}</g></svg>`
  return encodeURIComponent(svg)
}
const stickers:string[]=[]
export function helmet(index:number){
  if(!Number.isInteger(index)||index<0||index>=reactions.length)return ''
  const src=stickers[index]??=paint(index)
  return `<span class="helmet"><img src="data:image/svg+xml,${src}" alt="${reactions[index]}" draggable="false"></span>`
}
