// The room API limits each string to 512 characters. Only ASCII goes on the
// wire, even when the lobby contains emoji. Every packet is self-contained:
// losing a frame must never invalidate the next prediction checkpoint.
const MAX_BYTES=16*1024,MAX_PARTS=46,MAX_PENDING=8,WINDOW=64,TTL=3000
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const encoder=new TextEncoder()
const decoder=new TextDecoder('utf-8',{fatal:true})

// Layouts have fixed field order. Other JSON (including future packet types)
// uses a length-delimited UTF-8 literal. No number is rounded to float32.
// Bytes 0..127 are small integers, 128..191 reference a previous number,
// 192..223 are short arrays and 224..239 select a layout.
const layouts=[
  't,round,data,elapsed','t,round,data','frame,words','serial,frame,rows',
  'id,frame,state,distance,times,dnf','id,frame,state,distance,times,dnf,saved',
  's,offset,speed,heading,steer,drift,boost,airHeight,airPitch','values,burst,splits,coast'
].map(s=>s.split(','))
const literal=240,negative=241,integer=242,double=243,longArray=244,zeros=245,
  input=246,state=247,no=248,yes=249,single=250,tail=251

function pack(packet:unknown){
  // Use JSON semantics for optional fields, toJSON and non-finite numbers.
  const json=JSON.stringify(packet)
  if(!json||json.length>MAX_BYTES)return
  const length=encoder.encode(json).length
  if(length>MAX_BYTES)return
  const bytes=new Uint8Array(Math.min(length*4+3,MAX_BYTES+3)),view=new DataView(bytes.buffer)
  const bits=new DataView(new ArrayBuffer(8))
  const prefixes=new Map<number,number>()
  let cursor=0
  const numbers=new Map<number,number>()
  const byte=(n:number)=>view.setUint8(cursor++,n)
  function size(n:number){view.setUint16(cursor,n);cursor+=2}
  function write(v:unknown,depth:number){
    if(depth>32)throw Error('Room packet nesting')
    if(typeof v==='number'){
      if(Number.isInteger(v)&&v>=0&&v<128)return byte(v)
      if(v===-1)return byte(negative)
      const index=numbers.get(v)
      if(index!==undefined)return byte(128+index)
      if(numbers.size<64)numbers.set(v,numbers.size)
      if(Number.isInteger(v)&&v>=0&&v<=65535){byte(integer);size(v);return}
      if(Math.fround(v)===v){byte(single);view.setFloat32(cursor,v);cursor+=4;return}
      // Track distance and lap position often differ only by a few bits.
      // Reference the first six bytes only when they match exactly.
      bits.setFloat64(0,v)
      const prefix=bits.getUint32(0)*65536+bits.getUint16(4)
      const previous=prefixes.get(prefix)
      if(previous!==undefined){byte(tail);byte(previous);size(bits.getUint16(6));return}
      if(numbers.has(v))prefixes.set(prefix,numbers.size-1)
      byte(double);view.setFloat64(cursor,v);cursor+=8
      return
    }
    if(v==='input')return byte(input)
    if(v==='state')return byte(state)
    if(typeof v==='boolean')return byte(v?yes:no)
    if(Array.isArray(v)){
      if(v.length<32)byte(192+v.length)
      else{byte(longArray);size(v.length)}
      for(let i=0;i<v.length;){
        if(v[i]===0&&v[i+1]===0&&v[i+2]===0){
          const start=i
          while(i-start<255&&v[i]===0)i++
          byte(zeros);byte(i-start)
        }else write(v[i++],depth+1)
      }
      return
    }
    if(v&&typeof v==='object'){
      const keys=Object.keys(v)
      const index=layouts.findIndex(l=>keys.length===l.length&&l.every((k,i)=>k===keys[i]))
      if(index>=0){
        byte(224+index)
        for(const key of keys)write(Reflect.get(v,key),depth+1)
        return
      }
    }
    const raw=encoder.encode(JSON.stringify(v))
    byte(literal);size(raw.length);bytes.set(raw,cursor);cursor+=raw.length
  }
  write(JSON.parse(json),0)
  return bytes.subarray(0,cursor)
}

