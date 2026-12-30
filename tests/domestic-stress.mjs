// node tests/domestic-stress.mjs
// Offline SDK simulation. Delays are injected, not measured network performance.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { vehicles } from '../src/catalog.ts'
import { getCourse } from '../src/courses.ts'
import { createDrive } from '../src/drive.ts'
import { canLaunch } from '../src/net-protocol.ts'
import { createRoomDecoder } from '../src/room-codec.ts'
import { createLapDriver } from './lapDriver.ts'
import { client, loadRooms } from './stress-ui.mjs'

const course = 'harbor', track = getCourse(course)
const now = () => performance.now()
const oneWayMs = process.argv.includes('--slow') ? 350 : 30, maxChars = 512, maxSendsPerSec = 50
const registry = new Map(), sessions = new Map(), rtt = [], racingRtt = []
const stats = {
  sent: 0, received: 0, sentBytes: 0, receivedBytes: 0,
  longestMessage: 0, peakSendsPerPlayerPerSecond: 0, overLimit: 0, hostOnlyReconnects: 0,
}
const missedFinish = new Set()
const missedStart = new Set()
const missedWelcome = new Set()
let failure, closing = false

// A client may handle transport errors by falling back. Preserve test failures.
function guard(fn) {
  try { return fn() } catch (error) { failure ??= error }
}

async function until(description, condition, limit = 12000) {
  const end = now() + limit
  while (true) {
    if (failure) throw failure
    if (condition()) return
    if (now() > end) throw new Error('Timeout waiting for ' + description)
    await delay(20)
  }
}

function emit(member, event, data, sender, packet) {
  setTimeout(() => {
    if (closing) return
    guard(() => client.run(member.driver, () => {
      if (sender) {
        assert.equal(member.driver.group.index, sender.group.index, 'Message crossed rooms')
        stats.received++
        stats.receivedBytes += Buffer.byteLength(data.msg)
        if (packet?.t === 'pong') {
          const elapsed = now() - packet.time
          rtt.push(elapsed)
          // The first room publications can queue pings during admission.
          // Classify by when the host sent the ping, excluding countdowns.
          const host = member.driver.app
          if (host.race && host.elapsed >= elapsed) racingRtt.push(elapsed)
          sender.pongs++
        }
        if (packet?.t === 'input') sender.inputs++
        if (packet?.t === 'state') member.driver.states++
        if (packet?.t === 'welcome') member.driver.welcomes++
      }
      member.listeners.get(event)?.(data)
    }))
  }, oneWayMs)
}

