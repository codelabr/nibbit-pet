/**
 * The turn from the pond to the canal, and back (UX "Nhảy lá"). The canal
 * leaves the pond at the right-hand shore, small and far off; somebody going
 * there turns to the right until it lies ahead, and goes up to it and in
 * between its banks, with the frog on its own leaf before them all the way.
 * Pure, for `turn.test.ts`.
 */

import { PERSPECTIVE, type View } from './tiers.ts'

export const TURN_S = 4.4
/** With reduced motion: out, and in again. */
export const FADE_S = 0.6
/** Where the canal is from the pond: across the screen, and how far off its first leaf lies, in the river's units. */
export const REST = { x: 0.88, back: 17 }
/** Where its banks begin. */
export const MOUTH = -1.3
/** How far the far bank goes across while the pond goes by, as a share of the screen: as far as the canal does. */
export const SWEEP = REST.x - 0.5

const ease = (u: number) => {
  const t = Math.min(1, Math.max(0, u))
  return t * t * t * (t * (6 * t - 15) + 10)
}

/** How the canal is looked at on a screen of this size: the frog's row is about a third of the way up it. */
export const viewOf = (width: number, height: number, horizon: number, unit: number): View => ({
  cx: width * 0.5,
  row: Math.max(80, horizon - height / 3),
  unit,
})

export class Turn {
  /** 0 the pond, 1 the canal, all the way through. */
  private u = 0
  private to = 0
  private readonly calm: boolean

  constructor(calm = false) {
    this.calm = calm
  }

  go(to: 0 | 1) {
    this.to = to
  }

  /** Straight there. */
  set(to: 0 | 1) {
    this.u = this.to = to
  }

  get moving() {
    return this.u !== this.to
  }

  step(dt: number) {
    const by = dt / (this.calm ? FADE_S : TURN_S)
    this.u = this.to > this.u ? Math.min(this.to, this.u + by) : Math.max(this.to, this.u - by)
  }

  private at(from: number, to: number) {
    return this.calm ? (this.u < 0.5 ? 0 : 1) : ease((this.u - from) / (to - from))
  }

  /** How far round they have turned, 0..1. */
  get pan() {
    return this.at(0, 0.66)
  }

  /** How far the frog's leaf has gone from its place in the pond to the head of the canal, 0..1. */
  get ride() {
    return this.at(0.04, 0.8)
  }

  /** How far off the canal still is, in the river's units. It grows as evenly as something walked up to does. */
  get back() {
    const g = this.at(0.2, 1)
    return (Math.exp(Math.log(1 + PERSPECTIVE * REST.back) * (1 - g)) - 1) / PERSPECTIVE
  }

  /** With reduced motion, how much of the picture is gone. */
  get veil() {
    return this.calm && this.moving ? 1 - Math.abs(2 * this.u - 1) : 0
  }
}
