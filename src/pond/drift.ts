import { sizeAt } from './depth.ts'
import { SLANT } from './hand.ts'
import type { Round } from './log.ts'
import { clearOf, steer } from './steer.ts'

/**
 * The leaves that float out of the canal when there is a game to be had, and
 * back when there is not. Each has a place of its own to lie, one behind the
 * other towards the frog, where nothing else is; it is let go of at the mouth,
 * finds a way there between the clumps, and is carried along it as a light
 * thing is on slow water: it gathers way, glances off what it touches, knocks
 * into the one before it and is knocked, and slows down as it comes. Once
 * there it is held only loosely, so that the log or a boat can push it aside.
 *
 * Pure. Px on the screen, y up; `rx` is half a leaf's width under your nose.
 */

/** Where they would lie with nothing in the way: across, as shares of the width, and down the water. */
export const PATH: readonly (readonly [number, number])[] = [
  [0.868, 0.115],
  [0.851, 0.175],
  [0.836, 0.255],
  [0.831, 0.36],
  [0.842, 0.49],
  [0.862, 0.64],
]
/** How fast they go, px a second over the water: far out, and the more of it nearer. */
const PACE = [16, 92] as const
/** How soon they are up to it, or have lost it, 1/s. */
const TAKE = 1.1
/** What is left of a knock. */
const SPRING = 0.35
/** Cells of the chart a way is found on, px. */
const CELL = [18, 7] as const

export interface P {
  x: number
  y: number
}
export interface Float extends P {
  vx: number
  vy: number
  /** Half its width there, px, and how big things are. */
  r: number
  s: number
  /** In the reeds, on its way out, lying where it lies, on its way back. */
  on: 'in' | 'out' | 'there' | 'back'
  home: P
  /** The way, still to go. */
  way: P[]
  /** Seconds since it got any nearer, and how near that was. */
  stuck: number
  near: number
  /** 0..1: out of the reeds. */
  show: number
  /** What it is to everybody else. */
  ring: Round
}

/** One thing has touched another there, so hard, px a second; and which way the leaf was going. */
export type Touch = (f: Float, x: number, y: number, hard: number) => void

export class Drift {
  readonly all: Float[]
  private width = 1
  private horizon = 1
  private mouth: P = { x: 0, y: 0 }
  private next = 0
  private rx: number

  constructor(rx: number) {
    this.rx = rx
    this.all = PATH.map(() => ({ x: 0, y: 0, vx: 0, vy: 0, r: 1, s: 1, on: 'in', home: { x: 0, y: 0 }, way: [], stuck: 0, near: Infinity, show: 0, ring: { x: 0, y: 0, r: 0 } }))
  }

  private sized(f: Float) {
    f.s = sizeAt(1 - f.y / this.horizon)
    f.r = this.rx * f.s
    Object.assign(f.ring, { x: f.x, y: f.y, r: f.on === 'in' ? 0 : f.r })
  }

  /** The nearest place to that with room for a leaf. */
  private room(want: P, others: readonly Round[]): P {
    let best = want
    let least = Infinity
    const at = (x: number, y: number) => {
      const r = this.rx * sizeAt(1 - y / this.horizon)
      if (x > this.width - r - 6 || x < r + 6 || y > this.mouth.y - 12 || y < r) return
      const far = Math.hypot(x - want.x, (y - want.y) / SLANT)
      const lack = Math.max(0, r + 5 - clearOf(x, y, others))
      const cost = far + lack * 40
      if (cost < least) [least, best] = [cost, { x, y }]
    }
    at(want.x, want.y)
    if (least === 0) return want
    for (let ring = 1; ring <= 30; ring += 1)
      for (let i = 0; i < 24; i += 1) {
        const a = (i / 24) * 2 * Math.PI
        at(want.x + Math.cos(a) * ring * 11, want.y + Math.sin(a) * ring * 11 * SLANT)
      }
    return best
  }

  /** Finds each its place. Called again when what is on the pond has changed. */
  private settle(round: readonly Round[]) {
    const taken: Round[] = []
    this.all.forEach((f, i) => {
      const [u, d] = PATH[i]
      f.home = this.room({ x: this.width * u, y: this.horizon * (1 - d) }, [...round, ...taken])
      taken.push({ ...f.home, r: this.rx * sizeAt(1 - f.home.y / this.horizon) + 5 })
    })
  }

  layout(width: number, horizon: number, mouth: P, round: readonly Round[]) {
    this.width = width
    this.horizon = horizon
    this.mouth = mouth
    this.settle(round)
    for (const f of this.all) {
      if (f.on === 'in') Object.assign(f, mouth)
      else this.put(f)
      this.sized(f)
    }
  }

  private put(f: Float) {
    Object.assign(f, f.home, { on: 'there', vx: 0, vy: 0, show: 1, way: [] })
    this.sized(f)
  }

