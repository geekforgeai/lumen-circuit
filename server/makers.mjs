import {getStore} from '@edgeone/pages-blob'
import {tracks} from '../src/catalog.ts'
import {exchange} from './makers-store.mjs'
import {maxBody,tooLarge} from './rank.mjs'

const courses=tracks.map(t=>t.id)
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const reply=(status,body)=>Response.json(body,{status,headers})

// Cloud Functions can reconstruct request.url with an internal scheme or
// hostname. Pin the public origin at build time. Do not trust Forwarded.
// A custom request header additionally requires a successful CORS preflight
// for cross-site scripts. This endpoint never grants such a preflight.
const publicOrigin=process.env.LUMEN_MAKERS_ORIGIN||'https://race.zjxlink.cn'
function local(request){
  const site=request.headers.get('sec-fetch-site')
  if(site&&site!=='same-origin')return false
  const origin=request.headers.get('origin')
  const client=request.headers.get('x-lumen-origin')
  if(origin&&client&&origin!==client)return false
  const source=origin||client
  if(!source||!source.startsWith('https://'))return false
  return source===publicOrigin||source===new URL(request.url).origin
}

// Only handle site-local requests. Never forward player data to another
// deployment. The SDK receives short-lived credentials from the runtime.
export async function handle(request,openStore){
  if(request.method!=='POST')return reply(405,{error:'method'})
  if(!local(request))return reply(403,{error:'origin'})
  if(!/^text\/plain(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(415,{error:'type'})
  let size=Number(request.headers.get('content-length'))||0
  if(size>maxBody)return reply(413,{error:'size'})
  let data
  try{
    const bytes=await request.arrayBuffer()
    size=Math.max(size,bytes.byteLength)
    if(size>maxBody)return reply(413,{error:'size'})
    data=JSON.parse(new TextDecoder().decode(bytes))
  }catch{return size>2048?reply(413,{error:'size'}):reply(400,{error:'invalid'})}
  if(tooLarge(size,data))return reply(413,{error:'size'})
  try{
    return reply(200,await exchange(openStore(),data,courses))
  }catch(error){
    // Do not log tokens, nicknames, SDK credentials, storage paths or bodies.
    const code=['MISSING_ENVIRONMENT','MISSING_PROJECT_ID','CREDENTIAL_ERROR','COS_ERROR',
      'QUOTA_EXCEEDED','RATE_LIMITED','INVALID_KEY','INVALID_STORE_NAME'].includes(error?.code)?error.code:'UNAVAILABLE'
    if(code!=='UNAVAILABLE')console.warn('lumen directory:',code)
    return reply(503,{error:code==='QUOTA_EXCEEDED'?'quota':'unavailable'})
  }
}

export async function onRequest({request}){
  return handle(request,()=>getStore({name:'lumen-lobby',consistency:'strong'}))
}
