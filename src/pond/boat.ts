/**
 * The angler's boat, going from one place to another. Nobody slides it there:
 * a paddle pulls at the water, the boat gathers way in time with the strokes,
 * loses some of it between them, runs on when the paddling stops and is held
 * back with the blade at the end. It turns because it is swept round, and only
 * goes well the way it points.
 *
 * On the water in metres (`far.ts`): `x` from the middle of the pond, `out`
 * away from whoever is looking. `way` is where the bow points, radians: 0 to
 * the right, π/2 away. Pure.
 */

export type Side = 1 | -1

/** What the paddler is at: a stroke, the blade held in the water to slow down, or nothing. */
export type Doing = 'stroke' | 'hold' | 'rest'

/** One stroke, seconds, and the part of it the blade is in the water. */
export const STROKE = 2.5
export const PULL = [0.12, 0.5] as const
/** How hard a stroke is, metres a second squared, and what the water takes back: with the speed, and with its square. */
const POWER = 0.64
const DRAG = [0.06, 0.1] as const
/** What a held blade takes besides. */
const BRAKE = 0.28
/** How a sweep turns it, and how soon the turning stops. */
const SWEEP = 1.35
const STEADY = 1.1
/** This far from where it is going it is let run, and this far from it it is held, metres. */
const RUN = 5.2
const HOLD = 1.8
/** A boat to fish from lies about broadside on: this far off it at most, radians. */
const ASLANT = 0.3

const KEYS = ['fore', 'up', 'wide', 'reach'] as const

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** The heading nearest to `way` that shows the boat's side. */
export function broadside(way: number): number {
  const base = Math.cos(way) >= 0 ? 0 : Math.PI
  return base + Math.max(-ASLANT, Math.min(ASLANT, wrap(way - base)))
}

export class Boat {
  x = 0
  out = 100
  way = 0
  /** Metres and radians a second. */
  v = 0
  turn = 0
  doing: Doing = 'rest'
  /** How far through a stroke, 0..1, and on which side: 1 is to the left of whoever is paddling. */
  phase = 0
  side: Side = -1
  /** How the paddle and the back are held now: it goes from one thing to the next, it is not there at once. */
  pose: Pose = poseAt('rest', 0, -1)
  /** What is left of the way it was held before, and of how fast that was going. */
  private rest = KEYS.map(() => 0)
  private restV = KEYS.map(() => 0)
  private poseV = KEYS.map(() => 0)
  private over = 0
  private onSide = 0
  private lay = 0
  private goal: { x: number; out: number } | null = null
  /** It has got there and is being laid broadside on. */
  private laying = false

  /** Where the blade works against the water, 0..1 of its hardest. */
  get drive(): number {
    if (this.doing !== 'stroke' || this.phase < PULL[0] || this.phase > PULL[1]) return 0
    return Math.sin((Math.PI * (this.phase - PULL[0])) / (PULL[1] - PULL[0]))
  }

  get going(): boolean {
    return this.goal !== null
  }

  /** Whether it is that near to where it is going, metres. */
  nearGoal(far: number): boolean {
    return this.goal !== null && Math.hypot(this.goal.x - this.x, this.goal.out - this.out) < far
  }

  /** `on`: it is on its way already, and only goes somewhere else. */
  go(goal: { x: number; out: number }, on = false) {
    this.goal = goal
    this.laying = false
    if (on && this.doing === 'stroke') return
    // From where it is held the blade goes forward first.
    this.begin('stroke', PULL[1] + 0.02)
    this.onSide = 0
  }

  private begin(doing: Doing, phase: number) {
    this.doing = doing
    this.phase = phase
    const to = poseAt(doing, phase, 0)
    KEYS.forEach((k, i) => {
      this.rest[i] = this.pose[k] - to[k]
      this.restV[i] = this.poseV[i]
    })
  }

  private hold(dt: number) {
    const h = Math.min(dt, 0.033)
    const now = poseAt(this.doing, this.phase, this.side)
    KEYS.forEach((k, i) => {
      this.restV[i] -= (this.rest[i] * EASE ** 2 + this.restV[i] * 2 * EASE) * h
      this.rest[i] += this.restV[i] * h
      now[k] += this.rest[i]
      this.poseV[i] = (now[k] - this.pose[k]) / Math.max(dt, 1e-4)
    })
    // To the other side it goes over the boat, and so above it.
    this.over += ((this.side - this.pose.across) * ACROSS ** 2 - this.over * 2 * ACROSS) * h
    now.across = this.pose.across + this.over * h
    this.pose = now
  }

