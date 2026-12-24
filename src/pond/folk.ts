/**
 * The people of the far bank, by the clock. There is a path along the water,
 * a village off one end of it, and the fields and the school off the other:
 * who goes to them in the morning comes back along it at noon, and once more
 * in the afternoon, a few at a time and never on the dot. Towards evening
 * somebody flies a kite on the meadow, if it is dry; and after dark somebody
 * may wade along the edge with a lamp, after fish.
 *
 * All of it is the far bank's own metres (`far.ts`): `x` from the middle of the
 * screen, `back` from the water's edge, and further out than the edge is less
 * than nothing. How they look is `folkArt.ts`. Pure.
 */

import { dice } from './weather.ts'

type Rand = () => number

/** When people are on the path, and which way: 1 is out, -1 is home. Hours. */
export const GOING = [
  { from: 7, to: 8.5, way: 1 },
  { from: 10.5, to: 12, way: -1 },
  { from: 12.5, to: 13.5, way: 1 },
  { from: 16.5, to: 18, way: -1 },
] as const
/** When kites go up; the first of them is wound in at `thin`, and the last by `to`. */
export const KITES = { from: 16, thin: 17.75, to: 19 } as const
/** When there are lamps in the water. */
export const LAMPS = { from: 19.25, to: 22.75 } as const

export type Load = 'none' | 'hoe' | 'pole' | 'bag' | 'pack' | 'kite'
export type Hat = 'cone' | 'cap' | 'none'

export interface Look {
  /** 1 is a grown person, 1.65 m. */
  size: number
  hat: Hat
  load: Load
  /** How light what they wear is, 0..1. */
  top: number
  /** The long white dress of an older schoolgirl. */
  dress?: boolean
  bike?: boolean
  /** Sat on the back of somebody's bicycle. */
  child?: boolean
}

/** Anybody at all, as they are to be drawn. */
export interface Body extends Look {
  x: number
  back: number
  /** Which way they face: 1 right, -1 left, and between the two while they turn. */
  face: number
  v: number
  /** Where they are in their stride, or the wheels in theirs, turns. */
  gait: number
  /** 0..1: crouched; and leaning forward, radians. */
  low: number
  lean: number
  /** 0..1: a hand held up. */
  reach: number
  /** 0..1: an umbrella over them. */
  brolly: number
  /** Up off the ground, metres. */
  hop: number
  clock: number
}

const body = (look: Look, x: number, back: number, face: number): Body => ({
  ...look, x, back, face, v: 0, gait: 0, low: 0, lean: 0, reach: 0, brolly: 0, hop: 0, clock: 0,
})

/** How far one goes in two steps, metres. */
export const strideOf = (b: Body) => (b.bike ? 4.4 : (0.5 + 0.5 * b.v) * (0.45 + 0.55 * b.size))

const ease = (v: number, to: number, dt: number, k: number) => v + (to - v) * (1 - Math.exp(-dt * k))
function move(b: Body, dt: number, way: number, want: number) {
  b.v = ease(b.v, want, dt, b.bike ? 1.2 : 4)
  b.x += way * b.v * dt
  b.gait = (b.gait + (b.v * dt) / strideOf(b)) % 1
  b.clock += dt
}
const turn = (b: Body, to: number, dt: number) => {
  b.face += Math.max(-dt * 5, Math.min(dt * 5, to - b.face))
}

// ── On the path ──

/** Those who go together: a worker, two of them talking, children on the way to school. */
export interface Party {
  who: { look: Look; slot: number; lane: number }[]
  pace: number
  school: boolean
}

interface Walker extends Body {
  slot: number
  lane: number
  /** A child that has seen a stone to throw: seconds into it, or -1. */
  play: number
  playAt: number
}
interface Group {
  way: number
  pace: number
  x: number
  who: Walker[]
}

const grown = (r: Rand, more: Partial<Look>): Look => ({ size: 0.95 + 0.1 * r(), hat: 'cone', load: 'none', top: 0.12 + 0.22 * r(), ...more })
const child = (r: Rand): Look => ({ size: 0.68 + 0.12 * r(), hat: r() < 0.6 ? 'cap' : 'none', load: 'pack', top: 0.8 + 0.15 * r() })

