import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer,request} from 'node:http'
import {WebSocket} from 'ws'
import {createGameServer,serverOptions} from '../server/http.mjs'
import {attachSignal,createLanDirectory} from '../signal.mjs'

const site='https://race.example',extra='https://pages.example'
const settings=serverOptions({PUBLIC_ORIGIN:site,EXTRA_ORIGINS:extra})
const directory='/lumen/directory',rtc=directory+'?rtc=1',relay='/lumen/relay'
const owner='a'.repeat(32),guest='b'.repeat(32)
const watch={v:6,op:'watch',token:guest,seq:1}
const room={code:'123456',course:'harbor',laps:1,count:1,name:'海风'}
const listing={...watch,...room,op:'publish',token:owner}
const read=async ws=>JSON.parse((await once(ws,'message',{signal:AbortSignal.timeout(3000)}))[0])
const send=(ws,msg)=>ws.send(JSON.stringify(msg))

async function fixture(t,lan=false){
  let service,close
  if(lan){
    const lobby=createLanDirectory()
    service=createServer((req,res)=>{
      if(!lobby(req,res))res.writeHead(404).end()
    })
    const stop=attachSignal(service)
    close=()=>{stop();service.close()}
  }else{
    const game=createGameServer(settings,'<html><head></head><body>Test</body></html>')
    service=game.service
    close=game.close
  }
  t.after(close)
  service.listen(0,'127.0.0.1')
  await once(service,'listening')
  const base='127.0.0.1:'+service.address().port
  const host=lan?base:settings.site.host
  const origin=lan?'http://'+base:site
  function call(path,body,headers={},method=body===undefined?'GET':'POST'){
    return new Promise((resolve,reject)=>{
      const req=request('http://'+base+path,{method,
        headers:{Host:host,Origin:origin,'Content-Type':'text/plain;charset=UTF-8',...headers}
      },res=>{
        const chunks=[]
        res.on('data',data=>chunks.push(data))
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}))
        res.on('error',reject)
      })
      req.on('error',reject)
      if(Array.isArray(body)){
        for(const item of body)req.write(item)
        req.end()
      }else req.end(typeof body==='string'?body:JSON.stringify(body))
    })
  }
  async function poll(body,path=directory){
    const response=await call(path,body)
    assert.equal(response.status,200)
    return JSON.parse(response.text)
  }
  const socket=(path=relay,from=origin)=>new WebSocket('ws://'+base+path,{origin:from,headers:{Host:host}})
  async function open(msg){
    const ws=socket()
    await once(ws,'open')
    send(ws,msg)
    assert.equal((await read(ws)).type,'ready')
    return ws
  }
  return {call,poll,socket,open}
}

test('public host defaults to loopback and accepts only exact secure origins or loopback HTTP',()=>{
  assert.equal(settings.host,'127.0.0.1')
  assert.equal(settings.port,8787)
  assert.deepEqual([...settings.origins],[site,extra])
  for(const value of [undefined,'http://race.example','*','https://site.example/path','https://u@site.example','null']){
    assert.throws(()=>serverOptions({PUBLIC_ORIGIN:value}),/PUBLIC_ORIGIN/)
  }
  assert.throws(()=>serverOptions({PUBLIC_ORIGIN:site,EXTRA_ORIGINS:'*'}),/EXTRA_ORIGINS/)
  assert.throws(()=>serverOptions({PUBLIC_ORIGIN:site,PORT:'0'}),/PORT/)
  assert.equal(serverOptions({PUBLIC_ORIGIN:'http://localhost:8787/'}).site.origin,'http://localhost:8787')
})

test('only the game page, public lobby and liveness probe are exposed',async t=>{
  const {call,socket}=await fixture(t)
  const page=await call('/?v=0.13')
  assert.equal(page.status,200)
  assert.match(page.text,/<head>\s*<meta name="lumen-server" content="self">/)
  assert.equal((await call('/',undefined,{'If-None-Match':page.headers.etag})).status,304)
  assert.equal((await call('/',undefined,{},'HEAD')).text,'')
  assert.equal((await call('/healthz')).text,'ok\n')
  for(const path of ['/src/catalog.ts','/.env','/server/start.mjs','/lumen/relay',rtc]){
    assert.equal((await call(path)).status,404)
  }
  for(const [path,origin,status] of [
    [relay,'https://bad.example',403],['/lumen/peerjs?key=peerjs&id=lumen09-123456',site,404]
  ]){
    const [,res]=await once(socket(path,origin),'unexpected-response')
    assert.equal(res.statusCode,status)
    res.destroy()
  }
})

