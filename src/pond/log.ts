import { downAt, metreAt, outAt } from './far.ts'
import { livesAt, slantAt } from './depth.ts'
import { SLANT } from './hand.ts'

/**
 * The log. Nothing holds it: it is somewhere on the pond when you come, and
 * goes where the water and the wind take it, a hand's width a second, slowly
 * coming round as it goes. It goes round what grows there, as the water does.
 * Out at the side it is gone for a while, and then another comes in, or the
 * same one: who can tell.
 *
 * A hand, a wave or a stone sends it off a little; the water takes that back
 * out of it in a few seconds, and it goes on from where it has got to.
 *
 * In metres on the pond (`far.ts`). Pure, for `log.test.ts`.
 */

/** What is in its way: a circle on the water, px on the screen as it is seen there. */
export interface Round {
  x: number
  y: number
  r: number
}

/** Half as long as it is drawn, px at the front of the pond. */
export const HALF_LOG = 74
/** How far down the water it keeps. */
export const KEEPS = [0.34, 0.86] as const
/** As fast as the wind drives it, and as the water wanders, m/s. */
const DRIVE = 0.2
const WANDER = 0.09
/** What is in the way turns it aside this hard, m/s, from this far off, px at the front; and it is this thick. */
const ASIDE = 1.1
const SHY = 30
const THICK = 15
/** How long the water takes to have it at its own speed again, seconds. */
const LAG = 2.4
/** Nothing sends it off faster than this, m/s. */
const FASTEST = 1.3
/** It does not come right round: it is painted from one side. */
const ROUND = 0.5

export class Log {
  /** Metres right of the pond's middle, and out from whoever looks. */
  x = 0
  out = 60
  vx = 0
  vo = 0
  /** How far it has come round, radians, and how fast. */
  yaw = 0
  private spin = 0
  private t = 0
  /** Seconds until it comes in again; 0: it is here. */
  away = 0
  private placed = false
  private readonly r: () => number
  private readonly beat: number[]

  constructor(r: () => number) {
    this.r = r
    this.beat = [0, 1, 2, 3].map(() => r() * 6.28)
  }

  /** Where it is on the screen: px, how big, and how it leans there. */
  at(width: number, horizon: number) {
    if (!this.placed) return { x: -999, y: horizon * 0.4, d: 0.6, lean: 0, long: 1 }
    const d = downAt(this.out, horizon)
    // Far out the water is seen flatter, and so is how it lies on it.
    const slant = slantAt(d)
    return { x: width / 2 + this.x * metreAt(d), y: horizon * (1 - d), d, lean: Math.atan(Math.tan(this.yaw) * slant), long: Math.hypot(Math.cos(this.yaw), Math.sin(this.yaw) * slant) }
  }

  /** Somewhere on the pond with nothing near it. */
  place(width: number, horizon: number, round: readonly Round[]) {
    let most = -Infinity
    for (let i = 0; i < 40; i += 1) {
      const d = KEEPS[0] + 0.05 + (KEEPS[1] - KEEPS[0] - 0.12) * this.r()
      const x = width * (0.14 + 0.72 * this.r())
      const clear = Math.min(200, ...round.map((o) => Math.hypot(x - o.x, (horizon * (1 - d) - o.y) / SLANT) - o.r)) + 20 * this.r()
      if (clear <= most) continue
      most = clear
      this.x = (x - width / 2) / metreAt(d)
      this.out = outAt(d, horizon)
    }
    this.placed = true
    this.away = 0
    this.vx = this.vo = 0
    this.yaw = (this.r() - 0.5) * ROUND
  }

