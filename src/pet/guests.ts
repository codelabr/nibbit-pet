import { Beast, guestPx, type Mood } from './beast.ts'
import { FACING, type GuestKind } from './guestArt.ts'
import type { LotusPaints } from './lotus.ts'
import { stream } from './wind.ts'

/**
 * The week's guest visiting the corner (UX "Khách của tuần chỉ ghé ao góc lúc
 * bạn vừa nghỉ xong"): it comes in, stays about twenty seconds with the
 * reward, and goes. In working hours the corner stays as quiet as it was.
 *
 * How each comes and goes is its own:
 * - **in the air** (dragonfly, butterfly, firefly, kingfisher) it flies in from
 *   off the side of the screen and lands on a plant. A dragonfly dashes and
 *   stops dead; a butterfly bobs and wanders; a firefly drifts;
 * - **in the water** (fish, tadpole, turtle, heron) it surfaces beside the
 *   leaf, rising out of the bottom of the overlay — which is the waterline —
 *   and sinks back the same way;
 * - **the snail** is simply on the leaf's rim, and crawls a little way.
 *
 * Clicking it makes it shy (architecture §"Khách"): a flyer or a swimmer
 * leaves at once, the turtle pulls its head in for a few seconds, the heron
 * steps out. Four clicks in six seconds and even the turtle goes. In the
 * corner a guest only avoids, it is never curious: the water here is where a
 * click falls through to the desktop, so there is no water to hold a pointer
 * still on.
 */

type Way = 'air' | 'water' | 'crawl'

const WAY: Record<GuestKind, Way> = {
  dragonfly: 'air',
  butterfly: 'air',
  firefly: 'air',
  kingfisher: 'air',
  fish: 'water',
  tadpole: 'water',
  turtle: 'water',
  heron: 'water',
  snail: 'crawl',
}

/** How long a visit lasts, seconds. */
export const STAY = 20
const COME = 3
const GO = 2.6

/** Four clicks in six seconds and it leaves, as a poked frog does. */
export const POKES = 4
export const POKE_WINDOW = 6

export type Phase = 'in' | 'stay' | 'out' | 'gone'

/** Where a visit is at time t (seconds since it began). `left` is when it was startled, if it was. */
export function phaseAt(t: number, left?: number): Phase {
  if (left !== undefined && t >= left) return t - left < GO * 0.6 ? 'out' : 'gone'
  if (t < COME) return 'in'
  if (t < COME + STAY) return 'stay'
  if (t < COME + STAY + GO) return 'out'
  return 'gone'
}

/**
 * A dash and a stop: most of the way covered in the first part of each leg,
 * then hanging nearly still — which is what makes a dragonfly a dragonfly.
 * `u` 0..1 over the whole flight; three legs; returns 0..1 along the path.
 */
export function dash(u: number): number {
  const legs = 3
  const k = Math.min(legs - 1e-9, Math.max(0, u * legs))
  const i = Math.floor(k)
  const f = k - i
  const eased = 1 - Math.pow(1 - Math.min(1, f / 0.55), 3)
  return (i + eased) / legs
}

/** A smooth start and stop. */
const ease = (u: number) => {
  const c = Math.min(1, Math.max(0, u))
  return c * c * (3 - 2 * c)
}

/** Counts clicks on a guest; says whether this one sends it away. */
export class Shy {
  private times: number[] = []
  /** Returns true when this click is the one too many. */
  poke(t: number): boolean {
    this.times = this.times.filter((x) => t - x < POKE_WINDOW)
    this.times.push(t)
    return this.times.length >= POKES
  }
}

export interface Spot {
  x: number
  y: number
}

export interface VisitOptions {
  kind: GuestKind
  /** Where it settles: a plant's head for a flyer, the water beside the leaf for a swimmer, the leaf's rim for the snail. */
  at: Spot
  /** That place now, when it moves: a flower sways, and what sits on it sways with it. */
  follow?: () => Spot | null
  /** The screen's width, so a flyer can come in from off its edge. */
  width: number
  /** The pet's size, px (the guests are sized against the frog). */
  petPx: number
  /** Dark theme: a firefly glows. */
  night?: boolean
  seed?: number
}

/**
 * One visit. Owns its creature; `step` it every frame and drop it when `step`
 * returns 'gone'.
 */
export class Visit {
  readonly root
  readonly kind: GuestKind
  private beast: Beast
  private t = 0
  private left?: number
  private hidden = 0
  private shy = new Shy()
  private from: Spot
  private to: Spot
  private rand: () => number
  private last: Spot
  /** Which way it is going, + to the right, and how far round it has come; 0 before it has gone anywhere. */
  private face = 0
  private turn = 0
  private readonly o: VisitOptions

  constructor(paints: LotusPaints, o: VisitOptions) {
    this.o = o
    this.kind = o.kind
    this.rand = stream(o.seed ?? 1)
    this.beast = new Beast(o.kind, paints.album, guestPx(o.kind, o.petPx), { seat: o.kind === 'turtle' }, 20 * this.rand())
    this.root = this.beast.root
    const side = this.rand() < 0.5 ? -1 : 1
    const way = WAY[o.kind]
    this.to = { ...o.at }
    this.from =
      way === 'air'
        ? { x: side < 0 ? -80 : o.width + 80, y: o.at.y + 60 + 80 * this.rand() }
        : way === 'water'
          ? { x: o.at.x + side * 30, y: o.at.y - 60 }
          : { ...o.at }
    this.last = { ...this.from }
    this.place(this.from, 'gone', 0)
  }

