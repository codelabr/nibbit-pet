/**
 * Somebody fishing from a small boat, out at the far end of the pond: a
 * conical hat, a long rod, and mostly waiting: the rod is worked a little, the
 * float bobs, there is a look round and a stretch. Now and then it comes up,
 * the line is looked at, and it is cast again; now and then there is a fish on
 * it. After dark there is a lamp in the boat, and late at night the boat lies
 * at the bank with nobody in it.
 *
 * Metres with y up from the water, the boat's middle at 0, looking right. Pure.
 */

import { bar, fill, type P, type Put, smooth, type Tris } from './far.ts'
import { dice } from './weather.ts'

type Act = 'wait' | 'lift' | 'hold' | 'back' | 'cast'

const HULL = smooth([[-2.2, 0.56], [-1.5, 0.34], [0, 0.25], [1.5, 0.34], [2.3, 0.64], [1.9, 0.06], [1.2, -0.06], [-1.2, -0.06], [-1.9, 0.04]], 3)
const RIM = smooth([[-2.14, 0.54], [-1.5, 0.36], [0, 0.27], [1.5, 0.36], [2.24, 0.62], [1.5, 0.27], [0, 0.18], [-1.5, 0.27]], 3)
const BACK = smooth([[-0.92, 0.3], [-0.98, 0.6], [-0.86, 0.88], [-0.66, 0.88], [-0.6, 0.6], [-0.62, 0.3]], 3)
const LEG = smooth([[-0.9, 0.24], [-0.86, 0.42], [-0.4, 0.62], [-0.28, 0.56], [-0.2, 0.24], [-0.34, 0.24], [-0.46, 0.42]], 2)
const HAT: P[] = [[-1.0, 1.07], [-0.7, 1.32], [-0.4, 1.05], [-0.7, 1.02]]

const GRIP: P = [-0.36, 0.64]
const ROD = 3.4
/** The rod's angle while it waits, radians up from level. */
const REST = 0.5
/** How far out the float lies, from the boat's middle. */
const OUT = 5.4

export class Angler {
  private r: () => number
  act: Act = 'wait'
  /** Seconds into it, and how long it lasts. */
  t = 0
  long: number
  /** The rod, radians. */
  rod = REST
  /** What it was when this began. */
  private was = REST
  /** The end of the line, from the boat's middle. */
  float: P = [OUT, 0]
  private from: P = [OUT, 0]
  fish = false
  /** How far they lean, radians, back above 0; and where the head is turned, -1..1. */
  lean = 0
  look = 0
  private leanTo = 0
  private lookTo = 0
  private clock = 0
  /** Seconds to the next small thing: a twitch of the rod, a nibble, a look round. */
  private next = { twitch: 2, nibble: 4, look: 3 }
  private twitch = 0
  private nibble = 0

  constructor(seed: number) {
    this.r = dice(seed ^ 0x1f83d9ab)
    this.long = 6 + 8 * this.r()
  }

  tip(): P {
    return [GRIP[0] + Math.cos(this.rod) * ROD, GRIP[1] + Math.sin(this.rod) * ROD]
  }

  private go(act: Act, long: number) {
    this.act = act
    this.t = 0
    this.long = long
    this.was = this.rod
    this.from = this.float
  }

