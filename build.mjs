import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
const result = await build({
  entryPoints: ['src/main.ts'], bundle: true, write:false, minify:true, format:'iife',
  define:{'import.meta.env.DEV':'false'},
  loader:{'.png':'dataurl'}, target:['chrome100','safari16','firefox110'],
  legalComments:'inline'
})
const html = await readFile('index.html','utf8')
const css = await readFile('src/style.css','utf8')
const bindings = await readFile('src/bindings.css','utf8')
const license = (await Promise.all(['LICENSE','ASSETS.md','node_modules/three/LICENSE']
  .map(path=>readFile(path,'utf8')))).join('\n').replaceAll('\r\n','\n')
const built = html.replace('<link rel="stylesheet" href="./src/style.css">',()=>'<style>'+css+'</style>')
  .replace('<link rel="stylesheet" href="./src/bindings.css">',()=>'<style>'+bindings+'</style>')
  .replace('<script type="module" src="./src/main.ts"></script>',()=>'<!-- '+license+' -->\n<script>'+result.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')+'</script>')
await mkdir('dist',{recursive:true})
await writeFile('dist/逐光环线.html',built)
console.log('dist/逐光环线.html • '+(Buffer.byteLength(built)/1048576).toFixed(2)+' MB')
