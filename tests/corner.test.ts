import assert from 'node:assert/strict'
import test from 'node:test'
import { createDrive, type DriveInput, type Track } from '../src/drive.ts'
import { createCourse } from '../src/harbor.ts'
import { cornerGuide } from '../src/cornerGuide.ts'
import { cornerProbe } from './cornerProbe.ts'

const straight: Track = {
  length: 10000, halfWidth: 1000, sample: x => ({x, z: 0, tx: 1, tz: 0}),
}
const gas: DriveInput = {throttle: true, brake: false, steer: 0, drift: false, nitro: false, spray: false}
function boosted() {
  const car = createDrive(straight, 'sport')
  car.speed = 83
  car.nitro = 2.25
  return car
}
function step(car: ReturnType<typeof createDrive>, ticks: number, steer = 0, drift = false) {
  for (let i = 0; i < ticks; i++) car.step({...gas, steer, drift})
}
const deg = (radians: number) => radians * 180 / Math.PI

test('a high-speed tap makes a small correction, a held key still reaches full lock', () => {
  for (const side of [-1, 1]) {
    const car = boosted()
    step(car, 4, side)
    step(car, 25)
    const yaw = car.travelYaw
    assert.ok(side * deg(yaw) > 1.4 && side * deg(yaw) < 2)
    step(car, 20)
    assert.ok(Math.abs(car.travelYaw - yaw) < 1e-6)
    step(car, 40, -side)
    const start = car.travelYaw
    step(car, 12, -side)
    assert.ok(-side * deg(car.travelYaw - start) > 8)
    car.respawn()
    car.speed = 83
    car.nitro = 2.25
    step(car, 4, side)
    step(car, 25)
    assert.equal(car.travelYaw, yaw)
  }
})

test('lifting both keys eases out of a bounded arc even under sustained nitro', () => {
  for (const side of [-1, 1]) {
    const car = boosted()
    step(car, 40, side, true)
    const before = car.travelYaw
    step(car, 22)
    const carry = side * deg(car.travelYaw - before)
    assert.ok(carry > 6 && carry < 9)
    assert.ok(car.coastingDrift && side * deg(car.slipAngle) > 15)
    assert.equal(car.shots, 2)
    step(car, 26)
    const settled = side * deg(car.travelYaw - before)
    assert.ok(settled >= carry && settled - carry < .5)
    assert.equal(car.drift, 0)
    assert.equal(car.shots, 2)
  }
})

test('high-speed countersteer can return to the same charged drift until the switch tick', () => {
  for (const side of [-1, 1]) for (const ticks of [8, 9, 10, 11, 12]) {
    const car = boosted()
    step(car, 40, side, true)
    step(car, ticks, -side, true)
    if (ticks === 12) {
      assert.equal(car.switchCount, 1)
      assert.ok(car.drift * side < 0)
    } else {
      step(car, 24, side, true)
      assert.ok(side * deg(car.slipAngle) > 18)
      assert.equal(car.bankCount, 0)
      assert.equal(car.switchCount, 0)
      assert.equal(car.driftChain, 1)
    }
  }
})

test('a short neutral gap can restore a slide but cannot extend the continuous switch count', () => {
  for (const side of [-1, 1]) for (const gap of [1, 2, 3, 4, 8]) {
    const car = boosted()
    step(car, 40, side, true)
    step(car, 11, -side, true)
    step(car, gap, 0, true)
    step(car, 24, side, true)
    assert.equal(car.drift * side > .9, gap <= 3)
    assert.equal(car.switchCount, 0)
    assert.equal(car.bankCount, 0)
  }
})

test('the straightaway cue warns only for an impending crossing and reads both upcoming turns', () => {
  const track = createCourse()
  const car = {s: 330, speed: 75, offset: 0, travelYaw: 0, heading: 0, drift: 0, steer: 0, canCut: false, coastingDrift: false}
  for (const side of [-1, 1]) {
    const close = {...car, offset: side * 6}
    assert.equal(cornerGuide(track, close), undefined)
    assert.equal(cornerGuide(track, {...close, travelYaw: -side * .08}), undefined)
    assert.deepEqual(cornerGuide(track, {...close, travelYaw: side * .08}),
      {action: 'correct', side: side === 1 ? 'left' : 'right'})
    const sliding = {...close, drift: -side * .8, heading: -side * .5, travelYaw: side * .08}
    assert.equal(cornerGuide(track, sliding), undefined)
    assert.deepEqual(cornerGuide(track, {...sliding, coastingDrift: true}),
      {action: 'correct', side: side === 1 ? 'left' : 'right'})
    const bend = track.segments.find(seg => Math.sign(seg.k) === side)!
    const dir = side === 1 ? 'right' : 'left'
    assert.deepEqual(cornerGuide(track, {...car, s: bend.s - 40}), {action: 'prepare', side: dir})
    assert.deepEqual(cornerGuide(track, {...car, s: bend.s - 8}), {action: 'turn', side: dir})
    assert.equal(cornerGuide(track, {...car, s: bend.s + 4}), undefined)
  }
})

test('a wall warning takes priority over the cut prompt with time to correct after a boost', () => {
  const track = createCourse()
  const car = createDrive(track, 'sport')
  while (car.s < 156.5) car.step(gas)
  while (car.s < 291) car.step({...gas, steer: 1, drift: true})
  step(car, 5, -1, true)
  car.step({...gas, spray: true, nitro: true})
  while (car.s < 320 && cornerGuide(track, car)?.action !== 'correct') car.step(gas)
  assert.ok(car.canCut)
  assert.deepEqual(cornerGuide(track, car), {action: 'correct', side: 'left'})
  step(car, 12)
  step(car, 9, -1)
  while (car.s < 420) {
    assert.equal(car.hit, 0)
    car.step(gas)
  }
  assert.ok(car.speed > 80)
})

test('delayed keyboard laps stay off the rails more often without sacrificing speed or sprays', () => {
  const laps = cornerProbe()
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
  assert.equal(laps.length, 7)
  // v0.3.0: 19 impacts, 711 ticks near a rail, 93 sprays, 5.33° after exits.
  // v0.5.3: 8 impacts, 238 near-rail ticks and 105 sprays across the 7 runs.
  assert.ok(laps.slice(0, 4).every(lap => lap.hits.length === 0 && lap.sprays === 16))
  assert.ok(sum(laps.map(lap => lap.hits.length)) <= 6)
  assert.ok(sum(laps.map(lap => lap.nearTicks)) < 170)
  assert.ok(sum(laps.map(lap => lap.sprays)) >= 102)
  const exits = laps.flatMap(lap => lap.exitYaw)
  assert.equal(exits.length, 56)
  assert.ok(sum(exits) / exits.length < 5.2)
  assert.ok(laps.flatMap(lap => lap.entries).filter(speed => speed >= 240).length >= 37)
})