function connect(session, driver) {
  const { roomId, ownerId, members } = session
  const { playerId } = driver
  assert.equal(driver.group.index, session.group, 'Player joined the wrong room')
  assert.ok(!members.has(playerId) && members.size < 6)
  const listeners = new Map(), sentAt = [], decode = createRoomDecoder()
  members.set(playerId, { driver, listeners })
  for (const member of members.values()) emit(member, 'onJoin', { playerId })

  // No client receives direct access to the registry, peer details or game tickets.
  const room = {
    roomId, ownerId, playerId,
    removeAllListeners() { listeners.clear() },
    async reconnect() { driver.reconnects++; return room },
    async leaveRoom() {
      members.delete(playerId)
      for (const member of members.values()) emit(member, 'onLeave', { playerId })
    },
    async dismissRoom() {
      for (const member of members.values()) emit(member, 'onDismiss', { roomId })
      sessions.delete(roomId)
      members.clear()
    },
    sendToClient({ type, msg, recvPlayerIdList }) {
      if (closing) return
      guard(() => {
        assert.ok(type === 1 || type === 2)
        assert.equal(typeof msg, 'string')
        assert.ok(msg.length > 0 && msg.length <= maxChars, 'Invalid message length ' + msg.length)
        const time = now()
        while (sentAt.length && sentAt[0] <= time - 1000) sentAt.shift()
        sentAt.push(time)
        if (sentAt.length > maxSendsPerSec) stats.overLimit++
        stats.peakSendsPerPlayerPerSecond = Math.max(stats.peakSendsPerPlayerPerSecond, sentAt.length)
        stats.longestMessage = Math.max(stats.longestMessage, msg.length)
        stats.sent++
        stats.sentBytes += Buffer.byteLength(msg)
        const packet = decode(msg)
        const receivers = type === 2 ? recvPlayerIdList : [...members.keys()].filter(id => id !== playerId)
        for (const id of receivers) {
          const member = members.get(id)
          assert.ok(member, 'Unknown recipient')
          // Lose the last fragment once, after admission. The returning
          // join must recover the original seat without a second SDK login.
          if (member.driver.seat === 5 && packet?.t === 'welcome' && !missedWelcome.has(roomId)) {
            missedWelcome.add(roomId)
            // Some hosts also see a disconnect before the guest learns its
            // seat number. The old join alone cannot answer a fresh nonce.
            if (driver.group.index % 2) emit(members.get(ownerId), 'onDisconnect', { playerId: id })
            continue
          }
          // Lose a different part of the start handshake for three drivers.
          // Never drop a retry. The original round must finish on all six.
          if ((packet?.t === 'load' && member.driver.seat === 1) ||
              (packet?.t === 'loaded' && driver.seat === 2) ||
              (packet?.t === 'go' && member.driver.seat === 3)) {
            const key = roomId + '/' + packet.t
            if (!missedStart.has(key)) { missedStart.add(key); continue }
          }
          // Drop the last fragment of the first final checkpoint for one
          // client per room. The official results must still match.
          if (member.driver.seat === 1 && packet?.t === 'state' && !missedFinish.has(roomId) &&
              packet.data.rows.every(r => r.times.length || r.dnf)) {
            missedFinish.add(roomId)
            continue
          }
          emit(member, 'onRecvFromClient', { roomId, sendPlayerId: playerId, msg }, driver, packet)
        }
      })
    },
  }
  for (const event of ['onJoin', 'onConnect', 'onLeave', 'onDisconnect', 'onDismiss', 'onRecvFromClient', 'onSendToClientFailed']) {
    room[event] = fn => listeners.set(event, fn)
  }
  return room
}

class Client {
  driver = client.getStore()
  onInitResult(fn) { this.done = fn }
  async init() {
    this.playerId = this.driver.playerId
    this.done(0)
    return this
  }
  async createRoom(settings) {
    const { playerId, group } = this.driver
    const roomId = 'session-' + group.index
    const session = { roomId, ownerId: playerId, members: new Map(), group: group.index }
    guard(() => {
      assert.equal(settings.maxPlayers, 6)
      assert.ok(!sessions.has(roomId))
    })
    sessions.set(roomId, session)
    return this.room = guard(() => connect(session, this.driver))
  }
  async joinRoom(id) {
    return this.room = guard(() => connect(sessions.get(id), this.driver))
  }
  dismissRoom() { return this.room.dismissRoom() }
  leaveRoom() { return this.room.leaveRoom() }
  async destroy() {}
}

globalThis.location = new URL('https://race.example.com/')
globalThis.localStorage = { getItem: key => key === 'lumen.gobe.v1' ? 'yes' : null }
const meta = new Map([['meta[name=lumen-gobe]', 'v1'], ['meta[name=lumen-relay]', 'https://relay.example.com']])
globalThis.document = { hidden: false, querySelector: name => meta.has(name) ? { content: meta.get(name) } : null }
globalThis.window = { addEventListener() {}, setInterval, clearTimeout, GOBE: { Client },
  setTimeout: (...args) => setTimeout(...args).unref() }
globalThis.WebSocket = class {
  static OPEN = 1
  constructor() { throw new Error('Relay disabled in offline test') }
}
globalThis.fetch = async (url, init) => guard(() => {
  assert.equal(url, '/lumen/gobe')
  assert.equal(init.method, 'POST')
  const { op, code, roomId, ownerId, key } = JSON.parse(init.body)
  const entry = registry.get(code)
  if (op === 'auth') return Response.json({ appId: 'local', clientId: 'test', accessToken: 'offline' })
  if (op === 'lookup') return Response.json(entry ? { roomId: entry.roomId, ownerId: entry.ownerId } : { error: 'missing' })
  if (entry && entry.key !== key) return Response.json({ error: 'taken' })
  if (op === 'claim') {
    assert.ok(key && sessions.get(roomId)?.ownerId === ownerId)
    registry.set(code, { roomId, ownerId, key })
  } else {
    assert.equal(op, 'release')
    registry.delete(code)
  }
  return Response.json({ ok: true })
})

