import { GUEST_PX, type GuestKind } from './guestArt.ts'
import type { Album } from './paint/sprites.ts'
import { type Box, joint, type PartSpec, Puppet, within } from './puppet.ts'

/**
 * The guests of both ponds, put together from their painted parts
 * (`paint/beasts.ts`) and moving. Whoever owns one says what it is about — in
 * the air, drawn in, coming up for a gulp — and it gets there in its own time
 * from wherever its wings and legs are: there is no pose here to jump from or
 * to.
 */

/** What it is about, each 0..1. What is left out is 0. */
export interface Mood {
  /** In the air: wings beating, legs up. */
  up?: number
  /** Going: how hard a tail beats, how fast a foot crawls. */
  go?: number
  /** Wings laid open, sitting. */
  open?: number
  /** Drawn into its shell. */
  hide?: number
  /** Up at the surface, mouth open. */
  gulp?: number
  /** Its lamp. */
  lit?: number
  /** On its other leg. */
  swap?: number
  /** Folded up and going down head first. */
  dive?: number
  /** In the water, its back and its head out of it. */
  swim?: number
}

const MOODS = ['up', 'go', 'open', 'hide', 'gulp', 'lit', 'swap', 'dive', 'swim'] as const
type Moods = Record<(typeof MOODS)[number], number>
/** How fast each comes about, a second. */
const RATE: Moods = { up: 7, go: 3, open: 2.6, hide: 7, gulp: 6, lit: 4, swap: 2.2, dive: 9, swim: 9 }

/** Everything a pose is made of. */
interface Now extends Moods {
  /** Seconds, and the beat of whatever beats, radians. */
  t: number
  beat: number
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k
const step = (a: number, b: number, v: number) => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return k * k * (3 - 2 * k)
}

interface Build {
  parts: PartSpec[]
  /** Radians a second it beats at: at rest, going, in the air. */
  beat: [number, number, number]
  mirror?: boolean
  pose: (p: Puppet, n: Now) => void
}

export interface BeastOptions {
  /** px a unit it is really seen at, when that is not what it is built at. */
  seen?: number
  /** It stands in water that shows it. */
  mirror?: boolean
  /** The turtle's stone, the kingfisher's branch: what it brings along to sit on. */
  seat?: boolean
}

