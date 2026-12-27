import test from 'node:test'
import assert from 'node:assert/strict'
import {handle} from '../server/makers.mjs'

const origin='https://race.example.com'
const request=(options={})=>new Request(origin+'/lumen/directory',{method:'POST',body:'{}',headers:{Origin:origin},...options})

test('Makers only opens storage for valid same-origin game payloads',async()=>{
  let opened=0
  const store=()=>{opened++;throw new Error('must not expose private SDK data')}
  for(const [input,status] of [
    [{method:'GET',body:undefined},405],
    [{headers:{}},403],
    [{headers:{Origin:origin+'.example.com'}},403],
    [{headers:{Origin:origin,'Content-Type':'application/json'}},415],
    [{body:'x'.repeat(2049)},413],
    [{body:'not JSON'},400]
  ]){
    const res=await handle(request(input),store)
    assert.equal(res.status,status)
    assert.ok(res.headers.get('Cache-Control').includes('no-store'))
  }
  assert.equal(opened,0)
  const result=await handle(request(),store)
  assert.equal(result.status,503)
  assert.deepEqual(await result.json(),{error:'unavailable'})
})

test('Makers accepts the public HTTPS origin behind an internal URL and rejects cross-site POSTs',async()=>{
  const external=process.env.LUMEN_MAKERS_ORIGIN||'https://race.zjxlink.cn'
  const internal='http://localhost/lumen/directory'
  const foreign='https://other.invalid'
  let opened=0
  async function check(headers,status){
    const input=new Request(internal,{method:'POST',headers,body:'{}'})
    const result=await handle(input,()=>{opened++;return {}})
    assert.equal(result.status,status)
    assert.equal(result.headers.has('Access-Control-Allow-Origin'),false)
  }
  await check({origin:foreign,'x-forwarded-host':'other.invalid'},403)
  await check({'X-Lumen-Origin':external,origin:foreign},403)
  await check({'X-Lumen-Origin':foreign},403)
  await check({origin:external,'Sec-Fetch-Site':'cross-site'},403)
  await check({origin:'null'},403)
  assert.equal(opened,0)
  await check({origin:external},200)
  await check({'X-Lumen-Origin':external,'Sec-Fetch-Site':'same-origin'},200)
  await check({origin:external,'X-Lumen-Origin':external},200)
  assert.equal(opened,3)
})
