// Assemble the Makers direct-upload artifact from the portable game. This
// keeps the other releases independent of a Tencent account or project ID.
import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {strToU8,zipSync,unzipSync} from 'fflate'
import {createHash} from 'node:crypto'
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

// Keep large artwork and both music tracks off the first navigation. The
// player can fetch just the chosen track after a gesture, and unchanged
// assets retain their cached URLs across releases.
const media={}
html=html.replace(/"data:(image\/png|image\/webp|audio\/mpeg);base64,([A-Za-z0-9+/=]+)"/g,(literal,type,encoded)=>{
  if(encoded.length<4096)return literal
  const bytes=Buffer.from(encoded,'base64')
  const digest=createHash('sha256').update(bytes).digest('hex').slice(0,20)
  const extension=type==='audio/mpeg'?'mp3':type.slice('image/'.length)
  const path='assets/'+digest+'.'+extension
  media[path]=bytes
  return JSON.stringify('./'+path)
})
const audio=Object.keys(media).filter(path=>path.endsWith('.mp3'))
const textures=Object.keys(media).length-audio.length
assert.ok(audio.length===4&&!html.includes('data:audio/mpeg;base64,'),'Expected two music tracks and two mahjong voice sprites')
assert.ok(textures>=14&&Buffer.byteLength(html)<2*1024*1024,'Hosted index should load independently of track art and music')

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
  ...media,
  'index.html':strToU8(html),
  // Keep the URL shared during the standalone hairpin preview working.
  'redline.html':strToU8('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=./#redline"><a href="./#redline">红线掉头</a>'),
  'lumen-lan.zip':await readFile('dist/lumen-lan.zip'),
  'cloud-functions/lumen/directory.js':strToU8(source),
  'healthz.json':strToU8(JSON.stringify({ok:true,protocol:6,version:JSON.parse(await readFile('package.json','utf8')).version}))
}
// Opt in explicitly with the published, unmodified JS SDK archive. The
// repository, generic game and LAN zip never contain the vendor SDK.
if(process.env.LUMEN_GOBE_ZIP){
  assert.ok(relay,'Configure a backup relay before enabling GOBE')
  const sdk=await readFile(process.env.LUMEN_GOBE_ZIP)
  assert.equal(createHash('sha256').update(sdk).digest('hex'),
    'f288fa618721609f4a1d1cc78c30854d1b716de4c7648bf71638dcf8de1d28ea','Unexpected GOBE archive')
  const assets=unzipSync(sdk)
  const matches=Object.keys(assets).filter(k=>/(^|\/)GOBE\.js$/.test(k)&&!k.startsWith('__MACOSX/'))
  assert.equal(matches.length,1,'Expected a single GOBE.js')
  // The simulator cannot catch differences such as synchronous SDK sends.
  // Only the declarations are staged for the temporary type check.
  const declarations=assets[matches[0].replace(/\.js$/,'.d.ts')]
  assert.ok(declarations,'Missing GOBE type declarations')
  await verifySDK(new TextDecoder().decode(declarations))
  files['lumen/gobe-sdk.js']=assets[matches[0]]
  const service=await build({entryPoints:['server/gobe.mjs'],bundle:true,write:false,
    define:{'process.env.LUMEN_MAKERS_ORIGIN':JSON.stringify(origin)},
    format:'iife',globalName:'lumenGobe',platform:'node',target:'node20',legalComments:'inline',
    footer:{js:'export async function onRequest(context){return lumenGobe.onRequest(context)}'}})
  const bundled=service.outputFiles[0]
  assert.ok(bundled.text.includes('{{PAGES_BLOB_DEPLOY_CREDENTIAL}}'))
  const auth=await import('data:text/javascript;base64,'+Buffer.from(bundled.contents).toString('base64'))
  const disabled=await auth.onRequest({env:{},request:new Request(origin+'/lumen/gobe',{
    method:'POST',headers:{'X-Lumen-Origin':origin,'Content-Type':'text/plain'},body:'{"op":"auth"}'
  })})
  assert.equal(disabled.status,503,'Missing runtime credentials must disable access')
  files['cloud-functions/lumen/gobe.js']=bundled.contents
  files['index.html']=strToU8(html.replace('<head>','<head>\n<meta name="lumen-gobe" content="v1">'))
}
const bytes=zipSync(files,{level:6})
await writeFile('dist/lumen-makers.zip',bytes)
console.log('Makers · '+files['index.html'].length+' B index · '+textures+' textures · '+audio.length+' audio files · '+
  Object.keys(files).filter(k=>!media[k]).join(', ')+' · '+(bytes.length/1048576).toFixed(2)+' MB')

async function verifySDK(declarations){
  const {execFileSync}=await import('node:child_process')
  const {mkdir,mkdtemp,rm,rmdir}=await import('node:fs/promises')
  const {resolve}=await import('node:path')
  const {fileURLToPath}=await import('node:url')
  const tsc=fileURLToPath(new URL('./bin/tsc',import.meta.resolve('typescript/package.json')))
  const source=await readFile('src/gobe-link.ts','utf8')
  await mkdir('.review',{recursive:true})
  const dir=await mkdtemp(resolve('.review/gobe-check-'))
  const adapter=resolve(dir,'gobe-link.ts'),sdk=resolve(dir,'GOBE.d.ts'),config=resolve(dir,'tsconfig.json')
  try{
    // rootDirs lets the isolated adapter resolve its usual source imports.
    await writeFile(sdk,declarations)
    await writeFile(adapter,source+'\nimport * as vendor from "./GOBE"\nconst sdkContract: SDK = vendor\n')
    await writeFile(config,JSON.stringify({
      extends:resolve('tsconfig.json'),include:[],files:[adapter,sdk],
      compilerOptions:{rootDir:resolve('.'),rootDirs:[dir,resolve('src')]}
    }))
    execFileSync(process.execPath,[tsc,'--project',config,'--noEmit'],{stdio:'inherit',windowsHide:true})
  }finally{
    for(const file of [config,adapter,sdk])await rm(file,{force:true})
    await rmdir(dir)
  }
}
