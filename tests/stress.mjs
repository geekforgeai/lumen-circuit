// node tests/stress.mjs
// Always use a fresh local server and its isolated in-memory directory.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { createGameServer, serverOptions } from '../server/http.mjs'
import { vehicles } from '../src/catalog.ts'
import { getCourse } from '../src/courses.ts'
import { createDrive } from '../src/drive.ts'
import { canLaunch, randomKey } from '../src/net-protocol.ts'
import { createLapDriver } from './lapDriver.ts'
import { client, loadRooms } from './stress-ui.mjs'

assert.ok(process.argv.length===2 || (process.argv.length===3&&process.argv[2]==='--uncompressed'), 'Only local mode is supported')
const createRooms = await loadRooms()
const course = 'harbor', track = getCourse(course)
const now = () => performance.now()
const sockets = new Set(), rtt = [], lag = [], recovery = []
const stats = { downstreamWireBytes: 0, compressedConnections: 0, sentBytes: 0, receivedBytes: 0, peakSockets: 0, syncedStates: 0 }
const left = new Set(), directory = { requests: 0 }
let local, endpoint, options, failure, closing = false

async function start() {
  const settings = serverOptions({ PUBLIC_ORIGIN: 'http://127.0.0.1' })
  local = createGameServer(settings, '<html><head></head></html>')
  local.service.listen(0, '127.0.0.1')
  await once(local.service, 'listening')
  settings.site.port = String(local.service.address().port)
  const { origin, host } = settings.site
  settings.origins.clear()
  settings.origins.add(origin)
  endpoint = 'ws://' + host + '/lumen/relay'
  options = { origin, handshakeTimeout: 8000, perMessageDeflate: !process.argv.includes('--uncompressed'), allowSynchronousEvents: false }
  globalThis.location = new URL(origin)
  globalThis.document = { hidden: false, querySelector: selector =>
    selector === 'meta[name=lumen-server]' ? { content: 'self' } : null }
  globalThis.window = { addEventListener() {}, setInterval, clearTimeout,
    setTimeout: (...args) => setTimeout(...args).unref() }
  globalThis.WebSocket = GameSocket
  // Node fetch needs an explicit Origin. Observe the real POST responses,
  // including the fire-and-forget departures when racing starts.
  const http = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    assert.equal(url, origin + '/lumen/directory')
    directory.requests++
    const res = await http(url, { ...init, redirect: 'error', headers: { ...init.headers, Origin: origin } })
    check(() => assert.equal(res.status, 200, 'Directory HTTP request failed'))
    const body = JSON.parse(init.body)
    if (body.op === 'leave') {
      const data = await res.clone().json()
      check(() => assert.ok(!data.error))
      left.add(body.token)
      if (data.online === 0 && data.waiting === 0 && !data.rooms.length) directory.cleared = true
    }
    return res
  }
}