/** The village: the same people every day, and the same ones coming home as went out. */
export function village(seed: number): Party[] {
  const r = dice(seed ^ 0x6b43a9b5)
  const one = (look: Look, pace: number): Party => ({ who: [{ look, slot: 0, lane: 0 }], pace, school: false })
  const children = (n: number): Party => ({
    who: Array.from({ length: n }, (_, i) => ({ look: child(r), slot: -i * (0.75 + 0.5 * r()), lane: 0.5 * (r() - 0.5) })),
    pace: 1.02 + 0.12 * r(),
    school: true,
  })
  const girls = (): Party => ({
    who: [0, 1].map((i) => ({ look: { size: 0.95, hat: i ? 'none' : 'cone', load: 'none', top: 1, dress: true, bike: true } as Look, slot: -i * 1.5, lane: 0.55 * i })),
    pace: 2.6 + 0.3 * r(),
    school: true,
  })
  return [
    one(grown(r, { load: 'hoe' }), 1.3),
    one(grown(r, { load: 'pole' }), 1.36),
    children(3),
    one(grown(r, { bike: true }), 3.1),
    { who: [{ look: grown(r, { load: 'hoe' }), slot: 0, lane: 0 }, { look: grown(r, { load: 'bag', size: 0.94 }), slot: -0.95, lane: 0.3 }], pace: 1.2, school: false },
    { ...one(grown(r, { bike: true, child: true, hat: 'cap' }), 2.8), school: true },
    girls(),
    one(grown(r, { load: 'bag', hat: 'cap', top: 0.5 }), 1.42),
    children(2),
    one(grown(r, { load: 'pole', size: 0.93 }), 1.3),
    { who: [{ look: grown(r, { hat: 'none', top: 0.4 }), slot: 0, lane: 0 }, { look: child(r), slot: -0.7, lane: 0.25 }], pace: 1.05, school: true },
    one(grown(r, { bike: true, hat: 'cap', top: 0.42 }), 3.4),
    children(4),
  ]
}

/** Seconds between one party and the next, in the thick of it. */
const GAP = [28, 105] as const
/** No more parties than this on the path at once. */
const MOST = 4
/** Where the path is, metres back from the water. */
export const PATH = 1.15

// ── Kites ──

export interface Kite {
  shape: 'crescent' | 'diamond'
  /** Metres from the hand that holds it, up being up. */
  x: number
  y: number
  /** How it leans, radians. */
  roll: number
  tail: { x: number; y: number }[]
  /** How long the line is; less than a metre and it is under an arm. */
  line: number
}
type Doing = 'come' | 'run' | 'fly' | 'wind' | 'go'
export interface Flier extends Body {
  doing: Doing
  t: number
  spot: number
  long: number
  /** When it is time to go home, hours. */
  until: number
  kite: Kite
  angle: number
  spin: number
  tug: number
  seed: number
  friend: Body | null
}

// ── Lamps ──

type Fishing = 'come' | 'wade' | 'look' | 'strike' | 'lift' | 'go'
export interface Fisher extends Body {
  doing: Fishing
  t: number
  long: number
  way: number
  spot: number
  /** Where the light falls: ahead of them on the water, metres, and how strong. */
  beam: number
  lit: number
  /** 0..1: the spear in the water. */
  stab: number
  /** 0..1: something on the end of it. */
  fish: number
}
/** How far out they wade, metres from the edge. */
const WADE = 2.4

export interface Ground {
  /** Half the screen's width at a depth, metres. */
  edge: (back: number) => number
  /** The open meadow. */
  from: number
  to: number
  /** How high the sky goes, metres. */
  sky: number
}

/** How long before anybody looked it had been going on, seconds. */
const BEFORE = 300

export class Folk {
  groups: Group[] = []
  fliers: Flier[] = []
  fishers: Fisher[] = []
  /** Which end of the path the village is at. */
  readonly home: 1 | -1
  private readonly cast: Party[]
  private ground: Ground = { edge: () => 100, from: -40, to: 32, sky: 34 }
  private hour = 12
  private sunday = false
  private wet = false
  private breeze: 1 | -1 = 1
  private known = false
  private gap = 0
  private last: number[] = []
  private kites = 0
  private kiteIn = 0
  private lamps = 0
  private lampIn = 0
  private quiet = false
  private readonly r: Rand
  private readonly splash: (x: number, back: number, s: number) => void

  constructor(seed: number, r: Rand = Math.random, splash: (x: number, back: number, s: number) => void = () => {}) {
    this.cast = village(seed)
    this.home = dice(seed ^ 0x1f123bb5)() < 0.5 ? -1 : 1
    this.r = r
    this.splash = splash
  }