const BUILDS: Record<GuestKind, (seat: boolean) => Build> = {
  dragonfly: () => ({
    // Far pair, legs, body, near pair, and each near wing's blur.
    parts: [
      { name: 'dragonflyWing', variant: 1 },
      { name: 'dragonflyWing', variant: 0 },
      { name: 'dragonflyLegs' },
      { name: 'dragonfly' },
      { name: 'dragonflyWing', variant: 1 },
      { name: 'dragonflyWing', variant: 0 },
      { name: 'dragonflyWing', variant: 1 },
      { name: 'dragonflyWing', variant: 0 },
    ],
    beat: [1.4, 1.4, 74],
    pose(p, n) {
      const u = n.up
      const m = joint(mix(-2, 1.4, u), mix(-14, -4.8, u), mix(2, -6, u))
      const wide = 32 * u
      // At rest they lie out to the sides, and now and then sink a little.
      const rest = 3 * (1 - u) * Math.sin(n.beat)
      const wing = (i: number, hind: boolean, far: boolean, late: number, show: number, lit: number) => {
        const flap = wide * Math.sin(n.beat * step(0.2, 0.9, u) + (hind ? Math.PI * 0.8 : 0) + late)
        const a = hind ? mix(far ? 186 : 171, 258, u) : mix(far ? 200 : 188, 240, u)
        p.put(i, within(m, joint(hind ? -2.5 : 3.5, -5, a + (far ? -12 * u : 0) + flap + (far ? -rest : rest), far ? 0.92 : 1)), show, lit)
      }
      wing(0, true, true, 0.3, 0.6, -0.12)
      wing(1, false, true, 0.3, 0.6, -0.12)
      p.put(2, within(m, joint(-1, 6, 14 * u, 1, mix(1, 0.5, u))))
      p.put(3, m)
      wing(4, true, false, -0.9, 0.3 * u, 0.1)
      wing(5, false, false, -0.9, 0.3 * u, 0.1)
      wing(6, true, false, 0, mix(0.95, 0.72, u), 0)
      wing(7, false, false, 0, mix(0.95, 0.72, u), 0)
    },
  }),

  butterfly: () => ({
    parts: [{ name: 'butterflyWing', variant: 1 }, { name: 'butterfly' }, { name: 'butterflyWing', variant: 0 }],
    beat: [2, 2, 27],
    pose(p, n) {
      const u = n.up
      // Down fast, up slower: and the body goes the other way.
      const beat = Math.sin(n.beat + 0.5 * Math.sin(n.beat))
      const m = joint(mix(-4, 0, u), mix(-15.6, -16, u) + 2.6 * u * beat, mix(0, -5, u) - 3 * u * beat)
      const tall = mix(mix(1, 0.52, n.open) - 0.02 * Math.sin(n.beat), 0.3 + 0.72 * beat, u)
      const lean = mix(4 * n.open, 8 * (1 - tall), u)
      p.put(0, within(m, joint(2.4, -0.8, mix(mix(5, 26, n.open), 20, u), 1, mix(mix(0.97, 0.8, n.open), 0.3 + 0.68 * Math.sin(n.beat - 0.35), u))))
      p.put(1, m)
      p.put(2, within(m, joint(0, 0, -lean, 1, tall)))
    },
  }),

  firefly: () => ({
    parts: [{ name: 'glow' }, { name: 'firefly' }, { name: 'glow' }],
    beat: [2, 2, 2],
    pose(p, n) {
      const m = joint(2, -6)
      const l = n.lit * (0.86 + 0.14 * Math.sin(n.beat * 1.7))
      p.put(0, within(m, joint(12, 0, 0, 1.15 + 0.1 * l, 1.15 + 0.1 * l)), l)
      p.put(1, m)
      // And the lamp itself, over the body.
      p.put(2, within(m, joint(12, 0, 0, 0.55, 0.5)), l)
    },
  }),

  fish: () => ({
    parts: [{ name: 'fish', cuts: 14 }, { name: 'fishGulp' }],
    beat: [3.2, 11, 11],
    pose(p, n) {
      // A wave runs down it, hardly there at the head and all of it at the tail:
      // from side to side, and so towards us and away. What is seen of that is
      // its tail end getting shorter and longer, and a little of up and down,
      // for we do look somewhat down on it.
      const wide = mix(0.4, 1, n.go)
      const swim = (x: number, y: number): [number, number] => {
        const u = Math.max(0, (x + 42) / 92)
        const out = wide * (0.06 + 0.94 * u * u) * Math.sin(n.beat - u * 3.2)
        return [x - 15 * u * out * out, y * (1 + 0.16 * u * out) + 2.3 * out]
      }
      p.put(0, joint(0, 0), 0.8 * (1 - step(0.1, 0.7, n.gulp)), 0, swim)
      const g = step(0.2, 1, n.gulp)
      p.put(1, joint(0, 7 + 20 * (1 - g), 1.6 * Math.sin(n.t * 5), 1, 1 + 0.025 * Math.sin(n.t * 9)), g)
    },
  }),

  tadpole: () => ({
    parts: [{ name: 'tadpole', cuts: 14 }],
    beat: [13, 26, 26],
    pose(p, n) {
      const wide = mix(0.7, 1, n.go)
      p.put(0, joint(20, 0), 1, 0, (x, y) => {
        const t = (x + 8) / 50
        return [x, y + wide * (t > 0 ? 0.5 + 4.4 * Math.min(1, t * 1.4) : 0.5 + t * 1.6) * Math.sin(n.beat - t * 4.4)]
      })
    },
  }),

  snail: () => ({
    parts: [{ name: 'snailHorns' }, { name: 'snail', cuts: 10 }, { name: 'snailShell' }],
    beat: [2.4, 2.4, 2.4],
    pose(p, n) {
      const h = n.hide
      const m = joint(4, -17)
      p.put(0, within(m, joint(mix(-28, -4, h), mix(2.4, 10, h), 5 * Math.sin(n.t * 0.9), 1, (1 - h) * (1 + 0.05 * Math.sin(n.t * 1.7)))), 1 - step(0.6, 1, h))
      // Its foot goes along in ripples; drawn in, only the edge of it is left out.
      p.put(1, within(m, joint(8 * h, 0, 0, mix(1, 0.62, h), 1)), 1, 0, (x, y) => [x + 0.9 * (1 - h) * Math.sin(n.beat - x * 0.16), y > 14 ? y : mix(y, Math.max(y, 11), h)])
      p.put(2, within(m, joint(6, mix(-8 + 0.4 * Math.sin(n.beat), -5, h), 1.6 * (1 - h) * Math.sin(n.beat - 1))))
    },
  }),

  turtle: (seat) => ({
    parts: [{ name: 'turtleRock' }, { name: 'turtleLeg' }, { name: 'turtleLeg' }, { name: 'turtleHead' }, { name: 'turtle' }, { name: 'turtlePeep' }],
    beat: [1, 1, 1],
    pose(p, n) {
      const h = n.hide
      // On its stone, or with its own feet where the stone's would be.
      const w = n.swim
      const paddle = 26 * w * (1 - h) * Math.sin(n.t * 3.1)
      const m = joint(0, mix(seat ? -30 : -9, 16 + 0.8 * Math.sin(n.t * 1.7), w))
      p.water = w > 0.01 ? mix(60, 0, step(0, 0.3, w)) : 1000
      p.put(0, m, seat ? 1 : 0)
      for (const [i, x] of [[1, -26], [2, 22]]) p.put(i, within(m, joint(x, mix(1, -4, h), i === 1 ? paddle : -paddle, mix(1, 0.6, h), mix(1, 0.45, h))))
      // It looks about, slowly, and stretches its neck.
      const look = 0.6 * Math.sin(n.t * 0.7) + 0.4 * Math.sin(n.t * 0.31 + 2)
      const out = 1 - h
      p.put(3, within(m, joint(26 - 24 * h + 1.6 * look, -8 + 3 * h - 5 * w, (7 * look - 9 * w) * out, mix(1, 0.5, h), mix(1, 0.42, h))), 1 - step(0.75, 1, h))
      p.put(4, within(m, joint(0, 2 * h + 0.35 * Math.sin(n.t * 1.3))))
      // It blinks in there.
      p.put(5, within(m, joint(31, -7, 0, 1, n.t % 3.4 < 0.14 ? 0.2 : 1)), step(0.8, 1, h))
    },
  }),

  kingfisher: (seat) => ({
    parts: [
      { name: 'kingfisherBranch' },
      { name: 'kingfisherSpread' },
      { name: 'kingfisherFeet' },
      { name: 'kingfisher' },
      { name: 'kingfisherHead' },
      { name: 'kingfisherWing' },
      { name: 'kingfisherSpread' },
    ],
    beat: [2, 2, 46],
    pose(p, n) {
      const d = n.dive
      const u = n.up * (1 - d)
      const turn = mix(66 * u, 122, d)
      const breath = 0.4 * Math.sin(n.beat) * (1 - n.up)
      // About its own middle: on the perch its feet are at the bottom of it.
      const m = joint(-1, mix(-30, -26, u) - breath, turn)
      p.put(0, joint(3, -28), seat ? 1 : 0)
      const flap = Math.sin(n.beat)
      const spread = step(0.15, 0.7, u)
      const root = within(m, joint(-1, -10))
      const wing = (i: number, far: boolean) =>
        p.put(i, joint(root[4] + (far ? 3 : 0), root[5] - (far ? 2 : 0), far ? 8 : 0, 1, spread * (0.18 + 0.86 * Math.sin(n.beat - (far ? 0.3 : 0)))), spread, far ? -0.14 : 0)
      wing(1, true)
      p.put(2, within(m, joint(0, 16 + 4)), 1 - step(0.1, 0.5, n.up + d))
      p.put(3, within(m, joint(0, 4)))
      // Its head keeps level, looks where it dives, and on the perch turns to look the other way.
      const watch = Math.sin(n.t * 0.41) + 0.6 * Math.sin(n.t * 0.93 + 1)
      const other = step(0.9, 1.05, watch) * (1 - u) * (1 - d)
      const neck = within(m, joint(mix(0, 1, u), -20))
      const nod = 4 * Math.sin(n.t * 0.8) * (1 - u) * (1 - d)
      const side = 1 - 2 * other
      p.put(4, joint(neck[4], neck[5] + 1.5 * u * flap * 0.4, mix(mix(nod, 6, u), 78, d), Math.abs(side) < 0.25 ? Math.sign(side || 1) * 0.25 : side))
      p.put(5, within(m, joint(-6, -14)), 1 - spread)
      wing(6, false)
    },
  }),

  heron: () => ({
    // One leg behind the body and one before it.
    parts: [
      { name: 'heronLeg' },
      { name: 'heronLeg' },
      { name: 'heronFoot' },
      { name: 'heronNeck', cuts: 10, along: 'y' },
      { name: 'heronHead' },
      { name: 'heron' },
      { name: 'heronLeg' },
      { name: 'heronLeg' },
      { name: 'heronFoot' },
    ],
    beat: [1.5, 1.5, 1.5],
    pose(p, n) {
      const m = joint(0, -44, 0, 0.9, 0.9)
      const breath = 0.5 * Math.sin(n.beat)
      /** A leg from its hip: `b` 0 straight down, 1 drawn up. */
      const leg = (i: number, x: number, b: number, lit: number) => {
        const hip: [number, number] = [x, -5 + breath]
        const knee: [number, number] = [x + 10 * b, mix(21, 11, b)]
        const foot: [number, number] = [x - 2 * b, mix(47, 17, b)]
        const half = (j: number, a: [number, number], z: [number, number]) => {
          const [dx, dy] = [z[0] - a[0], z[1] - a[1]]
          p.put(j, within(m, joint(a[0], a[1], (Math.atan2(-dx, dy) * 180) / Math.PI, 1, Math.hypot(dx, dy) / 24)), 1, lit)
        }
        half(i, hip, knee)
        half(i + 1, knee, foot)
        p.put(i + 2, within(m, joint(foot[0], foot[1], 62 * b)), 1, lit)
      }
      leg(0, 5, 1 - n.swap, -0.1)
      leg(6, -3, n.swap, 0)
      // Now and then something moves down there, and its neck goes out over the water.
      const hunt = step(0.72, 0.95, Math.sin(n.t * 0.23) + 0.25 * Math.sin(n.t * 0.61))
      const sway = 1.2 * Math.sin(n.t * 0.8)
      const [hx, hy] = [mix(12, 30, hunt) + sway, mix(-59, -44, hunt) + breath]
      const root: [number, number] = [13, -19 + breath]
      const [ax, ay] = [mix(26, 22, hunt), mix(-34, -38, hunt)]
      const [bx, by] = [mix(-1, 22, hunt) + sway, mix(-44, -54, hunt)]
      const curve = (t: number) => {
        const q = 1 - t
        const [k0, k1, k2, k3] = [q ** 3, 3 * q * q * t, 3 * q * t * t, t ** 3]
        return [k0 * root[0] + k1 * ax + k2 * bx + k3 * hx, k0 * root[1] + k1 * ay + k2 * by + k3 * hy]
      }
      p.put(3, m, 1, 0, (x, y) => {
        const t = -y / 44
        const c = Math.min(1, Math.max(0, t))
        const [cx, cy] = curve(c)
        const [px, py] = curve(Math.max(0, c - 0.02))
        const [nx, ny] = curve(Math.min(1, c + 0.02))
        const l = Math.hypot(nx - px, ny - py) || 1
        const [dx, dy] = [(nx - px) / l, (ny - py) / l]
        const over = (t - c) * 44
        // Up the neck is (dx, dy); its right-hand side is a quarter turn on.
        return [cx + dx * over - dy * x, cy + dy * over + dx * x]
      })
      p.put(4, within(m, joint(hx - 1, hy - 1, 30 * hunt + 2 * Math.sin(n.t * 0.5))))
      p.put(5, within(m, joint(0, breath)))
    },
  }),
}

