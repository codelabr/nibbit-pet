import * as THREE from 'three'
import { inks, setInks } from '../pet/paint/light'
import type { PetColors } from '../pet/model'
import { sizeAt } from './depth'
import { Figure, flesh, limb, type Pose, stand, towards } from './figure'
import { ageOf, type Couple, dayOf, type Day, GROWN, type Outing, outingsOf, type Person, tall } from './lives'
import { type Child, Play } from './play'
import type { Cast } from './show'

/**
 * Who comes down to the stepping stones (UX "Người bên ao"): by day the
 * children, once or twice, for a quarter of an hour or so; and years
 * later, in the evening, two of them who are grown, to stand out there and
 * talk. Who they are and how old is `lives.ts`, how they play is `play.ts`, how
 * they are made is `figure.ts`; here they are put on the pond and moved.
 */

/** In a pond that is all on show the clock stands still: they come once in the morning's light and once in the afternoon's. */
const SHOWN: Outing[] = [{ from: 7, to: 11.6 }, { from: 14, to: 19 }]
/** And stay so long there, or when they are called, seconds. */
const LOOK = 240
/** The evening's hours for two. */
const EVENING = [18, 22.4] as const
/** How far down on the pond we look, radians. */
const PITCH = Math.asin(0.32)
/**
 * The way round the willow, a ring on its hump: units of its picture from its
 * foot, y up. Six places on it, the first of them in front and to the right,
 * where the stones come in; and so far behind the tree, px, at the back of it.
 */
const RING = { x: 0, y: 8.5, rx: 43, ry: 7, first: -Math.PI / 3, step: Math.PI / 3 }

/**
 * Px to a metre of somebody there. Only near and far have a say in it: from the
 * basket to the willow they get smaller as the water does, and they are never
 * less than twice the biggest flower on the pond.
 */
export const personAt = (d: number) => PERSON * sizeAt(d)
const PERSON = 104

interface Spot {
  x: number
  y: number
  z: number
  /** Px a metre there. */
  metre: number
  /** On the grass, and so with nothing under them in the water. */
  land: boolean
  /** On the ring, how far round it is, radians. */
  round?: number
}

export interface VisitorDeps {
  path: () => { stones: { x: number; y: number; s: number }[]; hump: { x: number; y: number; s: number } }
  view: () => { middle: number; horizon: number }
  ripple: (x: number, y: number, s: number) => void
  plop: (s: number) => void
}

export interface Visitors {
  root: THREE.Group
  /** The day it is, and the hour, and whether it is dry: who may be out. */
  setTime: (o: { seed: number; born: string; today: string; sun: number; hour: number; wet: boolean; cast?: Cast | null }) => void
  setColors: (c: PetColors) => void
  setMirror: (on: boolean) => void
  setShown: (on: boolean) => void
  layout: () => void
  step: (dt: number, t: number) => void
  /** A thrown stone is there: whoever it comes near jumps, and the rest look. */
  past: (x: number, y: number) => void
  /** A touch: they wave. Whether there was anybody. */
  tap: (x: number, y: number) => boolean
  /** Told to come now, for a look from the console. */
  call: (years?: number, evening?: boolean) => void
  debug: () => unknown
  dispose: () => void
}

interface Body {
  figure: Figure
  pose: Pose
  want: Pose
  way: number
  /** How the hair hangs behind them as they go. */
  swing: number
  /** Steps taken on the grass, and the part of one they are in. */
  gait: number
  /** Where they were on this stretch of it a frame ago. */
  along: { u: number; v: number; to: number } | null
  metres: number
  shade: THREE.Mesh
}

const smooth = (u: number) => u * u * (3 - 2 * u)
const mix = (a: number, b: number, u: number) => a + (b - a) * u
/** The shorter way round from one heading to another. */
const round = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2))

