import * as THREE from 'three'
import { Beast, guestPx, type Mood } from '../pet/beast'
import { FACING, type GuestKind } from '../pet/guestArt'
import type { LotusPaints } from '../pet/lotus'
import { toSegment } from '../pet/touch'
import { type Bank, BANK_PX } from './bank'
import { BANK_AT, perchOn } from './bankArt'
import type { Guest } from './data'
import { livesAt, sizeAt } from './depth'
import { Patience, type Stroke, whoComes } from './hand'
import { Kingfisher, type Perch } from './kingfisher'
import { clearOf, steer } from './steer'
import { Turtles } from './turtles'
import { dice } from './weather'

/**
 * The guests who live in the big pond (UX "Khách ở lại ao lớn"): every guest
 * the breaks ever brought, the newest three of each kind, each doing what its
 * kind does — a dragonfly dashes and hangs, a butterfly wanders, a firefly
 * glows after dark, fish and tadpoles go about under the surface, the snail
 * keeps to the stones, the turtles take turns on the log and swim about
 * (`turtles.ts`), the kingfisher waits on the bridge, dives, or flies
 * (`kingfisher.ts`), the heron stands in the shallows and swaps legs.
 *
 * Touched — clicked, or a hand drawn through it — a guest gets out of the way
 * as its kind does: a flyer darts off somewhere else, a fish goes under and
 * comes up elsewhere, the snail and the turtle draw in. Touched four times in
 * six seconds it leaves for half a minute or so, and comes back; none of them
 * can be driven out of the pond. A hand that rests on the water instead brings
 * the nearest curious one to look (`hand.ts`), and moving it sends that one
 * back to what it was doing.
 */

type Way = 'air' | 'water' | 'ground' | 'perch'
const WAY: Record<GuestKind, Way> = {
  dragonfly: 'air',
  butterfly: 'air',
  firefly: 'air',
  fish: 'water',
  tadpole: 'water',
  snail: 'ground',
  turtle: 'ground',
  kingfisher: 'perch',
  heron: 'ground',
}

/** Its own size in the pond, a little bigger than the corner's: the pond is a bigger stage. */
const SCALE = 1.25
/** Where each snail is on the rock, units from its middle and up: its top, and two places on its face. */
const SNAILS: [number, number][] = [[-1, 30], [9, 15], [-5, 5]]
/** How long a kingfisher is off its perch for a dive, seconds. */
const DIVE_S = 1.2
/** What swims lies under what floats: this much further back than where it is, px of the scene near by, which is more than half a leaf. */
const UNDER = 62

interface Spot {
  x: number
  y: number
  /** For a flyer, the water it is over; for a snail, how far off the rock is that it is on. */
  d?: number
  /** How far it goes about from there, px. */
  roam?: number
}

interface Live {
  guest: Guest
  root: THREE.Group
  beast: Beast
  x: number
  y: number
  /**
   * How far down the water it is, 0..1: what says how big it is. For whoever
   * keeps to the water that is where it is on the screen. One that flies is
   * over some piece of water and above it, and only it knows which: a
   * dragonfly high on the screen is as likely near and high up as far away.
   */
  d: number
  home: Spot
  goal: Spot
  wait: number
  t: number
  /** Seconds left drawn into its shell, or, a kingfisher, in its dive. */
  away: number
  /** Here: 1. Coming in or going out: between. */
  arrive: number
  /** Seconds it stays away once it has gone. */
  gone: number
  /** Getting out of a hand's way, seconds. */
  flee: number
  patience: Patience
  /** When it was last touched: one stroke through it is one touch. */
  touched: number
  /** Where it was heading off to look from: how far that was, so it does not take all day. */
  far: number
  rand: () => number
  /** Where it is going, + to the right, and how far round it has come: it turns, it does not flip. */
  face: 1 | -1
  turn: number
  /** Nose up or down, radians, for whoever swims. */
  pitch: number
  /** A kingfisher: whether it sits or flies, and where. */
  bird: Kingfisher | null
  /** How fast it is going, as a share of its speed: it gathers way and loses it. */
  way: number
  depthScale: number
}

