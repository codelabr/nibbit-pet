import { dice } from './weather.ts'

/**
 * Grass that comes by itself, with the years: a blade or two at the foot of a
 * stepping stone in the pond's first summer, tufts of it round most of them
 * some years on, along the edge of the willow's hump and along the near bank.
 * Nobody sowed it. Like the rest of the bank (`age.ts`) it is worked out from
 * how old the pond is, for today and for any day that is looked back at.
 *
 * Pure.
 */

export interface Tuft {
  /** From the middle of what it grows by, in units of that thing's drawing, y down. */
  x: number
  y: number
  variant: number
  size: number
}
/** What a group of tufts grows by. */
export type By = 'stone' | 'hump' | 'near'

/** Pictures there are of it (`land.ts`); the last two are in seed. */
export const TUFTS = 6
/** How many there come to be, and by what year the last of them has begun. */
const MOST: Record<By, number> = { stone: 5, hump: 9, near: 4 }
const LAST = 9
/** Years to get about two thirds of the way. */
const SLOW = 1.3
/** It grows in steps this small: too small to see, and few enough to paint. */
const STEP = 0.12

/** Round a stone, but not before the middle of it: that is where feet go. */
const ROUND = [0.12, 0.88, -0.14, 1.14, -0.4, 1.4, 0.24, 0.76]

/** What grows by the `i`th thing of that sort, when the pond is `years` old. The furthest first. */
export function grassBy(by: By, i: number, years: number): Tuft[] {
  const r = dice(i * 97 + { stone: 11, hump: 5003, near: 9001 }[by])
  const out: Tuft[] = []
  // Some have less of it than others, for ever.
  const most = by === 'stone' ? 1 + Math.floor(r() * MOST.stone) : MOST[by]
  const turn = Math.floor(r() * ROUND.length)
  for (let k = 0; k < most; k += 1) {
    const [born, a, b, c, d] = [0.2 + (LAST * (k + r())) / MOST[by], r(), r(), r(), r()]
    const old = years - born
    if (old <= 0) continue
    const full = 0.62 + 0.5 * a
    const size = Math.max(STEP, Math.round((full * (0.3 + 0.7 * (1 - Math.exp(-old / SLOW)))) / STEP) * STEP)
    // In seed only when it has been there a while.
    const variant = old > 2 && b < 0.4 ? TUFTS - 2 + Math.floor(c * 2) : Math.floor(c * (TUFTS - 2))
    if (by === 'stone') {
      const at = (ROUND[(turn + k * 3) % ROUND.length] + 0.05 * (d - 0.5)) * Math.PI
      out.push({ x: 18.5 * Math.cos(at), y: 3 + 7.5 * Math.sin(at), variant, size: size * 0.72 })
    } else if (by === 'hump') {
      // Along the water's edge of it, both ends and before it.
      const at = (0.04 + (0.92 * (k + d)) / most) * Math.PI
      out.push({ x: 66 * Math.cos(at), y: 1 + 8 * Math.sin(at), variant, size: size * 0.8 })
    } else out.push({ x: (d - 0.5) * 54, y: -3 + 5 * b, variant, size: size * 1.15 })
  }
  return out.sort((p, q) => p.y - q.y)
}

/** Where on the near bank it stands: shares of the width, clear of the basket, of the words and of the frog's leaf. */
export const NEAR = [0.012, 0.075, 0.245, 0.3, 0.345, 0.66, 0.715, 0.775, 0.825] as const
