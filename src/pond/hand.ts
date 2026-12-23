/**
 * The pointer as a hand in the big pond (UX "Chạm vào ao"): its strokes, how
 * long it has been resting, and who it has bothered.
 *
 * Pure, in world pixels with y up. What a stroke does to a stem or a leaf is
 * `pet/touch.ts`'s and what it does to the water is `water.ts`'s; this is the
 * hand itself.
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