  /** All of them there at once, or gone. */
  set(open: boolean, round: readonly Round[]) {
    this.settle(round)
    for (const f of this.all) {
      if (open) this.put(f)
      else Object.assign(f, this.mouth, { on: 'in', vx: 0, vy: 0, show: 0 })
      this.sized(f)
    }
  }

  /**
   * A way from there to there that keeps off everything, over a chart of the
   * water: how far each cell is from the goal, spread out from it, and then
   * downhill. Through something only if there is no way round.
   */
  private find(f: Float, to: P, round: readonly Round[]): P[] {
    const pad = 0.14 * this.width
    const x0 = Math.min(f.x, to.x) - pad
    const y0 = Math.min(f.y, to.y) - 60
    const nx = Math.ceil((Math.max(f.x, to.x) + pad - x0) / CELL[0])
    const ny = Math.ceil((Math.max(f.y, to.y) + 60 - y0) / CELL[1])
    const at = (i: number, j: number): P => ({ x: x0 + (i + 0.5) * CELL[0], y: y0 + (j + 0.5) * CELL[1] })
    const cost = new Float32Array(nx * ny)
    for (let j = 0; j < ny; j += 1)
      for (let i = 0; i < nx; i += 1) {
        const p = at(i, j)
        const r = this.rx * sizeAt(1 - p.y / this.horizon)
        const free = clearOf(p.x, p.y, round) - r
        const off = p.x > this.width - r || p.y < r || p.y > this.mouth.y + 4
        cost[j * nx + i] = off ? 40 : free < 0 ? 14 : free < 12 ? 1.8 : 1
      }
    const cell = (p: P) => [Math.min(nx - 1, Math.max(0, Math.floor((p.x - x0) / CELL[0]))), Math.min(ny - 1, Math.max(0, Math.floor((p.y - y0) / CELL[1])))] as const
    const dist = new Float32Array(nx * ny).fill(Infinity)
    const [gi, gj] = cell(to)
    dist[gj * nx + gi] = 0
    const steps = [-1, 0, 1].flatMap((dj) => [-1, 0, 1].filter((di) => di || dj).map((di) => ({ di, dj, len: Math.hypot(di * CELL[0], (dj * CELL[1]) / SLANT) })))
    // Over it one way and then the other, until nothing gets any nearer.
    for (let sweep = 0, moved = true; moved && sweep < 60; sweep += 1) {
      moved = false
      for (let n = 0; n < nx * ny; n += 1) {
        const k = sweep % 2 ? nx * ny - 1 - n : n
        const [i, j] = [k % nx, Math.floor(k / nx)]
        for (const { di, dj, len } of steps) {
          if (i + di < 0 || i + di >= nx || j + dj < 0 || j + dj >= ny) continue
          const d = dist[(j + dj) * nx + i + di] + len * cost[k]
          if (d < dist[k] - 1e-3) {
            dist[k] = d
            moved = true
          }
        }
      }
    }
    const way: P[] = []
    let [i, j] = cell(f)
    for (let n = 0; n < nx + ny * 2 && dist[j * nx + i] > 0; n += 1) {
      let best = [i, j]
      for (const { di, dj } of steps) {
        if (i + di < 0 || i + di >= nx || j + dj < 0 || j + dj >= ny) continue
        if (dist[(j + dj) * nx + i + di] < dist[best[1] * nx + best[0]]) best = [i + di, j + dj]
      }
      if (best[0] === i && best[1] === j) break
      ;[i, j] = best
      way.push(at(i, j))
    }
    way.pop()
    return [...way, { ...to }]
  }

  /** `open`: there is a way out for them. `round`: everything else on the water. */
  step(dt: number, open: boolean, round: readonly Round[], touch: Touch = () => {}) {
    if (!dt) return
    this.next -= dt
    if (open && this.all.every((f) => f.on === 'in')) this.settle(round)
    // The one with the furthest to go is let go of first; and the nearest comes home first.
    if (this.next <= 0) {
      const f = open ? [...this.all].reverse().find((o) => o.on === 'in' || o.on === 'back') : this.all.find((o) => o.on === 'there' || o.on === 'out')
      if (f) {
        this.next = open ? 1.7 : 0.8
        if (f.on === 'in') Object.assign(f, this.mouth, { vx: 0, vy: 0, show: 0 })
        f.on = open ? 'out' : 'back'
        this.sized(f)
        this.aim(f, round)
      }
    }
    for (const f of this.all) if (f.on !== 'in') this.move(f, dt, round)
    // In small steps nothing goes through anything.
    for (let i = 0; i < 3; i += 1) this.meet(round, i ? () => {} : touch)
    for (const f of this.all) if (f.on !== 'in') this.sized(f)
  }

  private aim(f: Float, round: readonly Round[]) {
    f.way = this.find(f, f.on === 'back' ? this.mouth : f.home, round)
    f.stuck = 0
    f.near = Infinity
  }

