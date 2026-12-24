import * as THREE from 'three'
import { inks, setInks } from '../pet/paint/light'
import type { PetColors } from '../pet/model'
import { sizeAt } from './depth'
import { GROUND_PX } from '../pet/geometry'
import { amble, doing, sitting, stride } from './acts'
import { Figure, flesh, limb, type Pose, reach, stand, towards } from './figure'
import { ageOf, type Couple, dayOf, type Day, GROWN, type Outing, outingsOf, type Person, tall } from './lives'
import { landOf, onMound } from './mound'
import { OUTLOOK, Pair } from './pair'
import { type Child, Play } from './play'
import type { Cast } from './show'
import type { Land } from './walk'

/**
 * Who comes down to the stepping stones (UX "Người bên ao"): by day the
 * children, once or twice, for a quarter of an hour or so; and years
 * later, in the evening, two of them who are grown, to stand and sit under the
 * willow and talk (`pair.ts`). Who they are and how old is `lives.ts`, how they play is `play.ts`, how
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
/** Px to a unit of the willow's picture, at size 1. */
const UNIT = 1.25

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
  /** On the way from the one pose to the other. */
  mid: Pose
  run: Pose
  /** Steps taken on the grass, and the part of one they are in. */
  gait: number
  /** Where they were on it a frame ago, metres. */
  was: { x: number; z: number } | null
  metres: number
  shade: THREE.Mesh
}

