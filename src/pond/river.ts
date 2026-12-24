/**
 * Leaf Hop's river (architecture §9, "Sông"): one round's leaves, from the
 * round's seed and what is on the pond's bank. Pure, for `river.test.ts`.
 *
 * World units: x across the river, z away from you; one unit is about a
 * leaf's width. A hop of full strength goes `D_MAX`.
 *
 * **Always walkable.** Every gap, plus as far as the two leaves can sway
 * apart, is shorter than 85% of the longest hop into the day's strongest
 * headwind. Leaves sway with the current rather than drift off for good: a
 * leaf that drifted while somebody looked away would make a round unwinnable
 * by waiting, and that is not a skill.
 *
 * What floats on it comes from the bank: water lilies give leaves that bounce
 * you on, driftwood a long log that turns slowly, stepping stones a place that
 * does not move. With none of those, lotus leaves only, and still enough of
 * them for any round.
 */

import { dice } from './weather.ts'

export type LeafKind = 'pad' | 'bounce' | 'log' | 'stone'

export interface Leaf {
  /** 0 is home; 1.. are the leaves hopped onto. */
  n: number
  x: number
  z: number
  /** Radius in world units (a log is longer than this along its axis). */
  r: number
  kind: LeafKind
  /** How far it sways with the current, along z and a little across. */
  sway: number
  /** Radians a second. */
  rate: number
  phase: number
  /** Logs turn slowly, radians a second; 0 for the rest. */
  spin: number
  /** Still in the pond, before the river mouth. */
  pond: boolean
}

/** A tap: the shortest hop, shorter than any gap, so a nervous tap falls in. */
export const D_MIN = 0.6
export const D_MAX = 3.4
/** The strongest the day's wind can push a hop along the river. */
export const WIND_MAX = 0.12
/** Every gap stays within this share of the worst-case hop. */
export const WALKABLE = 0.85
/** Leaves generated per round: more than anybody reaches in two minutes. */
export const LEAVES = 120
/** A log's length against its radius. */
export const LOG_LONG = 2.1
export const LOG_SHORT = 0.65

/** The longest gap the rule allows, against the worst wind. */
export function longestGap(wind = WIND_MAX): number {
  return WALKABLE * D_MAX * (1 - Math.abs(wind))
}

export interface RiverOptions {
  seed: number
  /** Bank kinds the pond has, by the names `bankArt.ts` uses. */
  bank?: readonly string[]
  /** The day's wind along the river, -WIND_MAX..WIND_MAX. */
  wind?: number
  /** Reduced motion: leaves sway half as far. */
  calm?: boolean
  /** Leaves in the pond before the river mouth, 2..4. */
  pondSteps?: number
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t))

/** Leaf radius by its number: wide for ten, narrowing to 0.55 by 25. */
export function radiusAt(n: number): number {
  return 0.5 * (n <= 10 ? 1 : lerp(1, 0.55, (n - 10) / 15))
}

/** How far a leaf sways: a little, and more past leaf 25. */
export function swayAt(n: number, calm: boolean): number {
  const a = n <= 25 ? 0.06 : Math.min(0.16, 0.06 + 0.004 * (n - 25))
  return calm ? a / 2 : a
}

/** How a round's river goes: how far across its middle is, by how far away. It starts straight ahead. */
export function courseOf(seed: number): (z: number) => number {
  const bend = dice(seed)() * Math.PI * 2
  return (z) => 1.4 * (Math.sin(z * 0.11 + bend) - Math.sin(bend) * Math.exp(-Math.max(0, z) / 5))
}

export function river(o: RiverOptions): Leaf[] {
  const roll = dice(o.seed)
  const bank = new Set(o.bank ?? [])
  const kinds: LeafKind[] = []
  if (bank.has('waterLily')) kinds.push('bounce')
  if (bank.has('driftwood')) kinds.push('log')
  if (bank.has('steppingStones')) kinds.push('stone')
  const calm = o.calm ?? false
  const room = longestGap(o.wind ?? WIND_MAX)
  const pondSteps = Math.max(2, Math.min(4, o.pondSteps ?? 3))

  const leaves: Leaf[] = [
    { n: 0, x: 0, z: 0, r: radiusAt(1), kind: 'pad', sway: 0, rate: 0, phase: 0, spin: 0, pond: true },
  ]
  // The river's centre line wanders; leaves stay within its banks.
  roll()
  const centre = courseOf(o.seed)
  const half = 2.2
  let special = false
  for (let n = 1; n < LEAVES; n++) {
    const prev = leaves[n - 1]
    const pond = n <= pondSteps
    let kind: LeafKind = 'pad'
    // Never the first leaf, never two in a row, never in the pond.
    if (!pond && n > pondSteps + 1 && !special && kinds.length && roll() < 0.24) {
      kind = kinds[Math.floor(roll() * kinds.length)]
    }
    special = kind !== 'pad'
    const r = kind === 'stone' ? radiusAt(n) * 0.85 : radiusAt(n)
    const sway = kind === 'stone' || pond ? 0 : swayAt(n, calm)
    // The gap, by the number of the leaf: near and easy for ten, then wider.
    const lo = n <= 10 ? 1.3 : lerp(1.3, 1.7, (n - 10) / 15)
    const hi = n <= 10 ? 1.8 : lerp(1.8, 2.3, (n - 10) / 15)
    const most = room - SWAY_REACH * (prev.sway + sway)
    const gap = Math.min(lo + (hi - lo) * roll(), most)
    // Heading: mostly away, leaning back towards the centre line.
    const want = pond ? 0.9 - 0.5 * (n - 1) : (centre(prev.z + gap) - prev.x) / gap
    const angle = Math.max(-0.7, Math.min(0.7, want * 0.8 + (roll() - 0.5) * 0.5))
    let x = prev.x + gap * Math.sin(angle)
    let z = prev.z + gap * Math.cos(angle)
    if (!pond) x = Math.max(centre(z) - half, Math.min(centre(z) + half, x))
    // Keeping to the banks can lengthen a gap; pull it back in if it did.
    const d = Math.hypot(x - prev.x, z - prev.z)
    if (d > most) {
      x = prev.x + ((x - prev.x) * most) / d
      z = prev.z + ((z - prev.z) * most) / d
    }
    leaves.push({
      n,
      x,
      z,
      r,
      kind,
      sway,
      rate: 0.6 + roll() * 0.5 + (n > 25 ? 0.01 * (n - 25) : 0),
      phase: roll() * Math.PI * 2,
      spin: kind === 'log' ? (roll() < 0.5 ? -1 : 1) * (0.12 + roll() * 0.1) : 0,
      pond,
    })
  }
  return leaves
}

/** Where a leaf is at time `t` (seconds into the round), and which way a log points. */
export function leafAt(l: Leaf, t: number): { x: number; z: number; angle: number } {
  const s = Math.sin(l.rate * t + l.phase)
  return {
    x: l.x + l.sway * 0.4 * Math.cos(l.rate * 0.7 * t + l.phase),
    z: l.z + l.sway * s,
    angle: l.spin * t + l.phase,
  }
}

/** How far a leaf can be from its rest point, per unit of `sway` (z, and 0.4 of it across). */
export const SWAY_REACH = Math.hypot(1, 0.4)

/** The farthest two neighbours can ever be apart, sway included. */
export function worstGap(a: Leaf, b: Leaf): number {
  return Math.hypot(b.x - a.x, b.z - a.z) + SWAY_REACH * (a.sway + b.sway)
}
