import type { CourseId } from './catalog.ts'
import type { MedalKind, OfficialRun } from './medal.ts'
import { medalData } from './medal-data.ts'

/** Bronze through platinum. Only the selected input tape needs replaying. */
export function officialRuns(course:CourseId, kind:MedalKind):readonly OfficialRun[] {
  return medalData[course][kind]
}
