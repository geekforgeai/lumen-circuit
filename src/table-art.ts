// The picker shares the existing room's lighting. Draw only its small
// preview when opened so no extra images are fetched during a race.
export const stones='<span class="five-stones" aria-hidden="true"><i></i><i></i></span>'
export const flag='<svg class="five-flag" aria-hidden="true" viewBox="0 0 80 60"><path d="M8 57 25 5" stroke="#accdee" stroke-width="4" stroke-linecap="round"/><g transform="skewX(-17)"><path d="M29 6C48 -2 57 19 80 8v34C59 53 47 32 29 40Z" fill="#f3f5ff"/><path fill="#151936" d="M29 6q6-2 13-1v11q-7-1-13 1zm13 10 13 4V9l-13-4zm13 4 13 3v-11L55 9zm13 3 12-4V8l-12 4zM29 28l13-1v11q-7-1-13 2zm13-1 13 4V20l-13-4zm13 4 13 3v11l-13-3zm13 3 12-4V19l-12 4z"/></g></svg>'
export function stoneArt(){
  let grid='',grain='',pieces=''
  for(let i=-7;i<=7;i++){
    grid+=`M${350+i*82} -10L${340+i*184} 370`
    for(let j=0;j<6;j++){
      const y=i*27+164+j*4.6
      grain+=`M-5 ${y}q129 9 318 2T715 ${y+1}`
    }
  }
  const rows=[-12,23,66,120,190,280,397]
  for(const y of rows)grid+=`M-2 ${y}h710`
  for(const [column,row,black] of [[1,1,0],[0,2,1],[-2,3,1],[-1,3,0],[0,3,1],[1,3,0],[-1,4,1],[0,4,0],[2,4,1],[-1,5,0],[1,5,1]]){
    const y=rows[row],scale=.5+y/440,x=350+column*(82+y*.27)
    pieces+=`<g transform="translate(${x},${y-8*scale}) scale(${scale})">
      <ellipse rx="70" ry="37" cx="9" cy="17" fill="#301527" opacity=".75" filter="url(#fpShade)"/>
      <ellipse rx="61" ry="36" cy="4" fill="${black?'#0d0b1b':'#8e6062'}"/>
      <ellipse rx="61" ry="36" cy="-2" fill="url(#fp${black?'Ink':'Shell'})"/>
      <path d="M-56 -13Q-22 -49 30 -28" stroke="#fff" stroke-width="2" fill="none" opacity=".68"/>
      <ellipse cx="-23" cy="-20" rx="13" ry="5.5" fill="#fff" transform="rotate(-12 -23 -20)"/>
      <path d="M30 -27Q65 -13 54 6" fill="none" stroke="${black?'#7ae6ff':'#ffedef'}" stroke-linecap="round" stroke-width="3"/>
    </g>`
  }
  return `<svg aria-hidden="true" class="five-art" viewBox="0 0 700 330" preserveAspectRatio="xMidYMid slice">
    <defs>
      <radialGradient id="fpWood" cx=".3" cy=".37" r=".82"><stop stop-color="#fff1b5"/><stop offset=".62" stop-color="#eb9f57"/><stop offset="1" stop-color="#75423a"/></radialGradient>
      <radialGradient id="fpInk" cx=".36" cy=".22" r=".79"><stop stop-color="#4c648c"/><stop offset=".34" stop-color="#132650"/><stop offset=".7" stop-color="#050819"/><stop offset=".87" stop-color="#18102e"/><stop offset="1" stop-color="#474899"/></radialGradient>
      <radialGradient id="fpShell" cx=".36" cy=".22" r=".8"><stop stop-color="#fff"/><stop offset=".55" stop-color="#fef5ee"/><stop offset=".84" stop-color="#e3d4e5"/><stop offset="1" stop-color="#ae889b"/></radialGradient>
      <filter id="fpShade" x="-50%" y="-80%" width="200%" height="260%"><feGaussianBlur stdDeviation="7"/></filter>
    </defs>
    <rect width="700" height="330" fill="url(#fpWood)"/>
    <g transform="rotate(-11 350 170) translate(-2 -12)">
      <path d="${grain}" stroke="#7b3b22" opacity=".18" fill="none" stroke-width="1.2"/>
      <path d="${grid}" stroke="#572e21" opacity=".84" stroke-width="3"/>
      ${pieces}
    </g>
  </svg>`
}
