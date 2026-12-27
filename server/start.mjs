import {readFile} from 'node:fs/promises'
import {createGameServer,serverOptions} from './http.mjs'

const options=serverOptions(process.env)
const kind=process.env.LUMEN_SERVER_MODE||'self'
const html=kind==='relay'?'<html><head></head></html>':
  await readFile(new URL('../dist/逐光环线.html',import.meta.url),'utf8')
const {service,close}=createGameServer(options,html,kind)
service.listen(options.port,options.host,()=>{
  console.log('Lumen Circuit listening on %s:%s for %s',options.host,options.port,options.site.origin)
})
process.once('SIGINT',close)
process.once('SIGTERM',close)