test('directory enforces Host and Origin, CORS, methods and actual body length',async t=>{
  const {call,poll}=await fixture(t)
  for(const headers of [{Host:'bad.example'},{Origin:'null'},{Origin:'https://race.example.evil'},
    {Origin:'https://bad.example','X-Forwarded-Host':'race.example'}]){
    const r=await call(directory,watch,headers)
    assert.equal(r.status,403)
    assert.equal(r.headers['access-control-allow-origin'],undefined)
  }
  const preflight=await call(directory,undefined,{Origin:extra},'OPTIONS')
  assert.equal(preflight.status,204)
  assert.equal(preflight.headers['access-control-allow-origin'],extra)
  assert.equal((await call(directory)).status,405)
  assert.equal((await call(directory,'{')).status,400)
  assert.equal((await call(directory,watch,{'Content-Type':'application/json'})).status,415)
  assert.equal((await call(directory,'x'.repeat(2049))).status,413)
  assert.equal((await call(directory,['x'.repeat(2048),'!'])).status,413)
  const ok=await call(directory,watch,{Origin:extra})
  assert.equal(ok.headers['access-control-allow-origin'],extra)
  assert.equal(ok.headers['cache-control'],'no-store')
  assert.equal((await poll({...watch,seq:2})).online,1)
})

test('only a live host can publish its own WS room, hiding private codes and credentials',async t=>{
  const {call,poll,open}=await fixture(t)
  assert.equal((await call(directory,listing)).status,403)
  const host=await open({type:'host',code:room.code,key:owner})
  const live=await poll({...listing,op:'live'})
  assert.deepEqual(live,{online:1,waiting:0,rooms:[]})
  assert.equal((await call(directory,{...listing,token:guest})).status,403)
  assert.deepEqual((await poll(watch)).rooms,[])
  await poll({...listing,seq:2})
  assert.deepEqual(await poll({...watch,seq:2}),{online:2,waiting:0,rooms:[room]})
  send(host,{type:'close'})
  await once(host,'close')
  assert.deepEqual((await poll({...watch,seq:3})).rooms,[])
})

test('quick match can elect a host before creating the relay room and exchange race packets',async t=>{
  const {poll,open}=await fixture(t)
  const first={...watch,token:owner,op:'quick',course:'spine'}
  const second={...first,token:guest}
  await poll(first)
  assert.ok(!(await poll(second)).match)
  const {code,key}=(await poll({...first,seq:2})).match
  const host=await open({type:'host',code,key:owner})
  await poll({...first,seq:3,code,ready:true})
  assert.equal((await poll({...second,seq:2})).match.key,key)
  const entered=read(host)
  const player=await open({type:'join',code})
  const {id}=await entered
  const input={t:'input',data:{words:[3]}}
  send(player,{type:'packet',packet:input,id:999})
  assert.deepEqual(await read(host),{type:'packet',packet:input,id})
  send(host,{type:'packet',id,packet:{t:'state'}})
  assert.deepEqual(await read(player),{type:'packet',packet:{t:'state'}})
})

test('LAN checks the local subnet origin, isolates RTC and never shares relay ownership with public rooms',async t=>{
  const lan=await fixture(t,true),web=await fixture(t)
  await web.open({type:'host',code:room.code,key:owner})
  assert.equal((await lan.call(directory,listing)).status,403)
  assert.equal((await lan.call(directory,watch,{Origin:site})).status,403)
  assert.equal((await lan.call(rtc,watch,{Host:'evil.invalid',Origin:'http://evil.invalid'})).status,403)
  assert.deepEqual((await lan.poll(listing,rtc)).rooms,[room])
  assert.deepEqual(await lan.poll(watch),{online:1,waiting:0,rooms:[]})
  await lan.open({type:'host',code:room.code,key:owner})
  assert.deepEqual((await lan.poll(listing)).rooms,[room])
  assert.deepEqual((await web.poll(watch)).rooms,[])
})