/** One stride, from one foot down to the other: `lead` is the leg that goes ahead, `k` how much of a run it is. */
export function stride(p: Pose, u: number, lead: 0 | 1, k: number) {
  const other = lead ? 0 : 1
  const sine = Math.sin(Math.PI * u)
  p.legs[lead] = limb(mix(-0.55, 0.14, smooth(u)) * k + 0.95 * k * sine, 0.02, (0.15 + 1.25 * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (1 - 0.35 * u)) * k)
  p.legs[other] = limb(mix(0.14, -0.55, smooth(u)) * k - 0.12 * k * sine, 0.02, (0.12 + 0.75 * u * u) * k)
  const swing = Math.cos(Math.PI * u)
  p.arms[lead] = limb(0.75 * k * swing, 0.18, 0.3 + 1.05 * k)
  p.arms[other] = limb(-0.75 * k * swing, 0.18, 0.3 + 1.05 * k)
  p.lean = 0.17 * k
  p.twist = (lead ? -1 : 1) * 0.2 * k * -swing
}

/** One step at a walk: a foot is always down, and passes under them as fast as they go. */
export function amble(p: Pose, u: number, lead: 0 | 1) {
  const other = lead ? 0 : 1
  const wide = 0.36
  const over = Math.sin(Math.PI * u)
  p.legs[lead] = limb(mix(-wide, wide, smooth(u)), 0.03, 0.12 + 0.72 * Math.sin(Math.PI * Math.min(1, u * 1.2)) * (1 - 0.3 * u))
  p.legs[other] = limb(mix(wide, -wide, u), 0.03, 0.1 + 0.16 * u * u)
  const swing = Math.cos(Math.PI * u)
  p.arms[lead] = limb(0.38 * swing, 0.12, 0.28)
  p.arms[other] = limb(-0.38 * swing, 0.12, 0.28)
  p.lean = 0.03
  p.twist = (lead ? -1 : 1) * 0.07 * -swing
  p.up = 0.008 * over
}

/** From a stand into a stride that is already going at its end, and the other way about. */
const setOff = (u: number) => u * u * (2 - u)

/** What they do where they stand, `t` seconds into it. */
export function doing(p: Pose, act: string, t: number, lasts: number, id: number) {
  const fresh = stand()
  towards(p, fresh, 1)
  const s = (hz: number, by = 0) => Math.sin(t * Math.PI * 2 * hz + by)
  p.bend = 0.02 * s(0.3, id)
  p.look = 0.35 * s(0.13, id * 2)
  p.roll = 0.03 * s(0.17, id)
  switch (act) {
    case 'splash': {
      const down = Math.min(1, t / 0.35) * Math.min(1, Math.max(0, (lasts - t) / 0.3))
      const e = smooth(Math.max(0, down))
      p.legs = [limb(2.05 * e, 0.2, 2.45 * e), limb(1.9 * e, 0.2, 2.4 * e)]
      p.bend = 0.62 * e
      p.nod = 0.1 * e
      p.look = 0.15 * s(0.5)
      p.arms = [limb(0.9 * e, 0.15, 0.9 * e), limb((0.95 + 0.5 * s(1 / 0.62)) * e, 0.12, 0.25)]
      break
    }
    case 'wave':
      p.arms[1] = limb(0.1, 2.55, 0.35 + 0.4 * s(1.9))
      p.tilt = 0.12
      p.up = 0.012 * Math.abs(s(1))
      break
    case 'balance': {
      const w = s(0.62, id)
      p.roll = 0.15 * w
      p.arms = [limb(0.1, 1.35 + 0.4 * w, 0.12), limb(0.1, 1.35 - 0.4 * w, 0.12)]
      p.legs[id % 2] = limb(0.55, 0.12, 0.95)
      p.tilt = -0.12 * w
      p.look = 0
      break
    }
    case 'jump': {
      const u = (t % 0.56) / 0.56
      const done = t > Math.floor(lasts / 0.56) * 0.56
      const air = done ? 0 : Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.18) / 0.7))))
      p.up = 0.2 * air
      const fold = done ? 0 : 0.55 * (1 - air)
      p.legs = [limb(fold, 0.06 + 0.1 * air, fold * 1.9), limb(fold, 0.06 + 0.1 * air, fold * 1.9)]
      p.arms = [limb(0.2, 1.1 + 1.35 * air, 0.3), limb(0.2, 1.1 + 1.35 * air, 0.3)]
      p.nod = -0.15 * air
      p.look = 0
      break
    }
    case 'laugh':
      p.bend = 0.3 + 0.07 * s(0.9)
      p.nod = -0.22 + 0.06 * s(1.7)
      p.arms = [limb(0.62, 0.12, 1.75), limb(0.55, 0.14, 1.85)]
      p.legs = [limb(0.18, 0.05, 0.35), limb(0.18, 0.05, 0.35)]
      p.look = 0.1 * s(0.6)
      break
    case 'point':
      p.arms[1] = limb(1.5, 0.1, 0.06)
      p.look = -0.12
      p.bend = 0.05
      p.up = 0.01 * Math.max(0, s(1.4))
      break
    case 'look':
      p.arms = [limb(-0.25, 0.55, 1.15), limb(-0.25, 0.55, 1.15)]
      p.look = 0.65 * s(0.16, id)
      break
    case 'rest':
      // Down on the heels, arms round the knees.
      p.legs = [limb(2.1, 0.1, 2.42), limb(2.1, 0.1, 2.42)]
      p.bend = 0.42
      p.nod = -0.2 + 0.1 * s(0.12)
      p.arms = [limb(1.15, 0.02, 0.75), limb(1.15, 0.02, 0.75)]
      p.look = 0.5 * s(0.1, id)
      break
  }
}

