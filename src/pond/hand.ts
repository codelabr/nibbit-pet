/**
 * The pointer as a hand in the big pond (UX "Chạm vào ao"): its strokes, how
 * long it has been resting, the wake it leaves, and who it has bothered.
 *
 * Pure, in world pixels with y up. What a stroke does to a stem or a leaf is
 * `pet/touch.ts`'s; this is the hand itself.
 */

import type { GuestKind } from '../pet/guestArt.ts'
import type { Sample } from '../pet/touch.ts'

/** The water is seen at a slant: a step towards you shows as this much of one down the screen. */
export const SLANT = 0.32

export interface Stroke {
  a: Sample
  b: Sample
  vx: number
  vy: number
  /** Along the screen, px a second. */
  speed: number
}

/** Moved less than this and it has not moved: no hand is perfectly still. */
export const STILL_PX = 4
/** Rested this long on the water, and something small comes to look. */
export const CURIOUS_S = 3

export class Hand {
  private last: Sample | null = null
  private anchor: Sample | null = null

  /** The pointer is here now. The stroke since the last time, if it was one. */
  move(x: number, y: number, t: number): Stroke | null {
    const b = { x, y, t }
    const a = this.last
    this.last = b
    if (!this.anchor || Math.hypot(x - this.anchor.x, y - this.anchor.y) >= STILL_PX) this.anchor = b
    if (!a) return null
    const dt = t - a.t
    // A gap this long is not a stroke, it is the pointer coming back.
    if (dt <= 0 || dt > 0.25) return null
    const vx = (x - a.x) / dt
    const vy = (y - a.y) / dt
    return { a, b, vx, vy, speed: Math.hypot(vx, vy) }
  }

  /** It has left the pond. */
  lift() {
    this.last = null
    this.anchor = null
  }

  /** Where it rests and for how long, seconds. */
  rest(t: number): { x: number; y: number; for: number } | null {
    return this.anchor ? { x: this.anchor.x, y: this.anchor.y, for: t - this.anchor.t } : null
  }
}

/** Slower than this a hand slips through the water without a wake, px a second. */
export const WAKE_FROM = 160
/** How long the wake lasts behind it, seconds. */
export const WAKE_LIFE = 1.5
/** Points along the wake: enough for its life at one every `WAKE_STEP`. */
export const WAKE_POINTS = 24
const WAKE_STEP = 0.065

export interface WakePoint extends Sample {
  /** 0..1, how hard the hand was going from the point before to this one; 0 joins nothing. */
  w: number
}

/**
 * The path a hand took, as the last few points of it. The V is not stored: a
 * ring spreads from everywhere the hand has been, and what those rings add up
 * to is two arms trailing from its tip, which the water works out for itself
 * from where the path is and how long ago (`backdrop.ts`).
 */
export class Trail {
  readonly points: WakePoint[] = []
  private broken = true

  add(s: Stroke) {
    if (s.speed < WAKE_FROM) {
      this.broken = true
      return
    }
    const w = Math.min(1, 0.25 + (s.speed - WAKE_FROM) / 1100)
    // Broken off, or so long ago that all of it has died away.
    if (this.broken || !this.points.length) this.points.push({ ...s.a, w: 0 })
    this.broken = false
    const tip = this.points.at(-1)!
    const before = this.points.at(-2)
    // The tip follows the hand until it is a step away from the point before.
    if (tip.w > 0 && before && tip.t - before.t < WAKE_STEP) Object.assign(tip, s.b, { w: Math.max(tip.w, w) })
    else this.points.push({ ...s.b, w })
    while (this.points.length > WAKE_POINTS) this.points.shift()
    // The oldest point joins to nothing, whatever it once joined to.
    this.points[0].w = 0
  }

  cut() {
    this.broken = true
  }

  /** Forgets what has died away. */
  age(t: number) {
    while (this.points.length && t - (this.points[1] ?? this.points[0]).t > WAKE_LIFE) this.points.shift()
    if (this.points.length) this.points[0].w = 0
  }
}

/** Bothered this often in this long, and it leaves the screen: as the frog does when poked. */
export const ENOUGH = 4
export const ENOUGH_S = 6

export class Patience {
  private times: number[] = []

  /** It was touched. True when that was once too often. */
  bother(t: number): boolean {
    this.times = this.times.filter((u) => t - u < ENOUGH_S)
    this.times.push(t)
    if (this.times.length < ENOUGH) return false
    this.times = []
    return true
  }
}

/** The guests with any curiosity in them; the turtle, the kingfisher and the heron have none, and a snail is in no hurry. */
const CURIOUS: readonly GuestKind[] = ['dragonfly', 'butterfly', 'fish', 'tadpole', 'firefly']

export interface Neighbour {
  id: number
  kind: GuestKind
  x: number
  y: number
  /** Not busy running away, or away altogether. */
  free: boolean
}

/** Which one comes to a hand resting at (x, y): one only, the nearest. A firefly only comes to look after dark. */
export function whoComes(guests: readonly Neighbour[], x: number, y: number, night: number): number | null {
  let best: number | null = null
  let near = Infinity
  for (const g of guests) {
    if (!g.free || !CURIOUS.includes(g.kind)) continue
    if (g.kind === 'firefly' && night < 0.5) continue
    const d = Math.hypot(g.x - x, g.y - y)
    if (d >= near) continue
    near = d
    best = g.id
  }
  return best
}
