/**
 * The cattle on the far bank: a few cows and water buffalo, each with a calf
 * among them, at the pace cattle really go. They graze, which is a bite, a
 * bite, a slow step; they stand and look at nothing; one walks over to where
 * the grass is better; in the heat of the day more of them lie down. Out after
 * sunrise, and home before dark. None of them is ever quite still: a head
 * goes from side to side in the grass, a tail is at the flies, a foot shifts.
 *
 * Metres and seconds. `x` is along the bank from the middle of the pond and
 * `back` is away from the water. Pure: whoever draws them asks how they stand
 * (`cattleArt.ts`).
 */

import { dice } from './weather.ts'

export type BeastKind = 'cow' | 'buffalo'
type Doing = 'graze' | 'stand' | 'walk' | 'lie' | 'home'

export interface Beast {
  readonly kind: BeastKind
  /** 1 is grown. */
  readonly size: number
  /** 0..1: no two of a colour. */
  readonly coat: number
  x: number
  back: number
  /** Which way it stands, radians: 0 to the right, π to the left, and through π/2, seen from the end, between them. */
  way: number
  wayTo: number
  doing: Doing
  /** Seconds left of it. */
  left: number
  speed: number
  /** How far through its stride it is, in strides. */
  gait: number
  /** 0 head up, 1 at the grass; and -1..1 the little pull of a bite. */
  head: number
  headTo: number
  bite: number
  /** 0 on its feet, 1 lying down. */
  down: number
  /** The tail's swing, radians, and an ear's flick 0..1. */
  tail: number
  ear: number
  /** Not on the bank: gone home. */
  away: boolean
  goal: { x: number; back: number } | null
  /** The next step of a grazing one, metres still to go; the next look up, flick and swish, seconds. */
  creep: number
  next: { step: number; look: number; ear: number; swish: number }
  swishing: number
  t: number
}

/** An unhurried walk, metres a second, and the step of one that is grazing. */
export const WALK = 0.9
export const CREEP = 0.28

/** How long a stride is at a speed: short steps when it creeps, long ones when it walks. */
export const stride = (b: Beast) => (0.55 + 0.95 * Math.min(1, Math.abs(b.speed) / WALK)) * (0.35 + 0.65 * b.size)

export interface Field {
  from: number
  to: number
  deep: number
  /** Off either side of the screen. */
  edge: number
}

const HERD: [BeastKind, number][] = [
  ['cow', 1],
  ['cow', 0.95],
  ['cow', 0.52],
  ['cow', 1.04],
  ['cow', 0.97],
  ['buffalo', 1],
  ['buffalo', 0.94],
  ['buffalo', 0.5],
]

export class Herd {
  readonly beasts: Beast[]
  private r: () => number
  private field: Field = { from: -30, to: 20, deep: 14, edge: 120 }
  private out: boolean | null = null
  private heat = 0

  constructor(seed: number) {
    this.r = dice(seed ^ 0x6b43a9b5)
    this.beasts = HERD.map(([kind, size]) => ({
      kind,
      size,
      coat: this.r(),
      x: 0,
      back: 0,
      way: 0,
      wayTo: 0,
      doing: 'graze',
      left: 0,
      speed: 0,
      gait: this.r(),
      head: 1,
      headTo: 1,
      bite: 0,
      down: 0,
      tail: 0,
      ear: 0,
      away: false,
      goal: null,
      creep: 0,
      next: { step: 3 * this.r(), look: 4 + 14 * this.r(), ear: 3 * this.r(), swish: 3 * this.r() },
      swishing: 0,
      t: 100 * this.r(),
    }))
  }

  layout(field: Field) {
    const was = this.field
    this.field = field
    if (this.out === null) this.scatter()
    else
      for (const b of this.beasts) {
        b.x = field.from + ((b.x - was.from) * (field.to - field.from)) / (was.to - was.from)
        b.goal = null
      }
  }

