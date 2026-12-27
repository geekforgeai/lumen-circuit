// Assemble the Makers direct-upload artifact from the portable game. This
// keeps the other releases independent of a Tencent account or project ID.
import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {strToU8,zipSync} from 'fflate'
import assert from 'node:assert/strict'

let html=(await readFile('dist/逐光环线.html','utf8'))
  .replace(/<meta name="lumen-lobby" content="[^"]+">/,'<meta name="lumen-lobby" content="self"><meta name="lumen-host" content="makers">')
// Only the mainland site should advertise its relay, never the portable
// HTML or the LAN archive supplied alongside it.
const relay=process.env.LUMEN_MAKERS_RELAY_ORIGIN||''
if(relay){
  assert.ok(/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(relay)&&new URL(relay).origin===relay,
    'LUMEN_MAKERS_RELAY_ORIGIN must be an HTTPS origin')
  assert.ok(!html.includes('<meta name="lumen-relay"'),'Choose only one relay setting')
  html=html.replace('<head>',`<head>\n<meta name="lumen-relay" content="${relay}">`)
  assert.ok(html.includes(`<meta name="lumen-relay" content="${relay}">`))
}
assert.ok(html.includes('<meta name="lumen-lobby" content="self">'))
assert.ok(!html.includes('chatgpt.site'))
assert.ok(Buffer.byteLength(html)<25*1024*1024)

const origin=process.env.LUMEN_MAKERS_ORIGIN||'https://race.zjxlink.cn'
assert.ok(origin.startsWith('https://')&&new URL(origin).origin===origin,'LUMEN_MAKERS_ORIGIN must be an HTTPS origin')
const result=await build({entryPoints:['server/makers.mjs'],bundle:true,write:false,
  define:{'process.env.LUMEN_MAKERS_ORIGIN':JSON.stringify(origin)},
  format:'iife',globalName:'lumenDirectory',platform:'node',target:'node20',legalComments:'inline',
  footer:{js:'export async function onRequest(context){return lumenDirectory.onRequest(context)}'}})
const source=result.outputFiles[0].text
// Makers discovers named handlers from the module, and injects credentials
// at deploy time. Never supply an external API token when building a zip.
assert.ok(source.includes('{{PAGES_BLOB_DEPLOY_CREDENTIAL}}'))
assert.match(source,/export async function onRequest\(/)
const module=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const blocked=await module.onRequest({request:new Request('https://example.invalid/lumen/directory',{method:'POST'})})
assert.equal(blocked.status,403)
const files={
  'index.html':strToU8(html),
  'lumen-lan.zip':await readFile('dist/lumen-lan.zip'),
  'cloud-functions/lumen/directory.js':strToU8(source),
  'healthz.json':strToU8(JSON.stringify({ok:true,protocol:6,version:JSON.parse(await readFile('package.json','utf8')).version}))
}
const bytes=zipSync(files,{level:6})
await writeFile('dist/lumen-makers.zip',bytes)
console.log('Makers · '+Object.keys(files).join(', ')+' · '+(bytes.length/1048576).toFixed(2)+' MB')