export function createVisitors(colors: PetColors, calm: boolean, d: VisitorDeps): Visitors {
  const root = new THREE.Group()
  const light = inks(colors, 0, 1)
  const made = flesh(light)
  const disc = new THREE.CircleGeometry(1, 20)
  const dark = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false, fog: false })
  dark.color.set(colors.line)
  let mirror = true
  let day: Day = { children: [], couple: null, boats: 1 }
  let dayKey = ''
  let when = 0
  /** The day the two of the evening are as old as on; today, but for a pond that is only for show. */
  let pairWhen = 0
  let may = { play: false, evening: false }
  const between = (a: number, b: number) => a + (b - a) * Math.random()

  let play: Play | null = null
  let bodies: Body[] = []
  let outings: Outing[] = []
  /** The one it is time for, if any, and those they have been out for: they do not come twice for one. */
  let outing: Outing | null = null
  const been = new Set<Outing>()
  let hourNow = 0
  let shown = false
  /** Told to come now, whatever the hour: running, or there already. */
  let called: 'come' | 'there' | null = null

  let pair: { bodies: [Body, Body]; at: number; way: 1 | -1 | 0; t: number; left: number; act: number; next: number } | null = null
  let pairIn = Math.random() < 0.65 ? 0 : between(8, 40)
  let firstPair = true

  function body(p: Person, on = when): Body {
    const age = ageOf(p, on)
    const metres = tall(age, p.girl) * (0.97 + 0.06 * ((p.look % 100) / 100))
    const figure = new Figure({ tall: metres, girl: p.girl, grown: age >= GROWN - 2, look: p.look }, made)
    figure.tip(PITCH)
    const shade = new THREE.Mesh(disc, dark)
    root.add(figure.root, figure.below, shade)
    return { figure, pose: stand(), want: stand(), way: 0, swing: 0, gait: 0, along: null, metres, shade }
  }
  function drop(b: Body) {
    b.figure.dispose()
    root.remove(b.figure.root, b.figure.below, b.shade)
  }

  /** Every place there is to be, as `play.ts` counts them. */
  function spots(): Spot[] {
    const { stones, hump } = d.path()
    const { horizon } = d.view()
    const z = (y: number) => -800 + (horizon - y) * 0.8
    const at = (x: number, y: number, land = false, dz = 12): Spot => ({ x, y, z: z(y) + dz, metre: personAt(1 - y / horizon), land })
    const out: Spot[] = [at((stones[0]?.x ?? 270) + 34, -72, true)]
    for (const s of stones) out.push(at(s.x, s.y + 1.5 * s.s))
    for (let i = 0; i < 6; i += 1) out.push(onRing(RING.first + i * RING.step, hump, horizon))
    return out
  }
  /** `a` round the tree: 0 is to its right, and a quarter on is behind it. */
  function onRing(a: number, hump: { x: number; y: number; s: number }, horizon: number): Spot {
    const k = 1.25 * hump.s
    const metre = personAt(1 - hump.y / horizon)
    // They are tipped towards us, so their heads are nearer than their feet: behind the trunk all of them has to be.
    const back = 8 - 0.62 * metre * Math.sin(a)
    return { x: hump.x + (RING.x + RING.rx * Math.cos(a)) * k, y: hump.y + (RING.y + RING.ry * Math.sin(a)) * k, z: -800 + (horizon - hump.y) * 0.8 + back, metre, land: true, round: a }
  }
  /** Metres between two of them, over the water; no stone is further from the next than a child can jump. */
  function far(a: number, b: number) {
    const s = spots()
    const [p, q] = [s[a], s[b]]
    const metre = (p.metre + q.metre) / 2
    if (p.round !== undefined && q.round !== undefined) return (RING.step * RING.rx * 1.25 * d.path().hump.s) / metre
    return Math.min(1.35, Math.max(0.5, Math.hypot(p.x - q.x, (p.y - q.y) / 0.5) / metre))
  }

  function put(b: Body, at: Spot, up: number) {
    const { figure } = b
    figure.root.position.set(at.x, at.y + up * at.metre, at.z)
    figure.root.scale.setScalar(at.metre * b.metres)
    figure.below.visible = mirror && !at.land
    figure.setWater(at.y - 0.1 * at.metre, at.z - 15)
    b.shade.visible = at.y > -30
    b.shade.position.set(at.x + 0.05 * at.metre, at.y, at.z - 9)
    const wide = 0.2 * at.metre * (1 - 0.45 * Math.min(1, up * 3))
    b.shade.scale.set(wide, wide * 0.36, 1)
    figure.pose(b.pose, b.way, b.swing)
  }
  function face(b: Body, way: number, dt: number, quick = 11) {
    b.way += round(way - b.way) * (1 - Math.exp(-dt * quick))
  }
  /** Which way over the water one place is from another, as a body faces: 0 is towards us. */
  function heading(a: Spot, b: Spot) {
    return Math.atan2(b.x - a.x, (a.y - b.y) / 0.55)
  }

  function drawChild(k: Child, b: Body, all: Spot[], dt: number) {
    const [from, to] = [all[k.at], all[k.to]]
    if (k.at !== k.to) {
      // From a stand it gathers itself, and to a stand it comes down.
      const { u } = k
      if (from.round !== undefined && to.round !== undefined) {
        // On the grass they go round the tree, and not from one corner to the next.
        const flying = k.flying
        const v = flying && k.through ? u : k.through ? setOff(u) : flying ? 1 - setOff(1 - u) : smooth(u)
        const turn = round(to.round - from.round)
        const a = from.round + turn * v
        const { hump } = d.path()
        const at = onRing(a, hump, d.view().horizon)
        // Feet and ground keep step: so many steps to so many metres, whatever the pace.
        const gone = b.along === null || u < b.along.u || b.along.to !== k.to ? v : v - b.along.v
        b.along = { u, v, to: k.to }
        b.gait += (Math.abs(turn * gone) * RING.rx * 1.25 * hump.s) / at.metre / (b.metres * (k.fast ? 0.72 : 0.36))
        const n = Math.floor(b.gait)
        if (k.fast) {
          stride(b.want, b.gait - n, (n % 2) as 0 | 1, 0.8)
          b.want.up = 0.035 * Math.sin(Math.PI * (b.gait - n))
        } else amble(b.want, b.gait - n, (n % 2) as 0 | 1)
        b.want.look = 0
        // Into the turn, a little.
        b.want.roll = (k.fast ? 0.1 : 0.03) * Math.sign(turn)
        towards(b.pose, b.want, 1 - Math.exp(-dt * 20))
        b.pose.up = b.want.up
        b.swing += ((k.fast ? 0.4 : 0.1) - b.swing) * Math.min(1, dt * 6)
        const way = Math.sign(turn)
        face(b, Math.atan2(-Math.sin(a) * way, -Math.cos(a) * way), dt, 9)
        put(b, at, 0)
        return
      }
      b.along = null
      const e = k.flying && k.through ? u : k.through ? u ** 1.25 : k.flying ? 1 - (1 - u) ** 1.25 : mix(u, smooth(u), 0.6)
      const both = from.land && to.land
      const high = (both ? 0.05 : 0.2 + 0.05 * (k.id % 3)) * 4 * u * (1 - u)
      const at: Spot = { x: mix(from.x, to.x, e), y: mix(from.y, to.y, e), z: mix(from.z, to.z, e), metre: mix(from.metre, to.metre, e), land: from.land && to.land }
      stride(b.want, u, (k.steps % 2) as 0 | 1, both ? 0.85 : 1)
      if (!both) for (const a of b.want.arms) a.z += 0.45 * Math.sin(Math.PI * u)
      b.want.up = high / b.metres
      towards(b.pose, b.want, 1 - Math.exp(-dt * 26))
      b.pose.up = b.want.up
      b.swing += ((0.35 + 1.2 * (u - 0.5) * (both ? 0.4 : 1)) - b.swing) * Math.min(1, dt * 9)
      face(b, heading(from, to), dt)
      put(b, at, 0)
      return
    }
    doing(b.want, k.act, k.t, k.lasts, k.id)
    towards(b.pose, b.want, 1 - Math.exp(-dt * (k.act === 'jump' ? 30 : 11)))
    b.swing += (0 - b.swing) * Math.min(1, dt * 5)
    const friend = play!.kids[k.eye]
    const way =
      k.act === 'wave' ? 0.25
      : k.act === 'splash' ? (k.id % 2 ? 1.25 : -1.25)
      : friend && friend !== k && friend.at !== 0 && all[friend.at] !== from ? heading(from, all[friend.at])
      : k.act === 'point' || k.act === 'look' ? 1.9 + 0.3 * (k.id % 3)
      : 0.8 * Math.sin(k.id * 2.4 + Math.floor(k.at) * 1.7)
    face(b, way, dt, 7)
    put(b, from, 0)
  }

  function endPlay() {
    for (const b of bodies) drop(b)
    bodies = []
    play = null
  }

  // ── Two of them, in the evening ──

  /** A long word, a look at the water, her head on his shoulder: seconds each. */
  const TALK = [['out', 14], ['turn', 11], ['lean', 18], ['point', 5], ['turn', 8], ['out', 10], ['lean', 14]] as const
  const place = () => Math.max(2, Math.round((d.path().stones.length - 1) * 0.5))

  function startPair(c: Couple, there: boolean) {
    const m = place()
    pair = { bodies: [body(c.who[0], pairWhen), body(c.who[1], pairWhen)], at: there ? m + 2 : 0, way: there ? 0 : 1, t: 0, left: between(200, 420), act: 0, next: 6 }
    for (const b of pair.bodies) b.way = 2
  }
  function endPair() {
    if (pair) for (const b of pair.bodies) drop(b)
    pair = null
  }
  function stepPair(dt: number, t: number) {
    if (!pair) return
    const p = pair
    const all = spots()
    const m = place()
    p.t += dt
    if (p.way) {
      // A step at a time, each stone looked at first; the one behind has a hand to hold on to.
      p.at += p.way * dt * 1.15
      if (p.way > 0 && p.at >= m + 2) [p.way, p.at, p.t] = [0, m + 2, 0]
      else if (p.way < 0 && p.at <= 0) {
        endPair()
        pairIn = between(500, 1200)
        return
      }
    } else {
      p.left -= dt
      p.next -= dt
      if (p.next <= 0) {
        p.act = (p.act + 1) % TALK.length
        p.next = TALK[p.act][1] * between(0.8, 1.3)
      }
      if (p.left <= 0 || !may.evening) p.way = -1
    }
    const act = TALK[p.act][0]
    // They come to stand together on the one stone, a little to each side of its middle.
    const facing = 2.62
    p.bodies.forEach((b, i) => {
      const boy = i === 1
      const mine = Math.min(m, Math.max(0, p.at - (boy ? 0 : 1.15)))
      const n = Math.floor(mine)
      const u = mine - n
      const [from, to] = [all[n], all[Math.min(m, n + 1)]]
      // Over in the first two thirds of a step, and stood in the rest.
      const e = smooth(Math.min(1, u / 0.66))
      const near = Math.min(1, Math.max(0, mine - (m - 1)))
      const side = (boy ? 0.19 : -0.19) * near
      const at: Spot = {
        x: mix(from.x, to.x, e) + Math.cos(facing) * side * to.metre,
        y: mix(from.y, to.y, e) + Math.sin(facing) * side * to.metre * 0.32,
        z: mix(from.z, to.z, e) + (boy ? 0 : 8),
        metre: mix(from.metre, to.metre, e),
        land: n === 0,
      }
      const walking = p.way !== 0 && mine > 0 && mine < m && u < 0.66
      const w = b.want
      if (walking) {
        towards(w, stand(), 1)
        stride(w, p.way > 0 ? u / 0.66 : 1 - u / 0.66, (n % 2) as 0 | 1, 0.52)
        w.up = 0.02 * Math.sin((Math.PI * u) / 0.66)
        face(b, heading(from, to) + (p.way > 0 ? 0 : Math.PI), dt, 5)
      } else {
        doing(w, 'stand', t, 9, i * 3)
        w.look = 0
        const turned = act === 'turn' && !p.way ? 1 : 0
        // To each other, or out over the water together.
        face(b, p.way ? heading(all[Math.max(0, m - 1)], all[m]) + (p.way > 0 ? 0 : Math.PI) : facing + (boy ? -0.8 : 1.5) * turned, dt, 2.2)
        w.look = (boy ? -1 : 1) * (turned ? 0.4 + 0.1 * Math.sin(t * 0.7 + i) : 0.12 + 0.12 * Math.sin(t * 0.23 + i * 2))
        w.nod = turned ? (boy ? 0.12 : -0.1) + 0.05 * Math.sin(t * 1.9 + i) : 0
        if (act === 'lean' && !p.way) {
          w.roll = boy ? 0.02 : -0.09
          w.tilt = boy ? 0.12 : -0.38
          w.look *= 0.3
        }
        // The hands between them, held.
        const hold = boy ? 1 : 0
        w.arms[hold] = limb(0.1, 0.24, 0.12)
        if (boy && act === 'point' && !p.way) w.arms[0] = limb(1.75, 0.2, 0.08)
        if (!boy && act === 'point' && !p.way) w.nod = -0.2
      }
      towards(b.pose, w, 1 - Math.exp(-dt * (walking ? 14 : 2.6)))
      put(b, at, 0)
    })
  }

  return {
    root,
    setTime({ seed, born, today, sun, hour, wet, cast }) {
      const key = `${seed} ${born} ${today}`
      if (key !== dayKey) {
        dayKey = key
        when = cast?.when ?? Date.parse(today.slice(0, 10))
        pairWhen = cast?.pairWhen ?? when
        day = cast?.day ?? dayOf(seed, born, today)
        outings = cast ? SHOWN : outingsOf(seed, today)
        shown = !!cast
        been.clear()
      }
      hourNow = hour
      const was = outing
      outing = outings.find((o) => hour >= o.from && hour < o.to) ?? null
      // Time to go home. Whoever was called by hand stays as long as they like.
      if (was && !outing && been.has(was)) play?.leave()
      may = {
        play: !wet && sun > 2,
        evening: !wet && sun < -4 && hour >= EVENING[0] && hour < EVENING[1],
      }
      if (!may.play) play?.leave()
    },
    setColors(c) {
      setInks(light, c)
      dark.color.set(c.line)
    },
    setMirror(on) {
      mirror = on
    },
    setShown(on) {
      root.visible = on
    },
    layout() {},
    step(dt, t) {
      if (!root.visible) return
      if (!play && may.play && day.children.length && d.path().stones.length > 3 && (called || (outing && !been.has(outing)))) {
        const left = called || shown ? LOOK : (outing!.to - hourNow) * 3600
        // Out since before you came, they are at it already; setting out now, they come running.
        const there = calm || (called ? called === 'there' : !shown && (hourNow - outing!.from) * 3600 > 90)
        if (!called) been.add(outing!)
        called = null
        if (left > 45) {
          bodies = day.children.map((p) => body(p))
          play = new Play(Math.random, day.children.map((p) => ageOf(p, when)), d.path().stones.length, far, there, left)
          if (calm) for (const k of play.kids) k.act = k.id % 2 ? 'look' : 'rest'
        }
      }
      if (play) {
        // Another size of window has another number of stones.
        if (play.stones !== d.path().stones.length) endPlay()
        else {
          const all = spots()
          if (!calm)
            play.step(dt, (_, at, id) => {
              const s = all[at]
              d.ripple(s.x + (id % 2 ? 1 : -1) * 0.5 * s.metre, s.y - 5, 0.34)
              if (Math.random() < 0.5) d.plop(0.14)
            })
          play.kids.forEach((k, i) => drawChild(k, bodies[i], all, calm ? 1 : dt))
          // Where nothing moves, they are there or they are not.
          if (play.mood === 'gone' || (calm && play.mood === 'home')) endPlay()
        }
      }
      if (!pair && may.evening && day.couple) {
        pairIn -= dt
        if (pairIn <= 0 && d.path().stones.length > 3) startPair(day.couple, calm || (firstPair && Math.random() < 0.7))
        firstPair = false
      }
      stepPair(calm ? 0 : dt, t)
    },
    past(x, y) {
      if (!play) return
      const all = spots()
      for (const k of play.kids) {
        const s = all[k.at]
        if (k.at === k.to && k.act !== 'jump' && Math.hypot(s.x - x, (s.y - y) * 2) < 46) Object.assign(k, { act: 'jump', t: 0, lasts: 0.6 })
      }
      if (Math.random() < 0.02) play.notice()
    },
    tap(x, y) {
      if (!play || calm) return false
      const all = spots()
      for (const k of play.kids) {
        const s = all[k.at]
        if (Math.abs(x - s.x) > 0.4 * s.metre || y < s.y - 4 || y > s.y + 1.4 * s.metre) continue
        if (k.at === k.to) Object.assign(k, { act: 'wave', t: 0, lasts: 2.4 })
        return true
      }
      return false
    },
    call(years, evening = false) {
      if (evening) {
        endPair()
        pairIn = 0
      } else {
        endPlay()
        called = years ? 'there' : 'come'
      }
      if (years !== undefined) firstPair = years > 0
    },
    debug: () => ({
      day: { children: day.children.map((p) => [p.id, p.girl ? 'g' : 'b', +ageOf(p, when).toFixed(1)]), couple: day.couple?.id ?? null, boats: day.boats },
      may,
      outings: outings.map((o) => [+o.from.toFixed(2), +o.to.toFixed(2), been.has(o)]),
      wait: +pairIn.toFixed(0),
      play: play && { mood: play.mood, kids: play.kids.map((k) => [k.at, k.to, k.act]) },
      pair: pair && { at: +pair.at.toFixed(2), way: pair.way, act: TALK[pair.act][0] },
    }),
    dispose() {
      endPlay()
      endPair()
      made.solid.dispose()
      disc.dispose()
      dark.dispose()
    },
  }
}
