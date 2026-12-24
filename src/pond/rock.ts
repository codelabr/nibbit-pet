/**
 * Something that lies on the water and goes with it: a lotus leaf, a lily, a
 * log. A ring opening under it lifts first the side it comes from and then the
 * other, and leaves it bobbing for a moment. What it lies on is the sheet the
 * rings themselves are drawn from (`water.ts`), so it goes up when the wave is
 * there, and not a moment before.
 *
 * It is as wide as it is. A wave shorter than a leaf passes under without
 * lifting much of it, and one that is long carries the whole of it up; that
 * comes of asking the water at its middle and near its rim, and taking the mean.
 *
 * Pure. On the screen, px, y up.
 */

/** The height of the water at a place on the screen, about -1..1, and whether any of it moves. */
export interface Sea {
  readonly moving: boolean
  level: (x: number, y: number) => number
}

export const STILL_SEA: Sea = { moving: false, level: () => 0 }

/** How high a wave of height 1 is, px at the front of the pond. */
export const LIFT = 44
/** How far out from its middle the water is asked. */
const RIM = 0.62
/** Its own way of coming back: quick, and with a bob or two to it. */
const SPRING = 11
const DAMP = 0.24
/** No wave a finger makes stands a leaf on its edge. */
const STEEP = 0.26

export class Rock {
  /** How far its middle is lifted, and by how much more its right rim and its far rim, px. */
  lift = 0
  across = 0
  along = 0
  private v = [0, 0, 0]
  /** Whether it is anywhere but at rest. */
  busy = false

  /** Something has run into it: the side it was struck on goes up, px a second. */
  knock(across: number, along: number) {
    this.v[1] += across
    this.v[2] += along
    this.busy = true
  }

  /** `r` is half its width there, px; `slant` how flat a circle lies; `s` how big things are. */
  step(dt: number, sea: Sea, x: number, y: number, r: number, slant: number, s: number) {
    if (!sea.moving && !this.busy) return
    let to = [0, 0, 0]
    if (sea.moving) {
      const [dx, dy] = [r * RIM, r * RIM * slant]
      const [m, a, b, c, d] = [sea.level(x, y), sea.level(x - dx, y), sea.level(x + dx, y), sea.level(x, y - dy), sea.level(x, y + dy)]
      const k = LIFT * s
      const tip = (v: number) => Math.max(-STEEP * r, Math.min(STEEP * r, v * k))
      to = [((2 * m + a + b + c + d) / 6) * k, tip((b - a) / 2), tip((d - c) / 2)]
    }
    const now = [this.lift, this.across, this.along]
    let most = 0
    for (let left = Math.min(dt, 0.05); left > 1e-6; ) {
      const h = Math.min(left, 1 / 120)
      left -= h
      for (let i = 0; i < 3; i += 1) {
        this.v[i] += ((to[i] - now[i]) * SPRING ** 2 - this.v[i] * 2 * DAMP * SPRING) * h
        now[i] += this.v[i] * h
      }
    }
    for (let i = 0; i < 3; i += 1) most = Math.max(most, Math.abs(now[i]), Math.abs(this.v[i]) / SPRING)
    this.busy = sea.moving || most > 0.03
    if (!this.busy) {
      now.fill(0)
      this.v.fill(0)
    }
    ;[this.lift, this.across, this.along] = now
  }
}