export interface Life {
  root: THREE.Group
  set: (guests: Guest[], opts?: { arrive?: number[] }) => void
  layout: (width: number, horizon: number) => void
  step: (dt: number, night: number) => void
  hit: (x: number, y: number) => { guest: Guest; x: number; y: number } | null
  /** Startles it; returns whether anything was there to startle. */
  poke: (id: number) => boolean
  /** A hand drawn through the pond: whoever it touches gets out of the way. */
  drag: (s: Stroke) => void
  /** A stone going past, `r` px off or nearer: nobody waits for it. */
  scare: (x: number, y: number, r: number) => void
  /** Where a hand has rested long enough to be interesting; null when it has not. */
  rest: (at: { x: number; y: number } | null) => void
  /** A click on the water: the fish come to see. */
  call: (x: number, y: number) => void
  /** Who has come to look, for a check from the console. */
  visitor: () => number | null
  /** Where a guest is, for a caption or a ripple; null while it is away. */
  where: (id: number) => { x: number; y: number } | null
  debug: () => unknown
  /** Something wet happened at a guest (a fish gulping, a dive). */
  onSplash: (run: (x: number, y: number, strength: number) => void) => void
  /** Whether the water shows whoever stands in it. */
  setMirror: (on: boolean) => void
  dispose: () => void
}

