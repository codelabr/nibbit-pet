import * as THREE from 'three'
import { drawGuest, FLAT, GUEST_PX, type GuestKind, type Pose, posesOf } from '../pet/guestArt'
import { buildLotus, type LotusMesh, type LotusPaints } from '../pet/lotus'
import type { Bank } from './bank'
import type { Guest } from './data'
import { dice } from './weather'

/**
 * The guests who live in the big pond (UX "Khách ở lại ao lớn"): every guest
 * the breaks ever brought, the newest three of each kind, each doing what its
 * kind does — a dragonfly dashes and hangs, a butterfly wanders, a firefly
 * glows after dark, fish and tadpoles go about under the surface, the snail
 * keeps to the stones, the turtle sits on its log, the kingfisher waits on
 * the bridge and dives, the heron stands in the shallows and swaps legs.
 *
 * Clicked, a guest is startled and goes for a few seconds: out of reach, not
 * out of the pond. The frog's own guests do not run from the frog.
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
  /** Seconds left being startled away. */
  away: number
  /** Coming in for the first time: 0..1. */
  arrive: number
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
  /** Where a guest is, for a caption or a ripple. */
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
        const bridge = bank.spot('bridge')
        const perch = bridge ?? bank.spot('bamboo') ?? bank.spot('willow')
        // Along the rail, one place each, so two kingfishers are two birds.
        const along = (sameKindIndex(l) - 1) * 34 * (perch?.s ?? 1)
        if (perch) return { x: perch.x + along, y: perch.y + (bridge ? 44 : 60) * perch.s }
        return { x: width * 0.65, y: depth(0.3) }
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

  function poseNow(l: Live, moving: boolean, night: number): Pose {
    const k = l.guest.kind
    const flick = Math.floor(l.t * 14) % 2 === 0
    switch (k) {
      case 'dragonfly':
        return moving || flick ? 'fly' : 'flutter'
      case 'butterfly':
        return flick ? 'fly' : 'flutter'
      case 'firefly':
        return night > 0.5 && Math.sin(l.t * 2.2 + l.guest.id) > -0.2 ? 'lit' : 'perch'
      case 'fish':
        return l.wait < 0.5 && !moving && l.y > horizon * 0.5 ? 'gulp' : 'swim'
      case 'tadpole':
        return (['tail0', 'tail1', 'tail2'] as const)[Math.floor(l.t * 9) % 3]
      case 'snail':
        return 'crawl'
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
      for (const l of live.values()) {
        l.t += dt
        const way = WAY[l.guest.kind]
        if (l.arrive < 1) l.arrive = Math.min(1, l.arrive + dt / 1.6)
        if (l.away > 0) l.away = Math.max(0, l.away - dt)
        let moving = false
        if (!calm && l.away <= 0) {
          const dx = l.goal.x - l.x
          const dy = l.goal.y - l.y
          const dist = Math.hypot(dx, dy)
          const speed = { air: l.guest.kind === 'dragonfly' ? 260 : 70, water: 26, ground: l.guest.kind === 'snail' ? 3 : 0, perch: 0 }[way]
          if (dist > 1 && speed > 0) {
            const stepLen = Math.min(dist, speed * dt * (l.guest.kind === 'dragonfly' ? Math.min(1, dist / 40 + 0.15) : 1))
            l.x += (dx / dist) * stepLen
            l.y += (dy / dist) * stepLen
            if (Math.abs(dx) > 0.5) l.face = dx > 0 ? 1 : -1
            moving = true
          } else {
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
        const hidden = l.away > 0 && l.guest.kind !== 'turtle' && l.guest.kind !== 'kingfisher'
        // A butterfly bobs; everything airborne drifts a hair.
        const bob = way === 'air' && !calm ? Math.sin(l.t * (l.guest.kind === 'butterfly' ? 5 : 2)) * 3 : 0
        const a = l.arrive < 1 ? l.arrive * l.arrive * (3 - 2 * l.arrive) : 1
        const s = depthScale(l.y)
        l.root.visible = !hidden
        l.root.position.set(l.x, l.y + bob + (1 - a) * (way === 'air' ? 160 : 0), -800 + (horizon - l.y) * 0.8 + 6)
        l.root.scale.set(s * l.face, s, 1)
        // Water guests sink in from below on arrival rather than dropping in.
        if (way !== 'air') l.root.scale.multiplyScalar(Math.max(0.001, a))
        l.depthScale = s
      }
    },
    hit(x, y) {
      for (const l of live.values()) {
        if (!l.root.visible) continue
        const r = 26 * l.depthScale * (l.guest.kind === 'heron' ? 2.2 : l.guest.kind === 'turtle' ? 1.4 : 1)
        if (Math.abs(x - l.x) < r && y > l.y - r * 0.6 && y < l.y + r * 1.8) return { guest: l.guest, x: l.x, y: l.y + r }
      }
      return null
    },
    poke(id) {
      const l = live.get(id)
      if (!l || l.away > 0) return false
      l.away = l.guest.kind === 'turtle' ? 4 : 3
      if (WAY[l.guest.kind] === 'water') splash(l.x, l.y, 0.6)
      if (WAY[l.guest.kind] === 'air') {
        l.x = l.goal.x = Math.min(width - 30, Math.max(30, l.x + (l.rand() < 0.5 ? -1 : 1) * 260))
      }
      return true
    },
    where(id) {
      const l = live.get(id)
      return l ? { x: l.x, y: l.y } : null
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