  /** Calls `plop` when something breaks the water, metres from the boat's middle. */
  step(dt: number, plop: (x: number, strength: number) => void) {
    this.t += dt
    this.clock += dt
    const u = Math.min(1, this.t / this.long)
    const ease = u * u * (3 - 2 * u)
    const to = (a: number, b: number) => a + (b - a) * ease
    const tip = this.tip()
    // The back goes with the rod; between times they look round and shift about.
    this.next.look -= dt
    if (this.next.look < 0) {
      this.next.look = 2.5 + 5 * this.r()
      this.lookTo = this.r() < 0.45 ? 0 : 2 * this.r() - 1
      this.leanTo = 0.26 * (this.r() - 0.6)
    }
    const pull = this.act === 'wait' ? this.leanTo : this.act === 'cast' ? -0.3 : 0.24
    this.lean += (pull + 0.025 * Math.sin(this.clock * 1.6) - this.lean) * Math.min(1, dt * (this.act === 'wait' ? 1.6 : 4))
    this.look += ((this.act === 'wait' ? this.lookTo : 0.2) - this.look) * Math.min(1, dt * 3)
    switch (this.act) {
      case 'wait':
        // It settles, and then only breathes.
        this.next.twitch -= dt
        if (this.next.twitch < 0) [this.next.twitch, this.twitch] = [3 + 5 * this.r(), 1]
        this.twitch = Math.max(0, this.twitch - dt / 1.1)
        this.next.nibble -= dt
        if (this.next.nibble < 0) {
          ;[this.next.nibble, this.nibble] = [4 + 7 * this.r(), 1]
          plop(OUT, 0.12)
        }
        this.nibble = Math.max(0, this.nibble - dt / 1.6)
        this.rod += (REST + 0.03 * Math.sin(this.clock * 0.8) + 0.2 * Math.sin(Math.PI * this.twitch) - this.rod) * Math.min(1, dt * 4)
        this.float = [OUT - 0.25 * Math.sin(Math.PI * this.twitch), 0.04 * Math.sin(this.clock * 2.1) - 0.16 * this.nibble * Math.abs(Math.sin(this.clock * 7))]
        if (u >= 1) {
          this.fish = this.r() < 0.3
          plop(OUT, this.fish ? 0.42 : 0.2)
          this.go('lift', this.fish ? 2.2 : 1.6)
        }
        break
      case 'lift':
        this.rod = to(this.was, 1.25)
        // In towards the boat, hanging from the tip by the end of it.
        this.float = [to(this.from[0], tip[0] + 0.1), to(0, tip[1] - 2.7)]
        if (u >= 1) this.go('hold', this.fish ? 5 + 3 * this.r() : 2 + 2 * this.r())
        break
      case 'hold': {
        this.rod += (1.2 - this.rod) * Math.min(1, dt * 2)
        const still = Math.exp(-this.t * 0.6)
        const a = 0.35 * still * Math.sin(this.t * 1.9)
        this.float = [tip[0] + 2.7 * Math.sin(a), tip[1] - 2.7 * Math.cos(a)]
        // Off the hook and into the boat.
        if (this.fish && u > 0.7) this.fish = false
        if (u >= 1) this.go('back', 0.7)
        break
      }
      case 'back':
        this.rod = to(this.was, 1.95)
        this.float = [to(this.from[0], tip[0] - 1.6), to(this.from[1], tip[1] - 1.2)]
        if (u >= 1) this.go('cast', 1.1)
        break
      case 'cast': {
        const v = Math.min(1, this.t / 0.32)
        this.rod = this.was + (0.28 - this.was) * v * v * (3 - 2 * v)
        // Out over the water in a low arc.
        this.float = [this.from[0] + (OUT - this.from[0]) * u, this.from[1] * (1 - u) + 1.5 * 4 * u * (1 - u) * 0.5]
        if (u >= 1) {
          plop(OUT, 0.3)
          this.float = [OUT, 0]
          this.go('wait', 11 + 22 * this.r())
        }
        break
      }
    }
  }

