/**
 * The weeping willow's strands, as numbers: where each hangs out of the crown,
 * how long, how far off the straight. The tree is one painting
 * (`pet/paint/land.ts`); the strands move one by one (`curtain.ts`), the ones
 * behind the wood darker, which is all the depth a flat willow has. Pure.
 */

import { crownFoot, crownTop, crownWide, moundTop, WILLOW_MOUND as MOUND } from '../pet/paint/land.ts'
import type { Pt } from '../pet/paint/brush.ts'
import { dice } from './weather.ts'

export interface StrandSpec {
  x: number
  y: number
  len: number
  /** Behind the wood, and in its shade. */
  far: boolean
  /** How far its end hangs off the straight, units: no strand is ruled with a ruler. */
  curl: number
}

/** How many places there are in the crown for a strand, and how many are taken at a stage. */
const PLACES = 67
const strandsAt = (level: number) => 28 + 6.5 * level

/** The strands at a stage: the same ones and longer, more in between, and more as the crown gets wide. */
export function willowStrands(level: number): StrandSpec[] {
  const out: StrandSpec[] = []
  const wide = crownWide(level)
  for (let i = 0; i < PLACES; i += 1) {
    // Taken evenly out of the full crown, so a stage more fills the gaps.
    if ((i * 26) % PLACES >= strandsAt(level)) continue
    const r = dice(977 + i * 17)
    const x = -55 + (110 * (i + 0.2 + 0.6 * r())) / PLACES
    if (Math.abs(x) > wide) continue
    const far = i % 3 === 1
    // Out of the crown at different heights, not off one line like a fringe.
    const y = crownFoot(x) - (far ? 10 : 1 + 6 * r())
    // Down to the grass over the mound, and to just off the water past it.
    const room = moundTop(x, MOUND.w, MOUND.h) - 3 - y
    // Fewer hang all the way down in front of the trunk, or there is no tree in there.
    const trunk = Math.abs(x + 5) < 13 ? 0.6 : 1
    const len = room * (0.62 + 0.36 * r()) * (far ? 0.92 : 1) * trunk * (0.76 + 0.04 * Math.min(6, level))
    out.push({ x, y, len, far, curl: (r() - 0.5) * 7 })
  }
  return out
}

/** Where a strand hangs when nothing moves it, `u` of the way down. */
export const restAt = (q: StrandSpec, u: number): Pt => [q.x + q.curl * u ** 1.6, q.y + q.len * u]

/** Where a bird can sit in it: three places on top of the crown. */
export const WILLOW_PERCH: Pt[] = [-28, 9, 30].map((x) => [x, crownTop(x) + 2])