export function createLife(paints: LotusPaints, bank: Bank, calm: boolean): Life {
  const root = new THREE.Group()
  const live = new Map<number, Live>()
  let width = 1
  let horizon = 1
  let splash: (x: number, y: number, strength: number) => void = () => {}
  /** Seconds of pond time: what `Patience` counts in. */
  let clock = 0
  let visitor: number | null = null
  let mirror = true
  let spot: { x: number; y: number } | null = null
  const turtles = new Turtles(Math.random, (x, y, s) => splash(x, y, s))
  const onLog = (l: Live) => (l.guest.kind === 'turtle' ? turtles.all.find((t) => t.id === l.guest.id) : undefined)

  /** A home for each kind, as a share of the water down from the horizon. */
  function homeOf(l: Live): Spot {
    const r = l.rand
    const kind = l.guest.kind
    const depth = (d: number) => horizon - d * horizon
    switch (kind) {
      case 'turtle': {
        return { x: width * (0.2 + 0.2 * r()), y: depth(0.55 + 0.15 * r()) }
      }
      case 'snail': {
        // On the rock, each at its own height up its face; as far off as the rock, or it would be behind it.
        const stone = bank.spot('stone')
        const on = stone ?? bank.spot('pebbles')
        if (on) {
          const [x, y] = stone ? SNAILS[sameKindIndex(l) % SNAILS.length] : [6 + 34 * (sameKindIndex(l) % 3 - 1), 5]
          const k = BANK_PX * on.s
          return { x: on.x + x * k, y: on.y + y * k, d: downAt(on.y), roam: 7 * k }
        }
        return { x: width * (0.05 + 0.1 * r()), y: depth(0.95) }
      }
      case 'kingfisher': {
        return perchOf(l)
      }
      case 'heron':
        return { x: width * (0.5 + 0.25 * r()), y: depth(0.32 + 0.1 * r()) }
      case 'fish':
        return { x: width * (0.2 + 0.6 * r()), y: depth(0.4 + 0.45 * r()) }
      case 'tadpole':
        return { x: width * (0.15 + 0.6 * r()), y: depth(0.7 + 0.25 * r()) }
      default:
        return over(width * (0.1 + 0.75 * r()), 0.45 + 0.45 * r(), 40 + 90 * r())
    }
  }

  /** Where a kingfisher sits: along the rail of the bridge, one place each. Without a bridge it brings its own branch. */
  function perchOf(l: Live): Perch {
    const i = Math.min(2, sameKindIndex(l))
    const at = bank.spot('bridge')
    if (!at) return { x: width * (0.6 + 0.09 * i), y: horizon * 0.7, d: 0.3 }
    const [x, y] = perchOn('bridge', i)
    // As far off as what it sits on, however high up that is.
    return { x: at.x + x * BANK_PX * at.s, y: at.y - y * BANK_PX * at.s, d: BANK_AT.bridge.y }
  }

  /** Which of its kind this one is (0, 1, 2), by id: their homes are spread by it. */
  function sameKindIndex(l: Live) {
    return [...live.values(), l]
      .filter((o, i, all) => o.guest.kind === l.guest.kind && all.findIndex((p) => p.guest.id === o.guest.id) === i)
      .sort((a, b) => a.guest.id - b.guest.id)
      .findIndex((o) => o.guest.id === l.guest.id)
  }

  /** In the air, `up` px (were it near) above the water at `d`. */
  const over = (x: number, d: number, up: number): Spot => ({ x, y: horizon * (1 - d) + up * sizeAt(d), d })
  const downAt = (y: number) => Math.min(1, Math.max(0, 1 - y / Math.max(1, horizon)))

  /** What is on the water, for whoever swims to go round: leaves, stones, clumps, the log. */
  const afloat = () => {
    const log = bank.drifting()
    return log ? [...bank.round(), log] : bank.round()
  }

  function newGoal(l: Live) {
    const r = l.rand
    const way = WAY[l.guest.kind]
    if (way === 'air') {
      const d = Math.min(1, Math.max(0.2, (l.home.d ?? l.d) + (r() - 0.5) * 0.5))
      l.goal = over(Math.min(width - 30, Math.max(30, l.home.x + (r() - 0.5) * 360)), d, 30 + 130 * r())
      l.wait = l.guest.kind === 'dragonfly' ? 0.6 + 1.6 * r() : 0.2 + 0.6 * r()
    } else if (way === 'water') {
      // Open water, as near as it finds any: it comes up there, and nothing comes up through a leaf.
      const about = afloat()
      let most = -Infinity
      for (let i = 0; i < 8 && most < 24; i += 1) {
        const at = {
          x: Math.min(width - 40, Math.max(40, l.x + (r() - 0.5) * (300 + 40 * i))),
          y: Math.max(horizon * 0.05, Math.min(horizon * 0.62, l.y + (r() - 0.5) * (60 + 14 * i))),
        }
        const clear = clearOf(at.x, at.y, about)
        if (clear > most) [l.goal, most] = [at, clear]
      }
      l.wait = 1 + 3 * r()
    } else if (l.guest.kind === 'snail') {
      l.goal = { x: l.home.x + (r() - 0.5) * 2 * (l.home.roam ?? 20), y: l.home.y }
      l.wait = 4 + 6 * r()
    } else {
      l.goal = { ...l.home }
      l.wait = 5 + 6 * r()
    }
  }

  /** Whether it has to bring something along to sit on: the log is seat enough for the turtles, and a rail for a kingfisher. */
  const seated = (kind: GuestKind) =>
    kind === 'turtle' ? !bank.spot('driftwood') : kind === 'kingfisher' && !bank.spot('bridge')

  function creature(g: Guest): Beast {
    const px = guestPx(g.kind) * SCALE
    const seat = seated(g.kind)
    // Whoever stands in the water has the water show it.
    const beast = new Beast(g.kind, paints.album, px, { seen: px * 1.1, mirror: g.kind === 'heron' || (g.kind === 'turtle' && seat), seat }, g.id * 3.7)
    beast.setMirror(mirror)
    return beast
  }

  /** The bank has changed under it: a log has drifted in, or the pond is being played back to before there was one. */
  function reseat(l: Live) {
    if (l.beast.seat === seated(l.guest.kind)) return
    l.beast.dispose()
    l.beast = creature(l.guest)
    l.root.add(l.beast.root)
  }

  function build(g: Guest): Live {
    const group = new THREE.Group()
    const beast = creature(g)
    group.add(beast.root)
    root.add(group)
    const l: Live = {
      guest: g,
      root: group,
      beast,
      x: 0,
      y: 0,
      d: 1,
      home: { x: 0, y: 0 },
      goal: { x: 0, y: 0 },
      wait: 0,
      t: 0,
      away: 0,
      arrive: 1,
      gone: 0,
      flee: 0,
      patience: new Patience(),
      touched: -1,
      far: 0,
      rand: dice(g.id * 7919 + 13),
      face: 1,
      turn: 1,
      pitch: 0,
      bird: null,
      way: 0,
      depthScale: 1,
    }
    l.home = homeOf(l)
    l.x = l.home.x
    l.y = l.home.y
    l.d = l.home.d ?? downAt(l.y)
    l.depthScale = livesAt(l.d)
    if (g.kind === 'kingfisher') {
      l.bird = new Kingfisher(l.rand)
      l.bird.sit(perchOf(l))
    }
    newGoal(l)
    return l
  }

  /** Inside the pond, where a flyer may be. */
  const inAir = (x: number, y: number) => ({
    x: Math.min(width - 30, Math.max(30, x)),
    y: Math.max(horizon * 0.15, Math.min(horizon + 150, y)),
  })

  /** A hand touched it. */
  function bother(l: Live) {
    // Already on its way out, or drawn in where nothing can touch it.
    if (l.gone > 0 || l.arrive < 1) return
    const kind = l.guest.kind
    if (calm) {
      if (kind === 'turtle' || kind === 'snail') l.away = 4
      return
    }
    if (visitor === l.guest.id) visitor = null
    const r = l.rand
    const side = r() < 0.5 ? -1 : 1
    l.touched = clock
    if (l.patience.bother(clock)) {
      if (kind === 'heron') {
        // Enough: it changes legs and walks a few steps off, but a heron does not flee.
        const x = l.x + side * 70
        l.home = { x: x < 40 || x > width - 40 ? l.x - side * 70 : x, y: l.y }
        l.goal = { ...l.home }
        l.flee = 6
        return
      }
      // Off the log is far enough for a turtle.
      if (kind === 'turtle' && turtles.off(l.guest.id)) return
      l.gone = 30 + 30 * r()
      if (WAY[kind] === 'water') splash(l.x, l.y, 0.8)
      return
    }
    switch (kind) {
      case 'dragonfly':
      case 'butterfly':
      case 'firefly': {
        const by = (kind === 'butterfly' ? 170 : 280) * l.depthScale
        const x = l.x + side * by * (0.8 + 0.5 * r())
        // The other way, if that way is out of the pond.
        l.goal = inAir(x < 30 || x > width - 30 ? 2 * l.x - x : x, l.y + (r() - 0.3) * 160 * l.depthScale)
        l.flee = 3
        l.wait = 1 + r()
        break
      }
      case 'tadpole':
        l.goal = { x: Math.min(width - 40, Math.max(40, l.x + side * 110)), y: Math.max(horizon * 0.05, Math.min(horizon * 0.62, l.y + (r() - 0.5) * 50)) }
        l.flee = 1.5
        break
      case 'fish':
        // Quickly down and up again, or nobody could ever touch it four times in six seconds.
        l.gone = 0.5 + 0.5 * r()
        splash(l.x, l.y, 0.6)
        break
      case 'snail':
        l.away = 7 + 4 * r()
        break
      case 'turtle':
        l.away = 4
        break
      case 'kingfisher':
        l.away = 0
        l.bird?.off(side, width, horizon, true)
        break
      case 'heron':
        l.face = l.face === 1 ? -1 : 1
        break
    }
  }

  /** What a visitor does at a hand that is keeping still. Where it is going now. */
  function visit(l: Live, at: { x: number; y: number }) {
    const a = l.t * 1.6
    switch (l.guest.kind) {
      case 'butterfly':
        // Round and round, and now and then it settles for a moment.
        if (l.t % 9 > 6) return at
        return { x: at.x + 40 * Math.cos(a * 1.3), y: at.y + 14 + 20 * Math.sin(a * 1.3) }
      case 'firefly':
        return { x: at.x + 32 * Math.cos(a), y: at.y + 6 + 18 * Math.sin(a * 1.7) }
      case 'tadpole':
        return { x: at.x + 20 * Math.cos(a * 0.6), y: at.y + 8 * Math.sin(a * 0.6) }
      case 'fish':
        return { x: at.x, y: at.y - 12 }
      default:
        return at
    }
  }

  const VISIT_SPEED: Partial<Record<GuestKind, number>> = { dragonfly: 260, butterfly: 110, firefly: 90, fish: 70, tadpole: 50 }
  const OWN_SPEED: Partial<Record<GuestKind, number>> = { dragonfly: 260, butterfly: 70, firefly: 70, fish: 26, tadpole: 26, snail: 3 }
  const FLEE_SPEED: Partial<Record<GuestKind, number>> = { dragonfly: 620, butterfly: 190, firefly: 420, tadpole: 190, heron: 26 }

  /** What it is about, for its wings and legs. */
  function mood(l: Live, moving: boolean, night: number): Mood {
    const visiting = visitor === l.guest.id
    switch (l.guest.kind) {
      case 'dragonfly':
        // On the tip of a still pointer, as on a finger.
        return { up: visiting && !moving ? 0 : 1 }
      case 'butterfly':
        return visiting && !moving ? { open: 0.5 + 0.5 * Math.sin(l.t * 3) } : { up: 1 }
      case 'firefly':
        // Touched, it puts its light out.
        return { up: 1, lit: l.flee <= 0 && night > 0.5 && Math.sin(l.t * 2.2 + l.guest.id) > -0.2 ? 1 : 0 }
      case 'fish': {
        const up = visiting ? !moving && l.t % 2.6 < 0.9 : l.wait < 0.8 && !moving && l.y > horizon * 0.5
        // Its tail beats while it goes, and hardly while it hangs there.
        return { go: moving ? 0.35 + 0.65 * l.way : 0, gulp: up ? 1 : 0 }
      }
      case 'tadpole':
        return { go: moving ? 1 : 0 }
      case 'turtle':
        return { hide: l.away > 0 ? 1 : 0, go: 1, swim: onLog(l)?.swim ?? 0 }
      case 'snail':
        return { hide: l.away > 0 ? 1 : 0, go: 1 }
      case 'kingfisher':
        // Down with its wings shut, and up again on them.
        return l.away > 0 ? (l.away > DIVE_S * 0.5 ? { dive: 1 } : { up: 1 }) : { up: l.bird?.flying ? 1 : 0 }
      case 'heron':
        return { swap: Math.floor(l.t / 7 + l.guest.id) % 2 }
    }
  }

  /** The turtles there are, and the one on the log; without a log each has a stone of its own. */
  function gather() {
    const log = bank.spot('driftwood')
    turtles.set(log ? [...live.values()].filter((l) => l.guest.kind === 'turtle').map((l) => l.guest.id) : [], width, horizon, bank.round())
    bank.bear(turtles.weight)
  }

  return {
    root,
    set(guests, opts = {}) {
      const want = new Set(guests.map((g) => g.id))
      for (const [id, l] of [...live]) {
        if (want.has(id)) continue
        l.beast.dispose()
        root.remove(l.root)
        live.delete(id)
      }
      for (const g of guests) {
        const here = live.get(g.id)
        if (here) reseat(here)
        if (here) continue
        const l = build(g)
        if (opts.arrive?.includes(g.id) && !calm) l.arrive = 0
        live.set(g.id, l)
      }
      gather()
    },
    layout(w, hz) {
      width = w
      horizon = hz
      for (const l of live.values()) {
        reseat(l)
        l.home = homeOf(l)
        l.x = l.home.x
        l.y = l.home.y
        l.d = l.home.d ?? downAt(l.y)
        l.bird?.sit(perchOf(l))
        newGoal(l)
      }
      gather()
      turtles.scatter(width, horizon, bank.round())
    },
    step(dt, night) {
      clock += dt
      if (!spot) visitor = null
      else if (visitor === null) {
        const all = [...live.values()].map((l) => ({
          id: l.guest.id,
          kind: l.guest.kind,
          x: l.x,
          y: l.y,
          free: l.gone <= 0 && l.arrive >= 1 && l.flee <= 0,
        }))
        visitor = whoComes(all, spot.x, spot.y, night)
        const l = visitor === null ? null : live.get(visitor)
        if (l) l.far = Math.hypot(l.x - spot.x, l.y - spot.y)
      }
      const seat = turtles.all.length ? bank.seat() : null
      if (seat) {
        turtles.step(calm ? 0 : dt, seat, width, horizon, bank.round())
        bank.bear(turtles.weight)
      }
      const about = afloat()
      for (const l of live.values()) {
        l.t += dt
        // Where the log goes, whoever is on it goes.
        const turtle = seat ? onLog(l) : undefined
        if (turtle) {
          l.x = l.goal.x = turtle.x
          l.y = l.goal.y = turtle.y
          l.face = turtle.face
        }
        // A kingfisher sits on the bridge or it flies.
        if (l.bird) {
          const perch = perchOf(l)
          if (calm || (l.gone > 0 && l.arrive <= 0)) l.bird.sit(perch)
          else if (l.away <= 0 && l.arrive >= 1) l.bird.step(dt, perch, width, horizon)
          l.x = l.goal.x = l.bird.x
          l.y = l.goal.y = l.bird.y
          l.d = l.bird.d
          if (Math.abs(l.bird.vx) > 12) l.face = l.bird.vx > 0 ? 1 : -1
        }
        const way = WAY[l.guest.kind]
        if (l.gone > 0) {
          // Going, then gone, then back: a fish that only went under is quicker about it.
          l.arrive = Math.max(0, l.arrive - dt / (l.guest.kind === 'fish' ? 0.45 : 0.9))
          if (l.arrive <= 0) {
            l.gone -= dt
            if (l.gone <= 0) {
              l.gone = 0
              if (way === 'water') l.x = Math.min(width - 60, Math.max(60, l.x + (l.rand() < 0.5 ? -1 : 1) * (120 + 160 * l.rand())))
              newGoal(l)
            }
          }
        } else if (l.arrive < 1) l.arrive = Math.min(1, l.arrive + dt / (l.guest.kind === 'fish' ? 0.5 : 1.6))
        if (l.away > 0) {
          const half = l.guest.kind === 'kingfisher' && l.away > DIVE_S / 2
          l.away = Math.max(0, l.away - dt)
          // It hits the water at the bottom of its dive, not when it leaves the rail.
          if (half && l.away <= DIVE_S / 2) splash(l.x + 26 * l.face * l.depthScale, horizon * (1 - l.d), 0.8)
        }
        if (l.flee > 0) l.flee = Math.max(0, l.flee - dt)
        const visiting = visitor === l.guest.id && spot !== null
        if (visiting) {
          l.goal = visit(l, spot!)
          // Over the water it is pointed at; at a hand held up against the sky, as near as it was.
          if (way === 'air') l.goal.d = spot!.y < horizon ? Math.min(1, downAt(spot!.y) + 0.08) : l.d
        }
        let moving = false
        if (!calm && l.away <= 0) {
          const dx = l.goal.x - l.x
          const dy = l.goal.y - l.y
          const dist = Math.hypot(dx, dy)
          // Whoever is coming to look is here within four seconds or so, from anywhere.
          const speed = visiting
            ? Math.max(VISIT_SPEED[l.guest.kind] ?? 0, l.far / 4)
            : ((l.flee > 0 ? FLEE_SPEED[l.guest.kind] : OWN_SPEED[l.guest.kind]) ?? 0) * l.depthScale
          if (dist > 1 && speed > 0) {
            // What swims pushes off and glides in; it has no brakes and no starter.
            const want = way === 'water' ? Math.min(1, dist / (30 * l.depthScale) + 0.15) : 1
            l.way = way === 'water' ? l.way + (want - l.way) * Math.min(1, dt * 2.4) : 1
            const stepLen = Math.min(dist, speed * dt * l.way * (l.guest.kind === 'dragonfly' ? Math.min(1, dist / 40 + 0.15) : 1))
            let [gx, gy] = [dx / dist, dy / dist]
            if (way === 'water' && !visiting) {
              // Round the leaves and the stones; and if what it was after is under one by now, it is after something else.
              ;[gx, gy] = steer(l.x, l.y, gx, gy, 16 * l.depthScale, about, 26 * l.depthScale)
              const k = Math.max(1, Math.hypot(gx, gy))
              ;[gx, gy] = [gx / k, gy / k]
              if (dist < 60 * l.depthScale && clearOf(l.goal.x, l.goal.y, about) < 0) newGoal(l)
              else if (Math.hypot(gx, gy) < 0.15) newGoal(l)
            }
            l.x += gx * stepLen
            l.y += gy * stepLen
            if (l.goal.d !== undefined) l.d += ((l.goal.d - l.d) * stepLen) / dist
            // By how fast it is really going: round a hand its goal is only ever a step ahead of it.
            const across = visiting ? (Math.abs(dx) * stepLen) / dist / Math.max(dt, 1e-3) : Math.abs(dx) * 30
            if (across > 15) l.face = (way === 'water' && Math.abs(gx) > 0.2 ? gx : dx) > 0 ? 1 : -1
            if (way === 'water') l.pitch += (Math.max(-0.3, Math.min(0.3, 0.6 * Math.atan2(gy, Math.abs(gx)))) - l.pitch) * Math.min(1, dt * 4)
            moving = true
          } else if (visiting) {
            l.way = 0
            // The fish's gulp, right under the pointer.
            if (l.guest.kind === 'fish' && l.t % 2.6 < dt) splash(l.x, l.y, 0.35)
          } else {
            l.flee = 0
            l.way = 0
            l.wait -= dt
            if (l.wait <= 0) {
              // A fish comes up for something now and then; the kingfisher dives.
              if (l.guest.kind === 'fish' && l.rand() < 0.35) splash(l.x, l.y, 0.45)
              if (l.bird && !l.bird.flying && l.rand() < 0.3) {
                l.away = DIVE_S
              }
              newGoal(l)
            }
          }
        }
        if (l.bird) l.pitch += ((l.bird.flying ? 0.55 * Math.atan2(l.bird.vy, Math.abs(l.bird.vx) + 20) : 0) - l.pitch) * Math.min(1, dt * 9)
        else if (!moving) l.pitch -= l.pitch * Math.min(1, dt * 3)
        l.turn = calm ? l.face : l.turn + (l.face - l.turn) * Math.min(1, dt * (way === 'air' || l.bird ? 16 : turtle ? 4 : 8))
        l.beast.step(dt, mood(l, moving, night), calm)
        // A butterfly bobs; everything airborne drifts a hair.
        const sitting = visiting && !moving
        const bob = way === 'air' && !calm && !sitting ? Math.sin(l.t * (l.guest.kind === 'butterfly' ? 5 : 2)) * 3 * l.depthScale : 0
        const a = l.arrive < 1 ? l.arrive * l.arrive * (3 - 2 * l.arrive) : 1
        // On the log it is as far off as the water that is on.
        if (turtle && seat) l.d = downAt(turtle.on === 'swim' ? l.y : seat.water)
        else if (way === 'water' || way === 'ground') l.d = l.home.d ?? downAt(l.y)
        const s = livesAt(l.d)
        l.root.visible = a > 0
        // The way in and out of the pond is the sky for whatever flies.
        const fly = way === 'air' || way === 'perch'
        // Off its perch, down to the water beside it, and back.
        const down = l.guest.kind === 'kingfisher' && l.away > 0 ? Math.sin((Math.PI * l.away) / DIVE_S) ** 1.4 : 0
        const under = down * Math.max(0, l.y - horizon * (1 - l.d) - 14 * s)
        l.root.position.set(l.x + 26 * l.face * s * down, l.y - under + bob + (1 - a) * (fly ? horizon * 1.5 : 0), -800 + horizon * l.d * 0.8 + (way === 'water' ? -UNDER * s : 6))
        // Coming round it is narrow for a moment, never a line.
        const side = l.turn < 0 ? -1 : 1
        l.root.scale.set(s * side * Math.max(0.2, Math.abs(l.turn)) * FACING[l.guest.kind], s, 1)
        l.root.rotation.z = turtle ? turtle.lean : l.pitch * side
        // Water guests sink in from below on arrival rather than dropping in.
        if (!fly) l.root.scale.multiplyScalar(Math.max(0.001, a))
        l.depthScale = s
      }
    },
    hit(x, y) {
      for (const l of live.values()) {
        if (!l.root.visible) continue
        // Far off it is small, and still has to be something a hand can find.
        const r = Math.max(13, 26 * l.depthScale) * (l.guest.kind === 'heron' ? 2.2 : l.guest.kind === 'turtle' ? 1.4 : 1)
        if (l.gone <= 0 && Math.abs(x - l.x) < r && y > l.y - r * 0.6 && y < l.y + r * 1.8) return { guest: l.guest, x: l.x, y: l.y + r }
      }
      return null
    },
    poke(id) {
      const l = live.get(id)
      if (!l || l.gone > 0) return false
      bother(l)
      return true
    },
    drag({ a, b }) {
      for (const l of live.values()) {
        // One stroke is one touch, and one that is running is not run down.
        if (l.gone > 0 || l.flee > 0 || clock - l.touched < 0.7) continue
        const tall = l.guest.kind === 'heron' ? 26 : 8
        const s = l.depthScale
        if (toSegment(l.x, l.y + tall * s, a.x, a.y, b.x, b.y) < Math.max(9, 15 * s)) bother(l)
      }
    },
    scare(x, y, r) {
      for (const l of live.values()) {
        if (l.gone > 0 || l.flee > 0 || clock - l.touched < 0.7) continue
        const tall = l.guest.kind === 'heron' ? 26 : 8
        if (Math.hypot(l.x - x, l.y + tall * l.depthScale - y) < r) bother(l)
      }
    },
    rest(at) {
      if (!at && visitor !== null) {
        const l = live.get(visitor)
        // It moved: off again, back to its own business.
        if (l) newGoal(l)
        visitor = null
      }
      spot = calm ? null : at
    },
    call(x, y) {
      if (calm) return
      const r = 230
      let i = 0
      for (const l of live.values()) {
        if (l.guest.kind !== 'fish' || l.gone > 0 || Math.hypot(l.x - x, (l.y - y) * 2) > r) continue
        l.goal = { x: x + (i % 2 ? 26 : -26), y: Math.min(horizon * 0.62, y - 6 - 8 * i) }
        l.flee = 0
        l.wait = 2
        i += 1
      }
    },
    visitor: () => visitor,
    debug: () => ({
      turtles: turtles.all.map((t) => [t.id, t.on, Math.round(t.x), Math.round(t.y)]),
      weight: turtles.weight,
      all: [...live.values()].map((l) => ({ id: l.guest.id, kind: l.guest.kind, x: Math.round(l.x), y: Math.round(l.y), s: +l.depthScale.toFixed(2), flying: l.bird?.flying })),
    }),
    where(id) {
      const l = live.get(id)
      return l && l.gone <= 0 ? { x: l.x, y: l.y } : null
    },
    onSplash(run) {
      splash = run
    },
    setMirror(on) {
      mirror = on
      for (const l of live.values()) l.beast.setMirror(on)
    },
    dispose() {
      for (const l of live.values()) l.beast.dispose()
      live.clear()
    },
  }
}
