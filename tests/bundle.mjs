import assert from 'node:assert/strict'
import {readFile, writeFile, mkdir, mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {unzipSync} from 'fflate'

const html=await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8')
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
assert.ok((html.match(/data:image\/png;base64,/g)??[]).length>=2,'missing inline textures')
assert.ok((html.match(/data:image\/webp;base64,/g)??[]).length>=10,'missing showroom or course art')
assert.equal((html.match(/data:audio\/mpeg;base64,/g)??[]).length,2,'expected one embedded copy of each music track')
for(const name of ['coastline','overdrive']){
  const track=await readFile(new URL('../src/assets/'+name+'.mp3',import.meta.url))
  assert.ok(html.includes('data:audio/mpeg;base64,'+track.toString('base64')),'missing or corrupted music track: '+name)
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
