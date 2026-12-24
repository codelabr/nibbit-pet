/**
 * Leaf Hop's jump (architecture §9, "Cú nhảy"): hold → strength, the day's
 * wind, where it lands and how well. Pure, for `hop.test.ts`.
 *
 * Only the distance is skill. The frog turns itself towards the next leaf's
 * centre as it lets go, so a hop is "how far", never "which way" — a one-button
 * game the hand can learn.
 */

import { D_MAX, D_MIN, type Leaf, leafAt, LOG_LONG, LOG_SHORT, WIND_MAX } from './river.ts'

/** Holding longer than this is the same as holding this long. */
export const HOLD_MAX = 1.2

/**
 * Strength 0..1 for a hold of `held` seconds. It builds gently — a touch
 * slower at first — so the near leaves want a third of a second and the far
 * ones most of one, and a hand can feel the difference. Quick at first was
 * tried: the first gaps wanted a tenth of a second, which is a twitch, not a
 * judgement.
 */
export function strength(held: number): number {
  const u = Math.min(1, Math.max(0, held / HOLD_MAX))
  return u ** 1.1
}

/** How far a hop of strength `s` goes with the wind along the river (-WIND_MAX..WIND_MAX). */
export function distance(s: number, wind: number): number {
  const w = Math.max(-WIND_MAX, Math.min(WIND_MAX, wind))
  return (D_MIN + (D_MAX - D_MIN) * Math.min(1, Math.max(0, s))) * (1 + w)
}

/** The hold a hop of `d` wants: what the hand shows that shows how it is played. */
export function holdFor(d: number, wind: number): number {
  const w = Math.max(-WIND_MAX, Math.min(WIND_MAX, wind))
  const s = Math.min(1, Math.max(0, (d / (1 + w) - D_MIN) / (D_MAX - D_MIN)))
  return HOLD_MAX * s ** (1 / 1.1)
}

/** Seconds in the air: a longer hop takes a little longer. */
export function airtime(d: number): number {
  return 0.42 + 0.06 * d
}

/** Height above the water at `u` (0..1) of a hop of length `d`. */
export function height(u: number, d: number): number {
  return 4 * (0.35 + 0.12 * d) * u * (1 - u)
}

export interface Point {
  x: number
  z: number
}

/** Where a hop of length `d` from `from`, aimed at `at`, comes down. */
export function aim(from: Point, at: Point, d: number): Point {
  const dx = at.x - from.x
  const dz = at.z - from.z
  const len = Math.hypot(dx, dz) || 1
  return { x: from.x + (dx / len) * d, z: from.z + (dz / len) * d }
}

export type Verdict = 'perfect' | 'land' | 'miss'

/**
 * How a landing at `p` on `leaf` at time `t` went. Inside the leaf is a
 * landing; inside its middle third (by depth) is a perfect one. A log is a
 * long ellipse turned by its spin.
 */
export function judge(p: Point, leaf: Leaf, t: number): Verdict {
  const at = leafAt(leaf, t)
  let dx = p.x - at.x
  let dz = p.z - at.z
  let rx = leaf.r
  let rz = leaf.r
  if (leaf.kind === 'log') {
    const c = Math.cos(at.angle)
    const s = Math.sin(at.angle)
    ;[dx, dz] = [dx * c + dz * s, -dx * s + dz * c]
    rx = leaf.r * LOG_LONG
    rz = leaf.r * LOG_SHORT * 1.6
  }
  const inside = (dx / rx) ** 2 + (dz / rz) ** 2 <= 1
  if (!inside) return 'miss'
  return Math.abs(dz) <= rz / 3 ? 'perfect' : 'land'
}

/** Which leaf, if any, a landing at `p` at time `t` lands on: the aimed one first, then any other. */
export function landOn(p: Point, leaves: readonly Leaf[], aimed: number, t: number): { n: number; verdict: Verdict } {
  const first = leaves[aimed]
  if (first) {
    const v = judge(p, first, t)
    if (v !== 'miss') return { n: aimed, verdict: v }
  }
  for (const l of leaves) {
    if (l.n === aimed || l.n === 0) continue
    const v = judge(p, l, t)
    if (v !== 'miss') return { n: l.n, verdict: v }
  }
  return { n: -1, verdict: 'miss' }
}

/** Perfect landings in a row: three, and the next leaf flowers (on the river only). */
export function streak(prev: number, v: Verdict): number {
  return v === 'perfect' ? prev + 1 : 0
}
