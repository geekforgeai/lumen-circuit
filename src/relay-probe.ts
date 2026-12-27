// No player token, room or ICE candidates are needed to measure the relay.
export function probeRelay(origin:string,signal:AbortSignal,timeout=10000):Promise<number|undefined>{
  return new Promise(resolve=>{
    if(signal.aborted){resolve(undefined);return}
    let ws:WebSocket,done=false
    const start=performance.now()
    const timer=setTimeout(cancel,timeout)
    function cancel(){finish()}
    function finish(ms?:number){
      if(done)return
      done=true
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      ws?.close()
      resolve(ms)
    }
    signal.addEventListener('abort',cancel,{once:true})
    try{
      ws=new WebSocket(origin.replace(/^http/,'ws')+'/lumen/relay')
      ws.onopen=()=>{if(!done)ws.send('{"type":"probe"}')}
      ws.onmessage=({data})=>{
        try{if(JSON.parse(data)?.type==='available')finish(Math.round(performance.now()-start))}
        catch{cancel()}
      }
      ws.onerror=ws.onclose=cancel
    }catch{cancel()}
  })
}
