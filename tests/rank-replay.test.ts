import test from 'node:test'
import assert from 'node:assert/strict'
import { tracks, vehicles, type CourseId } from '../src/catalog.ts'
import { createDrive, type DriveInput, type Handling } from '../src/drive.ts'
import { createRecorder } from '../src/ghost.ts'
import { createRankRecorder, isRankTape, replayGhost, verifyLap } from '../src/rank-replay.ts'
import { getCourse } from '../src/track-layout.ts'
import { createLapDriver } from './lapDriver.ts'

const idle:DriveInput = {steer:0, throttle:false, brake:false, drift:false, nitro:false, spray:false}

function lap(course:CourseId, car:number, profile:Handling) {
  const track = getCourse(course)
  const drive = createDrive(track, profile, car)
  const driver = createLapDriver(track)
  const inputs = createRankRecorder()
  const poses = createRecorder(track, profile === 'assist' ? 'techAssist' : profile === 'sport' ? 'tech' : 'deep')
  poses.capture(drive)
  let ticks = 0
  while (drive.lap === 1 && ticks < 12000) {
    const command = driver(drive)
    // Include down/up edges wholly contained within a tick.
    if (command.spray) { command.spray = false; command.sprayTap = true }
    if (command.nitro) { command.nitro = false; command.nitroTap = true }
    inputs.capture(command)
    drive.step(command)
    poses.capture(drive)
    ticks++
  }
  assert.equal(drive.lap, 2, course)
  const tape = inputs.finish()
  const ghost = poses.finish(drive.lastLap)
  assert.ok(isRankTape(tape))
  assert.ok(ghost)
  return {tape, ghost, ticks}
}

test('ranked replays match exact gate times across all courses, cars and handling profiles', () => {
  const combinations = tracks.map(({id}, i) => [id, vehicles[i % vehicles.length].id, 'deep'] as const)
  for (const [course, car, profile] of [...combinations,
    ['harbor', vehicles.at(-1)!.id, 'sport'] as const, ['bridge', 7, 'assist'] as const]) {
    const {tape, ghost} = lap(course, car, profile)
    assert.equal(verifyLap(course, car, profile, tape), ghost.time, course)
    const replay = replayGhost(course, car, profile, tape)
    assert.ok(replay, course)
    assert.equal(replay.time, ghost.time)
    assert.equal(replay.version, ghost.version)
    assert.equal(replay.frames.length, ghost.frames.length)
    assert.ok(replay.frames.every((v, index) => v === ghost.frames[index]), course)
    if (course === 'skyway') assert.ok(replay.air?.length)
    assert.deepEqual(replay.air, ghost.air)
  }
})

test('a ranked lap must end on its first crossing, using an actual track, car and handling', () => {
  const {tape} = lap('harbor', 7, 'deep')
  assert.equal(verifyLap('missing' as CourseId, 7, 'deep', tape), null)
  assert.equal(verifyLap('harbor', -1, 'deep', tape), null)
  assert.equal(verifyLap('harbor', 7, 'ai' as Handling, tape), null)
  for (const invalid of [
    tape.slice(0, -3), tape + 'AAA', tape + tape.slice(2),
    'R1AAD' + tape.slice(2), // left + right
    'R1AAM' + tape.slice(2), // brake + throttle
    'R1AAAAAA' + tape.slice(2), // non-canonical split repeat
  ]) {
    assert.ok(isRankTape(invalid))
    assert.equal(verifyLap('harbor', 7, 'deep', invalid), null)
    assert.equal(replayGhost('harbor', 7, 'deep', invalid), null)
  }
})

test('ranked tape envelope rejects invalid versions, sizes, types and characters before decoding', () => {
  for (const value of [null, 0, {}, ['R1AAA'], '', 'R1', 'R1AA', 'R2AAA', 'R1AA\n', 'R1一AA',
    'R1=AA', 'R1AA/', 'R1' + 'AAA'.repeat(4000)]) {
    assert.equal(isRankTape(value), false)
    assert.equal(verifyLap('bridge', 7, 'sport', value as string), null)
  }
  assert.equal(isRankTape('R1' + 'a_-'.repeat(3999)), true)
})

test('recorders fail closed on overflow or unsupported input and never silently truncate', () => {
  assert.equal(createRankRecorder().finish(), null)
  for (const input of [{...idle, steer:.1}, {...idle, brake:true, throttle:true}]) {
    const recorder = createRankRecorder()
    recorder.capture(input)
    recorder.capture(idle)
    assert.equal(recorder.finish(), null)
  }
  const recorder = createRankRecorder()
  for (let i = 0; i < 3999; i++) recorder.capture({...idle, steer:i % 2})
  assert.equal(recorder.finish()?.length, 11999)
  recorder.capture({...idle, steer:1})
  assert.equal(recorder.finish(), null)
})

test('compressed idle time counts towards the ten-minute limit at both ends', () => {
  const {tape, ticks, ghost} = lap('harbor', 7, 'deep')
  const wait = createRankRecorder()
  for (let i = 0; i < 36000 - ticks; i++) wait.capture(idle)
  const exact = verifyLap('harbor', 7, 'deep', wait.finish()! + tape.slice(2))
  assert.ok(exact && Math.abs(exact - ghost.time - (36000 - ticks) / 60) < 1e-8)
  wait.capture(idle)
  assert.equal(verifyLap('harbor', 7, 'deep', wait.finish()! + tape.slice(2)), null)
  for (let i = 0; i < ticks - 1; i++) wait.capture(idle)
  assert.equal(wait.finish()?.length, 2 + Math.ceil(36000 / 128) * 3)
  wait.capture(idle)
  assert.equal(wait.finish(), null)
})