const smooth = (u: number) => u * u * (3 - 2 * u)
const mix = (a: number, b: number, u: number) => a + (b - a) * u
/** The shorter way round from one heading to another. */
const round = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2))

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
  let ground: Land = landOf(1, 60, 20)
  let bodies: Body[] = []
  let outings: Outing[] = []
  /** The one it is time for, if any, and those they have been out for: they do not come twice for one. */
  let outing: Outing | null = null
  const been = new Set<Outing>()
  let hourNow = 0
  let shown = false
  /** Told to come now, whatever the hour: running, or there already. */
  let called: 'come' | 'there' | null = null

  let pair: { it: Pair; bodies: [Body, Body] } | null = null
  let pairIn = Math.random() < 0.65 ? 0 : between(8, 40)
  let firstPair = true

  function body(p: Person, on = when): Body {
    const age = ageOf(p, on)
    const metres = tall(age, p.girl) * (0.97 + 0.06 * ((p.look % 100) / 100))
    const figure = new Figure({ tall: metres, girl: p.girl, grown: age >= GROWN - 2, look: p.look }, made)
    figure.tip(PITCH)
    const shade = new THREE.Mesh(disc, dark)
    root.add(figure.root, figure.below, shade)
    return { figure, pose: stand(), want: stand(), mid: stand(), run: stand(), way: 0, swing: 0, gait: 0, was: null, metres, shade }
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
    // Home is this side of the pond, below the edge of the screen, and all of anybody there is below it.
    const out: Spot[] = [at((stones[0]?.x ?? 270) + 76, -GROUND_PX - 1.9 * PERSON, true)]
    for (const s of stones) out.push(at(s.x, s.y + 1.5 * s.s))
    out.push(onLand(ground.door.x, ground.door.z, hump))
    return out
  }
  /** `x` metres right of the hump's middle and `z` back from it. */
  function onLand(x: number, z: number, hump = d.path().hump): Spot {
    const { horizon } = d.view()
    const k = UNIT * hump.s
    const metre = personAt(1 - hump.y / horizon)
    const at = onMound(ground, x, z)
    // They are tipped towards us, so their heads are nearer than their feet: behind the trunk all of them has to be.
    const past = z - ground.tree.z
    const back = 8 - 0.75 * metre * past - 0.42 * metre * smooth(Math.min(1, Math.max(0, past / 0.22)))
    return { x: hump.x + at.x * k, y: hump.y + at.y * k, z: -800 + (horizon - hump.y) * 0.8 + back, metre, land: true }
  }
  /** The hump as it is now: it grows with the tree, and with the window. */
  function survey() {
    const { stones, hump } = d.path()
    const k = UNIT * hump.s
    ground = landOf(k, personAt(1 - hump.y / d.view().horizon), ((stones[stones.length - 1]?.x ?? hump.x) - hump.x) / k)
  }
  /** Where one of them is who is not between two places. */
  const placeOf = (k: Child, all: Spot[]) => (k.at === play!.hump ? onLand(k.x, k.z) : all[k.at])
  /** Metres between two of them, over the water; no stone is further from the next than a child can jump. */
  function far(a: number, b: number) {
    const s = spots()
    const [p, q] = [s[a], s[b]]
    const metre = (p.metre + q.metre) / 2
    const long = Math.hypot(p.x - q.x, (p.y - q.y) / 0.5) / metre
    return a === 0 || b === 0 ? long : Math.min(1.35, Math.max(0.5, long))
  }

  function put(b: Body, at: Spot, up = 0) {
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
  /** Towards the pose that is wanted: slow at first, and slow at last. */
  function settle(b: Body, dt: number, quick: number) {
    const k = 1 - Math.exp(-dt * quick * 1.7)
    towards(b.mid, b.want, k)
    towards(b.pose, b.mid, k)
  }
  function face(b: Body, way: number, dt: number, quick = 11) {
    b.way += round(way - b.way) * (1 - Math.exp(-dt * quick))
  }
  /** Which way over the water one place is from another, as a body faces: 0 is towards us. */
  function heading(a: Spot, b: Spot) {
    return Math.atan2(b.x - a.x, (a.y - b.y) / 0.55)
  }

  /** From one stone to the next; or, up from below the edge of the screen and down there again, on foot. */
  function overStones(b: Body, k: { at: number; to: number; u: number; steps: number; flying?: boolean; through?: boolean; id?: number }, from: Spot, to: Spot, dt: number, much: number) {
    const { u } = k
    b.was = null
    face(b, heading(from, to), dt, much < 0.8 ? 6 : 11)
    if (k.at === 0 || k.to === 0) {
      const steps = (Math.hypot(to.x - from.x, (to.y - from.y) / 0.5) / ((from.metre + to.metre) / 2) / b.metres / 0.62) * u
      stride(b.want, steps % 1, (Math.floor(steps) % 2) as 0 | 1, much * 0.62)
      b.want.up = 0.022 * Math.sin(Math.PI * (steps % 1))
      settle(b, dt, 26)
      b.swing += (0.25 - b.swing) * Math.min(1, dt * 6)
      put(b, { x: mix(from.x, to.x, u), y: mix(from.y, to.y, u), z: mix(from.z, to.z, u) + 4, metre: mix(from.metre, to.metre, u), land: true })
      return
    }
    // From a stand it gathers itself, and to a stand it comes down.
    const e = k.flying && k.through ? u : k.through ? u ** 1.25 : k.flying ? 1 - (1 - u) ** 1.25 : mix(u, smooth(u), 0.6)
    const high = (much < 0.8 ? 0.07 : 0.2 + 0.05 * ((k.id ?? 0) % 3)) * 4 * u * (1 - u)
    stride(b.want, u, (k.steps % 2) as 0 | 1, much)
    if (much > 0.8) for (const a of b.want.arms) a.z += 0.3 * Math.sin(Math.PI * u)
    b.want.up = high / b.metres
    settle(b, dt, much < 0.8 ? 14 : 24)
    b.pose.up = b.mid.up = b.want.up
    b.swing += (0.35 + 1.2 * (u - 0.5) - b.swing) * Math.min(1, dt * 9)
    put(b, { x: mix(from.x, to.x, e), y: mix(from.y, to.y, e), z: mix(from.z, to.z, e), metre: mix(from.metre, to.metre, e), land: false })
  }

  /** On the grass, on the way they are going: feet and ground keep step, so many steps to so many metres. */
  function onFoot(b: Body, k: { x: number; z: number; v: number; dx: number; dz: number }, at: Spot, dt: number, run: boolean) {
    const gone = b.was ? Math.hypot(k.x - b.was.x, k.z - b.was.z) : 0
    b.was = { x: k.x, z: k.z }
    // A run is a walk until it is fast enough for one.
    const fast = run ? smooth(Math.min(1, Math.max(0, (k.v - 0.7) / 0.35))) : 0
    b.gait += gone / (b.metres * mix(0.36, 0.7, fast))
    const n = Math.floor(b.gait)
    const u = b.gait - n
    towards(b.want, stand(), 1)
    amble(b.want, u, (n % 2) as 0 | 1, Math.min(1, k.v / 0.5))
    if (fast > 0) {
      stride(b.run, u, (n % 2) as 0 | 1, 0.75)
      b.run.up = 0.035 * Math.sin(Math.PI * u)
      towards(b.want, b.run, fast)
    }
    const way = Math.atan2(k.dx, -k.dz)
    // Into the turn, a little.
    b.want.roll = Math.max(-0.1, Math.min(0.1, 0.1 * round(way - b.way))) * Math.min(1, k.v)
    face(b, way, dt, 7)
    settle(b, dt, 16)
    b.swing += (0.1 + 0.3 * fast - b.swing) * Math.min(1, dt * 6)
    put(b, at)
  }

  function drawChild(k: Child, b: Body, all: Spot[], dt: number) {
    const from = placeOf(k, all)
    if (k.at !== k.to) return overStones(b, k, from, all[k.to], dt, 1)
    if (k.path) return onFoot(b, k, from, dt, k.fast)
    b.was = null
    doing(b.want, b.figure.m, k.act, k.t, k.lasts, k.id)
    settle(b, dt, calm ? 1e3 : k.act === 'jump' ? 26 : 8)
    if (k.act === 'jump') b.pose.up = b.mid.up = b.want.up
    b.swing += (0 - b.swing) * Math.min(1, dt * 5)
    const friend = play!.kids[k.eye]
    const way =
      k.act === 'wave' ? 0.25
      // Their legs are out before them, and nobody else is: they sit looking out at the water.
      : k.act === 'rest' ? 0.55 * Math.sin(k.id * 2.4 + 1)
      : k.act === 'splash' ? (k.id % 2 ? 1.25 : -1.25)
      : friend && friend !== k && friend.at !== 0 ? heading(from, placeOf(friend, all))
      : k.act === 'point' || k.act === 'look' ? 1.9 + 0.3 * (k.id % 3)
      : 0.8 * Math.sin(k.id * 2.4 + Math.floor(k.at) * 1.7)
    // Whoever sits has sat down some way, and only turns their head.
    if (!(k.act === 'rest' || k.act === 'poke') || k.t < 0.35) face(b, way, dt, 4.5)
    put(b, from)
  }

  function endPlay() {
    for (const b of bodies) drop(b)
    bodies = []
    play = null
  }

  // ── Two of them, in the evening ──

  function startPair(c: Couple, there: boolean) {
    survey()
    pair = { it: new Pair({ r: Math.random, stones: d.path().stones.length, far, land: () => ground, there }), bodies: [body(c.who[0], pairWhen), body(c.who[1], pairWhen)] }
    for (const b of pair.bodies) b.way = there ? OUTLOOK : Math.PI
  }
  function endPair() {
    if (pair) for (const b of pair.bodies) drop(b)
    pair = null
  }
  function stepPair(dt: number, t: number) {
    if (!pair) return
    const { it, bodies } = pair
    if (it.stones !== d.path().stones.length) return endPair()
    if (it.mood === 'stay' && !may.evening) it.leave()
    if (!calm) it.step(dt)
    if (it.mood === 'gone') {
      endPair()
      pairIn = between(500, 1200)
      return
    }
    survey()
    const all = spots()
    const still = it.mood === 'stay'
    it.who.forEach((w, i) => {
      const b = bodies[i]
      if (w.at !== w.to) return overStones(b, w, w.at === it.hump ? onLand(w.x, w.z) : all[w.at], all[w.to], dt, 0.5)
      const at = w.at === it.hump ? onLand(w.x, w.z) : all[w.at]
      if (w.path) return onFoot(b, w, at, dt, false)
      if (still) return
      doing(b.want, b.figure.m, 'stand', t, 9, i * 3 + 1)
      if (w.at !== it.hump) b.want.look = 0
      settle(b, dt, 7)
      if (w.at === it.hump) face(b, OUTLOOK, dt, 3)
      put(b, at)
    })
    if (still) together(it, bodies, dt, t)
  }

  /** The two of them where they stand: which way each is turned, and whose hand is where. */
  function together(it: Pair, bodies: [Body, Body], dt: number, t: number) {
    const act = it.doing
    const s = (hz: number, by = 0) => Math.sin(t * Math.PI * 2 * hz + by)
    bodies.forEach((b, i) => {
      const [p, m] = [b.want, b.figure.m]
      // Hers is on his right, and his on her left.
      const to = i ? -1 : 1
      // One talks, and then the other.
      const says = s(0.06) > 0 === !!i
      face(b, OUTLOOK + (act === 'turn' ? to * 1.32 : 0), dt, 2.4)
      if (act === 'sit' || act === 'lean') {
        sitting(p, m, 0, t, i * 3 + 1)
        p.look = to * (act === 'sit' ? 0.3 + 0.2 * s(0.05, i) : 0.08)
        p.nod += says ? 0.03 * s(0.7) : 0
        if (act === 'lean') {
          p.roll = i ? 0.02 : -0.2
          p.tilt = i ? 0.17 : -0.3
        }
      } else {
        doing(p, m, 'stand', t, 9, i * 3 + 1)
        p.roll *= 0.4
        p.look = act === 'turn' ? 0 : to * (0.16 + 0.2 * Math.max(0, s(0.07, 1)))
        p.nod = act === 'turn' ? (i ? 0.1 : -0.12) + (says ? 0.04 * s(0.8) : 0) : 0
        if (act === 'point') {
          if (i) p.arms[0] = limb(1.38, 0.16, 0.1)
          p.look = i ? 0.25 : 0.4
        }
      }
    })
    if (act !== 'sit' && act !== 'lean') {
      // Half way between them, as each of them sees it.
      const [a, c] = it.who
      const mid = { x: (a.x + c.x) / 2, z: (a.z + c.z) / 2 }
      const hold = (b: Body, w: { x: number; z: number }, arm: 0 | 1, x: number, z: number, high: number) => {
        const [dx, dz] = [mid.x + x - w.x, mid.z + z - w.z]
        const [left, ahead] = [dx * Math.cos(b.way) + dz * Math.sin(b.way), dx * Math.sin(b.way) - dz * Math.cos(b.way)]
        reach(b.want, b.figure.m, arm, (arm ? -left : left) / b.metres, high / b.metres, ahead / b.metres)
      }
      const turned = Math.min(1, Math.abs(round(bodies[0].way - OUTLOOK)) / 1.32)
      const high = mix(0.8, 0.96, turned)
      // Her left and his right; and turned to each other the other two as well.
      // As far apart as their shoulders are: nearer, and the elbows are in their own ribs.
      const [lx, lz] = [0.21 * turned * Math.cos(bodies[0].way), 0.21 * turned * Math.sin(bodies[0].way)]
      hold(bodies[0], a, 0, lx, lz, high)
      hold(bodies[1], c, 1, lx, lz, high)
      if (turned > 0.75) {
        hold(bodies[0], a, 1, -lx, -lz, high)
        hold(bodies[1], c, 0, -lx, -lz, high)
      }
    }
    bodies.forEach((b, i) => {
      settle(b, dt, calm ? 1e3 : 3.4)
      put(b, onLand(it.who[i].x, it.who[i].z))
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
      if (!play && !pair && may.play && day.children.length && d.path().stones.length > 3 && (called || (outing && !been.has(outing)))) {
        const left = called || shown ? LOOK : (outing!.to - hourNow) * 3600
        // Out since before you came, they are at it already; setting out now, they come running.
        const there = calm || (called ? called === 'there' : !shown && (hourNow - outing!.from) * 3600 > 90)
        if (!called) been.add(outing!)
        called = null
        if (left > 45) {
          bodies = day.children.map((p) => body(p))
          survey()
          play = new Play({ r: Math.random, ages: day.children.map((p) => ageOf(p, when)), stones: d.path().stones.length, far, land: () => ground, there, lasts: left })
          if (calm) for (const k of play.kids) k.act = k.id % 2 ? 'look' : 'rest'
        }
      }
      if (play) {
        // Another size of window has another number of stones.
        if (play.stones !== d.path().stones.length) endPlay()
        else {
          survey()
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
      // One lot of them at a time: the stones are a line, and nobody goes through anybody on it.
      if (!pair && !play && may.evening && day.couple) {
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
        const s = placeOf(k, all)
        if (k.at === k.to && !k.path && k.act !== 'jump' && Math.hypot(s.x - x, (s.y - y) * 2) < 46) Object.assign(k, { act: 'jump', t: 0, lasts: 0.6 })
      }
      if (Math.random() < 0.02) play.notice()
    },
    tap(x, y) {
      if (!play || calm) return false
      const all = spots()
      for (const k of play.kids) {
        const s = placeOf(k, all)
        if (Math.abs(x - s.x) > 0.4 * s.metre || y < s.y - 4 || y > s.y + 1.4 * s.metre) continue
        if (k.at === k.to && !k.path) Object.assign(k, { act: 'wave', t: 0, lasts: 2.4 })
        return true
      }
      return false
    },
    call(years, evening = false) {
      if (evening) {
        // Whoever is out there goes home first.
        play?.leave()
        if (pair?.it.mood === 'home') endPair()
        pairIn = 0
      } else {
        endPlay()
        pair?.it.leave()
        called = years ? 'there' : 'come'
      }
      if (years !== undefined) firstPair = years > 0
    },
    debug: () => ({
      day: { children: day.children.map((p) => [p.id, p.girl ? 'g' : 'b', +ageOf(p, when).toFixed(1)]), couple: day.couple?.id ?? null, boats: day.boats },
      may,
      outings: outings.map((o) => [+o.from.toFixed(2), +o.to.toFixed(2), been.has(o)]),
      wait: +pairIn.toFixed(0),
      play: play && { mood: play.mood, kids: play.kids.map((k) => [k.at, k.to, k.act, +k.x.toFixed(2), +k.z.toFixed(2)]), land: ground },
      pair: pair && { mood: pair.it.mood, act: pair.it.doing, who: pair.it.who.map((w) => [w.at, w.to, +w.x.toFixed(2), +w.z.toFixed(2)]) },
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