  /** Clicked. Returns whether it is leaving because of it. */
  startle(): boolean {
    const phase = phaseAt(this.t, this.left)
    if (phase === 'gone' || phase === 'out') return false
    const enough = this.shy.poke(this.t)
    if (this.kind === 'turtle' && !enough) {
      this.hidden = 4
      return false
    }
    if (this.kind === 'snail' && !enough) return false
    this.left = this.t
    this.from = { ...this.last }
    return true
  }

  get phase(): Phase {
    return phaseAt(this.t, this.left)
  }

  step(dt: number): Phase {
    this.t += dt
    this.hidden = Math.max(0, this.hidden - dt)
    const now = this.o.follow?.()
    if (now) this.to = now
    const phase = this.phase
    this.place(this.where(phase), phase, dt)
    return phase
  }

  /** Where it is now. */
  private where(phase: Phase): Spot {
    const way = WAY[this.kind]
    const away = this.away()
    if (phase === 'gone') return away
    if (phase === 'stay') {
      if (way === 'crawl') {
        // A snail goes about 14px in the whole visit.
        const u = (this.t - COME) / STAY
        return { x: this.to.x - 14 * u, y: this.to.y }
      }
      if (this.kind === 'tadpole' || this.kind === 'fish') {
        // Never quite still in water.
        const s = this.t - COME
        return { x: this.to.x + 10 * Math.sin(s * 0.7), y: this.to.y + 1.5 * Math.sin(s * 1.9) }
      }
      return this.to
    }
    const leaving = phase === 'out'
    const u = leaving
      ? this.left !== undefined
        ? (this.t - this.left) / (GO * 0.6)
        : (this.t - COME - STAY) / GO
      : this.t / COME
    const a = leaving ? (this.left !== undefined ? this.from : this.to) : this.from
    const b = leaving ? away : this.to
    if (way === 'crawl') return this.to
    if (this.kind === 'dragonfly') {
      const k = dash(u)
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
    }
    const k = ease(u)
    const bob = this.kind === 'butterfly' ? 14 * Math.sin(u * Math.PI * 5) * (1 - k) : 0
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k + bob }
  }

  private away(): Spot {
    if (WAY[this.kind] === 'air') return { x: this.from.x < this.to.x ? this.o.width + 80 : -80, y: this.to.y + 140 }
    if (WAY[this.kind] === 'water') return { x: this.to.x, y: this.to.y - 60 }
    return this.to
  }

  /** What it is about just now. */
  private mood(phase: Phase): Mood {
    const moving = phase === 'in' || phase === 'out'
    const s = this.t
    switch (this.kind) {
      case 'dragonfly':
        return { up: moving ? 1 : 0 }
      case 'butterfly':
        // Opens its wings slowly now and then, and folds them again.
        return { up: moving ? 1 : 0, open: !moving && s % 4.5 > 2.9 ? 1 : 0 }
      case 'firefly':
        return { up: moving ? 1 : 0, lit: this.o.night && Math.sin(s * 2.2) > -0.2 ? 1 : 0 }
      case 'kingfisher':
        return { up: moving ? 1 : 0 }
      case 'fish':
        // Up for a gulp twice in its stay.
        return { go: moving ? 1 : 0.3, gulp: phase === 'stay' && (s - COME) % 9 > 7.2 ? 1 : 0 }
      case 'tadpole':
        return { go: moving ? 1 : 0 }
      case 'turtle':
        return { hide: this.hidden > 0 || moving ? 1 : 0 }
      case 'heron':
        return { swap: phase === 'stay' && s - COME > STAY / 2 ? 1 : 0 }
      case 'snail':
        return { go: 1 }
    }
  }

  private place(at: Spot, phase: Phase, dt: number) {
    this.root.visible = phase !== 'gone'
    this.root.position.set(at.x, at.y, 0)
    const vx = at.x - this.last.x
    // Face the way it is going; when settled, keep facing the way it came,
    // whichever way its seat is being carried.
    if (Math.abs(vx) > 0.05 && !(this.o.follow && phase === 'stay')) this.face = Math.sign(vx)
    // It comes round, narrow for a moment, and does not flip.
    this.turn = this.turn === 0 ? this.face : this.turn + (this.face - this.turn) * Math.min(1, dt * 12)
    const side = this.turn < 0 ? -1 : 1
    this.root.scale.x = side * Math.max(0.2, Math.abs(this.turn)) * (this.face === 0 ? 1 : FACING[this.kind])
    this.beast.step(dt, this.mood(phase))
    this.last = { ...at }
  }

  /** The box it covers on screen, for the click region (y up, world pixels). */
  bounds(): { left: number; right: number; bottom: number; top: number } | null {
    if (this.phase === 'gone') return null
    const b = this.beast.bounds
    if (!b) return null
    const { x, y } = this.root.position
    const k = this.root.scale.x
    const [left, right] = [x + b.left * k, x + b.right * k]
    return { left: Math.min(left, right), right: Math.max(left, right), bottom: y + b.bottom, top: y + b.top }
  }

  dispose() {
    this.beast.dispose()
  }
}
