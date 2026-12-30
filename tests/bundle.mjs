import assert from 'node:assert/strict'
import {readFile, writeFile, mkdir, mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {unzipSync} from 'fflate'
import {tracks} from '../src/catalog.ts'

const html=await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8')
const release=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
assert.equal(html.match(/<meta name="application-version" content="([^"]+)">/)?.[1],release)
assert.match(html,/Three\.js|three\.js/i)
assert.match(html,/Lumen Circuit contributors/)
assert.match(html,/Game artwork — All rights reserved/)
assert.match(html,/PeerJS/i)
assert.match(html,/id="friends"/)
assert.match(html,/Permission is hereby granted, free of charge/)
assert.doesNotMatch(html,/roadTest|roadNotes|createSideDriver|createLapDriver/)
assert.match(html,/id="medals"/)
assert.match(html,/官方幽灵/)
assert.match(html,/2009 Kazuhiko Arase/)
assert.doesNotMatch(html,/<(?:script|link|img)\s[^>]*\b(?:src|href)=["'](?!data:)/i)
assert.doesNotMatch(html,/url\(["']?(?:https?:|\.?\.?\/)/i)
for(const name of ['marina','sky','sunset-studio','bridge-grid','mahjong-felt','mahjong-zimo','mahjong-long','mahjong-dragon','mahjong-panda','park-lounge','park-tiles','park-coast','park-profile','park-panda']){
  const texture=await readFile(new URL('../src/assets/'+name+'.webp',import.meta.url))
  assert.ok(html.includes('data:image/webp;base64,'+texture.toString('base64')),'missing texture '+name)
}
assert.ok(!html.includes('data:image/png;base64,'),'original authoring PNGs should stay out of the bundle')
let previews=0
for(const {id} of tracks){
  const full=await readFile(new URL('../src/assets/'+id+'.webp',import.meta.url))
  const thumb=await readFile(new URL('../src/assets/thumbs/'+id+'.webp',import.meta.url))
  for(const image of [full,thumb])assert.ok(html.includes('data:image/webp;base64,'+image.toString('base64')),id+' artwork')
  assert.ok(thumb.length<full.length/4,id+' preview too large')
  previews+=thumb.length
}
assert.ok(previews<400*1024,'course list should fit in the size of a single background')
assert.equal((html.match(/data:audio\/mpeg;base64,/g)??[]).length,4,'expected two embedded music tracks and two voice sprites')
for(const name of ['coastline','overdrive','mahjong-voice','mahjong-calls']){
  const track=await readFile(new URL('../src/assets/'+name+'.mp3',import.meta.url))
  assert.ok(html.includes('data:audio/mpeg;base64,'+track.toString('base64')),'missing or corrupted audio: '+name)
}
console.log('Verified portable game assets, license notice and exclusion of development drivers.')
const files=unzipSync(await readFile(new URL('../dist/lumen-lan.zip',import.meta.url)))
assert.ok(Buffer.from(files['dist/逐光环线.html']).equals(Buffer.from(html)))
assert.ok(!Buffer.from(files['signal.mjs']).includes('data:audio/mpeg;base64,'),'music must stay out of the LAN relay')
assert.ok(files['ws-license.txt'] && files['手机试玩.cmd'])
const dir=await mkdtemp(join(tmpdir(),'lumen-lan-'))
try{
  await mkdir(join(dir,'dist'))
  for(const path of ['phone.mjs','signal.mjs','dist/逐光环线.html'])await writeFile(join(dir,path),files[path])
  const log=execFileSync(process.execPath,['phone.mjs','--check'],{cwd:dir,timeout:15000})
  assert.match(log.toString(),/Local game served/)
  console.log('Verified standalone LAN package outside the source tree.')
}finally{
  await rm(dir,{recursive:true})
}
