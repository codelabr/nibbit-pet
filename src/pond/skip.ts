import { downAt, metreAt, outAt } from './far.ts'
import { slantAt } from './depth.ts'

/**
 * Skipping stones in the big pond (UX "Ném thia lia"; architecture §9). A toy,
 * not a game: no ticket, no score but your own record. Pure, for `skip.test.ts`.
 *
 * It flies in metres and seconds, over the same pond the boat is on (`far.ts`):
 * an arm throws a stone at eighteen metres a second and no more, so it goes
 * some forty metres, a good way out over the near water and never to the far
 * bank; and being further off it is smaller, slower on the screen, and its hops
 * closer together, with nobody having to say so.
 *
 * Each bounce keeps most of its speed across the water and a little less of
 * its speed up, so the hops get shorter and flatter until it is too slow to
 * skip, and sinks. It has to come at the water flat, and spinning: too steep,
 * or knocked head over heels, it goes straight in.
 *
 * Whatever stands in its way (`Solid`) it runs into: off a boulder it glances
 * or comes back, stalks take the speed out of it, a floating leaf gives under it.
 */

export const GRAVITY = 9.81
/** Let go this high above the water, metres. */
export const RELEASE_H = 0.45
/** Speed kept across the water at each bounce. */
export const KEEP = 0.86
/** Share of the downward speed that comes back up. */
export const REBOUND = 0.8
/** Slower than this across the water, it sinks, m/s. */
export const SINK_SPEED = 3.2
/** Steeper than this at the water, it sinks. */
export const SINK_ANGLE = (24 * Math.PI) / 180
/** As fast as an arm throws, however hard the flick, m/s. */
export const MAX_SPEED = 18
/** A flick this fast is about two thirds of that, px/s. */
const FLICK = 1100
/** It is followed in steps this short: at its fastest, less than the width of a stalk. */
const TICK = 1 / 240

/** The pond as it is on the screen: its middle, and the top of the water, px. */
export interface View {
  middle: number
  horizon: number
}

/** A place on the water: metres right of the pond's middle, and out from whoever looks. */
export interface Place {
  x: number
  out: number
}

export function onScreen(v: View, p: Place): { x: number; y: number; d: number; metre: number } {
  const d = downAt(p.out, v.horizon)
  const metre = metreAt(d)
  return { x: v.middle + p.x * metre, y: v.horizon * (1 - d), d, metre }
}

export function onWater(v: View, x: number, y: number): Place {
  const d = 1 - y / v.horizon
  return { x: (x - v.middle) / metreAt(d), out: outAt(d, v.horizon) }
}

/**
 * Something in the way, as it stands on the screen: the middle of its foot,
 * how far that goes to either side and up and down, and how tall it is, px.
 *
 * - `hard`: a stone or a log. Hit from the side it throws the stone back or
 *   off to one side; from above, the stone clatters on over it.
 * - `stalks`: they let it through, slower.
 * - `land`: earth and grass; it stops there.
 * - `leaf`: flat on the water, and gives. `weed`: the same, and hardly there.
 */
export interface Solid {
  /** Which thing this is: the list is made anew every frame, the things are not. */
  id: object
  x: number
  y: number
  rx: number
  ry: number
  top: number
  kind: 'hard' | 'land' | 'stalks' | 'leaf' | 'weed'
  /** What it sounds like when it is struck. */
  sound: 'stone' | 'wood' | 'leaf'
  /** What the stone has left of its speed after it: into it, for something hard. */
  keep: number
  hit?: (blow: Blow) => void
}

/** How a stone struck something: how hard, 0..1; how fast it was going, m/s across and out; and where, px. */
export interface Blow {
  hard: number
  vx: number
  vo: number
  x: number
  y: number
}

export type Happening = { what: 'skip' | 'sink' | 'stop'; x: number; y: number; hard: number } | { what: 'knock'; x: number; y: number; hard: number; solid: Solid }

export class Stone {
  x: number
  out: number
  /** Above the water, metres; and how fast it goes: across, out, and up. */
  h: number
  vx: number
  vo: number
  vz: number
  t = 0
  bounces = 0
  sunk = false
  /** Flat and spinning, as it was thrown. */
  flat = true
  private rest = 0
  /** What it is over, or in. */
  private readonly over = new Set<object>()

  /** `way` is a unit step over the water, `speed` m/s, `down` radians below level. */
  constructor(from: Place, way: { x: number; out: number }, speed: number, down: number, h = RELEASE_H) {
    const v = Math.min(MAX_SPEED, Math.max(0, speed))
    this.x = from.x
    this.out = from.out
    this.h = h
    this.vx = way.x * v
    this.vo = way.out * v
    this.vz = -v * Math.tan(Math.max(0, down))
  }

  get speed() {
    return Math.hypot(this.vx, this.vo)
  }

  /**
   * Where it is this instant, between one tick and the next. Drawn at the ticks
   * themselves it went three of them in one frame and five in another, and shook.
   */
  get now(): Place & { h: number } {
    const t = this.sunk ? 0 : this.rest
    return { x: this.x + this.vx * t, out: this.out + this.vo * t, h: Math.max(0, this.h + this.vz * t) }
  }

  step(dt: number, view: View, solids: readonly Solid[], tell: (h: Happening) => void) {
    this.rest += dt
    while (this.rest >= TICK && !this.sunk) {
      this.rest -= TICK
      this.tick(view, solids, tell)
    }
  }

  private slow(keep: number) {
    this.vx *= keep
    this.vo *= keep
  }

