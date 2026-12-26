import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
const result = await build({
  entryPoints: ['src/main.ts'], bundle: true, write:false, minify:true, format:'iife',
  define:{'import.meta.env.DEV':'false'},
  loader:{'.png':'dataurl','.webp':'dataurl'}, target:['chrome100','safari16','firefox110'],
  legalComments:'inline'
})
const html = await readFile('index.html','utf8')
let inline = html
for(const name of ['style','bindings','touch-editor','showroom','room']){
  const css=await readFile('src/'+name+'.css','utf8')
  inline=inline.replace('<link rel="stylesheet" href="./src/'+name+'.css">',()=>'<style>'+css+'</style>')
}
const vendors=['three','peerjs','peerjs-js-binarypack','eventemitter3','@msgpack/msgpack','sdp','webrtc-adapter']
const license = (await Promise.all(['LICENSE','ASSETS.md',...vendors.map(n=>'node_modules/'+n+'/LICENSE'+(n==='webrtc-adapter'?'.md':''))]
  .map(path=>readFile(path,'utf8')))).join('\n').replaceAll('\r\n','\n')
const built = inline
  .replace('<script type="module" src="./src/main.ts"></script>',()=>'<!-- '+license+' -->\n<script>'+result.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')+'</script>')
await mkdir('dist',{recursive:true})
await writeFile('dist/逐光环线.html',built)
console.log('dist/逐光环线.html • '+(Buffer.byteLength(built)/1048576).toFixed(2)+' MB')
