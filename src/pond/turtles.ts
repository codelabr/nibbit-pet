import { livesAt } from './depth.ts'
import type { Round } from './log.ts'
import { clearOf, steer } from './steer.ts'

/**
 * The turtles and the log. There is room on it for one: that one sits in the
 * sun for a minute or two and slides off, and by and by another swims up to its
 * end and climbs on. The rest go about in the water, their heads and the tops
 * of their shells out of it. What sits on the log weighs it down (`log.ts`).
 *
 * Pure. Px on the screen, y up.
 */

export type On = 'log' | 'up' | 'down' | 'swim'

export interface Turtle {
  id: number
  x: number
  y: number
  on: On
  /** 0..1 of the way up onto it, or down. */
  u: number
  goal: { x: number; y: number }
  face: 1 | -1
  /** How it leans, radians, + with its right side up. */
  lean: number
  /** 0..1: in the water. */
  swim: number
}

/** The log, for whoever sits on it: where that is, how it leans there, and where one gets on. */
export interface Seat {
  x: number
  y: number
  lean: number
  s: number
  side: { x: number; y: number }
  /** The water it lies on. */
  water: number
}

const UP_S = 2.6
const DOWN_S = 0.9
const PACE = 17
const smooth = (a: number, b: number, v: number) => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return k * k * (3 - 2 * k)
}

export class Turtles {
  readonly all: Turtle[] = []
  /** Whose turn it is on the log, on it or on the way there; and how long that is so, or how long until it is somebody's. */
  whose: number | null = null
  private left = 0
  private last: number | null = null
  private fresh = true
  private readonly r: () => number
  private readonly splash: (x: number, y: number, s: number) => void

  constructor(r: () => number, splash: (x: number, y: number, s: number) => void = () => {}) {
    this.r = r
    this.splash = splash
  }

  /** Who there is. The first to be there at all is on the log already. */
  set(ids: number[], width: number, horizon: number, round: readonly Round[]) {
    for (let i = this.all.length - 1; i >= 0; i -= 1) if (!ids.includes(this.all[i].id)) this.all.splice(i, 1)
    if (this.whose !== null && !ids.includes(this.whose)) this.whose = null
    for (const id of ids) {
      if (this.all.some((t) => t.id === id)) continue
      const at = this.somewhere(width, horizon, round)
      const first = this.fresh && this.whose === null
      this.all.push({ id, ...at, on: first ? 'log' : 'swim', u: first ? 1 : 0, goal: this.somewhere(width, horizon, round), face: this.r() < 0.5 ? 1 : -1, lean: 0, swim: first ? 0 : 1 })
      if (!first) continue
      this.whose = id
      this.left = 25 + 40 * this.r()
      this.fresh = false
    }
  }

  /** Another size of water: somewhere on that. */
  scatter(width: number, horizon: number, round: readonly Round[]) {
    for (const t of this.all) if (t.on === 'swim') Object.assign(t, this.somewhere(width, horizon, round), { goal: this.somewhere(width, horizon, round) })
  }

  /** Off the log with it, if it is on it. */
  off(id: number): boolean {
    const t = this.all.find((o) => o.id === id)
    if (!t || t.on === 'swim') return false
    if (t.on !== 'down') {
      t.u = t.on === 'up' ? 1 - t.u : 0
      t.on = 'down'
      t.face = -1
    }
    this.left = 20 + 20 * this.r()
    return true
  }

  /** How much of a turtle's weight is on the log, 0..1. */
  get weight(): number {
    let all = 0
    for (const t of this.all) all += t.on === 'log' ? 1 : t.on === 'up' ? smooth(0.25, 0.6, t.u) : t.on === 'down' ? 1 - smooth(0.2, 0.6, t.u) : 0
    return Math.min(1, all)
  }

  private somewhere(width: number, horizon: number, round: readonly Round[]) {
    let best = { x: width / 2, y: horizon * 0.4 }
    let most = -Infinity
    for (let i = 0; i < 24; i += 1) {
      const at = { x: width * (0.12 + 0.76 * this.r()), y: horizon * (1 - (0.38 + 0.42 * this.r())) }
      const clear = Math.min(60, clearOf(at.x, at.y, round))
      if (clear > most) [best, most] = [at, clear]
      if (most >= 60) break
    }
    return best
  }