  private move(f: Float, dt: number, round: readonly Round[]) {
    f.show = Math.min(1, f.show + dt / 1.6)
    const goal = f.on === 'back' ? this.mouth : f.home
    const left = Math.hypot(goal.x - f.x, (goal.y - f.y) / SLANT)
    const pace = PACE[0] + PACE[1] * f.s
    let want: [number, number]
    if (f.on === 'there') {
      const k = Math.min(0.5, (pace * 0.6) / Math.max(1, left))
      want = [(goal.x - f.x) * k, (goal.y - f.y) * k]
      // Something has come to lie where it lay: it finds another.
      f.stuck = clearOf(goal.x, goal.y, round) < f.r * 0.8 ? f.stuck + dt : 0
      if (f.stuck > 4) {
        const others = this.all.filter((o) => o !== f).map((o) => ({ ...o.home, r: o.r + 5 }))
        f.home = this.room(goal, [...round, ...others])
        f.on = 'out'
        this.aim(f, round)
      }
    } else {
      if (f.on === 'back' && left < 26 * f.s + 6) {
        f.show -= (dt / 1.6) * 3
        if (f.show <= 0) {
          Object.assign(f, this.mouth, { on: 'in', show: 0, vx: 0, vy: 0 })
          this.sized(f)
          return
        }
      }
      if (f.on === 'out' && left < 5) f.on = 'there'
      if (left < f.near - 4) [f.near, f.stuck] = [left, 0]
      else f.stuck += dt
      if (f.stuck > 6) this.aim(f, round)
      // On to the next place on the way as it comes up to this one.
      const reach = f.r * 0.7 + 14
      while (f.way.length > 1 && Math.hypot(f.way[0].x - f.x, (f.way[0].y - f.y) / SLANT) < reach) f.way.shift()
      const to = f.way[0] ?? goal
      const far = Math.hypot(to.x - f.x, (to.y - f.y) / SLANT) || 1
      const go = pace * Math.min(1, left / (70 * f.s + 8) + 0.06)
      want = [((to.x - f.x) / far) * go, ((to.y - f.y) / far) * go]
    }
    const others = this.all.filter((o) => o !== f && o.on !== 'in' && o.show > 0.5).map((o) => o.ring)
    want = steer(f.x, f.y, want[0], want[1], f.r, [...round, ...others], 14 * f.s + 4)
    const k = 1 - Math.exp(-TAKE * dt)
    f.vx += (want[0] - f.vx) * k
    f.vy += (want[1] - f.vy) * k
    f.x += f.vx * dt
    f.y += f.vy * dt
  }

  /** Nobody is where somebody else is; and what was going that way goes another. */
  private meet(round: readonly Round[], touch: Touch) {
    const out = this.all.filter((f) => f.on !== 'in')
    for (const [i, f] of out.entries()) {
      for (const g of out.slice(i + 1)) {
        const dx = g.x - f.x
        const dy = (g.y - f.y) / SLANT
        const far = Math.hypot(dx, dy) || 1e-3
        // In the reeds they still come one out of the other.
        const deep = (f.r + g.r) * Math.min(f.show, g.show) - far
        if (deep <= 0) continue
        const [nx, ny] = [dx / far, dy / far]
        const [mf, mg] = [f.r ** 2, g.r ** 2]
        const share = mg / (mf + mg)
        f.x -= nx * deep * share
        f.y -= ny * deep * share * SLANT
        g.x += nx * deep * (1 - share)
        g.y += ny * deep * (1 - share) * SLANT
        const into = (f.vx - g.vx) * nx + ((f.vy - g.vy) / SLANT) * ny
        if (into <= 0) continue
        const j = (1 + SPRING) * into
        f.vx -= j * share * nx
        f.vy -= j * share * ny * SLANT
        g.vx += j * (1 - share) * nx
        g.vy += j * (1 - share) * ny * SLANT
        const [x, y] = [f.x + nx * f.r, f.y + ny * f.r * SLANT]
        touch(f, x, y, into)
        touch(g, x, y, into)
      }
      for (const o of round) {
        const dx = f.x - o.x
        const dy = (f.y - o.y) / SLANT
        const far = Math.hypot(dx, dy) || 1e-3
        const deep = (o.r + f.r) * f.show - far
        if (deep <= 0) continue
        const [nx, ny] = [dx / far, dy / far]
        // Out of it, but no faster than a leaf can be pushed.
        const by = Math.min(deep, 1.2)
        f.x += nx * by
        f.y += ny * by * SLANT
        const into = -(f.vx * nx + (f.vy / SLANT) * ny)
        if (into <= 0) continue
        f.vx += (1 + SPRING) * into * nx
        f.vy += (1 + SPRING) * into * ny * SLANT
        touch(f, f.x - nx * f.r, f.y - ny * f.r * SLANT, into)
      }
    }
  }
}