function unpack(bytes:Uint8Array){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const numbers:number[]=[]
  let cursor=0,remaining=MAX_BYTES
  const byte=()=>view.getUint8(cursor++)
  function size(){const n=view.getUint16(cursor);cursor+=2;return n}
  function read(depth:number):unknown{
    if(depth>32||--remaining<0)throw Error('Room packet limit')
    const tag=byte()
    if(tag<128)return tag
    if(tag<192){
      if(tag-128>=numbers.length)throw Error('Number reference')
      return numbers[tag-128]
    }
    if(tag<224||tag===longArray){
      const count=tag===longArray?size():tag-192
      if(count>remaining)throw Error('Array limit')
      const list:unknown[]=[]
      while(list.length<count){
        if(bytes[cursor]!==zeros)list.push(read(depth+1))
        else{
          cursor++
          const n=byte()
          if(n<3||n>count-list.length||(remaining-=n)<0)throw Error('Invalid zero run')
          for(let i=0;i<n;i++)list.push(0)
        }
      }
      return list
    }
    const fields=layouts[tag-224]
    if(fields){
      const row:Record<string,unknown>={}
      for(const key of fields)row[key]=read(depth+1)
      return row
    }
    if(tag===input)return 'input'
    if(tag===state)return 'state'
    if(tag===negative)return -1
    if(tag===no||tag===yes)return tag===yes
    if(tag===integer||tag===double||tag===single||tag===tail){
      let n:number
      if(tag===integer)n=size()
      else if(tag===single){n=view.getFloat32(cursor);cursor+=4}
      else if(tag===double){n=view.getFloat64(cursor);cursor+=8}
      else{
        const index=byte()
        if(index>=numbers.length)throw Error('Number reference')
        const bits=new DataView(new ArrayBuffer(8))
        bits.setFloat64(0,numbers[index]);bits.setUint16(6,size())
        n=bits.getFloat64(0)
      }
      if(!Number.isFinite(n))throw Error('Invalid number')
      if(numbers.length<64)numbers.push(n)
      return n
    }
    if(tag!==literal)throw Error('Invalid room tag')
    const n=size(),start=cursor
    cursor+=n
    if(cursor>bytes.length)throw Error('Truncated literal')
    return JSON.parse(decoder.decode(bytes.subarray(start,cursor)))
  }
  const packet=read(0)
  if(cursor!==bytes.length)throw Error('Trailing bytes')
  // Bound even maliciously compact arrays and reject deeply nested literals.
  const json=JSON.stringify(packet)
  if(json.length<=MAX_BYTES&&encoder.encode(json).length<=MAX_BYTES)return packet
}

// Adler-32 catches damaged fragments and mixtures of different sequences.
// Identity and room authorization belong to the transport, not this checksum.
function checksum(text:string){
  let a=1,b=0
  for(let i=0;i<text.length;i++){
    a=(a+text.charCodeAt(i))%65521
    b=(b+a)%65521
  }
  return (b*65536+a).toString(36)
}

export function encodeRoomMessage(packet:unknown,sequence:number):string[]{
  if(!Number.isSafeInteger(sequence)||sequence<0)return []
  try{
    const bytes=pack(packet)
    if(!bytes)return []
    const data=btoa(String.fromCharCode(...bytes)),id=sequence.toString(36)
    const prefix='L1.'+id+'.'+checksum(id+'.'+data)+'.'
    const size=512-prefix.length-2,count=Math.ceil(data.length/size)
    if(count>MAX_PARTS)return []
    return Array.from({length:count},(_,i)=>prefix+alphabet[i]+alphabet[count]+data.slice(i*size,(i+1)*size))
  }catch{return []}
}

type Assembly={since:number,hash:string,count:number,received:number,parts:string[]}

// One decoder per sender per connection. Completed and abandoned sequence
// numbers cannot be replayed. Only eight unfinished packets retain payloads.
export function createRoomDecoder():(message:string)=>unknown|undefined{
  let highest=-1
  const pending=new Map<number,Assembly>()
  const seen=new Set<number>(),abandoned=new Set<number>()
  function abandon(id:number){
    pending.delete(id)
    if(abandoned.size===WINDOW)abandoned.delete(abandoned.values().next().value!)
    abandoned.add(id)
  }
  return message=>{
    if(typeof message!=='string'||message.length>512)return
    const m=/^L1\.([0-9a-z]{1,11})\.([0-9a-z]{1,7})\.([A-Za-z0-9+/])([A-Za-z0-9+/])([A-Za-z0-9+/=]+)$/.exec(message)
    if(!m)return
    const [,id,hash,part,total,body]=m
    const sequence=parseInt(id,36),index=alphabet.indexOf(part),count=alphabet.indexOf(total)
    if(!Number.isSafeInteger(sequence)||sequence.toString(36)!==id||sequence<=highest-WINDOW||
      index>=count||count>MAX_PARTS||(index+1<count&&message.length!==512))return
    const now=performance.now()
    for(const [n,p] of pending)if(n<=highest-WINDOW||now-p.since>=TTL)abandon(n)
    let p=pending.get(sequence)
    if(!p){
      if(seen.has(sequence)||abandoned.has(sequence))return
      if(count>1&&pending.size===MAX_PENDING)abandon(pending.keys().next().value!)
      p={since:now,hash,count,received:0,parts:[]}
      pending.set(sequence,p)
    }
    if(p.hash!==hash||p.count!==count||p.parts[index]!==undefined)return
    p.parts[index]=body
    if(++p.received<count)return
    pending.delete(sequence)
    const data=p.parts.join('')
    if(data.length%4||data.length>4*Math.ceil((MAX_BYTES+3)/3)||checksum(id+'.'+data)!==hash)return
    try{
      const binary=atob(data)
      if(binary.length>MAX_BYTES+3||btoa(binary)!==data)return
      const packet=unpack(Uint8Array.from(binary,c=>c.charCodeAt(0)))
      if(packet===undefined)return
      // A bad sequence or damaged checksum must not advance the replay window.
      highest=Math.max(highest,sequence)
      for(const n of seen)if(n<=highest-WINDOW)seen.delete(n)
      seen.add(sequence)
      return packet
    }catch{return}
  }
}
