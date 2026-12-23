/**
 * The water in the corner: one swell, and what it does to a leaf lying on it
 * and to a lotus standing in it.
 *
 * It is one *surface*, `h(u, v, t)`, and everything is read off it: the leaf's
 * height, the way it tips, where the water stands on a stem, which way the
 * stem is pushed. Before, the leaf rose on one pair of sines, rolled on
 * another and pitched on a third, and the flowers had nothing; each looked
 * like movement and together they looked wrong, because water cannot tip a
 * thing one way while its own slope goes the other.
 *
 * Pure: the time comes in, in seconds. `u` and `v` are pixels on the water,
 * across and back (`waterAt` in `pad.ts`); heights are pixels on screen.
 */

interface Wave {
  /** Height, px on screen. */
  a: number
  /** Per pixel of water: 2π over the wave's length. */
  k: number
  /** Per second. */
  w: number
  /** Which way it runs: 0 is to the right, + is away from the viewer. */
  dir: number
  at: number
}

/**
 * Three, crossing, so that the leaf never returns to the same pose on a beat
 * you can count. The first two carry it. **Long**: nearly three leaves from crest to crest, because a wave shorter than a leaf cannot tip it, only
 * pass under it. The second is half the length and √2 as fast, which is how
 * water runs: ω² goes as k. The third is the short one that passes under, and
 * only a soft leaf shows it (`flex.ts`).
 */
const LONG = 0.0131
const SLOW = 1.15
const WAVES: Wave[] = [
  { a: 2.7, k: LONG, w: SLOW, dir: 0.35, at: 0.6 },
  { a: 1.1, k: LONG * 2, w: SLOW * Math.SQRT2, dir: -0.6, at: 2.3 },
  { a: 1.3, k: LONG * 3.8, w: SLOW * Math.sqrt(3.8), dir: 0.15, at: 4.1 },
]

/** The most the water can stand above or below its level, px. */
export const CREST = WAVES.reduce((sum, w) => sum + w.a, 0)

const phase = (w: Wave, u: number, v: number, t: number) =>
  w.k * (u * Math.cos(w.dir) + v * Math.sin(w.dir)) - w.w * t + w.at

export interface Water {
  /** How far the water stands above its level here, px on screen. */
  rise: number
  /**
   * The current at the surface, -1..1, + to the right. Under a crest water
   * goes the way the wave goes, under a trough it comes back: that is why it
   * is in step with the height and not with the slope.
   */
  current: number
}

export const STILL: Water = { rise: 0, current: 0 }

/** The height alone, for whoever asks at a thousand points a frame. */
export function riseAt(u: number, v: number, t: number): number {
  let rise = 0
  for (const w of WAVES) rise += w.a * Math.cos(phase(w, u, v, t))
  return rise
}

export function waterFlow(u: number, v: number, t: number): Water {
  let rise = 0
  let current = 0
  for (const w of WAVES) {
    const h = w.a * Math.cos(phase(w, u, v, t))
    rise += h
    current += (h * Math.cos(w.dir)) / CREST
  }
  return { rise, current }
}

export interface Float {
  /** The height of its middle, px on screen. */
  bob: number
  /** How it tips across: px of screen height per px to the right, + with the right side up. */
  roll: number
  /** How it tips front to back: the same per px away, + with the far side up. */
  pitch: number
}

/** J_n(x) by its series, for the small x a leaf has. */
function bessel(n: number, x: number): number {
  let term = 1
  for (let i = 1; i <= n; i += 1) term *= x / 2 / i
  let sum = term
  for (let m = 1; m < 16; m += 1) {
    term *= -(x * x) / 4 / (m * (m + n))
    sum += term
  }
  return sum
}

export const FLAT: Float = { bob: 0, roll: 0, pitch: 0 }

/**
 * A flat round leaf of radius `r` lying on that surface, at its origin. It is
 * stiff, so it takes the plane that fits the water under it: the mean height
 * and the mean slope over its disc, which come to Bessel functions. That is
 * why a short wave tips it less than it might. What the plane leaves over is
 * the bend in the leaf (`flex.ts`).
 */
export function floatOn(r: number, t: number): Float {
  const f = { bob: 0, roll: 0, pitch: 0 }
  for (const w of WAVES) {
    const p = phase(w, 0, 0, t)
    const x = w.k * r
    f.bob += w.a * Math.cos(p) * ((2 * bessel(1, x)) / x)
    const slope = -w.a * w.k * Math.sin(p) * ((8 * bessel(2, x)) / (x * x))
    f.roll += slope * Math.cos(w.dir)
    f.pitch += slope * Math.sin(w.dir)
  }
  return f
}

/**
 * How far below the surface the plants are rooted, px on screen. Not drawn —
 * it is under the water — but it is what they turn about.
 */
const MUD = 55
/** The current at its strongest: how far it tips the whole stem, and how much more it bends it. */
const TURN = 0.05
const LEAN = 0.018

export interface Ride {
  /** How far the stem has shifted where it comes out of the water, px. */
  x: number
  /** The whole plant turned, radians, three's way round (+ to the left). */
  turn: number
  /** Where the stem's spring settles, radians, the sway's way round (+ to the right). */
  lean: number
}

/**
 * What the current does to a lotus. **Not what the water does to the leaf**:
 * the leaf lies on it and goes up and down with it, and a lotus stands in it,
 * rooted in the mud, so it never rises or sinks — the water goes up and down
 * *on its stem* instead (`LotusMesh.wet`). It is pushed over from the root,
 * and pushed under the water only: above it there is nothing but air, so the
 * part you see is mostly carried over straight, and bends a little.
 */
export function ride(current: number): Ride {
  return { x: MUD * TURN * current, turn: -TURN * current, lean: LEAN * current }
}

/** A stem is springy and gives way after the push, seconds; `jitter` (0..1) is its own. */
export const lateBy = (jitter: number) => 0.12 + 0.25 * jitter
