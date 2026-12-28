import {getStore} from '@edgeone/pages-blob'
import {mapRoom} from './gobe-rooms.mjs'

// For an isolated GOBE Web project only. Never use an AppGallery management
// API credential here. Only the SDK's access token is returned to the client.
const endpoint='https://connect-drcn.hispace.dbankcloud.cn/agc/apigw/oauth2/v1/token'
const origin=process.env.LUMEN_MAKERS_ORIGIN||'https://race.zjxlink.cn'
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const reply=(status,body)=>Response.json(body,{status,headers})
const unavailable=()=>reply(503,{error:'unavailable'})

export function gobeHandler(env,requestToken=fetch){
  let expires=0,cached,pending
  async function token(){
    if(cached&&Date.now()<expires)return cached
    if(pending)return pending
    const clientId=env.LUMEN_GOBE_CLIENT_ID
    const appId=env.LUMEN_GOBE_APP_ID
    const secret=env.LUMEN_GOBE_CLIENT_SECRET
    if(!appId||!clientId||!secret)throw Error('Not configured')
    pending=(async()=>{
      const res=await requestToken(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({grant_type:'client_credentials',client_id:clientId,client_secret:secret})})
      if(!res.ok)throw Error('Unavailable')
      const value=await res.json()
      if((value.ret&&Number(value.ret.code)!==0)||typeof value.access_token!=='string'||
         !value.access_token||!Number.isFinite(Number(value.expires_in))||Number(value.expires_in)<=0)throw Error('Invalid response')
      expires=Date.now()+Math.max(0,Math.min(3600,Number(value.expires_in)-120))*1000
      cached={clientId,appId,accessToken:value.access_token}
      return cached
    })()
    try{return await pending}finally{pending=undefined}
  }

  return async function handle(request,store){
    if(request.method!=='POST')return reply(405,{error:'method'})
    const site=request.headers.get('sec-fetch-site')
    const sender=request.headers.get('origin')
    if(request.headers.get('x-lumen-origin')!==origin||(sender&&sender!==origin)||(site&&site!=='same-origin'))
      return reply(403,{error:'origin'})
    if(!/^text\/plain(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))
      return reply(415,{error:'type'})
    if(Number(request.headers.get('content-length'))>1024)return reply(413,{error:'size'})
    // The optional service must fail closed in preview and unconfigured deployments.
    if(env.LUMEN_GOBE_ENABLE!=='web-only')return unavailable()
    let data
    try{
      const raw=await request.arrayBuffer()
      if(raw.byteLength>1024)return reply(413,{error:'size'})
      data=JSON.parse(new TextDecoder().decode(raw))
    }catch{return reply(400,{error:'invalid'})}
    try{
      if(data?.op==='auth')return reply(200,await token())
      return reply(200,await mapRoom(store(),data))
    }catch{return unavailable()}
  }
}

const keys=['LUMEN_GOBE_ENABLE','LUMEN_GOBE_CLIENT_ID','LUMEN_GOBE_CLIENT_SECRET','LUMEN_GOBE_APP_ID']
let handler,settings
export async function onRequest({request,env=process.env}){
  // A warm function can see new bindings after rotation or a rollout.
  // Never fill in missing preview bindings with production credentials.
  if(!settings||keys.some(key=>settings[key]!==env[key])){
    settings=Object.fromEntries(keys.map(key=>[key,env[key]]))
    handler=gobeHandler(settings)
  }
  return handler(request,()=>getStore({name:'lumen-lobby',consistency:'strong'}))
}
