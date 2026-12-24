/**
 * A flock of egrets that now and then comes in over the far bank, turns once
 * over the meadow and drops down into it one after another: beside the cattle,
 * at the water's edge, and some of them onto a buffalo's back. There they
 * stand about, stalk after what the cattle put up, peck and look round. One
 * may flit across to a better place or go off by itself, and in the end the
 * rest get up together and are gone.
 *
 * Nobody is moved along a line. Each has a speed and can only change it so
 * fast, and is steered: after the one in front while they travel, down a slope
 * to its own spot when it lands, and it brakes for that as a bird does.
 *
 * Metres and seconds, on the meadow of `herd.ts`: `x` along the bank, `back`
 * away from the water, `up` from the ground. Pure; `egretArt.ts` draws them.
 */

import { AWAY } from './far.ts'
import { type Beast } from './herd.ts'
import { perchOf } from './cattleArt.ts'
import { dice } from './weather.ts'

export interface Spot {
  x: number
  back: number
  /** On this one's back, this far along it, -1..1. */
  on: Beast | null
  along: number
}

export type Way = 'away' | 'travel' | 'land' | 'leave' | 'stand' | 'walk'

export interface Egret {
  readonly size: number
  doing: Way
  x: number
  back: number
  up: number
  v: [number, number, number]
  /** Which way it faces, radians, as the cattle do: 0 right, π/2 away. */
  way: number
  /** Where in a wing beat it is, how deep it beats, and 0..1 how far the wings are folded away. */
  beat: number
  deep: number
  fold: number
  /** 0..1: how far it rears up to brake. */
  rear: number
  /** 0 head up, 1 bill in the grass; and the turn of the head, -1..1. */
  peck: number
  look: number
  /** Strides, for the legs. */
  gait: number
  spot: Spot
  /** Seconds left of this, and until the next small thing. */
  left: number
  next: number
  pecking: number
  lookTo: number
  wayTo: number
  /** Its place in the flock as it flies: behind and to the side of the first, metres. */
  readonly place: readonly [number, number, number]
}

/** How fast they travel, metres a second, and how hard they can turn or brake. */
export const CRUISE = 8.5
const HARD = 7
/** How fast it stalks. */
const STALK = 0.38

export interface Meadow {
  from: number
  to: number
  deep: number
  /** Half of what can be seen of the bank, at the water, and a bird's length. */
  edge: number
}

