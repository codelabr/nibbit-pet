import { type Float, riseAt } from './swell.ts'

/**
 * How the leaf gives. A lily pad is a sheet, thin and wet and held up by the
 * water everywhere at once; moved as one rigid piece it is a wooden board, and
 * looked it. So the leaf floats as a plane (`floatOn`) and this is what it does
 * besides, at every point of it:
 *
 * - it follows the water where the water is not flat, most at the rim, where
 *   nothing holds it;
 * - it dishes under the frog. The weight presses the middle down and the rim
 *   stays up on the water, and on a landing the rim is a moment late;
 * - it has never been quite flat to begin with: the rim lifts here and dips
 *   there, and that wanders;
 * - a landing or a kick runs out through it as a wave, and dies.
 *
 * The middle never moves here — the frog stands on it, and its height is the
 * pad's own (`surfaceY`). Heights are pixels on screen, like the swell's.
 */

/** How much of the water's own shape the sheet takes: nearly all, but it has a skin. */
const SOFT = 0.9
/** Of the depth the middle is pressed, how much the rim stays behind. */
const DISH = 0.9
/** How late the rim is, seconds. */
const LATE = 0.02
/** A landing's wave: how high at the rim, how fast it beats, how soon it is gone. */
const SHAKE = 3.2
const BEAT = 13
const FADE = 2.6

export class Flex {
  private t = 0
  private plane: Float = { bob: 0, roll: 0, pitch: 0 }
  private dish = 0
  private age = 99
  private amp = 0
  private readonly r: number
  private readonly calm: boolean

  constructor(r: number, calm: boolean) {
    this.r = r
    this.calm = calm
  }

  /** `sink` is how far the middle is pressed down (negative) and `sinkV` how fast it is going. */
  step(dt: number, t: number, plane: Float, sink: number, sinkV: number) {
    this.age += dt
    this.t = this.calm ? 0 : t
    this.plane = plane
    this.dish = Math.max(-5, Math.min(7, -DISH * sink - LATE * sinkV))
  }

  /** Something landed or kicked off, 0..1. */
  hit(strength: number) {
    if (this.calm) return
    // On top of what is left of the last one.
    this.amp = Math.min(1.2, strength + this.amp * Math.exp(-FADE * this.age))
    this.age = 0
  }

  /** How far the leaf stands off its own plane at (u, v), px on screen. */
  at(u: number, v: number): number {
    const q = Math.hypot(u, v) / this.r
    if (q === 0) return 0
    const { t, plane } = this
    let h = this.dish * q * q
    const a = Math.atan2(v, u)
    h += q ** 3 * (1.3 * Math.sin(3 * a + 0.7 + 0.5 * Math.sin(t * 0.5)) + 0.5 * Math.sin(5 * a - 1.1 + 0.5 * Math.sin(t * 0.37 + 1)))
    if (this.calm) return h
    h += SOFT * Math.min(1, q) * (riseAt(u, v, t) - plane.bob - plane.roll * u - plane.pitch * v)
    if (this.age < 3) {
      // It starts under the feet and reaches the rim a sixth of a second later.
      const s = this.age - 0.16 * q
      if (s > 0) h += SHAKE * this.amp * q * Math.exp(-FADE * s) * Math.sin(BEAT * s)
    }
    return h
  }
}