  /** `sun`: its height, degrees. `heat`: 0..1, how much of a day for lying down it is. */
  hours(sun: number, heat: number) {
    this.heat = heat
    // Not to and fro over one degree of sun.
    const out = this.out === null ? sun > 1 : this.out ? sun > 0 : sun > 2
    if (this.out === out) return
    const first = this.out === null
    this.out = out
    for (const b of this.beasts) {
      if (first) b.away = !out
      else if (out) {
        // In from the side, one behind another.
        b.away = false
        b.x = -this.field.edge - 4 * this.r() - 3 * this.beasts.indexOf(b)
        b.back = 3 + 7 * this.r()
        b.way = b.wayTo = 0
        this.walkTo(b, this.place(b))
      } else this.goHome(b)
    }
  }

  private scatter() {
    const { from, to } = this.field
    for (const [i, b] of this.beasts.entries()) {
      // The cows towards one end and the buffalo towards the other, calves by their own.
      const mid = b.kind === 'cow' ? 0.32 : 0.8
      b.x = from + (to - from) * (mid + 0.24 * ((i % 5) / 2.5 - 0.8) + 0.08 * (this.r() - 0.5))
      b.x = Math.max(from, Math.min(to, b.x))
      b.back = this.depth()
      b.way = b.wayTo = this.r() < 0.6 ? 0 : Math.PI
      this.begin(b, i % 4 === 1 ? 'walk' : i === 4 ? 'stand' : i % 7 === 3 ? 'lie' : 'graze')
      if (b.doing !== 'walk') b.left *= this.r()
      if (b.doing === 'lie') b.down = 1
      b.head = b.headTo
    }
  }

  private depth = () => 1.5 + (this.field.deep - 3) * this.r()

  /** Somewhere better, that nobody is standing on. */
  private place(b: Beast): { x: number; back: number } {
    const { from, to } = this.field
    let best = { x: b.x, back: b.back }
    let room = -1
    for (let k = 0; k < 8; k += 1) {
      const far = (5 + 14 * this.r()) * (this.r() < 0.5 ? -1 : 1)
      const start = Math.max(from, Math.min(to, b.x))
      const x = start + far < from || start + far > to ? start - far : start + far
      const at = { x: Math.max(from, Math.min(to, x)), back: this.depth() }
      const clear = Math.min(9, ...this.beasts.filter((o) => o !== b && !o.away).map((o) => Math.hypot((o.goal?.x ?? o.x) - at.x, ((o.goal?.back ?? o.back) - at.back) * 0.8)))
      if (clear > room) [best, room] = [at, clear]
      if (room > 4) break
    }
    return best
  }

  private walkTo(b: Beast, goal: { x: number; back: number }) {
    b.doing = 'walk'
    b.left = 200
    b.goal = goal
    b.headTo = b.kind === 'buffalo' ? 0.15 : 0.1
  }

  private goHome(b: Beast) {
    b.doing = 'home'
    // Not all at once: the first one goes, and the others look up and follow.
    b.left = 2 + 5 * this.beasts.indexOf(b) * (0.6 + 0.8 * this.r())
    b.headTo = 0
    b.goal = null
  }

  private begin(b: Beast, doing: Doing) {
    const r = this.r
    b.doing = doing
    b.goal = null
    if (doing === 'graze') [b.left, b.headTo] = [25 + 65 * r(), 1]
    else if (doing === 'stand') [b.left, b.headTo] = [10 + 25 * r(), 0.1 + 0.25 * r()]
    else if (doing === 'lie') [b.left, b.headTo] = [90 + 200 * r(), 0]
    else this.walkTo(b, this.place(b))
  }

  private then(b: Beast) {
    const u = this.r()
    if (b.doing === 'walk') return this.begin(b, u < 0.8 ? 'graze' : 'stand')
    const lie = 0.04 + 0.2 * this.heat
    const stand = 0.2 + 0.15 * this.heat
    this.begin(b, u < lie ? 'lie' : u < lie + stand ? 'stand' : u < lie + stand + 0.3 ? 'walk' : 'graze')
  }

  step(dt: number) {
    for (const b of this.beasts) if (!b.away) this.one(b, dt)
  }