const createRooms = await loadRooms()
function driver(group, seat) {
  const index = group.index * 6 + seat
  const selected = { course, car: vehicles[index % vehicles.length].id, profile: 'assist' }
  const p = {
    seat, group, name: 'R' + group.index + 'P' + seat, playerId: 'pilot-' + index,
    command: createLapDriver(track), inputs: 0, states: 0, pongs: 0, welcomes: 0, reconnects: 0,
  }
  client.run(p, () => {
    p.app = createRooms({
      home() {}, selected: () => selected, warm() { p.warmed = true },
      progress(count, total, local) {
        assert.equal(total, 6)
        assert.ok(count >= (p.pending ?? 0) && count <= total)
        p.pending = count
        if (local) p.loaded = true
      },
      async load(id) {
        assert.equal(id, course)
        assert.ok(p.warmed)
        assert.equal(p.loaded, undefined)
        p.drive = createDrive(track, selected.profile, selected.car)
        return { track, drive: p.drive }
      },
      begin() { p.started = true },
      finish(rows) { p.result = rows },
    })
    p.app.open()
  })
  p.act = (name, ...args) => client.run(p, () => p.controls[name](...args))
  return p
}

const groups = Array.from({ length: 5 }, (_, index) => {
  const group = { index }
  group.drivers = Array.from({ length: 6 }, (_, seat) => driver(group, seat))
  group.host = group.drivers[0]
  return group
})
const drivers = groups.flatMap(g => g.drivers), guests = drivers.filter(p => p.seat)

// Some SDK disconnects are local only. The host still holds the original
// link and never sees a leave, disconnect, join or connect notification.
async function resumeGuest(group, seat, event) {
  const guest = group.drivers[seat]
  const { playerId, welcomes, reconnects, app } = guest
  const { id, race } = app
  const { listeners } = sessions.get('session-' + group.index).members.get(playerId)
  const signal = name => client.run(guest, () => listeners.get(name)({ playerId }))
  signal('onDisconnect')
  assert.equal(app.status, '正在重连…')
  await delay(150)
  assert.equal(guest.reconnects, reconnects + 1)
  signal(event)
  await until('same-seat welcome via ' + event, () => guest.welcomes === welcomes + 1, 4000)
  assert.equal(app.id, id)
  assert.equal(app.race, race)
  assert.equal(group.host.app.roster.length, 6)
  const slot = group.host.app.roster.find(p => p.id === id)
  assert.ok(slot.online && slot.ready && slot.name === guest.name)
  assert.equal(app.roster.find(p => p.id === id).online, true)
  assert.match(app.status, /^国内 /)
}

async function resumeFromHost(group, seat, notify = true) {
  const guest = group.drivers[seat]
  const { playerId, welcomes, reconnects, app } = guest
  const { id, race } = app
  const { members, ownerId } = sessions.get('session-' + group.index)
  const { listeners } = members.get(ownerId)
  const signal = name => client.run(group.host, () => listeners.get(name)({ playerId }))
  signal('onDisconnect')
  await delay(150)
  assert.equal(guest.welcomes, welcomes)
  if (notify) signal('onJoin')
  await until('host-only rejoin confirmation', () => guest.welcomes === welcomes + 1, 4000)
  assert.equal(guest.reconnects, reconnects)
  stats.hostOnlyReconnects++
  assert.equal(app.id, id)
  assert.equal(app.race, race)
  const slot = group.host.app.roster.find(p => p.id === id)
  assert.ok(slot.online && slot.ready && slot.name === guest.name)
  assert.match(app.status, /^国内 /)
}