  /** Lets `dt` go by. True when it has just come to rest where it was going. */
  step(dt: number): boolean {
    const { goal } = this
    let err = 0
    let there = false
    if (goal) {
      const dx = goal.x - this.x
      const dz = goal.out - this.out
      const far = Math.hypot(dx, dz)
      const along = dx * Math.cos(this.way) + dz * Math.sin(this.way)
      if (!this.laying && (far < 0.7 || (far < RUN && along < 0.3) || (far < RUN && this.v < 0.12))) {
        this.laying = true
        this.lay = broadside(this.way)
      }
      err = wrap((this.laying ? this.lay : Math.atan2(dz, dx)) - this.way)
      const want: Doing = this.laying
        ? Math.abs(err) > 0.12
          ? 'stroke'
          : this.v > 0.06
            ? 'hold'
            : 'rest'
        : far < HOLD
          ? 'hold'
          : far < RUN && Math.abs(err) < 0.5
            ? 'rest'
            : 'stroke'
      // A stroke that has begun is finished, unless the blade is out of the water.
      if (want !== this.doing && (this.doing !== 'stroke' || this.phase > PULL[1])) {
        this.begin(want, want === 'stroke' ? PULL[1] + 0.02 : 0)
      }
      there = this.laying && this.doing === 'rest' && this.v < 0.06 && Math.abs(this.turn) < 0.02
    }
    if (this.doing === 'stroke') {
      const was = this.phase
      this.phase = (this.phase + dt / STROKE) % 1
      // Out of the water: now there is time to change sides.
      if (was <= PULL[1] && this.phase > PULL[1]) {
        this.onSide += 1
        // Swept round on the outer side of the turn; straight on, the arms are changed now and then.
        const need: Side = err > 0 ? -1 : 1
        if (Math.abs(err) > 0.3 ? need !== this.side : this.onSide >= 7) {
          this.side = Math.abs(err) > 0.3 ? need : (-this.side as Side)
          this.onSide = 0
        }
      }
    }
    this.hold(dt)
    const { drive } = this
    // Little of a sweep goes into going: that is for when it points where it is going.
    const ahead = this.laying ? 0.05 : Math.max(0.1, Math.cos(err)) ** 2
    const held = this.doing === 'hold' ? BRAKE : 0
    this.v = Math.max(0, this.v + (POWER * drive * ahead - (DRAG[0] + held) * this.v - DRAG[1] * this.v * this.v) * dt)
    // The stroke itself pushes the bow away from the paddle's side, and is mostly steered out again.
    const steer = Math.max(-1, Math.min(1, err * 1.4)) * SWEEP - this.side * 0.07
    this.turn += (steer * drive - STEADY * this.turn) * dt
    this.way = wrap(this.way + this.turn * dt)
    this.x += Math.cos(this.way) * this.v * dt
    this.out += Math.sin(this.way) * this.v * dt
    if (!there) return false
    this.goal = null
    this.laying = false
    this.v = this.turn = 0
    return true
  }
}

/** How soon the paddle is held another way, and is over on the other side: springs that do not swing back. */
const EASE = 4.5
const ACROSS = 5

/** The blade: forward 0..1, up from the water, out to the side; how far the back leans; and which side, -1..1. */
export interface Pose {
  fore: number
  up: number
  wide: number
  reach: number
  across: number
}

export function poseAt(doing: Doing, phase: number, across: number): Pose {
  const [a, b] = PULL
  // Forward 1 is where the blade goes in, 0 where it comes out.
  let fore = 0.55
  let up = 0.34
  let wide = 0.85
  if (doing === 'hold') [fore, up, wide] = [0.25, -0.24, 0.72]
  else if (doing === 'stroke') {
    if (phase >= a && phase <= b) {
      const u = (phase - a) / (b - a)
      fore = 1 - u * u * (3 - 2 * u)
      up = 0.05 - 0.34 * Math.sin(Math.PI * u)
      wide = 0.74
    } else {
      const u = (phase < a ? phase + 1 - b : phase - b) / (1 - b + a)
      fore = u * u * (3 - 2 * u)
      up = 0.05 + 0.62 * Math.sin(Math.PI * u)
      wide = 0.74 + 0.4 * Math.sin(Math.PI * u)
    }
  }
  // Forward to where the blade goes in, and back with the pull.
  return { fore, up, wide, reach: doing === 'stroke' ? 0.14 - 0.5 * fore : -0.05, across }
}

/** The paddle's blade and the hand at its top, metres in the boat: ahead of its middle, up from the water, and to the left. */
export function paddleAt({ fore, up: low, wide, across }: Pose): { top: readonly [number, number, number]; blade: readonly [number, number, number] } {
  const up = low + 0.75 * (1 - across * across)
  const top = [-0.62 + 0.42 * (fore - 0.4), 1.06 - 0.16 * (0.4 - up), 0.1 * across] as const
  const to = [BACK + SWING * fore, up, wide * across] as const
  // The shaft is as long as it is, wherever the blade is wanted.
  const d = [to[0] - top[0], to[1] - top[1], to[2] - top[2]]
  const k = SHAFT / Math.hypot(d[0], d[1], d[2])
  return { top, blade: [top[0] + d[0] * k, top[1] + d[1] * k, top[2] + d[2] * k] }
}
export const SHAFT = 1.5
/** Where the blade comes out, and how far ahead of that it goes in. */
export const BACK = -1.75
export const SWING = 2.1

/** How much there is in the way from one place to another, and most of all where it ends. */
export function inTheWay(at: { x: number; out: number }, to: { x: number; out: number }, blocked: (x: number, out: number) => boolean): number {
  let hits = 0
  for (let k = 1; k <= 12; k += 1) if (blocked(at.x + ((to.x - at.x) * k) / 12, at.out + ((to.out - at.out) * k) / 12)) hits += k === 12 ? 4 : 1
  return hits
}

/**
 * Somewhere new to fish: far enough off to be worth the paddling, near enough
 * to get to, more along the pond than out over it, and with nothing standing
 * there or on the way. `blocked` is asked of points on the water.
 */
export function newPlace(
  r: () => number,
  at: { x: number; out: number },
  room: { x: readonly [number, number]; out: readonly [number, number] },
  blocked: (x: number, out: number) => boolean,
): { x: number; out: number } | null {
  let best: { x: number; out: number } | null = null
  let least = Infinity
  for (let i = 0; i < 24; i += 1) {
    const far = 14 + 26 * r()
    const x = at.x + (r() < 0.5 ? -1 : 1) * far
    const out = room.out[0] + (room.out[1] - room.out[0]) * r()
    if (x < room.x[0] || x > room.x[1] || Math.abs(out - at.out) > 0.7 * far) continue
    const hits = inTheWay(at, { x, out }, blocked)
    if (hits < least) [best, least] = [{ x, out }, hits]
    if (!hits) break
  }
  return best
}
