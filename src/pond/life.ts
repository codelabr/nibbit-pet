import * as THREE from 'three'
import { drawGuest, FLAT, GUEST_PX, type GuestKind, type Pose, posesOf } from '../pet/guestArt'
import { buildLotus, type LotusMesh, type LotusPaints } from '../pet/lotus'
import { toSegment } from '../pet/touch'
import type { Bank } from './bank'
import type { Guest } from './data'
import { Patience, type Stroke, whoComes } from './hand'
import { dice } from './weather'

/**
 * The guests who live in the big pond (UX "Khách ở lại ao lớn"): every guest
 * the breaks ever brought, the newest three of each kind, each doing what its
 * kind does — a dragonfly dashes and hangs, a butterfly wanders, a firefly
 * glows after dark, fish and tadpoles go about under the surface, the snail
 * keeps to the stones, the turtle sits on its log, the kingfisher waits on
 * the bridge and dives, the heron stands in the shallows and swaps legs.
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

interface Live {
  guest: Guest
  root: THREE.Group
  poses: Map<Pose, LotusMesh>
  x: number
  y: number
  home: { x: number; y: number }
  goal: { x: number; y: number }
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
  face: 1 | -1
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
  /** Where a hand has rested long enough to be interesting; null when it has not. */
  rest: (at: { x: number; y: number } | null) => void
  /** A click on the water: the fish come to see. */
  call: (x: number, y: number) => void
  /** Who has come to look, for a check from the console. */
  visitor: () => number | null
  /** Where a guest is, for a caption or a ripple; null while it is away. */
  where: (id: number) => { x: number; y: number } | null
  /** Something wet happened at a guest (a fish gulping, a dive). */
  onSplash: (run: (x: number, y: number, strength: number) => void) => void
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
  let spot: { x: number; y: number } | null = null

  /** A home for each kind, as a share of the water down from the horizon. */
  function homeOf(l: Live): { x: number; y: number } {
    const r = l.rand
    const kind = l.guest.kind
    const depth = (d: number) => horizon - d * horizon
    switch (kind) {
      case 'turtle': {
        const log = bank.spot('driftwood')
        // A second turtle sits further along the log, not inside the first.
        if (log) return { x: log.x - 22 * log.s + 26 * log.s * sameKindIndex(l), y: log.y + 26 * log.s }
        return { x: width * (0.2 + 0.2 * r()), y: depth(0.55 + 0.15 * r()) }
      }
      case 'snail': {
        const stone = bank.spot('stone') ?? bank.spot('pebbles')
        if (stone) return { x: stone.x - 8 + 16 * r(), y: stone.y + 30 * stone.s }
        return { x: width * (0.05 + 0.1 * r()), y: depth(0.95) }
      }
      case 'kingfisher': {
        // Along the rail, one place each, so two kingfishers are two birds.
        return perchesOf(l)[0] ?? { x: width * 0.65, y: depth(0.3) }
      }
      case 'heron':
        return { x: width * (0.5 + 0.25 * r()), y: depth(0.32 + 0.1 * r()) }
      case 'fish':
        return { x: width * (0.2 + 0.6 * r()), y: depth(0.4 + 0.45 * r()) }
      case 'tadpole':
        return { x: width * (0.15 + 0.6 * r()), y: depth(0.7 + 0.25 * r()) }
      default:
        return { x: width * (0.1 + 0.75 * r()), y: depth(0.5 + 0.4 * r()) + 40 + 80 * r() }
    }
  }

  /** Everywhere a kingfisher can sit in this pond, its favourite first. */
  function perchesOf(l: Live): { x: number; y: number }[] {
    const i = sameKindIndex(l) - 1
    return (['bridge', 'bamboo', 'willow'] as const).flatMap((kind) => {
      const at = bank.spot(kind)
      return at ? [{ x: at.x + i * 34 * at.s, y: at.y + (kind === 'bridge' ? 44 : 60) * at.s }] : []
    })
  }

  /** Which of its kind this one is (0, 1, 2), by id: their homes are spread by it. */
  function sameKindIndex(l: Live) {
    return [...live.values(), l]
      .filter((o, i, all) => o.guest.kind === l.guest.kind && all.findIndex((p) => p.guest.id === o.guest.id) === i)
      .sort((a, b) => a.guest.id - b.guest.id)
      .findIndex((o) => o.guest.id === l.guest.id)
  }

  function depthScale(y: number) {
    const d = Math.min(1, Math.max(0, (horizon - y) / Math.max(1, horizon)))
    return 0.6 + 0.4 * d
  }

  function show(l: Live, pose: Pose) {
    for (const [p, m] of l.poses) m.root.visible = p === pose
  }

  function newGoal(l: Live) {
    const r = l.rand
    const way = WAY[l.guest.kind]
    if (way === 'air') {
      l.goal = {
        x: Math.min(width - 30, Math.max(30, l.home.x + (r() - 0.5) * 360)),
        y: Math.max(horizon * 0.15, Math.min(horizon + 150, l.home.y + (r() - 0.5) * 140)),
      }
      l.wait = l.guest.kind === 'dragonfly' ? 0.6 + 1.6 * r() : 0.2 + 0.6 * r()
    } else if (way === 'water') {
      l.goal = {
        x: Math.min(width - 40, Math.max(40, l.x + (r() - 0.5) * 300)),
        y: Math.max(horizon * 0.05, Math.min(horizon * 0.62, l.y + (r() - 0.5) * 60)),
      }
      l.wait = 1 + 3 * r()
    } else if (l.guest.kind === 'snail') {
      l.goal = { x: l.home.x + (r() - 0.5) * 40, y: l.home.y }
      l.wait = 4 + 6 * r()
    } else {
      l.goal = { ...l.home }
      l.wait = 5 + 6 * r()
    }
  }

  function build(g: Guest): Live {
    const group = new THREE.Group()
    const poses = new Map<Pose, LotusMesh>()
    const px = GUEST_PX[g.kind] * SCALE
    for (const pose of posesOf(g.kind)) {
      const m = buildLotus(drawGuest(g.kind, pose, FLAT.has(g.kind)), paints, px)
      m.root.position.set(-m.head.position.x, -m.head.position.y, 0)
      m.root.visible = false
      group.add(m.root)
      poses.set(pose, m)
    }
    root.add(group)
    const l: Live = {
      guest: g,
      root: group,
      poses,
      x: 0,
      y: 0,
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
      depthScale: 1,
    }
    l.home = homeOf(l)
    l.x = l.home.x
    l.y = l.home.y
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
      l.gone = 30 + 30 * r()
      if (WAY[kind] === 'water') splash(l.x, l.y, 0.8)
      return
    }
    switch (kind) {
      case 'dragonfly':
      case 'butterfly':
      case 'firefly': {
        const by = kind === 'butterfly' ? 170 : 280
        const x = l.x + side * by * (0.8 + 0.5 * r())
        // The other way, if that way is out of the pond.
        l.goal = inAir(x < 30 || x > width - 30 ? 2 * l.x - x : x, l.y + (r() - 0.3) * 160)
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
      case 'kingfisher': {
        const others = perchesOf(l).filter((p) => Math.hypot(p.x - l.x, p.y - l.y) > 40)
        if (others.length) {
          l.home = others[Math.floor(r() * others.length)]
          l.goal = { ...l.home }
          l.flee = 6
        }
        break
      }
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
  const FLEE_SPEED: Partial<Record<GuestKind, number>> = { dragonfly: 620, butterfly: 190, firefly: 420, tadpole: 190, kingfisher: 340, heron: 26 }

  function poseNow(l: Live, moving: boolean, night: number): Pose {
    const k = l.guest.kind
    const flick = Math.floor(l.t * 14) % 2 === 0
    switch (k) {
      case 'dragonfly':
        // On the tip of a still pointer, as on a finger.
        if (visitor === l.guest.id && !moving) return 'perch'
        return moving || flick ? 'fly' : 'flutter'
      case 'butterfly':
        if (visitor === l.guest.id && !moving) return Math.sin(l.t * 3) > 0 ? 'perch' : 'open'
        return flick ? 'fly' : 'flutter'
      case 'firefly':
        // Touched, it puts its light out.
        return l.flee <= 0 && night > 0.5 && Math.sin(l.t * 2.2 + l.guest.id) > -0.2 ? 'lit' : 'perch'
      case 'fish':
        if (visitor === l.guest.id && !moving) return l.t % 2.6 < 0.5 ? 'gulp' : 'swim'
        return l.wait < 0.5 && !moving && l.y > horizon * 0.5 ? 'gulp' : 'swim'
      case 'tadpole':
        return (['tail0', 'tail1', 'tail2'] as const)[Math.floor(l.t * 9) % 3]
      case 'snail':
        return l.away > 0 ? 'hide' : 'crawl'
      case 'turtle':
        return l.away > 0 ? 'hide' : 'stand'
      case 'kingfisher':
        return l.away > 0 ? 'dive' : moving ? 'sit' : 'perch'
      case 'heron':
        return Math.floor(l.t / 7 + l.guest.id) % 2 ? 'swap' : 'stand'
    }
  }

  return {
    root,
    set(guests, opts = {}) {
      const want = new Set(guests.map((g) => g.id))
      for (const [id, l] of [...live]) {
        if (want.has(id)) continue
        for (const m of l.poses.values()) m.dispose()
        root.remove(l.root)
        live.delete(id)
      }
      for (const g of guests) {
        if (live.has(g.id)) continue
        const l = build(g)
        if (opts.arrive?.includes(g.id) && !calm) l.arrive = 0
        live.set(g.id, l)
      }
    },
    layout(w, hz) {
      width = w
      horizon = hz
      for (const l of live.values()) {
        l.home = homeOf(l)
        l.x = l.home.x
        l.y = l.home.y
        newGoal(l)
      }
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
      for (const l of live.values()) {
        l.t += dt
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
        if (l.away > 0) l.away = Math.max(0, l.away - dt)
        if (l.flee > 0) l.flee = Math.max(0, l.flee - dt)
        const visiting = visitor === l.guest.id && spot !== null
        if (visiting) l.goal = visit(l, spot!)
        let moving = false
        if (!calm && l.away <= 0) {
          const dx = l.goal.x - l.x
          const dy = l.goal.y - l.y
          const dist = Math.hypot(dx, dy)
          // Whoever is coming to look is here within four seconds or so, from anywhere.
          const speed = visiting
            ? Math.max(VISIT_SPEED[l.guest.kind] ?? 0, l.far / 4)
            : ((l.flee > 0 ? FLEE_SPEED[l.guest.kind] : OWN_SPEED[l.guest.kind]) ?? 0)
          if (dist > 1 && speed > 0) {
            const stepLen = Math.min(dist, speed * dt * (l.guest.kind === 'dragonfly' ? Math.min(1, dist / 40 + 0.15) : 1))
            l.x += (dx / dist) * stepLen
            l.y += (dy / dist) * stepLen
            if (Math.abs(dx) > (visiting ? 4 : 0.5)) l.face = dx > 0 ? 1 : -1
            moving = true
          } else if (visiting) {
            // The fish's gulp, right under the pointer.
            if (l.guest.kind === 'fish' && l.t % 2.6 < dt) splash(l.x, l.y, 0.35)
          } else {
            l.flee = 0
            l.wait -= dt
            if (l.wait <= 0) {
              // A fish comes up for something now and then; the kingfisher dives.
              if (l.guest.kind === 'fish' && l.rand() < 0.35) splash(l.x, l.y, 0.45)
              if (l.guest.kind === 'kingfisher' && l.rand() < 0.2) {
                l.away = 1.2
                splash(l.x + 20, l.y - 50, 0.8)
              }
              newGoal(l)
            }
          }
        }
        const pose = poseNow(l, moving, night)
        show(l, pose)
        // A butterfly bobs; everything airborne drifts a hair.
        const sitting = visiting && !moving
        const bob = way === 'air' && !calm && !sitting ? Math.sin(l.t * (l.guest.kind === 'butterfly' ? 5 : 2)) * 3 : 0
        const a = l.arrive < 1 ? l.arrive * l.arrive * (3 - 2 * l.arrive) : 1
        const s = depthScale(l.y)
        // The turtle's log can be nudged from under it: it goes along.
        const ride = l.guest.kind === 'turtle' ? bank.offset('driftwood') : { x: 0, y: 0 }
        l.root.visible = a > 0
        // The way in and out of the pond is the sky for whatever flies.
        const fly = way === 'air' || way === 'perch'
        l.root.position.set(l.x + ride.x, l.y + ride.y + bob + (1 - a) * (fly ? horizon * 1.5 : 0), -800 + (horizon - l.y) * 0.8 + 6)
        l.root.scale.set(s * l.face, s, 1)
        // Water guests sink in from below on arrival rather than dropping in.
        if (!fly) l.root.scale.multiplyScalar(Math.max(0.001, a))
        l.depthScale = s
      }
    },
    hit(x, y) {
      for (const l of live.values()) {
        if (!l.root.visible) continue
        const r = 26 * l.depthScale * (l.guest.kind === 'heron' ? 2.2 : l.guest.kind === 'turtle' ? 1.4 : 1)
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
        if (toSegment(l.x, l.y + tall * s, a.x, a.y, b.x, b.y) < 15 * s) bother(l)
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
    where(id) {
      const l = live.get(id)
      return l && l.gone <= 0 ? { x: l.x, y: l.y } : null
    },
    onSplash(run) {
      splash = run
    },
    dispose() {
      for (const l of live.values()) for (const m of l.poses.values()) m.dispose()
      live.clear()
    },
  }
}