  layout(g: Ground) {
    this.ground = g
  }

  private between([a, b]: readonly [number, number]) {
    return a + (b - a) * this.r()
  }

  /** What time it is; and if that is not where it was a moment ago, whoever is about by then. */
  hours(hour: number, o: { sunday?: boolean; wet?: boolean; breeze?: 1 | -1 } = {}) {
    const fresh = !this.known || Math.abs(hour - this.hour) > 0.25
    this.hour = hour
    this.sunday = !!o.sunday
    this.wet = !!o.wet
    if (o.breeze) this.breeze = o.breeze
    if (!fresh) return
    this.known = true
    this.groups = []
    this.fliers = []
    this.fishers = []
    this.gap = this.between([0, 60])
    const n = this.r()
    this.kites = n < 0.2 ? 1 : n < 0.65 ? 2 : 3
    this.kiteIn = this.between([0, 30])
    this.lamps = this.r() < 0.3 ? 2 : 1
    this.lampIn = this.between([0, 40])
    this.quiet = true
    for (let i = 0; i < BEFORE * 12; i += 1) this.step(1 / 12)
    this.quiet = false
  }

  step(dt: number) {
    this.path(dt)
    this.meadow(dt)
    this.water(dt)
  }

  /** Everybody there is, for a test or for whoever wants to count them. */
  get all(): Body[] {
    return [...this.groups.flatMap((g) => g.who), ...this.fliers.flatMap((f) => (f.friend ? [f, f.friend] : [f])), ...this.fishers]
  }

  private path(dt: number) {
    const { hour, r } = this
    const when = GOING.find((w) => hour >= w.from && hour < w.to)
    if (when) {
      // One or two early, one or two late, and most of them between.
      const thick = Math.min(1, 0.3 + 2.4 * Math.min(hour - when.from, when.to - hour))
      this.gap -= dt * thick
      if (this.gap <= 0 && this.groups.length < MOST) {
        this.gap = this.between(GAP)
        const open = this.cast.map((_, i) => i).filter((i) => !this.last.includes(i) && !(this.sunday && this.cast[i].school))
        const pick = open[Math.floor(r() * open.length)]
        this.last = [...this.last, pick].slice(-5)
        const p = this.cast[pick]
        const way = when.way * -this.home
        const x = -way * (this.ground.edge(PATH) + 2)
        this.groups.push({
          way,
          pace: p.pace * (0.95 + 0.1 * r()),
          x,
          who: p.who.map(({ look, slot, lane }) => {
            const b = body(look, x + way * slot, PATH + lane, way)
            const plays = look.load === 'pack' && look.size < 0.8 && r() < 0.35
            return { ...b, gait: r(), clock: r() * 50, brolly: this.wet ? 1 : 0, slot, lane, play: -1, playAt: plays ? (r() - 0.5) * 1.3 * this.ground.edge(PATH) : NaN }
          }),
        })
      }
    }
    for (const g of this.groups) {
      const hurry = this.wet ? 1.2 : 1
      const waiting = g.who.some((b) => b.play >= 0)
      g.x += g.way * g.pace * hurry * (waiting ? 0.45 : 1) * dt
      g.who.forEach((b, i) => {
        // Nobody keeps step for long: they fall behind a little, and catch up.
        const slot = g.x + g.way * (b.slot + 0.22 * Math.sin(b.clock * 0.31 + i * 2.1))
        const late = (slot - b.x) * g.way
        if (b.play < 0 && (b.x - b.playAt) * g.way > 0 && !this.wet) {
          b.playAt = NaN
          b.play = 0
        }
        if (b.play >= 0) this.pebble(b, dt, g.way)
        else {
          const pace = g.pace * hurry
          move(b, dt, g.way, Math.max(0.25 * pace, Math.min(b.bike ? pace * 1.4 : Math.max(2.5, pace * 1.3), pace + 0.7 * late)))
          b.back = ease(b.back, PATH + b.lane, dt, 1.5)
          turn(b, g.way, dt)
          b.low = ease(b.low, 0, dt, 5)
          b.reach = ease(b.reach, 0, dt, 5)
          b.lean = ease(b.lean, b.bike ? 0.22 : b.v > 1.8 ? 0.2 : 0.05, dt, 3)
        }
        b.brolly = ease(b.brolly, this.wet ? 1 : 0, dt, 1.4)
      })
    }
    this.groups = this.groups.filter((g) => g.who.some((b) => b.x * g.way < this.ground.edge(b.back) + 2))
  }