  step(dt: number, seat: Seat, width: number, horizon: number, round: readonly Round[]) {
    this.left -= dt
    const now = this.whose === null ? undefined : this.all.find((t) => t.id === this.whose)
    if (now?.on === 'log' && this.left <= 0) this.off(now.id)
    // Another one's turn; the same one's only where there is no other.
    if (!now && this.left <= 0 && this.all.length) {
      const rest = this.all.filter((t) => t.on === 'swim' && (t.id !== this.last || this.all.length === 1))
      const near = rest.sort((a, b) => Math.hypot(a.x - seat.x, a.y - seat.y) - Math.hypot(b.x - seat.x, b.y - seat.y))[0]
      if (near) this.whose = near.id
    }
    const log: Round = { x: seat.x, y: seat.water, r: 52 * seat.s }
    for (const t of this.all) {
      if (t.on === 'swim') {
        const mine = t.id === this.whose
        const goal = mine ? seat.side : t.goal
        const [dx, dy] = [goal.x - t.x, goal.y - t.y]
        const far = Math.hypot(dx, dy)
        const s = livesAt(1 - t.y / horizon)
        if (mine && far < 3 * s) {
          t.on = 'up'
          t.u = 0
          t.face = 1
          continue
        }
        if (!mine && far < 12) t.goal = this.somewhere(width, horizon, round)
        // It wants up there, and then again it is in no hurry.
        const pace = PACE * s * (mine ? 1.9 : 1)
        const others = this.all.filter((o) => o !== t && o.on === 'swim').map((o) => ({ x: o.x, y: o.y, r: 34 * s }))
        const [vx, vy] = steer(t.x, t.y, (dx / (far || 1)) * pace, (dy / (far || 1)) * pace, 30 * s, [...round, ...others, ...(mine ? [] : [log])])
        t.x += vx * dt
        t.y = Math.min(horizon * 0.66, Math.max(horizon * 0.16, t.y + vy * dt))
        if (Math.abs(vx) > pace * 0.25) t.face = vx > 0 ? 1 : -1
        t.lean *= 1 - Math.min(1, dt * 3)
        t.swim = Math.min(1, t.swim + dt * 2)
        continue
      }
      if (t.on === 'log') {
        Object.assign(t, { x: seat.x, y: seat.y, lean: seat.lean, swim: 0 })
        continue
      }
      const up = t.on === 'up'
      const was = t.u
      t.u = Math.min(1, t.u + dt / (up ? UP_S : DOWN_S))
      const e = up ? smooth(0, 1, t.u) : 1 - t.u ** 1.7
      // Forelegs first over the end of it, and then the rest is heaved after; off it goes head first.
      t.x = seat.side.x + (seat.x - seat.side.x) * e
      t.y = seat.side.y + (seat.y - seat.side.y) * smooth(0, 0.75, e) + (up ? 3 : 5) * seat.s * Math.sin(Math.PI * e)
      const tip = (up ? 0.42 : 0.5) * Math.sin(Math.PI * Math.min(1, up ? t.u * 1.15 : t.u))
      t.lean = seat.lean * e + tip
      t.swim = 1 - smooth(0.05, 0.4, e)
      if (!up && was < 0.8 && t.u >= 0.8) this.splash(seat.side.x - 6 * seat.s, seat.side.y, 0.7)
      if (up && was < 0.3 && t.u >= 0.3) this.splash(seat.side.x, seat.side.y, 0.3)
      if (t.u < 1) continue
      if (up) {
        t.on = 'log'
        this.left = 60 + 70 * this.r()
      } else {
        t.on = 'swim'
        t.goal = this.somewhere(width, horizon, round)
        this.last = t.id
        if (this.whose === t.id) this.whose = null
        this.left = 14 + 18 * this.r()
      }
    }
  }
}
