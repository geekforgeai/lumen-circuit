import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createDrive, createLegacyDrive } from '../src/drive.ts'
import { createLapDriver } from './lapDriver.ts'
import { createCourse } from '../src/harbor.ts'
import { createRecorder, sampleGhost, ghostDelta, loadGhost, saveGhost } from '../src/ghost.ts'

const track = createCourse()
const gas = {throttle: true, brake: false, drift: false, steer: 0, nitro: false}
const idle = {...gas, throttle: false}

function recordLap(reverse = false, profile?: Parameters<typeof createRecorder>[1]) {
  const d = createDrive(track)
  const recorder = createRecorder(track, profile)
  recorder.capture(d)
  const observed: { t: number, s: number, heading: number }[] = []
  for (let i = 0; d.lap === 1 && i < 6000; i++) {
    if (reverse && i === 60) d.respawn()
    const arc = track.segments.find(c => c.k && d.s >= c.s - 5 && d.s < c.s + c.distance - 10)
    const steer = Math.sign(arc?.k ?? 0)
    d.step(reverse && i < 60 ? {...idle,brake:true} :
      {...gas, steer, drift: !!steer, nitro: !!d.mini && !d.nitro})
    recorder.capture(d)
    if (d.lap === 1) observed.push({ t: d.elapsed, s: d.s, heading: d.heading })
  }
  const run = recorder.finish(d.lastLap)
  assert.ok(run)
  return { run, observed }
}

test('full trial records physics poses, interpolates mid-tick and ends at exact crossing time', () => {
  const {run, observed} = recordLap()
  assert.equal(sampleGhost(run, -1), null)
  assert.equal(sampleGhost(run, 0)?.s, 0)
  for (const {t,s,heading} of observed) {
    const sample = sampleGhost(run, t)
    assert.ok(sample && Math.abs(sample.s - s) < .001)
    assert.ok(Math.abs(sample.heading - heading) < 1e-5)
  }
  const a = observed[325], b = observed[326]
  assert.ok(Math.abs(sampleGhost(run, (a.t + b.t)/2)!.s - (a.s + b.s)/2) < .001)
  assert.equal(sampleGhost(run, run.time)?.s, 0)
  assert.equal(sampleGhost(run, run.time + 1e-8), null)
})

test('a reverse crossing interpolates through start, never jumps to the middle', () => {
  const {run} = recordLap(true)
  for (let i = 0; i < 180; i++) {
    const p = sampleGhost(run, i / 120)!
    assert.ok(p.s < 12 || p.s > track.length - 12)
  }
  const d = createDrive(track)
  d.step({...idle,brake:true})
  assert.equal(ghostDelta(run, d), null)
})

test('delta compares first arrival at identical race distance and retains finish gap', () => {
  const {run} = recordLap()
  const d = createDrive(track)
  for (let i = 0; i < 60; i++) d.step(idle)
  for (let i = 0; i < 200; i++) d.step(gas)
  assert.ok(Math.abs(ghostDelta(run,d)! - 1) < .00001)
  d.lap = 2
  d.lastLap = run.time - .15
  assert.ok(Math.abs(ghostDelta(run,d)! + .15) < .00001)
})

test('unfinished or excessive trials do not replace a valid record', () => {
  const d = createDrive(track)
  const recorder = createRecorder(track)
  recorder.capture(d)
  assert.equal(recorder.finish(1), null)
  for (let i = 0; i <= 36000; i++) {
    d.step(idle)
    recorder.capture(d)
  }
  while(d.lap === 1 && d.elapsed < 700) {d.step(gas);recorder.capture(d)}
  assert.equal(d.lap, 2)
  assert.equal(recorder.finish(d.lastLap), null)
})

function localSlots(t: TestContext) {
  const values = new Map<string,string>()
  const original = Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string,data: string) => {values.set(key,data)},
  }})
  t.after(()=>{
    if (original) Object.defineProperty(globalThis,'localStorage',original)
    else Reflect.deleteProperty(globalThis,'localStorage')
  })
  return values
}

