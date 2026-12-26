// Windows helper for a trusted private network. Only serves the bundled HTML.
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {networkInterfaces} from 'node:os'
import {dirname,join} from 'node:path'
import {createRequire} from 'node:module'

const require=createRequire(import.meta.url)
const html=readFileSync(new URL('./dist/逐光环线.html',import.meta.url))
const privateIP=/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/
const test=process.argv.includes('--check')
const routes=test?[{address:'127.0.0.1',netmask:'255.0.0.0'}]:
  Object.entries(networkInterfaces()).filter(([key])=>!/vEthernet|virtual|vmware|vpn|loopback|docker|wsl/i.test(key))
  .flatMap(([,ips])=>ips||[]).filter(n=>n.family==='IPv4'&&!n.internal&&privateIP.test(n.address))
if(!routes.length){
  console.log('未找到可用的局域网地址。请先将电脑接入与手机相同的家庭网络。')
  process.exitCode=1
}
const ipNumber=ip=>ip.split('.').reduce((n,i)=>(n<<8)|Number(i),0)
for(const {address,netmask} of routes){
  const service=createServer((req,res)=>{
    const ip=req.socket.remoteAddress||''
    if(!test&&(!privateIP.test(ip)||((ipNumber(ip)^ipNumber(address))&ipNumber(netmask))!==0)){
      res.writeHead(403);res.end();return
    }
    if(!['GET','HEAD'].includes(req.method)||req.url!=='/'){
      res.writeHead(404);res.end();return
    }
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Length':html.length,'X-Content-Type-Options':'nosniff'})
    res.end(req.method==='HEAD'?undefined:html)
  })
  service.on('error',e=>{
    console.error(address, e.code==='EADDRINUSE'?'端口 4177 已在使用，请检查已有的试玩窗口。':e.message)
    process.exitCode=1
  })
  service.listen(test?0:4177,address,async()=>{
    const url='http://'+address+':'+service.address().port+'/'
    if(test){
      try{
        const r=await fetch(url)
        if(!Buffer.from(await r.arrayBuffer()).equals(html)||(await fetch(url+'src/main.ts')).status!==404)throw new Error('Unexpected response')
        console.log('Local game served; source paths blocked.')
      }finally{service.close()}
      return
    }
    console.log('白帆港 · 手机横屏试玩\n用同一局域网内的手机扫码或输入以下地址\n'+url)
    try{require(join(dirname(process.execPath),'node_modules','npm','node_modules','qrcode-terminal')).generate(url,{small:true})}catch{}
    console.log('同一子网内的设备可以打开此游戏。请仅在可信网络中使用。关闭本窗口即可停止分享。')
  })
}
