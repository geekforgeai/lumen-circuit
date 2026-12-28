import atlas from './assets/drivers.webp'
// The game loads one compressed texture. Only the requested driver and size
// are rendered, and each preview is shared across all lists and dialogs.
const colors=['#3686ef','#fc7132','#a3b6dc','#ec628e','#c7a250','#11c5c5']
const helmets=colors.map(c=>'data:image/svg+xml,'+encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'+
  '<path fill="'+c+'" d="M7 61C7-4 86-1 90 45L81 70 90 82 23 89 7 80Z"/>'+
  '<path fill="#10244a" d="M40 41H90L85 64H48Q41 64 40 41Z"/>'+
  '<path stroke="white" stroke-width="5" fill="none" d="M84 34H25L11 60M49 47H80"/>'+
  '<circle cx="29" cy="52" r="6" fill="#0c2d54"/></svg>'))
const sheet=new Image()
const cache=new Map<number,string>()
let ready=false
function render(id:number,large:boolean){
  if(!ready)return helmets[id]
  const key=id+(large?6:0)
  const hit=cache.get(key)
  if(hit)return hit
  const canvas=document.createElement('canvas')
  canvas.width=large?512:160
  canvas.height=large?496:160
  const ctx=canvas.getContext('2d')
  if(!ctx)return helmets[id]
  ctx.imageSmoothingQuality='high'
  const center=[265,245,243,238,251,267][id]
  const left=(id%3)*512+(large?0:center-166)
  ctx.drawImage(sheet,left,Math.floor(id/3)*512,large?512:332,large?496:332,0,0,canvas.width,canvas.height)
  const src=canvas.toDataURL('image/webp',.94)
  cache.set(key,src)
  return src
}
sheet.onload=()=>{
  ready=true
  for(const img of document.images){
    const id=helmets.indexOf(img.src)
    if(id>=0)img.src=render(id,img.classList.contains('sv-driver'))
  }
}
sheet.src=atlas
export function avatar(id=0){return render(helmets[id]?id:0,false)}
export function portrait(id:number){return render(helmets[id]?id:0,true)}