test('local fallback survives a round trip and rejects corrupt, slower and stale recordings', async t => {
  const values = localSlots(t)
  assert.equal(await loadGhost(track), null)
  const {run} = recordLap()
  assert.ok(await saveGhost(run))
  assert.ok(await saveGhost(recordLap(true).run))
  assert.deepEqual(await loadGhost(track), run)
  assert.equal(await loadGhost({...track,length: track.length + 1}), null)
  assert.equal(await saveGhost({...run, version: 'retired'}), false)
  const broken = run.frames.slice()
  broken[38] = NaN
  assert.equal(await saveGhost({...run, frames: broken}), false)
  const stored = JSON.parse(values.get('lumen.harbor.ghost')!)
  for (const raw of ['broken', 'null', '{"frames":"#"}',
     JSON.stringify({...stored,version:'old'}), JSON.stringify({...stored, time: 1})]) {
    values.set('lumen.harbor.ghost', raw)
    assert.equal(await loadGhost(track), null)
  }
})

test('immediate reload without pagehide recovers the latest finish only in its own slot', async t => {
  const local = localSlots(t)
  const tab = new Map<string,string>()
  const previous = Object.getOwnPropertyDescriptor(globalThis,'sessionStorage')
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    getItem:(key:string)=>tab.get(key)??null,
    setItem:(key:string,value:string)=>tab.set(key,value),
    removeItem:(key:string)=>tab.delete(key)
  }})
  t.after(()=>{
    if(previous) Object.defineProperty(globalThis,'sessionStorage',previous)
    else Reflect.deleteProperty(globalThis,'sessionStorage')
  })
  const fast=recordLap(false,'tech').run
  const slow=recordLap(true,'tech').run
  const pending=saveGhost(fast,'harbor-62')
  assert.equal(tab.size,1,'backup exists before the first asynchronous write')
  await pending
  local.clear() // Simulate the tab being reloaded before the durable write.
  assert.equal(await loadGhost(track,'tech','harbor-7'),null)
  assert.equal(await loadGhost(track,'deep','harbor-62'),null)
  assert.deepEqual(await loadGhost(track,'tech','harbor-62'),fast)
  assert.equal(tab.size,0)
  assert.deepEqual(await loadGhost(track,'tech','harbor-62'),fast)
  await saveGhost(slow,'harbor-62')
  assert.deepEqual(await loadGhost(track,'tech','harbor-62'),fast)
  assert.equal(tab.size,0)
})

test('leaving before the database commit preserves a valid ghost without replacing a faster one', async t => {
  const values = localSlots(t)
  const page = new EventTarget()
  const request = {onerror: () => {}}
  const globals = {
    addEventListener: page.addEventListener.bind(page),
    removeEventListener: page.removeEventListener.bind(page),
    indexedDB: {open: () => request},
  }
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, {configurable: true, value})
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  const fast = recordLap(false, 'tech').run
  const slow = recordLap(true, 'tech').run
  assert.ok(slow.time > fast.time)
  const key = 'lumen.harbor.ghost.tech'
  for (const run of [fast, slow]) {
    const pending = saveGhost(run)
    if (run === fast) assert.equal(values.size, 0)
    page.dispatchEvent(new Event('pagehide'))
    const copy = JSON.parse(values.get(key)!)
    assert.equal(copy.time, fast.time)
    assert.deepEqual(Buffer.from(copy.frames, 'base64'), Buffer.from(fast.frames.buffer))
    request.onerror()
    assert.ok(await pending)
  }
  const pending = saveGhost(fast)
  request.onerror()
  assert.ok(await pending)
  values.clear()
  page.dispatchEvent(new Event('pagehide'))
  assert.equal(values.size, 0, 'settled writes must detach their exit listener')
})

