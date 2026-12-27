// Single-process game host. Terminate TLS at the reverse proxy and preserve
// the original Host header. Never infer trust from client-supplied X-Forwarded-*.
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {attachPublicRelay,createDirectoryHandler} from '../signal.mjs'

function origin(value,name){
  const bad=()=>{throw new Error(name+' requires an HTTPS origin or loopback HTTP origin')}
  if(!value||!URL.canParse(value))bad()
  const url=new URL(value)
  if(value!==url.origin && value!==url.origin+'/')bad()
  if(url.protocol!=='https:' && !(url.protocol==='http:'&&
    ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))bad()
  return url
}

export function serverOptions(env){
  const site=origin(env.PUBLIC_ORIGIN,'PUBLIC_ORIGIN')
  const origins=new Set([site.origin])
  for(const other of (env.EXTRA_ORIGINS||'').split(',')){
    if(other.trim())origins.add(origin(other.trim(),'EXTRA_ORIGINS').origin)
  }
  const port=Number(env.PORT??8787)
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid PORT')
  return {host:env.HOST||'127.0.0.1',port,site,origins}
}

// Global ceilings work behind a proxy without trusting arbitrary address
// headers. Apply per-source and traffic limits at the public edge as well.
function budget(limit){
  let until=0,remaining=0
  return ()=>{
    const time=Date.now()
    if(time>=until){remaining=limit;until=time+1000}
    return --remaining>=0
  }
}

export function createGameServer({site,origins},html,kind='self'){
  if(!['self','dual','relay'].includes(kind))throw Error('Unknown server mode')
  if(!html.includes('<head>'))throw new Error('Expected a built game page')
  if(kind==='dual'){
    html=html.replace(/<meta name="lumen-relay" content="[^"]*">/g,'')
      .replace(/<meta name="lumen-lobby" content="[^"]*">/g,'<meta name="lumen-lobby" content="self">')
  }
  const tag=kind==='dual'?'lumen-relay':'lumen-server'
  const page=Buffer.from(html.replace('<head>',`<head>\n<meta name="${tag}" content="self">`))
  const etag='"'+createHash('sha256').update(page).digest('hex')+'"'
  const validHost=req=>req.headers.host===site.host
  const allowed=req=>validHost(req)&&origins.has(req.headers.origin)
  const directory=createDirectoryHandler(allowed)
  const lobbyBudget=budget(512),relayBudget=budget(100),pageBudget=budget(32)
  const service=createServer({
    headersTimeout:10000,requestTimeout:15000,keepAliveTimeout:5000,
    connectionsCheckingInterval:5000,maxHeaderSize:8192
  },(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','origin')
    function reject(status){
      res.writeHead(status,{Connection:'close'})
      res.end()
    }
    const read=req.method==='GET'||req.method==='HEAD'
    if(read && req.url==='/healthz'){
      res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'})
      return res.end('ok\n')
    }
    if(!validHost(req))return reject(403)
    if(kind==='relay')return reject(404)
    if(req.url==='/lumen/directory' && !lobbyBudget())return reject(429)
    if(directory(req,res))return
    if(!read || (req.url!=='/'&&!req.url.startsWith('/?')))return reject(404)
    res.setHeader('Cache-Control','no-cache')
    res.setHeader('ETag',etag)
    if(req.headers['if-none-match']===etag){
      res.writeHead(304)
      return res.end()
    }
    if(!pageBudget())return reject(429)
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':page.length})
    res.end(req.method==='HEAD'?undefined:page)
  })
  service.maxConnections=640
  service.maxRequestsPerSocket=1000
  const stop=attachPublicRelay(service,req=>allowed(req)&&relayBudget())
  // HTTP server.close() by itself leaves upgraded WebSockets alive.
  return {service,close(){stop();service.close()}}
}
