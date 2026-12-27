// Serve the game and its LAN relay on the same trusted subnet.
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {networkInterfaces} from 'node:os'
import {dirname,join} from 'node:path'
import {createRequire} from 'node:module'

const require=createRequire(import.meta.url)
const html=readFileSync(new URL('./dist/逐光环线.html',import.meta.url))
const privateIP=/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/
const test=process.argv.includes('--check')
let attachSignal,createLanDirectory
try{({attachSignal,createLanDirectory}=await import('./signal.mjs'))}catch(error){
  if(test||error.code!=='ERR_MODULE_NOT_FOUND')throw error
  console.log('暂未安装局域网联机依赖，仍可单机试玩。')
}
const routes=test?[{address:'127.0.0.1',netmask:'255.0.0.0'}]:
  Object.entries(networkInterfaces()).filter(([key])=>!/vEthernet|virtual|vmware|vpn|loopback|docker|wsl/i.test(key))
  .flatMap(([,ips])=>ips||[]).filter(n=>n.family==='IPv4'&&!n.internal&&privateIP.test(n.address))
if(!routes.length){
  console.log('未找到可用的局域网地址。请先将电脑接入与手机相同的家庭网络。')
  process.exitCode=1
}
const ipNumber=ip=>ip.split('.').reduce((n,i)=>(n<<8)|Number(i),0)
for(const {address,netmask} of routes){
  const directory=createLanDirectory?.()
  const service=createServer((req,res)=>{
    const ip=req.socket.remoteAddress||''
    if(!test&&(!privateIP.test(ip)||((ipNumber(ip)^ipNumber(address))&ipNumber(netmask))!==0)){
      res.writeHead(403);res.end();return
    }
    if(directory?.(req,res))return
    if(!['GET','HEAD'].includes(req.method)||!(req.url==='/' ||
      (attachSignal && (req.url==='/?lan=1'||req.url==='/?lan=rtc')))){
      res.writeHead(404);res.end();return
    }
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Length':html.length,'X-Content-Type-Options':'nosniff'})
    res.end(req.method==='HEAD'?undefined:html)
  })
  attachSignal?.(service)
  service.on('error',e=>{
    console.error(address, e.code==='EADDRINUSE'?'端口 4177 已在使用，请检查已有的试玩窗口。':e.message)
    process.exitCode=1
  })
  service.listen(test?0:4177,address,async()=>{
    const base='http://'+address+':'+service.address().port+'/'
    const url=base+(attachSignal?'?lan=1':'')
    if(test){
      try{
        const r=await fetch(url)
        if(!Buffer.from(await r.arrayBuffer()).equals(html)||(await fetch(base,{method:'HEAD'})).status!==200||
            (await fetch(base+'src/main.ts')).status!==404)throw new Error('Unexpected response')
        const lobby=await fetch(base+'lumen/directory',{method:'POST',headers:{Origin:new URL(base).origin},
          body:JSON.stringify({v:6,op:'watch',token:'a'.repeat(32),seq:1})})
        if(!lobby.ok||(await lobby.json()).online!==1)throw new Error('Unexpected LAN lobby response')
        console.log('Local game served; source paths blocked.')
      }finally{service.close()}
      return
    }
    console.log('逐光环线 · 手机横屏试玩\n请在同一局域网内扫码或输入以下地址\n'+url)
    if(attachSignal)console.log('局域网比赛由这台电脑转发，无需外网。请在房主和好友的设备上都打开上面的网址，再点「游戏大厅」。\n电脑玩公网好友赛也可在游戏大厅选「手机辅助」，用同一 Wi-Fi 下支持 WebRTC 的手机扫码确认。')
    try{require(join(dirname(process.execPath),'node_modules','npm','node_modules','qrcode-terminal')).generate(url,{small:true})}catch{}
    console.log('同一子网内的设备可以打开此游戏。请仅在可信网络中使用。关闭本窗口即可停止分享。')
  })
}
