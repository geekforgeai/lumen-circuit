import test from 'node:test'
import assert from 'node:assert/strict'
import { createDrive, type DriveInput } from '../src/drive.ts'
import { createCourse } from '../src/harbor.ts'

const track = createCourse()
const full: DriveInput = { throttle: true, brake: false, steer: 0, drift: false, nitro: false }
const brake = { ...full, brake: true }
const right = { ...full, steer: 1, drift: true }
type Driver = ReturnType<typeof createDrive>

function advance(d: Driver, frames: number, input = full) {
  for (let i = 0; i < frames; i++) d.step(input)
}

function turnAt(s: number) {
  // Begin turning five metres before each corner, release ten metres early.
  const arc = track.segments.find(v => v.k && s >= v.s - 5 && s < v.s + v.distance - 10)
  return Math.sign(arc?.k ?? 0)
}

function runLap(slide: boolean, spray = false) {
  const d = createDrive(track)
  let afterBridge = 0
  let peakGas = 0
  let splits: number[] = []
  for (let tick = 0; tick < 60 * 80 && d.lap === 1; tick++) {
    const steer = turnAt(d.s)
    d.step({ ...full, steer, drift: !!steer && slide, nitro: spray && !!d.mini && !d.nitro })
    assert.equal(d.hit, 0, 'well-timed turns should clear both barriers')
    assert.ok(d.gas >= 0 && d.gas <= 2)
    peakGas = Math.max(peakGas, d.gas)
    if (!afterBridge && d.s >= 380) afterBridge = d.elapsed
    if (d.splits.length === 2) splits = d.splits
  }
  assert.equal(d.lap, 2)
  assert.deepEqual(d.splits, [])
  assert.ok(d.elapsed >= 0 && d.elapsed < 1 / 60)
  assert.ok(splits[0] > 0 && splits[1] > splits[0] && d.lastLap > splits[1])
  return { d, afterBridge, peakGas }
}

test('one complete harbour lap with digital controls, drifting gains time at the lighthouse', () => {
  const ordinary = runLap(false)
  const drift = runLap(true)
  const boosted = runLap(true, true)
  assert.equal(ordinary.d.miniCount, 0)
  assert.equal(drift.d.miniCount, 8)
  assert.equal(drift.peakGas, 2)
  assert.ok(ordinary.afterBridge - drift.afterBridge >= .3)
  assert.ok(ordinary.d.lastLap > drift.d.lastLap && drift.d.lastLap > boosted.d.lastLap)
  assert.ok(boosted.d.topSpeed > 80 && boosted.d.topSpeed <= 83)
})

test('no steering leads to barrier contact, never leaves the course and loses speed', () => {
  const d = createDrive(track)
  advance(d, 300)
  assert.equal(d.hit, 0)
  const before = d.speed
  for (let i = 0; i < 180 && !d.hit; i++) d.step(full)
  assert.equal(d.hit, 1)
  assert.ok(d.speed < before * .8)
  assert.ok(Math.abs(d.offset) < track.halfWidth - 1)
  assert.equal(d.gas, 1)
})

test('stationary, low speed, straight drift key and brake do not charge or trigger a mini', () => {
  const d = createDrive(track)
  advance(d, 90, { ...right, throttle: false })
  advance(d, 40, right)
  advance(d, 250, { ...full, drift: true })
  d.step(brake)
  assert.equal(d.gas, 1)
  assert.equal(d.miniCount, 0)
  assert.equal(d.driftReady, false)
})

test('brake overrides throttle, held nitro consumes only one tank, reset fully restarts', () => {
  const d = createDrive(track)
  advance(d, 180)
  d.gas = 2
  advance(d, 60, { ...full, nitro: true })
  assert.equal(d.gas, 1)
  assert.ok(d.nitro > 0 && d.boost === 1)
  const speed = d.speed
  d.step(brake)
  assert.ok(d.speed < speed)
  assert.equal(d.nitro, 0)
  d.step({ ...full, nitro: true })
  assert.equal(d.gas, 0)
  d.reset()
  assert.deepEqual(d, createDrive(track))
})

test('only clean drift release earns the inner gold strip bonus', () => {
  const d = createDrive(track)
  advance(d, 300)
  while (d.s < 275) d.step(right)
  assert.ok(d.driftReady && d.offset > 6.5 && d.gas > 1)
  const gas = d.gas
  d.step(full)
  assert.equal(d.glow, 1)
  assert.equal(d.gas, Math.min(2, gas + .1))
  assert.ok(d.mini > 0)
  assert.equal(d.miniCount, 1)
  const crash = createDrive(track)
  advance(crash, 300)
  for (let i = 0; i < 240 && !crash.hit; i++) crash.step(right)
  assert.equal(crash.hit, 1)
  crash.step(full)
  assert.equal(crash.glow, 0)
  assert.equal(crash.miniCount, 0)
  assert.equal(crash.driftReady, false)
})

test('reverse crossings and respawn cannot grant checkpoints, erase time or duplicate gas', () => {
  const d = createDrive(track)
  advance(d, 120, brake)
  assert.ok(d.wrongWay)
  assert.ok(d.s > track.length - 25)
  assert.equal(d.progress,0)
  d.respawn()
  assert.equal(d.progress,0)
  assert.equal(d.speed, 0)
  assert.ok(d.elapsed > 1.99)
  advance(d, 150)
  assert.ok(d.s > 0 && d.s < 50)
  assert.equal(d.lap, 1)
  assert.deepEqual(d.splits, [])
  d.reset()
  advance(d, 240)
  d.respawn()
  advance(d, 360, brake)
  const elapsed = d.elapsed
  const s = d.s
  d.respawn()
  assert.equal(d.s, s)
  assert.equal(d.elapsed, elapsed)
  assert.equal(d.offset, 0)
  advance(d, 100, right)
  assert.equal(d.gas, 1)
  assert.equal(d.driftReady, false)
})

test('first corner instructions work with immediate and delayed responses', () => {
  for (const lag of [0,10,19]) {
    const d = createDrive(track)
    while(d.s<136) d.step(full)
    advance(d,lag)
    while(d.s<264) {d.step(right);assert.equal(d.hit,0)}
    advance(d,lag,right)
    d.step(full)
    assert.equal(d.miniCount,1)
    assert.equal(d.glow,1)
    assert.equal(d.hit,0)
  }
})
