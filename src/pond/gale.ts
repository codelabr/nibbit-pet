/**
 * How what grows on the canal's banks takes the wind (24/12/2026). A plant is
 * a mass on a spring: the wind pushes it, it gets there late, goes a little
 * past and comes back, and how fast is the plant's own affair — grass at once
 * and often, a tree slowly and hardly at all. So the wind itself is not what
 * the banks are moved by, but what four kinds of plant have made of it.
 *
 * The wind comes up the canal: what is further off gets a moment later what
 * the near ones have had already. So the last seconds are kept, and each plant
 * looks up its own moment (`canal.ts`, in the shader).
 *
 * Leans are shares of a plant's height, at its top. Pure.
 */

export type Build = 'grass' | 'herb' | 'cane' | 'tree'
export const BUILDS: Build[] = ['grass', 'herb', 'cane', 'tree']

/** `hz` its own beat; `damp` how soon it is still again; `lean` how far a gale has it over, and never further; `light` how soon it gets there. */
export const SPRINGS: Record<Build, { hz: number; damp: number; lean: number; light: number }> = {
  grass: { hz: 1.15, damp: 0.34, lean: 0.17, light: 0.75 },
  herb: { hz: 0.85, damp: 0.27, lean: 0.085, light: 0.36 },
  cane: { hz: 0.42, damp: 0.2, lean: 0.05, light: 0.21 },
  tree: { hz: 0.27, damp: 0.24, lean: 0.016, light: 0.065 },
}

/** Moments kept, how many a second. */
export const KEPT = 256
export const RATE = 20
const SUB = 3

/** Where the wind would hold it: more wind is less more, as it lies down in it. */
export const heldAt = (b: Build, wind: number) => SPRINGS[b].lean * Math.tanh((SPRINGS[b].light * wind) / SPRINGS[b].lean)

export class Gale {
  /** Four builds a moment, a ring of them. */
  readonly past = new Float32Array(KEPT * 4)
  /** Moments since the start: the newest is at `head % KEPT`. */
  head = 0
  private x = [0, 0, 0, 0]
  private v = [0, 0, 0, 0]
  private owed = 0

  /** How far it is past the newest moment, in moments: for the shader to go smoothly between two. */
  get part() {
    return this.owed * RATE
  }

  step(dt: number, wind: number) {
    // A window that was hidden for an hour has missed nothing.
    this.owed += Math.min(0.25, Math.max(0, dt))
    while (this.owed >= 1 / RATE) {
      this.owed -= 1 / RATE
      const h = 1 / RATE / SUB
      BUILDS.forEach((b, i) => {
        const w = 2 * Math.PI * SPRINGS[b].hz
        const to = heldAt(b, wind)
        for (let k = 0; k < SUB; k += 1) {
          this.v[i] += (w * w * (to - this.x[i]) - 2 * SPRINGS[b].damp * w * this.v[i]) * h
          this.x[i] += this.v[i] * h
        }
      })
      this.head += 1
      this.past.set(this.x, (this.head % KEPT) * 4)
    }
  }

  /** What a build did `ago` seconds ago; the shader does the same. */
  at(b: Build, ago: number): number {
    const back = Math.min(KEPT - 3, Math.max(1, ago * RATE - this.part + 1))
    const k = Math.floor(back)
    const one = (n: number) => this.past[((((this.head - n) % KEPT) + KEPT) % KEPT) * 4 + BUILDS.indexOf(b)]
    return one(k) + (one(k + 1) - one(k)) * (back - k)
  }
}
