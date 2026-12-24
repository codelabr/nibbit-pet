/**
 * The wind over a pond (architecture §"Gió"): a breeze that is always there,
 * very light and never even, plus gusts that **travel** across the pond, so
 * the clump on the windward side bends first and the one on the far side a
 * moment later. That travel is the detail that makes wind look like wind.
 *
 * Pure: a field holds its own gusts and its own random stream, and every
 * answer is a function of the time it is asked about. No clock is read here;
 * whoever owns the frame loop passes `t` in seconds. That is what lets "the
 * corner never leans more than 2° while nobody is looking" be a test rather
 * than a hope.
 *
 * The value is an **angle in radians**: how far a plant that catches the wind
 * with a factor of 1 (an open bloom) would lean if it followed the wind
 * exactly. `sway.ts` turns it into a spring's target.
 */

export type WindKind = 'calm' | 'breezy' | 'gusty'

export interface WindOptions {
  seed: number
  /** The day's wind; the big pond takes it from `weather.ts`, the corner from the same seed. */
  kind: WindKind
  /** Which way the day's wind blows across the screen: +1 left to right. */
  dir: 1 | -1
  /** The corner pond is a breeze and nothing else unless asked; the big pond schedules its own gusts. */
  mode: 'corner' | 'pond'
  /** The x range the gusts cross, in pixels: they enter at the windward edge. */
  span: [number, number]
  /** "Reduce motion": the big pond keeps the breeze at half; the corner does not sway at all (its caller's job). */
  reduced?: boolean
}

/** How a day of each kind behaves. Angles in radians, times in seconds. */
const DAYS: Record<WindKind, { base: number; gust: number; every: [number, number] }> = {
  calm: { base: 0.6, gust: 0.045, every: [45, 100] },
  breezy: { base: 1, gust: 0.075, every: [14, 32] },
  gusty: { base: 1.5, gust: 0.11, every: [6, 15] },
}

/**
 * The corner's breeze at its strongest, for a bloom. A standing leaf catches
 * 1.5 times this and its springs overshoot a little, and the whole of it must
 * stay under 2° (0.035 rad): this is the number that test leans on. Measured
 * over 200 seeds of ten minutes each, the worst lean in the corner is 1.67°.
 */
export const CORNER_BREEZE = 0.013

/** The big pond's breeze on a breezy day. */
const POND_BREEZE = 0.03

/** How fast a gust crosses the water, px/s. */
export const GUST_SPEED = 170

/** The corner takes one gust at a time, and not two within this many seconds. */
export const CORNER_COOLDOWN = 20

const RISE = 0.5

interface Gust {
  /** When it reaches the windward edge. */
  at: number
  strength: number
  hold: number
  /** Its own little flutter, so no two gusts are the same shape. */
  flutter: number
  phase: number
}

