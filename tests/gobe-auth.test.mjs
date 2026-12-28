import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gobeHandler,onRequest} from '../server/gobe.mjs'

const origin='https://race.zjxlink.cn'
const settings={LUMEN_GOBE_ENABLE:'web-only',LUMEN_GOBE_APP_ID:'app',LUMEN_GOBE_CLIENT_ID:'client',LUMEN_GOBE_CLIENT_SECRET:'fake-for-tests'}
const req=(headers={},body={op:'auth'})=>new Request(origin+'/lumen/gobe',{method:'POST',body:JSON.stringify(body),
  headers:{'Content-Type':'text/plain',Origin:origin,'X-Lumen-Origin':origin,...headers}})

test('unconfigured, oversized, foreign and malformed requests never request a credential',async()=>{
  let calls=0
  const mock=()=>{calls++;throw Error('must never run')}
  const handle=gobeHandler(settings,mock)
  assert.equal((await gobeHandler({},mock)(req())).status,503)
  assert.equal((await handle(req({Origin:'https://other.test'}))).status,403)
  assert.equal((await handle(req({'X-Lumen-Origin':'https://other.test'}))).status,403)
  assert.equal((await handle(req({'Sec-Fetch-Site':'cross-site'}))).status,403)
  assert.equal((await handle(req({'Content-Type':'application/json'}))).status,415)
  assert.equal((await handle(req({},{op:'auth',extra:'a'.repeat(1024)}))).status,413)
  assert.equal(calls,0)
})

test('a shared token exchange exposes only Web SDK fields and forbids response caching',async()=>{
  let calls=0
  const handle=gobeHandler(settings,async (url,init)=>{
    calls++
    assert.equal(new URL(url).hostname,'connect-drcn.hispace.dbankcloud.cn')
    assert.equal(init.redirect,'error')
    assert.equal(JSON.parse(init.body).client_secret,settings.LUMEN_GOBE_CLIENT_SECRET)
    return Response.json({access_token:'sample',expires_in:86400,extra:'must not return'})
  })
  for(const r of await Promise.all(Array.from({length:6},()=>handle(req())))){
    assert.match(r.headers.get('cache-control'),/no-store/)
    assert.deepEqual(await r.json(),{clientId:'client',appId:'app',accessToken:'sample'})
  }
  assert.equal(calls,1)
})

test('Makers uses context bindings, resets warm tokens on rotation, and fails closed when disabled',async t=>{
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>Response.json({access_token:'mock'+(++calls),expires_in:600}))
  const env={...settings}
  const auth=async bindings=>onRequest({request:req(),env:bindings})
  assert.equal((await (await auth(env)).json()).accessToken,'mock1')
  assert.equal((await (await auth({...env})).json()).accessToken,'mock1')
  env.LUMEN_GOBE_CLIENT_SECRET='rotated-for-test'
  assert.equal((await (await auth(env)).json()).accessToken,'mock2')
  assert.equal((await auth({})).status,503)
  assert.equal((await auth({...env,LUMEN_GOBE_ENABLE:''})).status,503)
  assert.equal((await auth({...env,LUMEN_GOBE_CLIENT_ID:''})).status,503)
  assert.equal((await (await auth(env)).json()).accessToken,'mock3')
})

test('credential exchange errors are redacted and retryable',async()=>{
  let calls=0
  const handle=gobeHandler(settings,async()=>{
    if(!calls++)throw Error('test-sensitive')
    return Response.json({ret:{code:1},access_token:'unexpected',expires_in:50})
  })
  for(let i=0;i<2;i++)assert.deepEqual(await (await handle(req())).json(),{error:'unavailable'})
  assert.equal(calls,2)
})