  /** Down to the edge, a stone out of the grass, and into the water with it. */
  private pebble(b: Walker, dt: number, way: number) {
    const was = b.play
    b.play += dt
    const t = b.play
    move(b, dt, way, t < 0.5 ? 0.6 : 0)
    b.back = ease(b.back, 0.35, dt, 1.6)
    b.low = ease(b.low, t > 0.9 && t < 1.9 ? 1 : 0, dt, 6)
    b.reach = ease(b.reach, t > 2.2 && t < 2.75 ? 1 : 0, dt, t < 2.75 ? 7 : 16)
    b.lean = ease(b.lean, t > 2.75 && t < 3.2 ? 0.35 : 0, dt, 9)
    if (was < 3.5 && t >= 3.5 && !this.quiet) this.splash(b.x + way * 2.4, -4 - 4 * this.r(), 0.55)
    if (t > 4.6) b.play = -1
  }

  private meadow(dt: number) {
    const { hour, r, ground, breeze } = this
    const dry = !this.wet
    if (dry && hour >= KITES.from && hour < KITES.thin && this.fliers.length < this.kites) {
      this.kiteIn -= dt
      if (this.kiteIn <= 0) {
        this.kiteIn = this.between([15, 70])
        const kid = r() < 0.55
        const long = Math.min(ground.sky * 0.86, kid ? 15 + 7 * r() : 22 + 8 * r()) / Math.sin(ANGLE)
        const spot = this.clearing(long)
        if (spot !== null) {
          const back = 3.5 + 5 * r()
          const x = this.home * (ground.edge(back) + 2)
          const look: Look = kid ? { ...child(r), load: 'kite', top: 0.15 + 0.7 * r() } : grown(r, { load: 'kite', hat: r() < 0.5 ? 'none' : 'cap' })
          const b = body(look, x, back, -this.home)
          this.fliers.push({
            ...b,
            clock: r() * 50,
            doing: 'come',
            t: 0,
            spot,
            long,
            until: KITES.thin + (KITES.to - 0.1 - KITES.thin) * r(),
            kite: { shape: kid ? 'diamond' : 'crescent', x: 0, y: 1, roll: 0, tail: Array.from({ length: kid ? 7 : 3 }, () => ({ x: 0, y: 1 })), line: 0 },
            angle: 0.3,
            spin: 0,
            tug: 0,
            seed: r() * 100,
            friend: r() < 0.5 ? { ...body({ ...child(r), load: 'none', top: 0.2 + 0.6 * r() }, x + this.home, back + 0.5, -this.home), clock: r() * 50 } : null,
          })
        }
      }
    }
    for (const f of this.fliers) {
      f.t += dt
      const late = hour >= f.until || !dry
      const to = (d: Doing) => {
        f.doing = d
        f.t = 0
      }
      const k = f.kite
      if (f.doing === 'come') {
        const way = Math.sign(f.spot - f.x)
        move(f, dt, way, 1.3)
        turn(f, way, dt)
        if (late) to('go')
        else if ((f.spot - f.x) * way < 0.4) to('run')
      } else if (f.doing === 'run') {
        // Into the wind with it, and the line running out behind.
        const go = f.t > 1.2 && f.t < 5.6
        move(f, dt, -breeze, go ? 2.7 : 0)
        turn(f, -breeze, dt)
        f.reach = ease(f.reach, 1, dt, 3)
        k.line = Math.max(1, k.line + (go ? 1.9 : 0) * dt)
        if (f.t > 6) to('fly')
      } else if (f.doing === 'fly') {
        move(f, dt, breeze, 0)
        turn(f, breeze, dt)
        // Let out in lengths, with a pull between them; and a pull now and then to keep it up.
        const pull = Math.sin(f.clock * 1.9) * Math.sin(f.clock * 0.23 + f.seed)
        f.tug = ease(f.tug, pull > 0.72 || (k.line < f.long - 0.5 && Math.sin(f.clock * 2.6) > 0.5) ? 1 : 0, dt, 6)
        f.reach = ease(f.reach, 0.85 - 0.45 * f.tug, dt, 7)
        f.lean = ease(f.lean, -0.1 - 0.08 * f.tug, dt, 4)
        k.line = Math.min(f.long, k.line + 1.5 * (1 - f.tug) * dt)
        if (late) to('wind')
      } else if (f.doing === 'wind') {
        turn(f, breeze, dt)
        move(f, dt, breeze, 0)
        // Hand over hand.
        f.reach = ease(f.reach, 0.6 + 0.35 * Math.sin(f.clock * 6), dt, 10)
        f.lean = ease(f.lean, -0.05, dt, 4)
        k.line = Math.max(0, k.line - (dry ? 1.1 : 2) * dt)
        if (k.line < 0.9) to('go')
      } else {
        k.line = Math.max(0, k.line - dt)
        f.reach = ease(f.reach, 0, dt, 4)
        f.lean = ease(f.lean, 0.04, dt, 4)
        move(f, dt, this.home, this.wet ? 2.1 : 1.25)
        turn(f, this.home, dt)
      }
      this.sail(f, dt)
      const o = f.friend
      if (o) {
        o.back = f.back + 0.5
        const by = f.x + (f.doing === 'go' || f.doing === 'come' ? this.home * (f.doing === 'come' ? 1.1 : -1.1) : -breeze * 1.8)
        const off = by - o.x
        const way = Math.sign(off) || 1
        const walking = Math.abs(off) > 0.3 || f.doing === 'go' || f.doing === 'come'
        move(o, dt, way, walking ? Math.min(3, Math.abs(off) * 1.6) : 0)
        turn(o, walking ? way : breeze, dt)
        // It looks up at it, and points, and cannot keep still.
        const glad = !walking && f.doing === 'fly' ? Math.max(0, Math.sin(o.clock * 0.41) - 0.55) * 2.2 : 0
        o.reach = ease(o.reach, glad > 0 ? 1 : 0, dt, 4)
        o.hop = glad > 0.5 ? 0.16 * Math.abs(Math.sin(o.clock * 6.5)) : ease(o.hop, 0, dt, 12)
      }
    }
    this.fliers = this.fliers.filter((f) => f.doing !== 'go' || f.x * this.home < ground.edge(f.back) + 3)
  }

