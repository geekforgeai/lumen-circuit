// Replace only the DOM menu. Keep the real directory, rooms and game transport.
import { AsyncLocalStorage } from 'node:async_hooks'
import { registerHooks } from 'node:module'

export const client = new AsyncLocalStorage()
export const phrases = ['hello']
export function createRoomView(controls) {
  const p = client.getStore()
  p.controls = controls
  return { hide() {}, say() {}, show(view) { p.view = view } }
}

export async function loadRooms() {
  const rooms = new URL('../src/rooms.ts', import.meta.url)
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (context.parentURL === rooms.href && name.startsWith('./')) {
        if (name === './room-view' || name === './room-view.ts') {
          return { shortCircuit: true, url: import.meta.url }
        }
        if (!name.endsWith('.ts')) name += '.ts'
      }
      return next(name, context)
    },
  })
  try { return (await import(rooms)).createRooms }
  finally { hooks.deregister() }
}