test('sport and assist have isolated fastest laps, and the existing storage slot still works', async t => {
  const values = localSlots(t)
  const assist = recordLap().run
  const sport = recordLap(true, 'sport').run
  assert.equal(assist.version, 'harbor-1/07/drive-1/pose-1')
  assert.equal(sport.version, 'harbor-1/07/sport-1/pose-1')
  assert.ok(await saveGhost(assist))
  const original = values.get('lumen.harbor.ghost')
  assert.ok(original)
  assert.equal(await loadGhost(track,'sport'), null)
  assert.ok(await saveGhost(sport))
  assert.deepEqual(await loadGhost(track,'assist'), assist)
  assert.deepEqual(await loadGhost(track,'sport'), sport)
  const faster = recordLap(false,'sport').run
  assert.ok(await saveGhost(faster))
  assert.ok(await saveGhost(sport))
  assert.deepEqual(await loadGhost(track,'sport'), faster)
  assert.equal(values.get('lumen.harbor.ghost'), original)
  values.set('lumen.harbor.ghost.sport', original)
  assert.equal(await loadGhost(track,'sport'), null)
  assert.deepEqual(await loadGhost(track), assist)
})

test('ghost storage separates cars and courses and preserves the original 07 slot', async t => {
  localSlots(t)
  const original=recordLap(false,'tech').run
  const alternate=recordLap(true,'tech').run
  assert.ok(await saveGhost(original))
  assert.equal(await loadGhost(track,'tech','harbor-12'),null)
  assert.ok(await saveGhost(alternate,'harbor-12'))
  assert.deepEqual(await loadGhost(track,'tech','harbor-12'),alternate)
  assert.deepEqual(await loadGhost(track,'tech'),original)
  assert.equal(await loadGhost(track,'tech','port-12'),null)
  assert.equal(await loadGhost(track,'tech','harbor-23'),null)
})

test('both tech profiles store ghosts separately and reject all other versions', async t => {
  const values = localSlots(t)
  const profiles = ['assist', 'sport', 'tech', 'techAssist'] as const
  const runs = profiles.map(profile => ({
    profile,
    key: profile === 'assist' ? 'lumen.harbor.ghost' : 'lumen.harbor.ghost.' + profile,
    run: recordLap(false, profile).run,
  }))
  for (const {profile, run} of runs) {
    assert.equal(await loadGhost(track, profile), null)
    assert.ok(await saveGhost(run))
  }
  const saved = new Map(values)
  for (const {profile, key, run} of runs) {
    assert.deepEqual(await loadGhost(track, profile), run)
    assert.ok(saved.get(key))
    for (const other of runs) {
      if (other.profile === profile) continue
      values.set(key, saved.get(other.key)!)
      assert.equal(await loadGhost(track, profile), null)
    }
  }
})

test('both tech profiles can record and replay 96 m/s while legacy limits stay at 84 m/s', async t => {
  localSlots(t)
  for (const profile of ['assist', 'sport', 'tech', 'techAssist'] as const) {
    const speed = profile === 'tech' || profile === 'techAssist' ? 96 : 84
    const course = {...track, length: speed}
    const recorder = createRecorder(course, profile)
    const d = createDrive(course)
    d.speed = speed
    for (let i = 0; i <= 60; i++) {
      d.s = (speed * i / 60) % course.length
      if (i === 60) { d.lap = 2; d.lastLap = 1 }
      recorder.capture(d)
    }
    const run = recorder.finish(1)
    assert.ok(run)
    assert.ok(await saveGhost(run))
    run.frames[3] = speed + .01
    assert.equal(await saveGhost(run), false)
    const stored = await loadGhost(course, profile)
    assert.ok(stored)
    assert.equal(sampleGhost(stored, 0)?.speed, speed)
  }
})

