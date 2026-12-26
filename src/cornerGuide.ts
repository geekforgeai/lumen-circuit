import type { createCourse } from './harbor.ts'
import { wallLimit, type createDrive } from './drive.ts'

type Course = ReturnType<typeof createCourse>
type Motion = Pick<ReturnType<typeof createDrive>,
  's' | 'offset' | 'travelYaw' | 'speed' | 'steer' | 'heading' | 'drift' | 'canCut' | 'coastingDrift'>

// Advice only. The steering model never receives a suggested direction.
export function cornerGuide(track: Course, car: Motion) {
  if (car.speed < 60 / 3.6) return
  const segment = track.segments.findIndex(seg => car.s >= seg.s && car.s < seg.s + seg.distance)
  const road = track.segments[segment]
  if (!road || road.k) return
  const remaining = road.s + road.distance - car.s
  const untilBend = remaining / car.speed

  // On a straight, warn only if the current velocity would reach the barrier
  // before the next bend. A car already travelling parallel needs no input.
  const lateral = car.speed * Math.sin(car.travelYaw)
  const sign = Math.sign(lateral)
  const space = wallLimit(track.halfWidth, car.heading) - sign * car.offset
  if (car.speed > 40 && Math.abs(car.steer) < .15 && (car.coastingDrift || Math.abs(car.drift) < .2) &&
      Math.abs(lateral) > 2 && space < Math.abs(lateral) * Math.min(.65, untilBend)) {
    return {action: 'correct', side: sign > 0 ? 'left' : 'right'} as const
  }
  const bend = track.segments[segment + 1]
  if (!car.canCut && bend?.k && untilBend < 1 && Math.abs(car.drift) < .2) {
    return {action: untilBend < .21 ? 'turn' : 'prepare', side: bend.k > 0 ? 'right' : 'left'} as const
  }
}