  /** Somewhere on the open meadow, away from the others, with sky downwind of it. */
  private clearing(long: number): number | null {
    const { from, to, edge } = this.ground
    for (let i = 0; i < 30; i += 1) {
      const x = from + (to - from) * this.r()
      const over = x + this.breeze * (long * Math.cos(ANGLE) + 6)
      if (Math.abs(over) < edge(0) - 4 && this.fliers.every((f) => Math.abs(f.spot - x) > 11)) return x
    }
    return null
  }

  /** The kite on its line: up where the wind holds it, never still, and its tail after it. */
  private sail(f: Flier, dt: number) {
    const k = f.kite
    const out = Math.min(1, Math.max(0, (k.line - 1) / 7))
    const t = f.clock + f.seed
    const wander = 0.1 * Math.sin(t * 0.37) + 0.07 * Math.sin(t * 0.83 + 1) + 0.03 * Math.sin(t * 2.1)
    const to = 0.25 + (ANGLE - 0.25 + wander + 0.09 * f.tug) * out
    f.spin += ((to - f.angle) * 5 - f.spin * 2.2) * dt
    f.angle += f.spin * dt
    // Side to side of the wind it goes towards us and away; what shows of that is the line, shorter and longer.
    const sway = 1 - 0.07 * (1 + Math.sin(t * 0.51 + 2)) * out
    const was = { x: k.x, y: k.y }
    const [hx, hy] = handOf(f)
    const off = Math.max(0.35, k.line)
    k.x = f.x + hx + (k.line > 0.9 ? this.breeze : -f.face * 0.6) * Math.cos(f.angle) * off * sway
    k.y = hy + Math.sin(f.angle) * off
    const lean = Math.max(-0.7, Math.min(0.7, 0.16 * f.spin * k.line * 0.2 + 0.16 * Math.sin(t * 1.3) + 0.1 * Math.sin(t * 2.9)))
    k.roll = ease(k.roll, out * (lean - 0.2 * this.breeze), dt, 5)
    let from = k as { x: number; y: number }
    const seg = k.shape === 'diamond' ? 0.42 : 0.4
    k.tail.forEach((p, i) => {
      if (Math.abs(p.x - was.x) > 12) Object.assign(p, { x: from.x, y: from.y - seg })
      p.x += (this.breeze * (1.6 + 0.8 * Math.sin(t * 3.1 - i * 0.9)) * out) * dt
      p.y -= (1.9 + 0.7 * Math.sin(t * 2.3 - i * 1.1)) * dt
      const d = Math.hypot(p.x - from.x, p.y - from.y) || 1
      p.x = from.x + ((p.x - from.x) / d) * seg
      p.y = from.y + ((p.y - from.y) / d) * seg
      from = p
    })
  }

