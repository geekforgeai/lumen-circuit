import test from 'node:test'
import assert from 'node:assert/strict'
import { tracks, vehicles, type CourseId } from '../src/catalog.ts'
import { createDrive, type DriveInput, type Handling } from '../src/drive.ts'
import { createRecorder, sampleGhost } from '../src/ghost.ts'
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
  assert.ok(tape.startsWith('R4'))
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

test('v0.25 Snow Owl on Neon keeps its original R1 lap and countersteer', () => {
  // Captured before the new drift model. Keep this input independent of
  // changes to the lap driver and future regeneration of the medal boards.
  const tape =
    'R1_gE_gELgEBgGlgWBgVBgEBgUABGCAGAAmAAGBgEABECAFCAECAGBgEAAUugVBgWBgEBgUABEDgEBAGABGCgGxgWBgVBgEB' +
    'gUABGAgGEAFABFCgFyAVBgWBgEAAUAA0AgUABECAECgGABGCgGQgWBgVBgEBgUABGFAGABGCgGNAWBgVBgEBgUABGDAGBgEA' +
    'BEHAFYgEBgFhgVBgWBgEBgUABFCAFAAlCAFABFHAFGAVCAUJgVBgWBgEBgUABFFAFABFEgFCAEEgGEAEAAUSAWBgVBgEBgUA' +
    'BEFAGABGCgGzAWBgVBgEBgUABGFAGABGJAGCAEHAFngECAFEgECAGMAEAgG_gWOgWBgVBgEBgUABFDAFBgGABGEgGCAECAFC' +
    'AECAGCAECAFCAECAGEgECAFJgECAGHAECAF_gVbgVBgWBgEBgUABEBAEDgGABGCgGHAWCAUngWCAURgWBgVBgEBgUABECgEC' +
    'AGABEGgECAGBgFqgVCAUTgVCAUJAVBgWBgEBgUABFDgFBAEABECgEBAGKgWCAUigWCAUCAWBgVBgEBgUABEDAEBgGABGEgEC' +
    'AGCAECAFEgGEgFEgGCAECAFCAECAGYgWEgUmgWBgVBgEBgUABGFAGABGFgGCAECgFsAVEgUaAVBgWBgEBgUABFFAFABFAgFM' +
    'AECgGVgWCAUigWAAUBgVBgEBgUABFFAFABFCgFcgVCAUZAVBgWBgEBgUABEFAEABFBgFHAEDAGIgWCAUOgWCAUlAWAgUBgVB' +
    'gEBgUABFEgFAAGABGGAGCAECAFCAEEgGEgFCAECAG5AEAgG_gWBgVBgEBgUABEFAEABECAGHAECAFEgGEgFEgGCgE'
  const time = 65.00540014959878
  assert.equal(verifyLap('neon', 62, 'deep', tape), time)
  const ghost = replayGhost('neon', 62, 'deep', tape)
  assert.ok(ghost)
  assert.equal(ghost.time, time)
  // The old tail straightened over nine ticks at this particular exit.
  assert.ok(Math.abs(sampleGhost(ghost, 3485 / 60)!.heading - 1.127984) < 1e-6)
  assert.ok(Math.abs(sampleGhost(ghost, 3494 / 60)!.heading - .008043) < 1e-6)
})

test('v0.26.0 Snow Owl on Harbor keeps its R2 drift line and finish time', () => {
  // Frozen at f5ad72d. Tick 995 reaches 82° of slip with deep handling.
  const tape =
    'R2_gE_gETAECAGRAWEgUWAWCAUMAWCAUMAWCAUBgVBgEBgUAEFCAFAQFAAFBgEAEEEgGTgECAGCAECAFHAEAgFIgVEgUHAVE' +
    'gUGAVBgWBgEBgUAEGBgGCAEAgFAEFDAFCAECAGCAECAFCAECAGCAECAFHAEBgGRgWCAVCAUJAWBgVBgEBgUAEFBAFDgEAEEA' +
    'AECAGHAECAGCAECAFEgECAGCAECAFJgECAGTgWEgUtAWBgVBgEAAUAQUAgUAEGFAGAEGBgGCAEEgFEgGCAEEgFEgGMAECAFB' +
    'gEAAUbAWCAVCAUCgWBgVBgEBgUAEGCgGCAEAEELgEgAVAgUBgWBgEBgUAEGCAGCgEAEEBAEEgFEgGEgFCAECAGCAECAFHAEC' +
    'AGHAEAgGNgWEgUTgWCAULgWBgVBgEBgUAEFCAFAQFAgFBAGAEGFAGCAECAFCAECAGRAECAFEgECAGSgEAgUbAWEgUOAWBgVB' +
    'gEBgUAEFDgFBAEAEEAAEEgGCAFDAE'
  const time = 30.860900836426552
  assert.equal(verifyLap('harbor', 62, 'deep', tape), time)
  const ghost = replayGhost('harbor', 62, 'deep', tape)
  assert.ok(ghost)
  assert.equal(ghost.time, time)
  assert.equal(ghost.frames.length, (1852 + 1) * 7)
  const apex = sampleGhost(ghost, 995 / 60)!
  assert.ok(Math.abs(apex.heading - 1.372317) < 1e-6)
  assert.ok(Math.abs(apex.offset - 1.556100) < 1e-6)
})