/** The same `back` from the water: the further off, the more of it there is between the two sides of the screen. */
export const outside = (field: Pick<Meadow, 'edge'>, back: number) => (field.edge * (AWAY + Math.max(0, back))) / AWAY

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export class Egrets {
  readonly birds: Egret[]
  mode: 'gone' | 'coming' | 'here' | 'going' = 'gone'
  /** Seconds to whatever comes next. */
  wait: number
  private r: () => number
  private field: Meadow = { from: -30, to: 20, deep: 14, edge: 120 }
  private beasts: readonly Beast[]
  private first = { x: 0, back: 0, up: 0, v: [0, 0, 0] as [number, number, number] }
  private route: [number, number, number][] = []
  private broken = false
  private stir = 12
  private known = false
  private allowed = false
  private t = 0

  constructor(seed: number, beasts: readonly Beast[]) {
    const r = dice(seed ^ 0x2f6e2b1)
    this.r = r
    this.beasts = beasts
    this.wait = 12 + 40 * r()
    const count = 7 + Math.floor(6 * r())
    this.birds = Array.from({ length: count }, (_, i) => {
      // In two ragged lines behind the first, never quite in step.
      const row = Math.ceil(i / 2)
      const side = i % 2 ? 1 : -1
      return {
        size: 0.88 + 0.2 * r(),
        doing: 'away',
        x: 0,
        back: 0,
        up: 0,
        v: [0, 0, 0],
        way: 0,
        beat: r(),
        deep: 0.8,
        fold: 1,
        rear: 0,
        peck: 0,
        look: 0,
        gait: r(),
        spot: { x: 0, back: 0, on: null, along: 0 },
        left: 0,
        next: 4 * r(),
        pecking: 0,
        lookTo: 0,
        wayTo: 0,
        place: [1.9 * row + 0.8 * (r() - 0.5), side * (1.2 * row + 0.8 * r()), 0.9 * (r() - 0.5)],
      }
    })
  }

  layout(field: Meadow) {
    this.field = field
  }

  /** `sun`: its height, degrees. They sleep somewhere else, and do not travel in the rain. */
  hours(sun: number, wet: boolean) {
    this.allowed = sun > 3 && !wet
    if (!this.known) {
      this.known = true
      // Sometimes they are there already.
      if (this.allowed && this.r() < 0.4) this.settle()
    }
    if (sun < 1 && this.mode === 'here') this.go()
  }

  /** Brings them in, or sends them off, now: for looking at it. */
  call() {
    if (this.mode === 'gone' || this.mode === 'here') this.wait = 0
  }

  private settle() {
    this.mode = 'here'
    this.wait = 60 + 110 * this.r()
    for (const b of this.birds) {
      b.spot = this.choose(b)
      const at = this.at(b.spot)
      Object.assign(b, { doing: 'stand', x: at.x, back: at.back, up: at.up, fold: 1, left: 8 * this.r() })
      b.way = b.wayTo = this.r() < 0.5 ? 0 : Math.PI
    }
  }

  /** Where a spot is now: a back moves. */
  private at(s: Spot): { x: number; back: number; up: number } {
    if (!s.on) return { x: s.x, back: s.back, up: 0 }
    const p = perchOf(s.on, s.along)
    return { x: s.on.x + p.x, back: s.on.back, up: p.up }
  }

  private choose(me: Egret): Spot {
    const { r } = this
    const { from, to, deep } = this.field
    const others = this.birds.filter((b) => b !== me && b.doing !== 'away' && b.doing !== 'leave').map((b) => b.spot)
    const herd = this.beasts.filter((b) => !b.away && b.doing !== 'home' && b.size > 0.8)
    if (herd.length && r() < 0.4) {
      const kin = herd.filter((b) => b.kind === 'buffalo')
      const on = (kin.length && r() < 0.75 ? kin : herd)[Math.floor(r() * 8) % (kin.length || herd.length)] ?? herd[0]
      const along = r() < 0.5 ? -0.5 : 0.25
      if (!others.some((o) => o.on === on && o.along === along)) return { x: 0, back: 0, on, along }
    }
    let best: Spot = { x: (from + to) / 2, back: deep / 2, on: null, along: 0 }
    let room = -1
    for (let i = 0; i < 8; i += 1) {
      const by = herd.length && r() < 0.7 ? herd[Math.floor(r() * herd.length)] : null
      const x = clamp(by ? by.x + (r() < 0.5 ? -1 : 1) * (1.8 + 3 * r()) : from + (to - from) * r(), from - 6, to + 6)
      const back = clamp(by ? by.back + 3 * (r() - 0.6) : 0.7 + 3 * r(), 0.6, deep)
      const clear = Math.min(3, ...others.filter((o) => !o.on).map((o) => Math.hypot(o.x - x, o.back - back)))
      if (clear > room) [best, room] = [{ x, back, on: null, along: 0 }, clear]
      if (clear > 1.6) break
    }
    return best
  }

  private come() {
    const { r } = this
    const { from, to } = this.field
    this.mode = 'coming'
    this.broken = false
    const dir = r() < 0.5 ? 1 : -1
    const mid = from + (to - from) * (0.3 + 0.4 * r())
    const high = 12 + 5 * r()
    const f = this.first
    f.back = 34 + 14 * r()
    f.x = -dir * (outside(this.field, f.back) + 4)
    f.up = high + 2
    f.v = [dir * CRUISE, 0, 0]
    // Along behind the trees, past the meadow, and round over it with the way still on.
    this.route = [
      [mid + dir * 8, 30, high],
      [mid + dir * 30, 20, high - 2],
      [mid + dir * 27, 5, high - 4],
      [mid + dir * 9, 5, 5.5],
    ]
    for (const b of this.birds) {
      Object.assign(b, { doing: 'travel', x: f.x - dir * b.place[0], back: f.back + b.place[1], up: f.up + b.place[2], v: [dir * CRUISE, 0, 0], fold: 0, rear: 0, peck: 0 })
      b.way = dir > 0 ? 0 : Math.PI
    }
  }

  /** All of them, the nearest to the first one's fright first. */
  private go() {
    const { r } = this
    this.mode = 'going'
    const here = this.birds.filter((b) => b.doing !== 'away' && b.doing !== 'leave')
    if (!here.length) return
    const start = here[Math.floor(r() * here.length)]
    const dir = start.x > 0 === r() < 0.7 ? 1 : -1
    const f = this.first
    Object.assign(f, { x: start.x, back: start.back, up: 1, v: [dir * 2, 1, 1] })
    this.route = [
      [start.x + dir * 22, 14, 9],
      [dir * (outside(this.field, 54) + 60), 34 + 20 * r(), 17],
    ]
    for (const b of here) {
      b.doing = 'leave'
      b.left = 0.12 * Math.hypot(b.x - start.x, b.back - start.back) * (0.6 + 0.6 * r())
    }
  }

  /** One by itself, for good. */
  private off(b: Egret) {
    b.doing = 'leave'
    b.left = 0
    // Its own way out: `first` is for those that go together.
    b.spot = { x: (this.r() < 0.5 ? -1 : 1) * (outside(this.field, 44) + 30), back: 24 + 20 * this.r(), on: null, along: 1 }
  }

  step(dt: number) {
    this.t += dt
    this.wait -= dt
    const { mode } = this
    if (mode === 'gone') {
      if (this.wait <= 0 && this.allowed) this.come()
      return
    }
    if (mode === 'coming' || mode === 'going') this.lead(dt)
    if (mode === 'here') {
      this.stir -= dt
      const here = this.birds.filter((b) => b.doing !== 'away' && b.doing !== 'leave')
      if (this.wait <= 0 || (here.length < 4 && this.stir <= 0)) this.go()
      else if (this.stir <= 0) {
        this.stir = 9 + 20 * this.r()
        const b = here.filter((o) => o.doing === 'stand')[Math.floor(this.r() * here.length)]
        if (b && this.r() < 0.4) this.off(b)
        else if (b) {
          b.spot = this.choose(b)
          this.spring(b)
          b.doing = 'land'
        }
      }
    }
    for (const b of this.birds) if (b.doing !== 'away') this.one(b, dt)
    if (mode === 'coming' && this.birds.every((b) => b.doing === 'stand' || b.doing === 'walk')) {
      this.mode = 'here'
      this.wait = 70 + 130 * this.r()
    }
    if (mode === 'going' && this.birds.every((b) => b.doing === 'away')) {
      this.mode = 'gone'
      this.wait = 60 + 140 * this.r()
    }
  }

  /** The way the flock takes: a point flown ahead of it. */
  private lead(dt: number) {
    const f = this.first
    if (!this.route.length) return
    const [x, back, up] = this.route[0]
    const far = Math.hypot(x - f.x, back - f.back)
    steer(f.v, [x - f.x, back - f.back, (up - f.up) * 1.2], CRUISE, 3.4 * dt)
    f.x += f.v[0] * dt
    f.back += f.v[1] * dt
    f.up += f.v[2] * dt
    if (far > 6) return
    this.route.shift()
    if (this.route.length || this.mode !== 'coming' || this.broken) return
    // Over the place: they come down one by one, each to a spot of its own.
    this.broken = true
    this.birds.forEach((b, i) => {
      b.left = 0.3 + 0.55 * i + 0.5 * this.r()
    })
  }

  /** Off its feet: the legs throw it up before the wings have hold of the air. */
  private spring(b: Egret) {
    b.v = [Math.cos(b.way) * 1.2, Math.sin(b.way) * 0.5, 2.6]
    b.deep = 1.15
  }

  private one(b: Egret, dt: number) {
    const { r } = this
    b.left -= dt
    b.next -= dt
    if (b.doing === 'stand' || b.doing === 'walk') return this.afoot(b, dt)
    let rear = 0
    if (b.doing === 'leave' && b.up <= this.at({ ...b.spot, on: b.spot.on }).up + 0.01 && b.v[2] === 0 && b.fold > 0.9) {
      // A look up, and then it goes: with the others, or by itself.
      this.perch(b)
      b.peck += (0 - b.peck) * Math.min(1, dt * 8)
      if (b.left > 0) return
      this.spring(b)
    }
    if (b.doing === 'travel' && this.broken && b.left <= 0) {
      b.doing = 'land'
      b.spot = this.choose(b)
    }
    if (b.doing === 'land') {
      const to = this.at(b.spot)
      const dx = to.x - b.x
      const dz = to.back - b.back
      const far = Math.hypot(dx, dz)
      // Down a slope to it, slower and slower, and at the last hardly moving.
      const pace = clamp(0.7 + 0.62 * far, 0.7, CRUISE)
      const want = to.up + Math.min(9, 0.12 + 0.34 * far)
      const sink = clamp((far < 0.5 ? to.up - 0.1 - b.up : want - b.up) * 1.6, -2.6, 2.4)
      const k = pace / Math.max(0.05, far)
      push(b.v, [dx * k, dz * k, sink], HARD * dt)
      rear = clamp(1.25 - far / 3.2, 0, 1)
      if (far < 0.3 && b.up - to.up < 0.12) {
        b.doing = 'stand'
        b.left = 1.5 + 5 * r()
        b.v = [0, 0, 0]
        b.wayTo = b.way = Math.cos(b.way) >= 0 ? 0 : Math.PI
        // The last hand's breadth it takes on its feet.
        this.slip.set(b, [b.x - to.x, b.back - to.back, b.up - to.up])
        return
      }
    } else {
      const alone = b.doing === 'leave' && b.spot.along === 1 && !b.spot.on
      const f = this.first
      const speed = Math.max(0.5, Math.hypot(f.v[0], f.v[1]))
      const [cx, cz] = [f.v[0] / speed, f.v[1] / speed]
      const wave = Math.sin(this.t * 0.9 + b.size * 40)
      const to = alone
        ? [b.spot.x, b.spot.back, 13]
        : [f.x - cx * b.place[0] - cz * b.place[1], f.back - cz * b.place[0] + cx * b.place[1], f.up + b.place[2] + 0.35 * wave]
      const d = [to[0] - b.x, to[1] - b.back, to[2] - b.up]
      if (alone) steer(b.v, [d[0], d[1], clamp(d[2], -3, 3) * 6], CRUISE, 4 * dt)
      else push(b.v, [clamp(f.v[0] + d[0] * 0.8, -11, 11), clamp(f.v[1] + d[1] * 0.8, -6, 6), clamp(f.v[2] + d[2] * 0.9, -2.5, 2.6)], 6 * dt)
      if (Math.abs(b.x) > outside(this.field, b.back) + 1 && b.doing === 'leave') {
        b.doing = 'away'
        return
      }
    }
    b.x += b.v[0] * dt
    b.back += b.v[1] * dt
    b.up = Math.max(b.v[2] > 0 ? b.up : 0, b.up + b.v[2] * dt)
    const along = Math.hypot(b.v[0], b.v[1])
    if (along > 0.4) b.way = wrap(b.way + clamp(wrap(Math.atan2(b.v[1], b.v[0]) - b.way), -5 * dt, 5 * dt))
    // Hard at it going up or stopping, easily on the level, and still on the way down.
    const work = b.doing === 'land' ? (rear > 0.1 ? 1.1 : b.v[2] < -0.8 ? 0.12 : 0.75) : b.v[2] > 0.8 ? 1.1 : Math.sin(this.t * 0.55 + b.size * 60) > 0.75 ? 0.14 : 0.8
    b.deep += (work - b.deep) * Math.min(1, dt * 4)
    b.beat += dt * (b.v[2] > 0.8 || rear > 0.1 ? 3.5 : 2.6)
    b.fold = Math.max(0, b.fold - dt / 0.22)
    b.rear += (rear - b.rear) * Math.min(1, dt * 5)
    b.peck += (0 - b.peck) * Math.min(1, dt * 6)
  }

  private slip = new Map<Egret, [number, number, number]>()

  /** Where it stands is where its spot is. */
  private perch(b: Egret, dt = 0) {
    const at = this.at(b.spot)
    const s = this.slip.get(b)
    const k = s ? Math.exp(-dt * 9) : 0
    if (s) for (let i = 0; i < 3; i += 1) s[i] *= k
    b.x = at.x + (s?.[0] ?? 0)
    b.back = at.back + (s?.[1] ?? 0)
    b.up = at.up + (s?.[2] ?? 0)
  }

  private afoot(b: Egret, dt: number) {
    const { r } = this
    b.fold = Math.min(1, b.fold + dt / 0.45)
    b.rear += (0 - b.rear) * Math.min(1, dt * 6)
    const on = b.spot.on
    // Carried off home, it would rather walk.
    if (on && (on.doing === 'home' || on.away) && this.mode === 'here') {
      b.spot = this.choose(b)
      this.spring(b)
      b.doing = 'land'
      return
    }
    if (b.doing === 'walk') {
      const dir = Math.cos(b.wayTo) >= 0 ? 1 : -1
      if (Math.abs(wrap(b.wayTo - b.way)) < 0.4) {
        b.spot.x += dir * STALK * dt
        b.gait += dt * 1.1
      }
      if (b.left <= 0 || b.spot.x < this.field.from - 8 || b.spot.x > this.field.to + 8) {
        b.doing = 'stand'
        b.left = 3 + 9 * r()
      }
    } else if (b.left <= 0) {
      if (!on && r() < 0.6) {
        b.doing = 'walk'
        b.left = 2 + 6 * r()
        // After the cattle, more often than not.
        const near = this.beasts.filter((o) => !o.away).sort((p, q) => Math.abs(p.x - b.x) - Math.abs(q.x - b.x))[0]
        const toward = near && r() < 0.7 ? near.x > b.x : r() < 0.5
        b.wayTo = toward ? 0 : Math.PI
      } else {
        b.left = 4 + 10 * r()
        if (r() < 0.35) b.wayTo = b.wayTo ? 0 : Math.PI
      }
    }
    if (b.next <= 0) {
      b.next = 0.8 + 3.5 * r()
      b.lookTo = r() < 0.4 ? 0 : 2 * r() - 1
      if (!on && r() < 0.45) b.pecking = 0.5 + 0.5 * r()
    }
    b.pecking = Math.max(0, b.pecking - dt)
    // A slow lean, then a stab; and up again.
    b.peck += ((b.pecking > 0 ? 1 : b.doing === 'walk' ? 0.22 : 0) - b.peck) * Math.min(1, dt * (b.pecking > 0 ? 11 : 4))
    b.look += (b.lookTo - b.look) * Math.min(1, dt * 7)
    b.way = wrap(b.way + clamp(wrap(b.wayTo - b.way), -4 * dt, 4 * dt))
    this.perch(b, dt)
  }
}

/** Turns a speed towards `to`, keeping its pace: by `most` metres a second at most. */
function steer(v: [number, number, number], to: number[], pace: number, most: number) {
  const n = Math.max(1e-3, Math.hypot(to[0], to[1], to[2]))
  push(v, [(to[0] / n) * pace, (to[1] / n) * pace, clamp((to[2] / n) * pace, -2.6, 2.6)], most)
}

/** Changes a speed towards another by `most` at most. */
function push(v: [number, number, number], want: number[], most: number) {
  const d = [want[0] - v[0], want[1] - v[1], want[2] - v[2]]
  const n = Math.hypot(d[0], d[1], d[2])
  const k = n > most ? most / n : 1
  for (let i = 0; i < 3; i += 1) v[i] += d[i] * k
}