  /**
   * Draws the boat, and them in it if they are there. `to` is given metres and
   * `metre` px. `mirror` draws it upside down in the water: paler and broken.
   */
  draw(out: Tris, to: Put, metre: number, o: { there: boolean; lamp: number; mirror?: number }) {
    const { there, lamp, mirror } = o
    const m = mirror !== undefined
    const alpha = m ? 0.26 : 1
    const put: Put = m ? (x, y) => to(x + 0.07 * Math.sin(y * 7 + mirror), -y * 0.85) : to
    if (lamp > 0 && there) {
      const [x, y] = [0.55, 0.75]
      const c = put(x, y)
      // Brightest at the wick, and nothing at the edge.
      for (const [r, a] of [[2.1, 0.22], [0.8, 0.4]])
        for (let i = 0; i < 20; i += 1) {
          const at = (k: number) => put(x + r * Math.cos((k / 10) * Math.PI), y + r * Math.sin((k / 10) * Math.PI))
          const [p, q] = [at(i), at(i + 1)]
          out.corner(c[0], c[1], 2, a * lamp * (m ? 0.6 : 1))
          out.corner(p[0], p[1], 2, 0)
          out.corner(q[0], q[1], 2, 0)
        }
    }
    fill(out, HULL, put, 0.06, alpha)
    fill(out, RIM, put, 0.34, alpha)
    if (!there) return
    fill(out, LEG, put, 0.1, alpha)
    // From the hips up they lean.
    const [cl, sl] = [Math.cos(this.lean), Math.sin(this.lean)]
    const sat: Put = (x, y) => put(-0.78 + (x + 0.78) * cl - (y - 0.3) * sl, 0.3 + (x + 0.78) * sl + (y - 0.3) * cl)
    fill(out, BACK, sat, 0.3, alpha)
    // The arms go with the rod.
    bar(out, sat(-0.72, 0.8), put(...GRIP), 0.13 * metre, 0.1 * metre, 0.24, alpha)
    const nod = 0.09 * this.look
    const dip = 0.05 * Math.abs(this.look)
    fill(out, [[-0.8, 0.86], [-0.78, 1.06], [-0.6, 1.06], [-0.58, 0.86]], sat, 0.45, alpha)
    fill(out, HAT.map(([x, y], i): P => [x + nod, y + (i === 0 ? 1 : i === 2 ? -1 : 0) * dip * Math.sign(this.look)]), sat, 0.98, alpha)
    fill(out, [HAT[1], HAT[2], HAT[3]].map(([x, y], i): P => [x + nod, y - (i === 1 ? dip * Math.sign(this.look) : 0)]), sat, 0.72, alpha)
    if (lamp > 0) bar(out, put(0.55, 0.4), put(0.55, 0.82), 0.14 * metre, 0.14 * metre, 2, alpha)
    // The rod bends at the end, more with something on it.
    const bend = this.fish ? 0.5 : this.act === 'cast' || this.act === 'back' ? 0.24 : 0.12
    const on = (u: number): P => {
      const a = this.rod - bend * u * u
      return [GRIP[0] + Math.cos(a) * ROD * u - 0.25 * (1 - u), GRIP[1] + Math.sin(a) * ROD * u - 0.12 * (1 - u)]
    }
    for (let i = 0; i < 5; i += 1) bar(out, put(...on(i / 5)), put(...on((i + 1) / 5)), 1.15 - 0.12 * i, 1.05 - 0.12 * i, 0, alpha * 0.9)
    const tip = on(1)
    const [fx, fy] = this.float
    // Slack while it waits, straight with something hanging on it.
    const sag = this.act === 'wait' ? 0.35 : 0.04
    const line = (u: number): P => [tip[0] + (fx - tip[0]) * u, tip[1] + (fy - tip[1]) * u - sag * 4 * u * (1 - u) * 0.5]
    if (!m) for (let i = 0; i < 5; i += 1) bar(out, put(...line(i / 5)), put(...line((i + 1) / 5)), 0.5, 0.5, 0.1, 0.5)
    if (this.fish) {
      const f = Math.sin(this.clock * 17) * 0.05
      fill(out, [[fx - 0.08, fy], [fx - 0.09 + f, fy - 0.24], [fx - 0.09 + f, fy - 0.42], [fx + 0.1 + f, fy - 0.42], [fx + 0.09, fy - 0.24], [fx + 0.05, fy]], put, 1, alpha)
    } else bar(out, put(fx, fy - 0.05), put(fx, fy + 0.14), 1.3, 1.1, 1, alpha)
  }
}