  private one(b: Beast, dt: number) {
    const r = this.r
    b.t += dt
    b.left -= dt
    let want = 0
    // Down on its knees and up again before anything else.
    const lying = b.doing === 'lie'
    b.down = lying ? Math.min(1, b.down + dt / 3.2) : Math.max(0, b.down - dt / 2.6)
    const up = b.down < 0.02

    if (b.doing === 'home' && b.left <= 0 && !b.goal) b.goal = { x: (b.x < 0 ? -1 : 1) * (this.field.edge + 6), back: Math.min(this.field.deep, b.back + 2) }
    if (b.goal && up) {
      const dx = b.goal.x - b.x
      const dz = b.goal.back - b.back
      const far = Math.hypot(dx, dz)
      if (far < 0.4) {
        if (b.doing === 'home') b.away = true
        else this.then(b)
      } else {
        b.wayTo = dx > 0 ? 0 : Math.PI
        // It turns, and then it goes; and slows down for the last of it.
        const facing = Math.cos(b.way) * Math.sign(dx)
        want = facing > 0.7 ? WALK * (0.85 + 0.25 * b.coat) * Math.min(1, 0.25 + far / 2) : 0
        const on = b.speed * dt
        if (facing > 0.7) {
          b.x += (dx / far) * on
          b.back += (dz / far) * on
        } else b.x += Math.sign(Math.cos(b.way)) * on
      }
    } else if ((b.doing === 'graze' || b.doing === 'stand') && up) {
      const eating = b.doing === 'graze'
      b.next.step -= dt
      b.next.look -= dt
      if (b.next.look < 0) {
        // A look round, chewing.
        if (!eating) [b.headTo, b.next.look] = [0.45 * r(), 2 + 5 * r()]
        else {
          b.headTo = b.headTo > 0.5 ? 0.15 * r() : 1
          b.next.look = b.headTo > 0.5 ? 9 + 18 * r() : 2 + 4 * r()
        }
      }
      if (b.next.step < 0 && (b.headTo > 0.5 || !eating)) {
        b.creep = (eating ? 0.4 : 0.2) + (eating ? 0.8 : 0.2) * r()
        b.next.step = eating ? 2.5 + 4 * r() : 6 + 9 * r()
        if (r() < 0.05) b.wayTo = b.wayTo > 1 ? 0 : Math.PI
      }
      const dir = Math.cos(b.way)
      const ahead = b.x + Math.sign(dir) * 1.5
      if (ahead < this.field.from || ahead > this.field.to) b.wayTo = b.x > (this.field.from + this.field.to) / 2 ? Math.PI : 0
      else if (b.creep > 0 && Math.abs(dir) > 0.7) {
        want = CREEP
        b.x += Math.sign(dir) * b.speed * dt
        b.creep -= b.speed * dt
      }
    }
    // Half a ton does not start or stop at once.
    b.speed += Math.max(-0.7 * dt, Math.min(0.5 * dt, want - b.speed))
    const turn = b.wayTo - b.way
    // Not while it is still going the other way.
    if (up && turn && b.speed < 0.05) {
      const by = Math.sign(turn) * Math.min(Math.abs(turn), 0.9 * dt)
      b.way += by
      // Round on its feet, in small steps.
      b.gait += Math.abs(by) * 0.45
    }
    b.gait += (b.speed * dt) / stride(b)

    b.head += (b.headTo - b.head) * Math.min(1, dt * 1.3)
    // From side to side through the grass, and a bite a second or so; and up there it is never quite still.
    b.bite = b.head > 0.85 ? 0.65 * Math.sin(b.t * 1.1 + b.coat * 6) + 0.45 * Math.sin(b.t * 5.2) * (0.6 + 0.4 * Math.sin(b.t * 0.7)) : 0.25 * Math.sin(b.t * 0.8 + b.coat * 9)
    b.next.ear -= dt
    if (b.next.ear < 0) b.next.ear = 1 + 4 * r()
    b.ear = b.next.ear < 0.3 ? Math.sin((b.next.ear / 0.3) * Math.PI) : 0
    b.next.swish -= dt
    if (b.next.swish < 0) [b.next.swish, b.swishing] = [2.5 + 4 * r(), 1.4 + 2.2 * r()]
    b.swishing = Math.max(0, b.swishing - dt)
    const swing = 0.14 * Math.sin(b.t * 1.3 + b.coat * 5) + Math.min(1, b.swishing) * 1.05 * Math.sin(b.t * 4.4)
    b.tail += (swing - b.tail) * Math.min(1, dt * 9)
    if (b.left <= 0 && b.doing !== 'home' && b.doing !== 'walk') this.then(b)
    else if (b.doing === 'walk' && b.left <= 0) this.begin(b, 'graze')
  }
}