/** A seeded stream, 32 bits of state (mulberry32). */
export function stream(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Wind {
  readonly options: WindOptions
  private rand: () => number
  private gusts: Gust[] = []
  private lastGust = -Infinity
  private nextGust: number
  /** Phases for the breeze, so two ponds on two days do not sway alike. */
  private phases: number[]
  /** Knots of the slow noise the breeze is multiplied by, one every `KNOT` seconds. */
  private knots: number[] = []

  constructor(options: WindOptions) {
    this.options = options
    this.rand = stream(options.seed)
    this.phases = [0, 1, 2, 3].map(() => this.rand() * Math.PI * 2)
    this.nextGust = options.mode === 'pond' ? this.wait(0) : Infinity
  }

  /** The breeze's size here: corner, pond, and the day's kind. */
  private get breeze(): number {
    const { mode, kind, reduced } = this.options
    if (mode === 'corner') return CORNER_BREEZE
    return POND_BREEZE * DAYS[kind].base * (reduced ? 0.5 : 1)
  }

  private wait(from: number): number {
    const [lo, hi] = DAYS[this.options.kind].every
    return from + lo + (hi - lo) * this.rand()
  }

  /**
   * The slow noise, 0.45..1, as a smooth curve through random knots. It is
   * what keeps the breeze from settling into a rhythm: the three waves under
   * it are fixed, and this bends their sum by a different amount each time
   * round. Knots are made on demand, so the field can be asked about any time.
   */
  private swell(t: number): number {
    const KNOT = 7
    const i = Math.max(0, Math.floor(t / KNOT))
    while (this.knots.length < i + 2) this.knots.push(0.45 + 0.55 * this.rand())
    const f = t / KNOT - i
    const s = f * f * (3 - 2 * f)
    return this.knots[i] + (this.knots[i + 1] - this.knots[i]) * s
  }

  /**
   * The breeze at x: three waves at periods that share no common beat (5.0,
   * 3.1 and 7.3 seconds), the longest carrying most of the weight, so one
   * sway takes 4–6 seconds. Each is shifted along x, so neighbours are never
   * in step and the shift reads as a slow wave moving downwind.
   */
  breezeAt(x: number, t: number): number {
    const p = this.phases
    const d = this.options.dir
    const k = (2 * Math.PI) / 900
    const w =
      0.55 * Math.sin((2 * Math.PI * t) / 5.0 - d * k * x + p[0]) +
      0.27 * Math.sin((2 * Math.PI * t) / 3.1 - d * 1.7 * k * x + p[1]) +
      0.18 * Math.sin((2 * Math.PI * t) / 7.3 + p[2])
    return this.breeze * this.swell(t) * w
  }

  /** How long after reaching the windward edge a gust reaches x. */
  delayAt(x: number): number {
    const [x0, x1] = this.options.span
    return Math.max(0, this.options.dir > 0 ? x - x0 : x1 - x) / GUST_SPEED
  }

  /** The gusts at x: up in half a second, held, then let go slowly. Signed with the day's direction. */
  gustAt(x: number, t: number): number {
    if (!this.gusts.length) return 0
    const delay = this.delayAt(x)
    let sum = 0
    for (const g of this.gusts) {
      const tau = t - g.at - delay
      if (tau <= 0) continue
      let shape: number
      if (tau < RISE) {
        const f = tau / RISE
        shape = f * f * (3 - 2 * f)
      } else if (tau < RISE + g.hold) shape = 1
      else shape = Math.exp(-(tau - RISE - g.hold) / 0.9)
      sum += g.strength * shape * (1 + 0.14 * Math.sin(2 * Math.PI * g.flutter * tau + g.phase))
    }
    return this.options.dir * sum
  }

  /** The whole wind at x and t. */
  at(x: number, t: number): number {
    return this.breezeAt(x, t) + this.gustAt(x, t)
  }

  /**
   * The same, for what stands in it the whole day: it blows the day's way and
   * comes and goes in strength, and only a gust is much of it.
   */
  along(x: number, t: number): number {
    return this.options.dir * this.breeze * 0.7 * this.swell(t + 40) + 0.55 * this.breezeAt(x, t) + this.gustAt(x, t)
  }

  /** Is a gust still crossing the pond? The water's dark streak needs to know where. */
  gusting(t: number): boolean {
    return this.gusts.length > 0 && t >= this.gusts[0].at
  }

  /** Where each gust's front is at t, for the dark streak on the water (big pond). */
  fronts(t: number): number[] {
    const [x0, x1] = this.options.span
    return this.gusts
      .filter((g) => t >= g.at)
      .map((g) => (this.options.dir > 0 ? x0 + (t - g.at) * GUST_SPEED : x1 - (t - g.at) * GUST_SPEED))
  }

  /**
   * Blows one gust. The corner calls this when somebody is looking — the
   * pointer came near, or a reward is being played — and it refuses when it
   * is quiet (a meeting, a presentation, full screen) and when the last gust
   * was under `CORNER_COOLDOWN` seconds ago. Returns whether it blew.
   */
  gust(t: number, quiet = false): boolean {
    if (quiet || this.options.reduced) return false
    if (this.options.mode === 'corner' && t - this.lastGust < CORNER_COOLDOWN) return false
    const day = DAYS[this.options.kind]
    // The corner's gust is a clear one whatever the day: it is a show for
    // somebody watching, not weather.
    const size = this.options.mode === 'corner' ? DAYS.breezy.gust : day.gust
    this.gusts.push({
      at: t,
      strength: size * (0.75 + 0.5 * this.rand()),
      hold: 0.7 + 1.1 * this.rand(),
      flutter: 1.1 + 0.6 * this.rand(),
      phase: this.rand() * Math.PI * 2,
    })
    this.lastGust = t
    return true
  }

  /**
   * Moves the field on to t: the big pond's own gusts are blown when they are
   * due, and gusts that have left the far edge and died away are dropped.
   * Call it once a frame before asking `at`.
   */
  advance(t: number, quiet = false) {
    if (this.options.mode === 'pond' && t >= this.nextGust) {
      if (!this.options.reduced && !quiet) this.gust(t)
      this.nextGust = this.wait(t)
    }
    const [x0, x1] = this.options.span
    const cross = (x1 - x0) / GUST_SPEED
    this.gusts = this.gusts.filter((g) => t - g.at - cross < RISE + g.hold + 6)
  }
}