function check(fn) {
  try { fn() } catch (error) { failure ??= error }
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

// Compare authoritative distances and order at the same snapshot serial.
// Rendered poses are intentionally interpolated and must not be compared here.
const score = rows => rows.map(r => [r.id, r.name, r.distance, r.finish, r.dnf])

function outbound(p, { type, id, packet }) {
  if (type !== 'packet') return
  if (packet.t === 'input') p.inputsSent++
  if (packet.t === 'state') {
    const guest = p.room.links.get(id)
    guest.statesSent++
    // All recipients share the last serial. Keep one queue per driver.
    guest.pending.set(packet.data.serial, score(p.app.race.standings()))
  }
}

function inbound(p, { type, id, session, packet }) {
  const room = p.room
  if (type === 'ready') {
    assert.ok(session)
    if (!p.seat && !room.session) room.session = session
    assert.equal(session, room.session, 'Relay session changed or crossed rooms')
    p.connections++
    if (!p.seat && p.droppedAt) {
      assert.ok(p.drive.raceDistance > 50)
      stats.hostReconnectMs = now() - p.droppedAt
    }
  }
  if (type === 'retry') {
    assert.ok(p.seat && p.droppedAt && !p.recovered && room.drop === room.host)
    p.socket.planned = true
  }
  if (type !== 'packet') return
  switch (packet.t) {
    case 'join': {
      const guest = room.drivers.find(driver => driver.name === packet.p.name)
      assert.ok(guest?.seat, 'Foreign guest in room')
      room.links.set(id, guest)
      break
    }
    case 'input':
      room.links.get(id).inputsReceived++
      break
    case 'pong':
      rtt.push(now() - packet.time)
      room.links.get(id).pongs++
      break
    case 'state': {
      const expected = p.pending.get(packet.data.serial)
      assert.ok(expected, 'Unexpected snapshot recipient or serial for ' + p.name)
      p.pending.delete(packet.data.serial)
      // openLan's onmessage handler applies the packet synchronously.
      queueMicrotask(() => check(() => {
        if (closing) return
        assert.deepEqual(score(p.result ?? p.app.race.standings()), expected)
        p.statesReceived++
        stats.syncedStates++
        if (p.droppedAt && p.connections === 2 && !p.recovered) {
          assert.equal(p.app.id, p.originalId)
          assert.ok(p.drive.raceDistance > 50, 'Rejoined at the starting grid')
          p.recovered = true
          recovery.push(now() - p.droppedAt)
        }
      }))
      break
    }
  }
}

// Observe the game's actual JSON frames without changing the packet format.
class GameSocket extends WebSocket {
  constructor(address) {
    assert.equal(address, endpoint)
    super(address, options)
    const p = this.driver = client.getStore()
    p.socket = this
    this.on('upgrade', response => {
      // Count bytes after TLS termination, including the WS handshake and
      // control frames. Decoded payloads alone miss transport compression.
      const socket = response.socket
      this.once('close', () => {
        stats.downstreamWireBytes += socket.bytesRead
        if (this.extensions.includes('permessage-deflate')) stats.compressedConnections++
      })
    })
    sockets.add(this)
    stats.peakSockets = Math.max(stats.peakSockets, sockets.size)
    this.on('error', error => { if (!closing) failure ??= error })
    this.on('close', () => {
      sockets.delete(this)
      if (!closing && !this.planned) failure ??= new Error('Unexpected disconnect ' + p.name)
    })
    this.on('message', data => {
      stats.receivedBytes += data.length
      if (!closing) check(() => inbound(p, JSON.parse(data)))
    })
  }
  send(data) {
    stats.sentBytes += Buffer.byteLength(data)
    if (!closing) check(() => outbound(this.driver, JSON.parse(data)))
    super.send(data)
  }
}

function driver(room, seat) {
  const selected = { course, car: vehicles[(room.index * 6 + seat) % vehicles.length].id, profile: 'assist' }
  const p = {
    seat, room, name: 'R' + room.index + 'P' + seat, command: createLapDriver(track), pending: new Map(),
    connections: 0, inputsSent: 0, inputsReceived: 0, statesSent: 0, statesReceived: 0, pongs: 0,
  }
  client.run(p, () => {
    p.app = createRooms({
      home() {}, selected: () => selected, warm() { p.warmed = true },
      progress(count, total) {
        assert.equal(total, 6)
        assert.ok(count >= 0 && count <= total)
      },
      async load(id) {
        assert.ok(p.warmed)
        assert.equal(id, course)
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

function room(_, index) {
  const r = { index, links: new Map() }
  r.drivers = Array.from({ length: 6 }, (_, seat) => driver(r, seat))
  r.host = r.drivers[0]
  r.drop = index === 0 ? r.host : r.drivers[index]
  r.returning = r.drop === r.host ? r.drivers.slice(1) : [r.drop]
  return r
}

async function join(rooms, drivers, guests) {
  await until('HTTP directory', () => drivers.every(p => p.view.directory.status === 'online'))
  for (const { host } of rooms) host.act('publish', host.name)
  await until('published rooms', () => rooms.every(({ host }) =>
    host.view.screen === 'room' && host.view.directory.rooms.some(r => r.code === host.view.code)))
  assert.equal(new Set(rooms.map(r => r.session)).size, rooms.length)
  for (const r of rooms) r.code = r.host.view.code
  const listings = rooms.map(r => ({ name: r.host.name, code: r.code, course, count: 1, laps: 1 }))
  // A full room intentionally disappears. Check every observer before joining.
  for (const p of guests) p.act('refresh')
  await until('five listings', () => guests.every(p => p.view.directory.rooms.length === rooms.length))
  for (const p of guests) {
    const view = p.view.directory
    assert.equal(view.online, drivers.length)
    assert.equal(view.waiting, 0)
    assert.deepEqual(view.rooms.toSorted((a, b) => a.name.localeCompare(b.name)), listings)
  }
  directory.online = guests[0].view.directory.online
  directory.listings = guests[0].view.directory.rooms.length
  for (const p of guests) p.act('join', p.room.code, p.name)
  await until('guest admission', () => guests.every(p => p.view.screen === 'room'))
  for (const p of guests) p.act('ready', true)
  await until('ready', () => rooms.every(r => r.host.app.roster.length === 6 && canLaunch(r.host.view)))
  await until('full rooms withdrawn', () => rooms.every(r =>
    !r.host.view.directory.rooms.some(listing => listing.code === r.code)))
  for (const { host, drivers } of rooms) {
    assert.deepEqual(host.app.roster.map(p => p.name).sort(), drivers.map(p => p.name).sort())
    for (const p of drivers) p.originalId = p.app.id
    host.act('start')
  }
  await until('race start', () => guests.every(p => p.started))
  await until('all HTTP departures', () => left.size === drivers.length && directory.cleared)
  assert.equal(sockets.size, 30)
}

async function race(rooms, drivers) {
  const tick = setInterval(() => check(() => {
    for (const p of drivers) p.app.race?.tick(p.app.elapsed, () => p.command(p.drive))
  }), 16)
  const sample = setInterval(() => check(() => {
    for (const { host, drivers } of rooms) {
      const live = host.app.race?.standings()
      if (!live) continue
      for (const p of drivers.slice(1)) {
        if (!p.app.race || (p.droppedAt && !p.recovered)) continue
        for (const row of p.app.race.standings()) {
          lag.push(Math.abs(row.distance - live.find(r => r.id === row.id).distance))
        }
      }
    }
  }), 250)
  try {
    await until('moving grid', () => rooms.every(r =>
      r.host.app.race?.standings().every(row => row.distance > 100)))
    for (const { drop, returning } of rooms) {
      drop.droppedAt = now()
      for (const guest of returning) guest.droppedAt = drop.droppedAt
      drop.socket.planned = true
      drop.socket.terminate()
    }
    await until('offline seats', () => rooms.every(r => r.returning.every(guest =>
      r.host.app.roster.some(p => p.name === guest.name && !p.online))))
    await until('reconnected drivers', () => rooms.every(r =>
      r.returning.every(p => p.recovered) && r.host.app.roster.every(p => p.online)))
    assert.equal(sockets.size, drivers.length)
    stats.hostGuestsRecovered = rooms[0].returning.filter(p => p.recovered).length
    stats.hostReconnectMs = round(stats.hostReconnectMs)
    await until('all race results', () => drivers.every(p => p.result), 180000)
  } finally {
    clearInterval(tick)
    clearInterval(sample)
  }
}

function verify(rooms, guests) {
  for (const { host, drivers } of rooms) {
    const final = score(host.result)
    assert.equal(final.length, 6)
    for (const p of drivers) {
      assert.deepEqual(score(p.result), final)
      assert.equal(p.connections, p.droppedAt ? 2 : 1)
      const row = p.result.find(row => row.name === p.name)
      assert.ok(row.finish > 0 && !row.dnf && row.distance >= track.length, p.name + ' missed finish')
    }
  }
  for (const p of guests) {
    assert.ok(p.pongs > 0 && p.statesReceived > 100 && p.inputsReceived > 100)
    for (const key of ['inputs', 'states']) {
      const ratio = p[key + 'Received'] / p[key + 'Sent']
      assert.ok(ratio >= 0.95 && ratio <= 1, p.name + ' ' + key + ' delivery ' + ratio)
    }
  }
}

// A closed session must be invalid. Never join a new room reusing its code.
async function checkRemoved({ code, session }) {
  const ws = new WebSocket(endpoint, options)
  try {
    const signal = AbortSignal.timeout(8000)
    await once(ws, 'open', { signal })
    ws.send(JSON.stringify({ type: 'host', code, session, key: randomKey() }))
    const [data] = await once(ws, 'message', { signal })
    assert.equal(JSON.parse(data).type, 'ended')
    await once(ws, 'close', { signal })
  } finally { ws.terminate() }
}

const round = n => Number(n.toFixed(2))
function distribution(values) {
  values.sort((a, b) => a - b)
  const at = fraction => round(values[Math.ceil(fraction * values.length) - 1])
  return { samples: values.length, p50: at(.5), p95: at(.95), max: at(1) }
}

async function run() {
  await start()
  const rooms = Array.from({ length: 5 }, room)
  const drivers = rooms.flatMap(r => r.drivers), guests = drivers.filter(p => p.seat)
  const started = now()
  try {
    await join(rooms, drivers, guests)
    const requestsAtStart = directory.requests
    await race(rooms, drivers)
    verify(rooms, guests)
    closing = true
    // Close every tab, otherwise a guest whose host left will reopen the lobby.
    for (const p of drivers) p.app.leave()
    await until('socket cleanup', () => sockets.size === 0)
    await Promise.all(rooms.map(checkRemoved))
    assert.ok(stats.downstreamWireBytes > 0)
    if (options.perMessageDeflate) assert.ok(stats.compressedConnections >= drivers.length)
    assert.equal(directory.requests, requestsAtStart, 'Directory restarted after withdrawal')
    const count = name => guests.reduce((sum, p) => sum + p[name], 0)
    console.log(JSON.stringify({
      mode: 'loopback', course, rooms: rooms.length, drivers: drivers.length,
      directory: { ...directory, departed: left.size },
      seconds: round((now() - started) / 1000), ...stats,
      inputs: { sent: count('inputsSent'), received: count('inputsReceived') },
      states: { sent: count('statesSent'), received: count('statesReceived') },
      pingRttMs: distribution(rtt), liveDistanceGapM: distribution(lag),
      reconnectToSnapshotMs: distribution(recovery), closedRooms: rooms.length,
      finishSecondsByRank: rooms.map(r => r.host.result.map(row => round(row.finish))),
    }, null, 2))
  } finally {
    closing = true
    for (const p of drivers) p.app.leave()
    for (const ws of sockets) ws.terminate()
  }
}

try { await run() }
finally { local?.close() }