test('the R3 preview Snow Owl lap on Frost retains its drift entry and full-lock pose', () => {
  // Captured before the faster R4 opening. Tick 598 reached 180° of slip.
  const tape =
    'R3_gE_gEQgEAIWnAWbAUxgVDgUgAVbAUvgWdgUngVCgGngEAIWpgWRAUqAWCAFAFEEAEAFEdAEAIVYAVIgU2gVCgUOgVCgGA' +
    'FEFAEAFE7AEAIVxAVIgUTgVBAGAIUAFEFAEAFE_gEFAEAIW_gWWgWlAU7gVDgUgAVBgGAIUAFEEAEAFExAEAIV7AVMAWbAV_' +
    'gWcAWHAUCgEAFEFAEAFEdAEAIWdAWJgFAFEFAEAFEkgEAIV2AVDgGMAEAIVYAVBgGAIUAFEFAEAFE2AEAIVdAVBgGAIUAFEE' +
    'AEAFE_gEWgEAIV_gVCgVBgGAIUAFEFAEAFEegE'
  const time = 65.13453067075753
  assert.equal(verifyLap('frost', 62, 'deep', tape), time)
  const ghost = replayGhost('frost', 62, 'deep', tape)
  assert.ok(ghost)
  assert.equal(ghost.time, time)
  assert.equal(ghost.frames.length, (3909 + 1) * 7)
  assert.ok(Math.abs(sampleGhost(ghost, 348 / 60)!.heading - 1.434668) < 1e-6)
  const pivot = sampleGhost(ghost, 598 / 60)!
  assert.ok(Math.abs(pivot.heading - 3.124466) < 1e-6)
  assert.ok(Math.abs(pivot.offset + 1.581693) < 1e-6)
})

test('a ranked lap must end on its first crossing, using an actual track, car and handling', () => {
  const {tape} = lap('harbor', 7, 'deep')
  assert.equal(verifyLap('missing' as CourseId, 7, 'deep', tape), null)
  assert.equal(verifyLap('harbor', -1, 'deep', tape), null)
  assert.equal(verifyLap('harbor', 7, 'ai' as Handling, tape), null)
  for (const invalid of [
    tape.slice(0, -3), tape + 'AAA', tape + tape.slice(2),
    ...['R1', 'R2', 'R3', 'R4'].flatMap(prefix => [
      prefix + 'AAD' + tape.slice(2), // left + right
      prefix + 'AAM' + tape.slice(2), // brake + throttle
      prefix + 'AAAAAA' + tape.slice(2), // non-canonical split repeat
    ])
  ]) {
    assert.ok(isRankTape(invalid))
    assert.equal(verifyLap('harbor', 7, 'deep', invalid), null)
    assert.equal(replayGhost('harbor', 7, 'deep', invalid), null)
  }
})

test('ranked tape envelope rejects invalid versions, sizes, types and characters before decoding', () => {
  for (const prefix of ['R1', 'R2', 'R3', 'R4']) {
    for (const value of [null, 0, {}, [prefix + 'AAA'], '', 'R0AAA', 'R5AAA', prefix.toLowerCase() + 'AAA', prefix, prefix + 'AA',
      prefix + 'AA\n', prefix + '一AA', prefix + '=AA', prefix + 'AA/', prefix + 'AAA'.repeat(4000)]) {
      assert.equal(isRankTape(value), false)
      assert.equal(verifyLap('bridge', 7, 'sport', value as string), null)
      assert.equal(replayGhost('bridge', 7, 'sport', value as string), null)
    }
    assert.equal(isRankTape(prefix + 'a_-'.repeat(3999)), true)
  }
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