  private tick(view: View, solids: readonly Solid[], tell: (h: Happening) => void) {
    const was = { x: this.x, out: this.out, h: this.h }
    this.t += TICK
    this.vz -= GRAVITY * TICK
    this.x += this.vx * TICK
    this.out += this.vo * TICK
    this.h += this.vz * TICK
    const p = onScreen(view, this)
    let under: Solid | null = null
    for (const s of solids) {
      const [dx, dy] = [p.x - s.x, p.y - s.y]
      const { id } = s
      if ((dx / s.rx) ** 2 + (dy / s.ry) ** 2 >= 1) {
        this.over.delete(id)
        continue
      }
      const before = this.over.has(id)
      this.over.add(id)
      if (s.kind === 'leaf' || s.kind === 'weed') {
        if (!under || s.kind === 'leaf') under = s
        continue
      }
      if (this.h * p.metre >= s.top) continue
      const hard = Math.min(1, this.speed / MAX_SPEED)
      const blow: Blow = { hard, vx: this.vx, vo: this.vo, x: p.x, y: p.y }
      if (s.kind === 'land') {
        this.sunk = true
        s.hit?.(blow)
        tell({ what: 'stop', x: p.x, y: p.y + this.h * p.metre, hard })
        return
      }
      if (s.kind === 'stalks') {
        if (before) continue
        s.hit?.(blow)
        tell({ what: 'knock', x: p.x, y: p.y, hard, solid: s })
        this.slow(s.keep)
        // Off to the side it struck them on, a little.
        this.vx += Math.sign(dx || 1) * 0.12 * this.speed
        continue
      }
      s.hit?.(blow)
      if (before && was.h * p.metre >= s.top - 1) {
        // Down on the top of it: a clatter, and on.
        this.h = s.top / p.metre
        const fall = Math.abs(this.vz)
        if (fall > 0.6) tell({ what: 'knock', x: p.x, y: p.y + s.top, hard: Math.min(1, fall / 5), solid: s })
        this.vz = Math.max(0.5, fall * 0.4)
        // Never to rest there: it is a stone on a wet round thing.
        this.slow(this.speed > 1.2 ? 0.7 : 1)
        this.flat = false
        continue
      }
      // Into the side of it. Which way that faces, on the water and not on the screen:
      let nx = (dx / s.rx ** 2) * p.metre
      let no = (dy / s.ry ** 2) * p.metre * slantAt(p.d)
      const n = Math.hypot(nx, no) || 1
      nx /= n
      no /= n
      const into = this.vx * nx + this.vo * no
      Object.assign(this, was)
      this.over.delete(id)
      if (into >= 0) {
        // Already on its way off it.
        this.x += nx * 0.03
        this.out += no * 0.03
        continue
      }
      const square = -into / (this.speed || 1)
      tell({ what: 'knock', x: p.x, y: p.y + this.h * p.metre, hard: Math.min(1, -into / 12), solid: s })
      this.vx -= (1 + s.keep) * into * nx
      this.vo -= (1 + s.keep) * into * no
      this.slow(0.85)
      if (square > 0.4) {
        // Square on, it is knocked up in the air, tumbling. A glance leaves it flat.
        this.flat = false
        this.vz = 0.8 - 0.09 * into
      }
      this.x += nx * 0.03
      this.out += no * 0.03
      return
    }
    if (this.h > 0) return
    // At the water.
    this.h = 0
    const fall = -this.vz
    if (under) {
      const hard = Math.min(1, this.speed / MAX_SPEED)
      under.hit?.({ hard, vx: this.vx, vo: this.vo, x: p.x, y: p.y })
      tell({ what: 'knock', x: p.x, y: p.y, hard, solid: under })
      this.slow(under.keep)
      if (under.kind === 'leaf') {
        // It gives, and tips the stone off the way it leans.
        this.vz = fall * 0.45
        this.vx += Math.sign(p.x - under.x || 1) * 0.15 * this.speed
        if (this.speed > SINK_SPEED * 0.6) return
      }
    }
    const steep = Math.atan2(fall, this.speed) > SINK_ANGLE
    if (!this.flat || steep || this.speed < SINK_SPEED) {
      this.sunk = true
      tell({ what: 'sink', x: p.x, y: p.y, hard: Math.min(1, 0.4 + fall / 8) })
      return
    }
    this.bounces += 1
    tell({ what: 'skip', x: p.x, y: p.y, hard: Math.min(1, 0.25 + fall / 6) })
    this.slow(KEEP)
    this.vz = fall * REBOUND
  }
}

/** How fast and how steep a flick of the pointer throws: px/s on the screen in, m/s and radians out. */
export function fromFlick(vx: number, vy: number): { speed: number; down: number } {
  const flick = Math.hypot(vx, vy)
  // An arm has a most it can do: the faster the flick, the less there is to add.
  const speed = MAX_SPEED * (1 - Math.exp(-flick / FLICK))
  // Up the screen is away across the water, and flat; down the screen goes into it.
  return { speed, down: vy <= 0 ? 0.01 : 0.6 }
}

/**
 * Which way over the water a line on the screen goes, from a place on it. A
 * straight line there is a straight line here, so it goes where it was aimed.
 */
export function wayFrom(v: View, x: number, y: number, sx: number, sy: number): { x: number; out: number } {
  const n = Math.hypot(sx, sy) || 1
  const a = onWater(v, x, y)
  const b = onWater(v, x + sx / n, y + sy / n)
  const far = Math.hypot(b.x - a.x, b.out - a.out) || 1
  return { x: (b.x - a.x) / far, out: (b.out - a.out) / far }
}
