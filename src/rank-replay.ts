import { tracks, vehicles, type CourseId } from './catalog.ts'
import { createDrive, createLegacyDrive, type DriveInput, type Handling } from './drive.ts'
import { createRecorder, type GhostRun } from './ghost.ts'
import { pack, unpack } from './net-race.ts'
import { getCourse } from './track-layout.ts'

// Change the version when ranked physics or the input layout changes. Each
// three-character group holds a repeat count minus one and the 11 digital
// input bits used by multiplayer. No respawn bit, poses or time from the user.
// R1 through R12 share the command layout. The prefix selects the physics used
// to drive the recorded lap, including old leaderboard and medal ghosts.
const VERSION = 'R12'
const VERSIONS = [VERSION, 'R11', 'R10', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9'] as const
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const MAX_BYTES = 12_000
const MAX_TICKS = 10 * 60 * 60
const INPUT_BITS = 11
const MASK = (1 << INPUT_BITS) - 1
const MAX_REPEAT = 128
const repeats = (word:number) => (word >>> INPUT_BITS) + 1

export function createRankRecorder() {
  const words:number[] = []
  let ticks = 0, failed = false
  function capture(input:DriveInput) {
    if (failed) return
    if (++ticks > MAX_TICKS || (input.throttle && input.brake) ||
        (input.steer !== 0 && input.steer !== 1 && input.steer !== -1)) {
      failed = true
      return
    }
    const next = pack(input, false)
    const last = words.length - 1
    if (last >= 0 && (words[last] & MASK) === next && repeats(words[last]) < MAX_REPEAT) {
      words[last] += 1 << INPUT_BITS
    } else if (VERSION.length + (words.length + 1) * 3 <= MAX_BYTES) {
      words.push(next)
    } else failed = true
  }
  function finish():string|null {
    if (failed || !ticks) return null
    let tape = VERSION
    for (const word of words) tape += ALPHABET[word >>> 12] + ALPHABET[word >>> 6 & 63] + ALPHABET[word & 63]
    return tape
  }
  return { capture, finish }
}

// An R1 command may start with a digit. Match complete three-character
// groups as well as the prefix to distinguish those laps from R10 onwards.
function tapeVersion(tape:unknown) {
  if (typeof tape !== 'string' || tape.length > MAX_BYTES || /[^A-Za-z0-9_-]/.test(tape)) return
  return VERSIONS.find(v => tape.startsWith(v) && tape.length > v.length && (tape.length - v.length) % 3 === 0)
}

/** Cheap request filter. Authenticity and finish time still require verifyLap. */
export function isRankTape(tape:unknown):tape is string {
  return tapeVersion(tape) !== undefined
}

// Validate the entire stream before running any physics. Every legal tick is
// expanded directly into the simulator, never into a caller-sized input array.
function decode(tape:string) {
  const version = tapeVersion(tape)
  if (!version) return null
  const words:number[] = []
  let ticks = 0
  for (let i = version.length; i < tape.length; i += 3) {
    const a = ALPHABET.indexOf(tape[i]), b = ALPHABET.indexOf(tape[i+1]), c = ALPHABET.indexOf(tape[i+2])
    const word = a << 12 | b << 6 | c
    // Left/right and throttle/brake are each mutually exclusive in readInput.
    if ((word & 3) === 3 || (word & 12) === 12) return null
    const previous = words.at(-1)
    if (previous !== undefined && (word & MASK) === (previous & MASK) && repeats(previous) < MAX_REPEAT) return null
    ticks += repeats(word)
    if (ticks > MAX_TICKS) return null
    words.push(word)
  }
  return {version, words}
}

function simulate(course:CourseId, car:number, profile:Handling, tape:string, record?:typeof createRecorder) {
  if (!tracks.some(t => t.id === course) || !vehicles.some(v => v.id === car) ||
      (profile !== 'assist' && profile !== 'sport' && profile !== 'deep')) return null
  const decoded = decode(tape)
  if (!decoded) return null
  const {version, words} = decoded
  const track = getCourse(course)
  const drive = version === VERSION ? createDrive(track, profile, car) : createLegacyDrive(track, profile, car, version)
  const recorder = record?.(track, profile === 'assist' ? 'techAssist' : profile === 'sport' ? 'tech' : 'deep')
  recorder?.capture(drive)
  for (const word of words) {
    const command = unpack(word & MASK)
    for (let count = repeats(word); count > 0; count--) {
      if (drive.lap !== 1) return null // the tape must end on the exact crossing tick
      drive.step(command)
      recorder?.capture(drive)
    }
  }
  const time = drive.lastLap
  if (drive.lap !== 2 || !(time > 0 && time <= MAX_TICKS / 60)) return null
  return {time, ghost:recorder?.finish(time)}
}

/** The server derives the fractional finish time without allocating poses. */
export function verifyLap(course:CourseId, car:number, profile:Handling, tape:string):number|null {
  return simulate(course, car, profile, tape)?.time ?? null
}

/** Generate the same local GhostRun used for time trials from a ranked tape. */
export function replayGhost(course:CourseId, car:number, profile:Handling, tape:string):GhostRun|null {
  return simulate(course, car, profile, tape, createRecorder)?.ghost ?? null
}
