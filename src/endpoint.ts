// Deployment endpoints are pinned at build time or injected by the dedicated
// host into its own HTML. Invites can never change where a browser connects.
export function onlineHost(){
  if(typeof document==='undefined')return ''
  const base=document.querySelector<HTMLMetaElement>('meta[name=lumen-server]')?.content
  if(base==='self')return location.origin
  if(base && /^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(base))return base
  return ''
}
const localPage=()=>location.protocol==='https:'||location.protocol==='http:'&&
  ['localhost','127.0.0.1','[::1]'].includes(location.hostname)
export function relayHost(){
  if(typeof document==='undefined')return ''
  const base=document.querySelector<HTMLMetaElement>('meta[name=lumen-relay]')?.content
  if(!base||!localPage())return ''
  if(base==='self')return location.origin
  if(/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(base)){
    try{if(new URL(base).origin===base)return base}catch{}
  }
  return ''
}
export function directoryHost(){
  if(typeof document==='undefined')return ''
  if(onlineHost())return onlineHost()
  const base=document.querySelector<HTMLMetaElement>('meta[name=lumen-lobby]')?.content
  if(base==='self'&&localPage())return location.origin
  return location.origin==='https://geekforgeai.github.io'&&base&&/^https:\/\/[a-z0-9.-]+$/.test(base)?base:''
}