test('R5 through R12 deep runs share the existing Snow Owl best-lap slot',async t=>{
  const values=localSlots(t),scope='harbor-62'
  function record(d:ReturnType<typeof createDrive>){
    const next=createLapDriver(track),recorder=createRecorder(track,'deep')
    recorder.capture(d)
    for(let i=0;i<6000&&d.lap===1;i++){d.step(next(d));recorder.capture(d)}
    assert.equal(d.lap,2)
    const run=recorder.finish(d.lastLap)
    assert.ok(run)
    return run
  }
  const prior=record(createLegacyDrive(track,'deep',62,'R5'))
  assert.equal(prior.version,'harbor-1/07/deep-1/pose-1')
  assert.ok(await saveGhost(prior,scope))
  assert.ok(values.has('lumen.harbor.ghost.deep.harbor-62'))
  assert.deepEqual(await loadGhost(track,'deep',scope),prior)

  let best=prior
  for(const version of ['R6','R7','R8','R9','R10','R11','R12'] as const){
    const car=version==='R12'?createDrive(track,'deep',62):createLegacyDrive(track,'deep',62,version)
    const run=record(car)
    assert.equal(run.version,prior.version)
    assert.ok(await saveGhost(run,scope))
    if(run.time<best.time)best=run
    assert.deepEqual(await loadGhost(track,'deep',scope),best)
  }
})

test('deep ghosts preserve continuous headings across pi in a scoped save',async t=>{
  localSlots(t)
  for(const side of [-1,1]){
    const {run}=recordLap(false,'deep')
    const scope='neon.'+side
    run.frames[7+2]=side*(Math.PI-.03)
    run.frames[14+2]=side*(Math.PI+.03)
    assert.ok(await saveGhost(run,scope))
    const saved=await loadGhost(track,'deep',scope)
    assert.ok(saved)
    assert.ok(Math.abs(sampleGhost(saved,1.5/60)!.heading-side*Math.PI)<1e-5)
    run.frames[14+2]=side*7
    assert.equal(await saveGhost(run,scope),false)
  }
})

test('legacy unwrapped deep poses retain a full turn at Float32 precision',async t=>{
  localSlots(t)
  for(const side of [-1,1]){
    const {run}=recordLap(false,'deep')
    const scope='legacy-turn.'+side
    // Same initial orientation as zero, stored by an unwrapped recorder.
    run.frames[2]=side*2*Math.PI
    assert.ok(await saveGhost(run,scope))
    const saved=await loadGhost(track,'deep',scope)
    assert.ok(saved)
    assert.equal(sampleGhost(saved,0)!.heading,Math.fround(side*2*Math.PI))
    assert.ok(Math.cos(sampleGhost(saved,.5/60)!.heading)>1-1e-9)
    run.frames[2]=side*(2*Math.PI+.000001)
    assert.equal(await saveGhost(run,scope),false)
  }
})

test('deep ghosts interpolate repeated turns across both the pose and finish boundaries',async t=>{
  localSlots(t)
  for(const side of [-1,1]){
    const course={...track,length:100}
    const recorder=createRecorder(course,'deep')
    const d=createDrive(course,'deep')
    const seconds=99.5/60
    // Three half-turns, with the last crossing exactly on the timing line.
    const delta=side*3*Math.PI/99.5
    for(let i=0;i<=100;i++){
      d.s=i%100
      d.heading=i*delta
      if(i===100){d.lap=2;d.lastLap=seconds}
      recorder.capture(d)
    }
    const run=recorder.finish(seconds)
    assert.ok(run && await saveGhost(run,'u'+side))
    const saved=await loadGhost(course,'deep','u'+side)
    assert.ok(saved)
    for(let i=0;i<=199;i++){
      const angle:number=sampleGhost(saved,i/120)!.heading
      assert.ok(Math.abs(angle)<=2*Math.PI)
      assert.ok(Math.cos(angle-delta*i/2)>1-1e-9)
    }
  }
})
