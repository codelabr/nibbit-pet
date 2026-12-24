/**
 * Two who are grown, of an evening (UX "Người bên ao"): they come up from this
 * side, he first and she behind him, over the stones one at a time to the grass
 * under the willow, and stand there side by side with a hand in each other's;
 * talk, look out over the water, sit down close together; and go home again.
 * Never on a stone together, and side by side as far apart as two people are:
 * neither is ever inside the other. Pure: the stones are numbers, the hump is
 * metres from its middle; what it looks like is `visitors.ts`.
 */

import { along, gap, type Land, longOf, onto, paceAt, type Point, route } from './walk.ts'

export type Doing = 'out' | 'turn' | 'point' | 'sit' | 'lean'
/** What they do there, and about how long, seconds. */
const EVENING: readonly [Doing, number][] = [['out', 11], ['turn', 13], ['out', 7], ['point', 5], ['out', 5], ['sit', 24], ['lean', 30], ['sit', 9], ['out', 8]]
/** Metres between the middles of them, side by side. */
export const TOGETHER = 0.47
/** Which way they look: out over the water, to our right and a little towards us. */
export const OUTLOOK = 0.75

export interface Walker {
  at: number
  to: number
  u: number
  long: number
  wait: number
  steps: number
  x: number
  z: number
  path: Point[] | null
  gone: number
  v: number
  dx: number
  dz: number
}

export class Pair {
  /** She, and he. */
  readonly who: [Walker, Walker]
  mood: 'come' | 'stay' | 'home' | 'gone' = 'come'
  readonly stones: number
  readonly hump: number
  private readonly r: () => number
  private readonly far: (a: number, b: number) => number
  private readonly land: () => Land
  private left: number
  private n = 0
  private next: number

  constructor({ r, stones, far, land, there = false, lasts = 200 + 220 * r() }: { r: () => number; stones: number; far: (a: number, b: number) => number; land: () => Land; there?: boolean; lasts?: number }) {
    this.r = r
    this.stones = stones
    this.hump = stones + 1
    this.far = far
    this.land = land
    this.left = lasts
    this.next = EVENING[0][1]
    const one = (i: 0 | 1): Walker => ({ at: there ? this.hump : 0, to: there ? this.hump : 0, u: 1, long: 1, wait: i ? 0.2 : 1.5, steps: i, path: null, gone: 0, v: 0, dx: 0, dz: -1, ...(there ? this.placeOf(i) : { x: 0, z: 0 }) })
    this.who = [one(0), one(1)]
    if (there) this.mood = 'stay'
  }

  get doing(): Doing {
    return EVENING[this.n][0]
  }

  /** Where each of them stands, on the open grass before the tree. */
  placeOf(i: 0 | 1): Point {
    const land = this.land()
    const side = (i ? 0.5 : -0.5) * TOGETHER
    const mid = { x: 0.2 * land.rx, z: -0.24 * land.rz }
    return onto(land, { x: mid.x + side * Math.cos(OUTLOOK), z: mid.z + side * Math.sin(OUTLOOK) })
  }

  /** Down on the grass, or on the way up: they get to their feet first. */
  private get low() {
    return this.doing === 'sit' || this.doing === 'lean'
  }

  leave() {
    if (this.mood === 'home' || this.mood === 'gone') return
    const wait = this.mood === 'stay' && this.low ? 1.4 : 0.3
    this.mood = 'home'
    this.n = 0
    // She goes first, and he comes after.
    this.who.forEach((w, i) => (w.wait = Math.max(w.wait, wait + 0.7 * i)))
  }

  step(dt: number) {
    if (this.mood === 'gone') return
    if (this.mood === 'stay') {
      this.left -= dt
      this.next -= dt
      if (this.next <= 0) {
        this.n = (this.n + 1) % EVENING.length
        this.next = EVENING[this.n][1] * (0.8 + 0.5 * this.r())
      }
      if (this.left <= 0) this.leave()
    }
    this.who.forEach((w, i) => this.one(w, i as 0 | 1, dt))
    if (this.mood === 'come' && this.who.every((w, i) => w.at === this.hump && w.to === this.hump && !w.path && gap(w, this.placeOf(i as 0 | 1)) < 0.05)) {
      this.mood = 'stay'
      this.next = EVENING[0][1]
    }
    if (this.mood === 'home' && this.who.every((w) => w.at === 0 && w.to === 0)) this.mood = 'gone'
  }

  private one(w: Walker, i: 0 | 1, dt: number) {
    const other = this.who[1 - i]
    const land = this.land()
    const { hump } = this
    if (w.at !== w.to) {
      w.u += dt / w.long
      if (w.u < 1) return
      w.u = 1
      w.at = w.to
      w.wait = 0.14 + 0.28 * this.r()
      if (w.at === hump) Object.assign(w, { x: land.door.x, z: land.door.z, wait: 0 })
      return
    }
    if (w.path) {
      const long = longOf(w.path)
      w.v = paceAt(w.v, 0.78, long - w.gone, dt)
      w.gone += w.v * dt
      Object.assign(w, along(w.path, w.gone))
      if (w.gone >= long - 0.004) Object.assign(w, { path: null, v: 0, wait: 0.4 })
      return
    }
    w.wait -= dt
    if (w.wait > 0) return
    if (w.at === hump) {
      const want = this.mood === 'home' ? land.door : this.placeOf(i)
      if (gap(w, want) > 0.03) {
        const way = route(land, w, want, other.at === hump && !other.path ? [other] : [])
        // Both of them on their feet at once are on the way to two places: one waits for the other.
        if (way && !(other.path && gap(w, other) < 1)) Object.assign(w, { path: way, gone: 0, v: 0 })
        else w.wait = 0.3
        return
      }
      if (this.mood !== 'home') return
    }
    const goal = this.mood === 'home' ? 0 : hump
    if (w.at === goal) return
    const n = w.at + Math.sign(goal - w.at)
    const busy = n !== 0 && (n === hump ? other.at === hump && gap(other, land.door) < 0.4 : other.at === n || other.to === n)
    if (busy) {
      w.wait = 0.15
      return
    }
    w.to = n
    w.u = 0
    w.steps += 1
    w.long = w.at === 0 || n === 0 ? this.far(w.at, n) / 1.25 : Math.max(0.55, this.far(w.at, n) / 1.7)
  }
}
