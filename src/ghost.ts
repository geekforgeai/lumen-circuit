import { LAND_CLEARANCE, RAMP_RESET, type createDrive, type Track } from './drive.ts'

type Drive = ReturnType<typeof createDrive>
type Pose = Pick<Drive, 's' | 'offset' | 'heading' | 'speed' | 'steer' | 'drift' | 'boost'> & Partial<Pick<Drive,'airHeight'|'airPitch'>>

const HZ = 60
const STRIDE = 7
const MAX_TIME = 10 * 60
const MAX_FLOATS = (HZ * MAX_TIME + 1) * STRIDE
// Pose recordings do not re-simulate inputs. Keep the existing best-lap
// slots for each profile as long as the pose layout remains compatible.
const slots = {
  deep: {version: 'harbor-1/07/deep-1/pose-1', key: 'lumen.harbor.ghost.deep', maxSpeed: 96},
  assist: {version: 'harbor-1/07/drive-1/pose-1', key: 'lumen.harbor.ghost', maxSpeed: 84},
  sport: {version: 'harbor-1/07/sport-1/pose-1', key: 'lumen.harbor.ghost.sport', maxSpeed: 84},
  tech: {version: 'harbor-1/07/tech-1/pose-1', key: 'lumen.harbor.ghost.tech', maxSpeed: 96},
  techAssist: {version: 'harbor-1/07/tech-assist-1/pose-1', key: 'lumen.harbor.ghost.techAssist', maxSpeed: 96},
} as const
type Profile = keyof typeof slots
type Slot = {version:string,key:string,maxSpeed:number}

export type GhostRun = {
  version: string
  time: number
  length: number
  halfWidth: number
  frames: Float32Array
  // Sparse [tick, height, pitch] triples preserve the ground-only recording format.
  air?:number[]
  launch?:Track['launch']
}

// A tight U-turn can unwind across ±π several times in one lap. New
// recordings store bounded yaw. Older deep runs may still contain ±2π.
function mixColumn(a:number,b:number,t:number,heading:boolean){
  let delta=b-a
  if(heading && Math.abs(delta)>Math.PI)delta=Math.atan2(Math.sin(delta),Math.cos(delta))
  return a+delta*t
}

/** Sample at physics ticks, independent of render frame rate and pause duration. */
export function createRecorder(track: Track, profile: Profile = 'assist') {
  const slot = slots[profile]
  const frames = new Float32Array(MAX_FLOATS)
  const air:number[]=[]
  let used = 0, distance = 0, previous = 0, finishTime = 0
  const { length, halfWidth } = track

  function capture(d: Drive) {
    if (used >= MAX_FLOATS || finishTime) return
    // Unwrap both forward and reverse crossings for interpolation near the start.
    const ds = d.s - previous
    distance += ds - Math.round(ds / length) * length
    previous = d.s
    if (d.airHeight || d.airPitch) air.push(used / STRIDE, d.airHeight, d.airPitch)
    frames[used++] = distance
    frames[used++] = d.offset
    frames[used++] = profile==='deep' && Math.abs(d.heading)>Math.PI
      ? Math.atan2(Math.sin(d.heading),Math.cos(d.heading)) : d.heading
    frames[used++] = d.speed
    frames[used++] = d.steer
    frames[used++] = d.drift
    frames[used++] = d.boost
    if (d.lap === 2) finishTime = d.lastLap
  }

  function finish(seconds: number): GhostRun | null {
    if (!finishTime || seconds !== finishTime || used < 2 * STRIDE) return null
    const data = frames.slice(0, used)
    // The timing gate lies between the final two simulation steps.
    const last = used - STRIDE
    const amount = Math.max(0, Math.min(1, seconds * HZ - (used / STRIDE - 2)))
    data[last] = length
    for (let i = last + 1; i < used; i++) {
      data[i] = mixColumn(data[i-STRIDE],data[i],amount,i===last+2 && profile==='deep')
    }
    const run = {version: slot.version, time: seconds, length, halfWidth, frames: data, ...(air.length ? {air,launch:track.launch} : {})}
    return valid(run, track, slot) ? run : null
  }
  return { capture, finish }
}

function frameTime(run: GhostRun, index: number) {
  return index === run.frames.length / STRIDE - 1 ? run.time : index / HZ
}