  /** `wind` is which way it blows and how hard, about -1.3..1.3. */
  step(dt: number, wind: number, width: number, horizon: number, round: readonly Round[]) {
    if (!this.placed) this.place(width, horizon, round)
    this.t += dt
    if (this.away > 0) {
      this.away -= dt
      if (this.away <= 0) this.enter(wind, width, horizon)
      return
    }
    const { t, beat } = this
    const p = this.at(width, horizon)
    const size = livesAt(p.d)
    // The wind sets it going, and the water turns it this way and that.
    let wx = DRIVE * wind + WANDER * (Math.sin(t * 0.041 + beat[0]) + 0.6 * Math.sin(t * 0.017 + beat[1]))
    let wo = WANDER * 1.6 * (Math.sin(t * 0.029 + beat[2]) + 0.6 * Math.sin(t * 0.013 + beat[3]))
    const against: [number, number][] = []
    for (const o of round) {
      // From the nearest of it, which may well be an end.
      const half = HALF_LOG * size
      const along = Math.max(-half, Math.min(half, (o.x - p.x) * Math.cos(this.yaw) + ((o.y - p.y) / SLANT) * Math.sin(this.yaw)))
      const dx = p.x + along * Math.cos(this.yaw) - o.x
      const dy = (p.y - o.y) / SLANT + along * Math.sin(this.yaw)
      const far = Math.hypot(dx, dy) || 1
      const touch = o.r + THICK * size
      const reach = touch + SHY * size
      if (far >= reach) continue
      const k = ASIDE * Math.min(1, (reach - far) / (SHY * size))
      wx += (k * dx) / far
      wo += (k * dy) / far
      if (far < touch) against.push([dx / far, dy / far])
    }
    if (p.d > KEEPS[1]) wo += 0.4 * Math.min(1, (p.d - KEEPS[1]) * 12)
    if (p.d < KEEPS[0]) wo -= 0.4 * Math.min(1, (KEEPS[0] - p.d) * 12)
    const k = Math.min(1, dt / LAG)
    this.vx += (wx - this.vx) * k
    this.vo += (wo - this.vo) * k
    // Wood against stone: it goes no further that way.
    for (const [nx, no] of against) {
      const into = this.vx * nx + this.vo * no
      if (into >= 0) continue
      this.vx -= into * nx
      this.vo -= into * no
    }
    this.x += this.vx * dt
    this.out += this.vo * dt
    const turn = ROUND * 0.7 * Math.sin(t * 0.037 + beat[1])
    this.spin += ((turn - this.yaw) * 0.05 - this.spin * 0.5) * dt
    this.yaw = Math.max(-ROUND, Math.min(ROUND, this.yaw + this.spin * dt))
    const room = HALF_LOG * 1.3
    if (p.x < -room || p.x > width + room) this.away = 14 + 30 * this.r()
  }

  /** In again, from the side the wind comes from. */
  private enter(wind: number, width: number, horizon: number) {
    this.away = 0
    const from = Math.abs(wind) > 0.15 ? -Math.sign(wind) : this.r() < 0.5 ? -1 : 1
    const d = KEEPS[0] + 0.06 + (KEEPS[1] - KEEPS[0] - 0.2) * this.r()
    this.out = outAt(d, horizon)
    this.x = (from * (width / 2 + HALF_LOG * 1.2)) / metreAt(d)
    // The water that brings it is on its way in, whatever the wind does next.
    this.vx = -from * 0.5
    this.vo = 0
  }

  /** Sent off: m/s across and out; `end` is how far along it that was, -1..1. */
  shove(vx: number, vo: number, end = 0) {
    this.vx += vx
    this.vo += vo
    const v = Math.hypot(this.vx, this.vo)
    if (v > FASTEST) {
      this.vx *= FASTEST / v
      this.vo *= FASTEST / v
    }
    this.spin += Math.max(-0.5, Math.min(0.5, end * vo * 0.8))
  }
}

/** How thick it is, units of its picture; how much of that is under water with nobody on it, and with a turtle. */
export const LOG_THICK = 27
export const DRAUGHT = { bare: 1 / 3, laden: 0.53 } as const
/** With a turtle this many units off its middle that end goes down so far, radians a unit. */
const TIP = 0.0042
const BOB = 4.6
const EASE = 0.2

/** How a log lies in the water: a third of it under, more with something on it, and that end lowest. Set down on it, or let go, it bobs. */
export class Buoy {
  /** Units under water. */
  deep = LOG_THICK * DRAUGHT.bare
  /** Radians, + with its right end up. */
  tip = 0
  private v = 0
  private w = 0
  private load = 0
  private at = 0

  /** So much weight, 0..1, so many units right of its middle. */
  bear(load: number, at: number) {
    this.load = load
    this.at = at
  }

  private get to(): [number, number] {
    return [LOG_THICK * (DRAUGHT.bare + (DRAUGHT.laden - DRAUGHT.bare) * this.load), -this.at * TIP * this.load]
  }

  /** As it will lie once it is still. */
  rest() {
    ;[this.deep, this.tip] = this.to
    this.v = this.w = 0
  }

  step(dt: number) {
    const [deep, tip] = this.to
    for (let left = Math.min(dt, 0.05); left > 1e-6; ) {
      const h = Math.min(left, 1 / 120)
      left -= h
      this.v += ((deep - this.deep) * BOB ** 2 - this.v * 2 * EASE * BOB) * h
      this.w += ((tip - this.tip) * (BOB * 1.3) ** 2 - this.w * 2 * EASE * BOB * 1.3) * h
      this.deep += this.v * h
      this.tip += this.w * h
    }
  }
}