export class Beast {
  readonly root
  /** It brought something to sit on. */
  readonly seat: boolean
  private readonly puppet: Puppet
  private readonly build: Build
  private readonly now: Now = { t: 0, beat: 0, up: 0, go: 0, open: 0, hide: 0, gulp: 0, lit: 0, swap: 0, dive: 0, swim: 0 }
  private fresh = true

  /** Its own point — its feet, or its middle at the waterline — is the root's (0, 0). `from` puts two of a kind out of step. */
  constructor(kind: GuestKind, album: Album, px: number, o: BeastOptions = {}, from = 0) {
    this.seat = o.seat ?? false
    this.build = BUILDS[kind](this.seat)
    this.puppet = new Puppet(this.build.parts, album, px, o.seen ?? px, o.mirror)
    this.root = this.puppet.root
    this.now.t = from
    this.step(0, {})
    this.fresh = true
  }

  /** `calm`: nothing beats and nothing sways, and what changes just has. */
  step(dt: number, mood: Mood, calm = false) {
    const n = this.now
    for (const k of MOODS) {
      const want = mood[k] ?? 0
      n[k] = this.fresh || calm ? want : n[k] + (want - n[k]) * (1 - Math.exp(-RATE[k] * dt))
      if (Math.abs(n[k] - want) < 0.002) n[k] = want
    }
    this.fresh = false
    if (!calm) {
      const [rest, go, up] = this.build.beat
      n.t += dt
      n.beat += dt * mix(mix(rest, go, n.go), up, n.up)
    }
    this.puppet.begin()
    this.build.pose(this.puppet, n)
    this.puppet.end()
  }

  /** What it covers, px about its own point, y up. */
  get bounds(): Box | null {
    return this.puppet.bounds
  }

  setMirror(on: boolean) {
    this.puppet.setMirror(on)
  }

  dispose() {
    this.puppet.dispose()
  }
}

/** px a unit for a guest beside a pet `petPx` high. */
export const guestPx = (kind: GuestKind, petPx = 72) => GUEST_PX[kind] * (petPx / 72)