export function sampleGhost(run: GhostRun, seconds: number): Pose | null {
  if (!(seconds >= 0 && seconds <= run.time)) return null
  const { frames, length } = run
  const index = Math.min(Math.floor(seconds * HZ), frames.length / STRIDE - 2)
  const dt = frameTime(run, index + 1) - index / HZ
  // A jump reset teleports to the ramp. Do not interpolate across the gap.
  const reset=frames[(index+1)*STRIDE]-frames[index*STRIDE]<-2.5
  const alpha = reset?0:dt > 0 ? (seconds - index / HZ) / dt : 1
  const at = (column: number) => {
    const i = index * STRIDE + column
    return mixColumn(frames[i],frames[i+STRIDE],alpha,column===2 && run.version===slots.deep.version)
  }
  const s = seconds === run.time ? 0 : (at(0) % length + length) % length
  const pose:Pose={ s, offset: at(1), heading: at(2), speed: at(3), steer: at(4), drift: at(5), boost: at(6) }
  const air=run.air
  if (air) {
    let lo=0, hi=air.length/3
    while (lo<hi) {
      const mid=(lo+hi)>>>1
      if (air[mid*3]<index) lo=mid+1
      else hi=mid
    }
    const i=lo*3, j=air[i]===index?i+3:i
    const mix=(k:number)=>(air[i]===index?air[i+k]*(1-alpha):0)+(air[j]===index+1?air[j+k]*alpha:0)
    pose.airHeight=mix(1)
    pose.airPitch=mix(2)
  }
  return pose
}

// First arrival at each position wins, including laps with reversing or stops.
const peakDistances = new WeakMap<GhostRun, Float32Array>()
export function ghostDelta(run: GhostRun, d: Drive): number | null {
  if (d.lap > 1) return d.lastLap - run.time
  if (d.progress <= 0) return d.s > .001 ? null : d.elapsed
  let peaks = peakDistances.get(run)
  if (!peaks) {
    peaks = new Float32Array(run.frames.length / STRIDE)
    for (let i = 1; i < peaks.length; i++) {
      peaks[i] = Math.max(peaks[i - 1], run.frames[i * STRIDE])
    }
    peakDistances.set(run, peaks)
  }
  let lo = 0, hi = peaks.length - 1
  const distance = d.progress * run.length
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1
    if (peaks[mid] >= distance) hi = mid
    else lo = mid
  }
  const start = run.frames[lo * STRIDE]
  const span = run.frames[hi * STRIDE] - start
  const alpha = span > 0 ? Math.min(1, (distance - start) / span) : 1
  return d.elapsed - (lo / HZ + alpha * (frameTime(run, hi) - lo / HZ))
}

type Course = Pick<Track, 'length' | 'halfWidth' | 'launch'>
function valid(data: unknown, track: Course, slot: Slot): data is GhostRun {
  if (!data || typeof data !== 'object') return false
  const {version, time, length, halfWidth, frames, air} = data as GhostRun
  if (version !== slot.version || length !== track.length || halfWidth !== track.halfWidth ||
      !Number.isFinite(time) || !(time > 0 && time <= MAX_TIME) ||
      !(frames instanceof Float32Array) || frames.length > MAX_FLOATS ||
      frames.length < 2 * STRIDE || frames.length % STRIDE !== 0) return false
  const ticks = frames.length / STRIDE - 1
  if (air!==undefined) {
    if (!Array.isArray(air) || air.length%3 || air.length>3*(ticks+1)) return false
    for (let i=0;i<air.length;i+=3) {
      if (!Number.isInteger(air[i]) || air[i]>ticks || air[i]<0 || (i>0&&air[i]<=air[i-3]) ||
          !Number.isFinite(air[i+1]) || air[i+1]<0 || air[i+1]>50 || !(Math.abs(air[i+2])<=1) ||
          !Number.isFinite(air[i+2])) return false
    }
  }
  if (time * HZ < ticks - 1 - 1e-6 || time * HZ > ticks + 1e-6 ||
      frames[0] !== 0 || frames[frames.length - STRIDE] !== Math.fround(length)) return false
  // Older unwrapped deep runs can reach a full turn. Compare at the same
  // precision as the stored pose, where 2π rounds slightly upwards.
  const headingLimit=slot.version===slots.deep.version ? Math.fround(2*Math.PI) : Math.PI
  let airIndex=0
  const ramp=track.launch
  for (let i = 0; i < frames.length; i += STRIDE) {
    const ds = i ? frames[i] - frames[i - STRIDE] : 0
    if (Math.abs(ds)>2.5) {
      const prev=i/STRIDE-1
      while(air && air[airIndex]<prev)airIndex+=3
      // Allow only a recorded airborne reset to the designated safe spot.
      if(!air || !ramp || !Number.isFinite(ramp.start) || !Number.isFinite(ramp.end) ||
         air[airIndex]!==prev || !air[airIndex+1] || ds>=0 ||
         frames[i-STRIDE]<ramp.start || frames[i-STRIDE]>ramp.end+LAND_CLEARANCE ||
         Math.abs(frames[i]-Math.max(0,ramp.start-RAMP_RESET))>.03 ||
         Math.abs(frames[i+3])>1.5) return false
    }
    if (!(Number.isFinite(ds) && Math.abs(frames[i + 1]) <= halfWidth &&
        Math.abs(frames[i + 2]) <= headingLimit && Math.abs(frames[i + 3]) <= (air?.length?96:slot.maxSpeed) &&
        Math.abs(frames[i + 4]) <= 1 && Math.abs(frames[i + 5]) <= 1 &&
        frames[i + 6] >= 0 && frames[i + 6] <= 1)) return false
  }
  return true
}

