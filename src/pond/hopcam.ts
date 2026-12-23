/**
 * Leaf Hop's camera (architecture §9, "Camera"). It stands still while the frog
 * is in the air — the eye needs something still to judge the landing against —
 * and after a landing it slides up to the new leaf in 0.4 seconds, easing out,
 * so the frog is back at its old place and size. Under reduced motion it fades
 * instead of sliding. A new round fades home in 0.3. Pure, for `hopcam.test.ts`.
 */

export const SLIDE_S = 0.4
export const FADE_S = 0.2
export const HOME_S = 0.3

const easeOut = (u: number) => 1 - (1 - u) ** 3

export class HopCam {
  /** The camera's depth now. */
  z = 0
  /** How much the scene is faded out, 0..1 (only during a fade). */
  veil = 0
  private from = 0
  private to = 0
  private t = 0
  private dur = 0
  private fading = false
  private readonly calm: boolean

  constructor(calm = false) {
    this.calm = calm
  }

  /** Landed on a leaf at depth `z`. */
  land(z: number) {
    this.move(z, this.calm ? FADE_S : SLIDE_S, this.calm)
  }

  /** A new round: back to the home leaf, by a quick fade rather than the long way. */
  home(z = 0) {
    this.move(z, HOME_S, true)
  }

  /** Straight there, no movement (a round that has not started). */
  set(z: number) {
    this.z = this.from = this.to = z
    this.t = this.dur = 0
    this.veil = 0
    this.fading = false
  }

  get moving() {
    return this.t < this.dur
  }

  step(dt: number) {
    if (this.t >= this.dur) return
    this.t = Math.min(this.dur, this.t + dt)
    const u = this.t / this.dur
    if (this.fading) {
      // Out, jump while hidden, back in.
      this.veil = 1 - Math.abs(2 * u - 1)
      this.z = u < 0.5 ? this.from : this.to
    } else {
      this.z = this.from + (this.to - this.from) * easeOut(u)
    }
    if (this.t >= this.dur) {
      this.z = this.to
      this.veil = 0
    }
  }

  private move(z: number, dur: number, fade: boolean) {
    this.from = this.z
    this.to = z
    this.t = 0
    this.dur = dur
    this.fading = fade
  }
}