async function race() {
  for (const { host } of groups) host.act('host', host.name)
  await until('five private rooms', () => groups.every(({ host }) =>
    host.view.screen === 'room' && registry.has(host.view.code)))
  assert.equal(registry.size, groups.length)
  for (const p of guests) p.act('join', p.group.host.view.code, p.name)
  await until('guest admission', () => guests.every(p => p.view.screen === 'room'))
  assert.equal(missedWelcome.size, groups.length)
  for (const p of guests) p.act('ready', true)
  await until('ready', () => groups.every(({ host }) => host.app.roster.length === 6 && canLaunch(host.view)))
  await Promise.all(groups.map(g => resumeGuest(g, 1, g.index % 2 ? 'onJoin' : 'onConnect')))
  await Promise.all(groups.map(g => resumeFromHost(g, 3)))
  // In each room the SDK omits the peer's return callback on the host.
  await Promise.all(groups.map(g => resumeFromHost(g, 5, false)))
  for (const { host, drivers } of groups) {
    assert.deepEqual(host.app.roster.map(p => p.name).sort(), drivers.map(p => p.name).sort())
    host.act('start')
  }
  await until('race start', () => drivers.every(p => p.started))
  assert.ok(drivers.every(p => p.loaded))
  assert.equal(missedStart.size, groups.length * 3)
  const tick = setInterval(() => guard(() => {
    for (const p of drivers) p.app.race?.tick(p.app.elapsed, () => p.command(p.drive))
  }), 16)
  try {
    await until('all 30 cars moving', () => groups.every(({ host }) =>
      host.app.race?.standings().every(row => row.distance > 100)))
    await Promise.all(groups.map(g => resumeGuest(g, 2, g.index % 2 ? 'onConnect' : 'onJoin')))
    await Promise.all(groups.map(g => resumeFromHost(g, 4)))
    await until('all race results', () => drivers.every(p => p.result), 180000)
  } finally { clearInterval(tick) }
}

function verify() {
  const score = rows => rows.map(r => [r.id, r.name, r.distance, r.finish, r.dnf])
  for (const { host, drivers } of groups) {
    assert.equal(host.result.length, drivers.length)
    const expected = score(host.result)
    for (const p of drivers) {
      assert.deepEqual(score(p.result), expected)
      const row = p.result.find(r => r.name === p.name)
      assert.ok(row && row.finish > 0 && !row.dnf && row.distance >= track.length, p.name + ' missed finish')
      if (p.seat) assert.ok(p.inputs > 100 && p.states > 100 && p.pongs > 0, 'Missing packets for ' + p.name)
    }
  }
}

const round = n => Number(n.toFixed(2))
function distribution(samples) {
  assert.ok(samples.length)
  samples.sort((a, b) => a - b)
  const at = p => round(samples[Math.ceil(samples.length * p) - 1])
  return { samples: samples.length, p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) }
}

const started = now()
try {
  await race()
  verify()
  const seconds = (now() - started) / 1000
  const count = key => guests.reduce((sum, p) => sum + p[key], 0)
  console.log(JSON.stringify({
    mode: 'offline-gobe-simulation', course, oneWayMs, maxChars, maxSendsPerSec,
    rooms: groups.length, drivers: drivers.length, seconds: round(seconds), ...stats,
    sentPerSecond: round(stats.sent / seconds), receivedPerSecond: round(stats.received / seconds),
    sentBytesPerSecond: round(stats.sentBytes / seconds), receivedBytesPerSecond: round(stats.receivedBytes / seconds),
    inputsReceived: count('inputs'), statesReceived: count('states'),
    guestOnlyReconnects: count('reconnects'),
    pingRttMs: distribution(rtt), racingPingRttMs: distribution(racingRtt),
    isolatedRooms: true, matchingResults: true, recoveredMissingStarts: missedStart.size,
    recoveredMissingFinishes: missedFinish.size, recoveredMissingWelcomes: missedWelcome.size,
    finishSecondsByRank: groups.map(g => g.host.result.map(row => round(row.finish))),
  }, null, 2))
  assert.equal(missedFinish.size,groups.length)
  assert.equal(count('reconnects'), groups.length * 2)
  assert.equal(stats.hostOnlyReconnects, groups.length * 3)
  assert.equal(stats.overLimit, 0, 'SDK per-player send rate exceeded')
} finally {
  closing = true
  for (const p of drivers) p.app.leave()
}
await until('SDK cleanup', () => !registry.size && !sessions.size)