/** Read and conditionally write in one transaction to protect a faster lap from another tab. */
function database(track: Course, slot: Slot, save?: GhostRun): Promise<GhostRun | null> {
  return new Promise(resolve => {
    let closed = false
    let db: IDBDatabase | undefined
    const timer = setTimeout(() => done(null), 1600)
    function done(result: GhostRun | null) {
      closed = true
      clearTimeout(timer)
      db?.close()
      resolve(result)
    }
    try {
      const open = indexedDB.open(slot.key, 1)
      open.onupgradeneeded = () => open.result.createObjectStore('runs')
      open.onerror = open.onblocked = () => done(null)
      open.onsuccess = () => {
        db = open.result
        if (closed) { db.close(); return }
        try {
          const tx = db.transaction('runs', save ? 'readwrite' : 'readonly')
          const store = tx.objectStore('runs')
          const read = store.get('best')
          let result: GhostRun | null = null
          tx.oncomplete = () => done(result)
          tx.onabort = () => done(null)
          read.onsuccess = () => {
            if (valid(read.result, track, slot)) result = read.result
            if (save && (!result || save.time < result.time)) {
              store.put(save, 'best')
              result = save
            }
          }
        } catch { done(null) }
      }
    } catch { done(null) }
  })
}

// Keep one recent finish per tab across a reload. The database may still
// be committing, or take longer than the read timeout on a busy device.
const recentKey = 'lumen.ghost.recent'
function fallback(track: Course, slot: Slot, recent=false): GhostRun | null {
  try {
    const raw = recent ? sessionStorage.getItem(recentKey) : localStorage.getItem(slot.key)
    if (!raw || raw.length > MAX_FLOATS * 6 + 512) return null
    const data = JSON.parse(raw)
    if (recent && data.slot !== slot.key) return null
    if (recent) delete data.slot
    if (typeof data?.frames !== 'string') return null
    const bytes = Uint8Array.from(atob(data.frames), c => c.charCodeAt(0))
    data.frames = new Float32Array(bytes.buffer)
    return valid(data, track, slot) ? data : null
  } catch { return null }
}

function scoped(slot:Slot, scope:string):Slot {
  return scope ? {...slot,key:slot.key+'.'+scope} : slot
}

export async function loadGhost(track: Track, profile: Profile = 'assist', scope=''): Promise<GhostRun | null> {
  const slot = scoped(slots[profile],scope)
  const stored = await database(track, slot)
  const local = fallback(track, slot)
  const best = local && (!stored || local.time < stored.time) ? local : stored
  const recent = fallback(track, slot, true)
  if (!recent) return best
  if (!best || recent.time < best.time) {
    // Recover a write interrupted before pagehide, including a lost tab.
    if (!saveFallback(recent, slot)) return recent
  }
  try { sessionStorage.removeItem(recentKey) } catch {}
  return best && best.time <= recent.time ? best : recent
}

function saveFallback(run: GhostRun, slot: Slot, recent=false): boolean {
  try {
    const old = fallback(run, slot, recent)
    if (old && old.time <= run.time) return true
    const bytes = new Uint8Array(run.frames.buffer, run.frames.byteOffset, run.frames.byteLength)
    let binary = ''
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
    }
    const frames = btoa(binary)
    if (recent) sessionStorage.setItem(recentKey, JSON.stringify({...run, frames, slot: slot.key}))
    else localStorage.setItem(slot.key, JSON.stringify({...run, frames}))
    return true
  } catch { return false }
}

export async function saveGhost(run: GhostRun, scope=''): Promise<boolean> {
  const format = Object.values(slots).find(s => s.version === run?.version)
  if (!format || !valid(run, run, format)) return false
  const slot=scoped(format,scope)
  // Do this before yielding. Some browsers interrupt a pending write
  // without giving the old document a chance to handle pagehide.
  saveFallback(run, slot, true)
  const onExit = () => saveFallback(run, slot)
  globalThis.addEventListener?.('pagehide', onExit, {once: true})
  try {
    return !!(await database(run, slot, run)) || saveFallback(run, slot)
  } finally {
    globalThis.removeEventListener?.('pagehide', onExit)
  }
}
