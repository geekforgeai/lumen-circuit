import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { zipSync, strToU8 } from 'fflate'
const result = await build({
  entryPoints: ['src/main.ts'], bundle: true, write:false, minify:true, format:'iife',
  define:{'import.meta.env.DEV':'false'},
  loader:{'.png':'dataurl','.webp':'dataurl'}, target:['chrome100','safari16','firefox110'],
  legalComments:'inline'
})
const html = await readFile('index.html','utf8')
let inline = html
for(const name of ['style','bindings','touch-editor','showroom','workshop','room','training']){
  const css=await readFile('src/'+name+'.css','utf8')
  inline=inline.replace('<link rel="stylesheet" href="./src/'+name+'.css">',()=>'<style>'+css+'</style>')
}
const vendors=['three','peerjs','peerjs-js-binarypack','eventemitter3','@msgpack/msgpack','sdp','webrtc-adapter']
// qrcode-generator distributes its MIT notice in the source header.
const qrLicense=(await readFile('LICENSE','utf8')).replace('2026 Lumen Circuit contributors','2009 Kazuhiko Arase (qrcode-generator)')
const license = qrLicense+'\n'+(await Promise.all(['LICENSE','ASSETS.md',...vendors.map(n=>'node_modules/'+n+'/LICENSE'+(n==='webrtc-adapter'?'.md':''))]
  .map(path=>readFile(path,'utf8')))).join('\n').replaceAll('\r\n','\n')
const built = inline
  .replace('<script type="module" src="./src/main.ts"></script>',()=>'<!-- '+license+' -->\n<script>'+result.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')+'</script>')
await mkdir('dist',{recursive:true})
await writeFile('dist/逐光环线.html',built)
console.log('dist/逐光环线.html • '+(Buffer.byteLength(built)/1048576).toFixed(2)+' MB')

// The LAN host needs Node, but neither npm install nor an Internet connection.
const relay=await build({
  entryPoints:['signal.mjs'],bundle:true,platform:'node',format:'esm',target:'node24',write:false,
  external:['bufferutil','utf-8-validate'],
  banner:{js:"import {createRequire as createBundleRequire} from 'node:module';const require=createBundleRequire(import.meta.url);"}
})
const help=`逐光环线 · 局域网好友竞速

1. 在一台已安装 Node.js 24 或更新版本的电脑上完整解压本目录。
2. Windows 双击「手机试玩.cmd」。其他系统在此目录运行 node phone.mjs。
3. 电脑和手机连接同一可信局域网，所有人都打开窗口显示的地址。
4. 一人点「游戏大厅」创建房间，其他人扫描房间二维码或输入六位房间号，加入并准备。
5. 比赛期间保持电脑和窗口开启。退出时关闭窗口或按 Ctrl+C。

无需公网。请勿做端口映射。若无法访问，检查是否使用访客网络、是否启用了设备隔离，
以及电脑防火墙是否允许 Node.js 在专用网络使用 TCP 4177。
公网房间和局域网房间不互通。
`
const zip=zipSync({
  'README.txt':strToU8(help),'dist/逐光环线.html':strToU8(built),
  'signal.mjs':relay.outputFiles[0].contents,'phone.mjs':await readFile('phone.mjs'),
  '手机试玩.cmd':strToU8((await readFile('手机试玩.cmd','utf8')).replace(/\r?\n/g,'\r\n')),
  'LICENSE':await readFile('LICENSE'),'ASSETS.md':await readFile('ASSETS.md'),
  'ws-license.txt':await readFile('node_modules/ws/LICENSE')
},{level:1,mtime:new Date(2020,0,1)})
await writeFile('dist/lumen-lan.zip',zip)
console.log('dist/lumen-lan.zip • '+(zip.length/1048576).toFixed(2)+' MB')