  private water(dt: number) {
    const { hour, r, ground } = this
    if (!this.wet && hour >= LAMPS.from && hour < LAMPS.to && this.fishers.length < this.lamps) {
      this.lampIn -= dt
      if (this.lampIn <= 0) {
        this.lampIn = this.between([60, 200])
        const out = ground.edge(0)
        this.fishers.push({
          ...body(grown(r, { hat: 'none', load: 'none', top: 0.35 }), this.home * (out + 2), PATH, -this.home),
          clock: r() * 50, doing: 'come', t: 0, long: 0, way: r() < 0.5 ? 1 : -1, spot: (r() - 0.5) * 1.5 * out, beam: 1.6, lit: 1, stab: 0, fish: 0,
        })
      }
    }
    const done = this.wet || hour >= LAMPS.to || hour < 12
    for (const f of this.fishers) {
      f.t += dt
      const to = (d: Fishing, long = 0) => {
        f.doing = d
        f.t = 0
        f.long = long
      }
      if (f.doing === 'come') {
        const way = Math.sign(f.spot - f.x)
        move(f, dt, way, 1.25)
        turn(f, way, dt)
        if ((f.spot - f.x) * way < 0.4) to('wade', 3)
        if (done) to('go')
      } else if (f.doing === 'go') {
        f.back = ease(f.back, PATH, dt, 0.9)
        f.lean = ease(f.lean, 0.04, dt, 3)
        f.stab = ease(f.stab, 0, dt, 4)
        move(f, dt, this.home, f.back > 0.4 ? 1.3 : 0.35)
        turn(f, this.home, dt)
      } else {
        f.back = ease(f.back, -WADE - 0.5 * Math.sin(f.clock * 0.05), dt, 0.5)
        if (Math.abs(f.x) > ground.edge(0) * 0.86) f.way = -Math.sign(f.x)
        turn(f, f.way, dt)
        const slow = f.doing === 'wade' ? 0.32 * (0.6 + 0.4 * Math.sin(f.clock * 1.7)) : 0
        const step = Math.floor(f.gait * 2)
        move(f, dt, f.way, slow)
        if (Math.floor(f.gait * 2) !== step && !this.quiet) this.splash(f.x + f.way * 0.3, f.back, 0.22)
        f.lean = ease(f.lean, f.doing === 'strike' ? 0.75 : f.doing === 'look' ? 0.42 : 0.24, dt, f.doing === 'strike' ? 14 : 2.5)
        if (f.doing === 'wade' && f.t > f.long) to('look', this.between([2.5, 5]))
        else if (f.doing === 'look' && f.t > f.long) to(r() < 0.55 ? 'strike' : 'wade', this.between([5, 13]))
        else if (f.doing === 'strike') {
          const was = f.stab
          f.stab = ease(f.stab, 1, dt, 20)
          if (was < 0.6 && f.stab >= 0.6 && !this.quiet) this.splash(f.x + f.way * f.beam, f.back, 0.75)
          if (f.t > 0.7) {
            f.fish = r() < 0.6 ? 1 : 0
            to('lift')
          }
        } else if (f.doing === 'lift') {
          f.stab = ease(f.stab, 0, dt, 3.5)
          // Off the spear, and into the basket at the hip.
          if (f.t > 2.6) f.fish = 0
          if (f.t > 3) to('wade', this.between([5, 13]))
        }
        if (done) to('go')
      }
      // The light goes over the water ahead, and stays where something moved.
      const sweep = f.doing === 'wade' || f.doing === 'come' ? 0.75 * Math.sin(f.clock * 0.9) : 0.12 * Math.sin(f.clock * 1.3)
      f.beam = ease(f.beam, 1.75 + sweep, dt, 3)
    }
    this.fishers = this.fishers.filter((f) => f.doing !== 'go' || f.x * this.home < ground.edge(PATH) + 3)
  }
}

/** How steeply a kite stands on its line, radians. */
export const ANGLE = 0.98

/** Where the hand is that holds the line: from the feet, metres, the way they face already in it. */
export const handOf = (b: Body): readonly [number, number] => [b.face * (0.34 - 0.06 * b.reach) * b.size, (0.95 + 0.62 * b.reach) * b.size + b.hop]
