import * as THREE from 'three'
import { type LotusPaints, type Pieces, piecesIn } from '../pet/lotus'
import { step as swayStep, type Sway, swayOf } from '../pet/sway'
import { drift, push, settled, type Tether, tether, toSegment } from '../pet/touch'
import type { Album, Run } from '../pet/paint/sprites'
import type { Wind } from '../pet/wind'
import { createCurtain, type Curtain, hangStill } from './curtain'
import { sizeAtAge, stageAt, yearsOld } from './age'
import { BANK_AT, BANK_KINDS, type BankKind, drawBank, drawStep, duckweedAt } from './bankArt'
import { type BankMesh, buildStanding } from './bankMesh'
import { keepOff, part, scatter, type Speck, speck, step as weedStep } from './duckweed'
import { livesAt, sizeAt } from './depth'
import { metreAt } from './far'
import { SLANT, type Stroke } from './hand'
import { PEBBLE_SUNK, pebblesAt, slabSize } from '../pet/paint/things'
import { createLap, type Heap, type Shore } from './lap'
import { Buoy, type Knock, Log, LOG_THICK, type Round } from './log'
import type { PondColors } from './palette'
import { LIFT, Rock, type Sea } from './rock'
import type { Blow, Solid } from './skip'
import { LANDING_OUT, landingRound, landingX, underLanding } from './landing'
import { type By, grassBy, NEAR } from './verge'
import { steppingStones, STONE } from './stepping'
import type { Seat } from './turtles'

/**
 * The bank: twelve things, each in its fixed place from the day the pond is
 * born, as big and as many as the pond is old (`age.ts`). What grows sways a little, bending
 * from the ground up; the willow's strands hang and swing (`curtain.ts`); stones
 * do neither.
 *
 * A hand gets the same answers (UX "Chạm vào ao"): what is rooted bows and
 * comes back, what floats is dragged and drifts home, the duckweed parts, and
 * a stone is a stone. The log is nobody's: it drifts (`log.ts`).
 */

const STILL = new Set<BankKind>(['willow', 'stone', 'bridge', 'pebbles', 'duckweed', 'waterLily', 'driftwood', 'steppingStones'])
export const BANK_PX = 1.25
/** A stage more swells out of the one before it: how much of `grow` that one already was. */
const SWELL = 0.5
/** Drawn to about one size, and made as big as they are, against a boat of four and a half metres: a willow of seven, bamboo of six, a bridge to walk over, a fern to the waist. */
const BIG: Partial<Record<BankKind, number>> = { willow: 2.1, bamboo: 1.55, bridge: 1.25, waterLily: 0.8, fern: 0.6 }

/** The log is beside the lotus and has turtles on it, and goes near and far: as big as they are, wherever it has got to. */
const LOG = 1.38
/** Where a turtle sits on it, units right of its middle and up its picture; and the end one climbs on by. */
const SEAT = { x: -13, y: 20, end: -57 }

/** The duckweed's plane is tipped less than the water's: at its true slant a lane drawn across it is four pixels wide, and nobody would see it part. */
const WEED_SLANT = 0.6

/** How far each gives under a hand: bamboo is stiffest. */
const GIVE: Partial<Record<BankKind, number>> = { reeds: 1, cattail: 0.9, fern: 0.8, bamboo: 0.3 }
/** What floats: how wide it is on the water, px, and how far it can be dragged. */
const AFLOAT: Partial<Record<BankKind, { r: number; slack: number; y: number }>> = {
  waterLily: { r: 58, slack: 26, y: -8 },
  driftwood: { r: 58, slack: 16, y: 4 },
}

/** What a thrown stone runs into, in the thing's own drawing: units, y down (`Solid`). */
type Bulk = Omit<Solid, 'id' | 'hit'>
const BULK: Partial<Record<BankKind, Bulk[]>> = {
  stone: [{ x: 0, y: 3, rx: 32, ry: 10, top: 31, kind: 'hard', sound: 'stone', keep: 0.45 }],
  pebbles: [{ x: -2, y: 3, rx: 52, ry: 9, top: 5, kind: 'hard', sound: 'stone', keep: 0.3 }],
  willow: [
    { x: -9, y: -11, rx: 7, ry: 4, top: 66, kind: 'hard', sound: 'wood', keep: 0.4 },
    { x: 0, y: -4, rx: 58, ry: 9, top: 11, kind: 'land', sound: 'leaf', keep: 0 },
  ],
  driftwood: [{ x: -2, y: 0, rx: 42, ry: 9, top: 15, kind: 'hard', sound: 'wood', keep: 0.35 }],
  waterLily: [{ x: 0, y: 0, rx: 44, ry: 15, top: 4, kind: 'leaf', sound: 'leaf', keep: 0.6 }],
  duckweed: [{ x: 0, y: 0, rx: 44, ry: 18, top: 1, kind: 'weed', sound: 'leaf', keep: 0.9 }],
  reeds: [{ x: 0, y: 0, rx: 34, ry: 7, top: 84, kind: 'stalks', sound: 'leaf', keep: 0.5 }],
  cattail: [{ x: 0, y: 0, rx: 30, ry: 7, top: 80, kind: 'stalks', sound: 'leaf', keep: 0.5 }],
  fern: [{ x: 0, y: 0, rx: 34, ry: 7, top: 36, kind: 'stalks', sound: 'leaf', keep: 0.5 }],
  bamboo: [{ x: 0, y: 0, rx: 26, ry: 6, top: 100, kind: 'stalks', sound: 'wood', keep: 0.35 }],
  bridge: [{ x: 0, y: 0, rx: 56, ry: 4, top: 8, kind: 'stalks', sound: 'wood', keep: 0.4 }],
}
/** The edge of the water on what stands in it (`lap.ts`): how wide and how deep each is there, how far its foot is painted down, and how much of that the water climbs. Units. */
const EDGE = {
  willow: { rx: 63, ry: 5, y: 4, deep: 1, climb: 1.7, square: 2 },
  // Broken rock: it stands in the water with corners.
  stone: { rx: 27, ry: 8.2, y: 2, deep: 2, climb: 2.6, square: 3 },
  driftwood: { rx: 55, ry: 4, y: 0, deep: 0, climb: 0, square: 2 },
} as const
const EDGED = Object.keys(EDGE) as (keyof typeof EDGE)[]
const PLANKS: Bulk = { x: 0, y: 0, rx: 34, ry: 26, top: 15, kind: 'hard', sound: 'wood', keep: 0.4 }
const SLAB: Bulk = { x: 0, y: 1, rx: 17, ry: 7, top: 6, kind: 'hard', sound: 'stone', keep: 0.45 }

interface Live {
  kind: BankKind
  stage: number
  mesh: BankMesh
  sway: Sway | null
  grow: number
  float: Tether | null
  rock: Rock
  weed: { specks: Speck[]; pieces: Pieces; moving: boolean; lifted: boolean } | null
  curtain: Curtain | null
}

export interface Bank {
  root: THREE.Group
  /** As it is on day `at` of a pond born on `born`; `grow` to have what changes swell into it. */
  set: (born: string, at: string, opts?: { grow?: boolean }) => void
  layout: (width: number, horizon: number) => void
  step: (dt: number, t: number, wind: Wind, sea: Sea) => void
  /** Where something stands, for a guest that sits on it: for the log, where it has got to. */
  spot: (kind: BankKind) => { x: number; y: number; s: number } | null
  /** The log, for a turtle: where one sits on it, how it leans there, and where one gets on; null: there is none. */
  seat: () => Seat | null
  /** So much of a turtle, 0..1, is on the log, there or on its way there. */
  bear: (load: number) => void
  /** What stands or lies in the water, for whoever goes about in it: circles, without the log. */
  round: () => readonly Round[]
  /** ...only what is the bank's own, and stays there. */
  standing: () => readonly Round[]
  /** The same as it is this moment, without the path and the hump: what a boat tied up by those has to keep clear of. */
  landmarks: () => Round[]
  /** Whether the pond is old enough to have one. */
  has: (kind: BankKind) => boolean
  /** ...and the log, wherever it has got to. */
  drifting: () => Round | null
  /** Everything a thrown stone can run into. */
  solids: () => Solid[]
  /** The stones of the path, and the willow's hump they lead to, for whoever runs on them. */
  path: () => { stones: { x: number; y: number; s: number }[]; hump: { x: number; y: number; s: number } }
  drag: (s: Stroke) => void
  tap: (x: number, y: number) => void
  setColors: (c: PondColors, night: number) => void
  /** Whether the water shows them upside down. */
  setMirror: (on: boolean) => void
  dispose: () => void
}

/** The duckweed's specks where they were drawn, on the water's plane. */
function weedOf(mesh: BankMesh, stage: number): Live['weed'] {
  const specks = duckweedAt(stage).map(({ x, y }) => speck(x * BANK_PX, (-y * BANK_PX) / WEED_SLANT))
  return { specks, pieces: piecesIn(mesh.meshes), moving: false, lifted: false }
}

/** `drive`: which way the day's wind takes what drifts, and how hard; `clear`: what else is on the water, for it to go round. */
export function createBank(paints: LotusPaints, calm: boolean, drive = 0, clear: () => Round[] = () => [], knock: Knock = () => {}): Bank {
  const root = new THREE.Group()
  const live = new Map<BankKind, Live>()
  /** The path to the willow, stone by stone. */
  let steps: BankMesh[] = []
  let stepStage = -1
  let landing: BankMesh | null = null
  let years = 0
  let width = 1
  let horizon = 1
  let mirrors = true
  const log = new Log(Math.random)
  const lap = createLap()
  root.add(lap.root)
  const buoy = new Buoy()
  /** The grass that comes by itself: a group of it by each thing it grows by. */
  const grass = new Map<string, { mesh: BankMesh; key: string; sway: Sway }>()
  /** What the log goes round, and seconds until that is looked at again. */
  let round: Round[] = []
  /** Of those, what stays where it is. */
  let standing: Round[] = []
  let lookIn = 0
  /** How much further up the log the water stands than it would on a flat pond, units. */
  let behind = 0

  const where = (kind: BankKind) => {
    if (kind === 'driftwood') {
      const at = log.at(width, horizon)
      return { x: at.x, y: at.y, s: LOG * livesAt(at.d) }
    }
    const at = BANK_AT[kind]
    const depth = at.y * horizon
    // As big as a lotus would be there, and a little over: these are the pond's landmarks.
    const s = 1.15 * sizeAt(at.y) * (BIG[kind] ?? 1) * sizeAtAge(kind, years)
    return { x: at.x * width, y: horizon - depth, s }
  }

  const offsetOf = (l: Live) => (l.float ? { x: l.float.dx, y: l.float.dy * SLANT - l.float.dip + l.rock.lift } : { x: 0, y: 0 })

  /** The rest of the pond's things, as the log sees them: circles on the water. */
  const ownBut = (...not: BankKind[]) =>
    [...live.values()].flatMap((l) => {
      if (l.kind === 'driftwood' || l.kind === 'duckweed' || not.includes(l.kind)) return []
      const p = where(l.kind)
      return (BULK[l.kind] ?? []).map((b) => ({ x: p.x + b.x * BANK_PX * p.s, y: p.y - b.y * BANK_PX * p.s, r: b.rx * BANK_PX * p.s }))
    })
  function lookRound() {
    const path = steppingStones(width, horizon).map(({ x, d }) => ({ x, y: horizon * (1 - d), r: 33 * sizeAt(d) }))
    standing = [...ownBut(), ...path, ...landingRound(width)]
    round = [...standing, ...clear()]
  }

  function place(l: Live) {
    const p = where(l.kind)
    const g = l.grow >= 1 ? 1 : 1 - (1 - l.grow) ** 3
    const at = offsetOf(l)
    const afloat = AFLOAT[l.kind]
    const turned = l.kind === 'driftwood' ? log.at(width, horizon) : null
    if (afloat) l.mesh.root.rotation.z = (turned?.lean ?? 0) + (turned ? buoy.tip : 0) + Math.atan(l.rock.across / (afloat.r * p.s))
    // It is painted from its underside up, and lies as deep as it lies.
    // Heavy as it is, it is a little behind the water: now deeper in it, and now less deep.
    const under = turned ? (buoy.deep + behind) * BANK_PX : 0
    if (turned) l.mesh.float(under + (l.float?.dip ?? 0) / p.s, -Math.tan(buoy.tip) * turned.long)
    l.mesh.root.position.set(p.x + at.x, p.y + at.y - (turned ? buoy.deep * BANK_PX : 0) * p.s, -800 + (horizon - p.y) * 0.8 + (BANK_AT[l.kind].flat ? -2 : 2))
    l.mesh.root.scale.set(p.s * g * (turned?.long ?? 1), p.s * g, p.s * g)
  }

  /** Where the water has an edge. */
  function edges(): Shore[] {
    const out: Shore[] = steps.map((m, i) => {
      const k = m.root.scale.x * BANK_PX
      const { rx, ry, deep } = slabSize(i)
      return { x: m.root.position.x, y: m.root.position.y, z: m.root.position.z + 0.5, px: k, rx, ry, deep, climb: deep * 0.78 }
    })
    for (const kind of EDGED) out.push(edgeOf(kind))
    return out
  }
  function edgeOf(kind: keyof typeof EDGE): Shore {
    const l = live.get(kind)
    const { rx, ry, y, deep, climb, square } = EDGE[kind]
    if (!l) return { x: -999, y: -999, z: -900, px: 1, rx, ry, deep, climb }
    const p = where(kind)
    const k = p.s * BANK_PX
    // The log is a long thing that turns: as wide as it is seen, and its ring lies behind it.
    if (kind === 'driftwood') {
      const at = log.at(width, horizon)
      return { x: p.x, y: p.y + l.rock.lift - 1.5 * p.s, z: l.mesh.root.position.z - 1, px: k, rx: rx * at.long, ry: ry + 10 * Math.abs(Math.sin(at.lean)), deep, climb }
    }
    return { x: p.x, y: p.y - y * k, z: l.mesh.root.position.z + 0.5, px: k, rx, ry, deep, climb, square }
  }

  /** The pebbles at the water: each an oval there, as wide as it is and its foot where it is painted. */
  function heap(): Heap | null {
    const l = live.get('pebbles')
    if (!l) return null
    const p = where('pebbles')
    const stones = pebblesAt(l.stage).map(([, x, y, rx, ry]): Heap['stones'][number] => [x, -y - ry * 0.12, rx * 0.97, ry * (PEBBLE_SUNK - 0.12)])
    return { x: p.x, y: p.y, z: l.mesh.root.position.z - 1, px: p.s * BANK_PX, rx: 62, ry: 14, stones }
  }

  function layLanding() {
    if (!landing) {
      landing = buildStanding({ pictures: [{ name: 'pier', variant: 0, x: 0, y: 0 }], sway: null, foot: null }, paints, BANK_PX, BANK_PX)
      root.add(landing.root)
    }
    // As far off as its end: a boat lying along it is before it.
    landing.root.position.set(landingX(width), 0, -800 + (horizon - LANDING_OUT) * 0.8)
  }

  function layPath() {
    const path = steppingStones(width, horizon)
    while (steps.length > path.length) unlay(steps.pop()!)
    path.forEach(({ x, d }, i) => {
      if (!steps[i]) {
        steps[i] = buildStanding(drawStep(i, stepStage), paints, BANK_PX, BANK_PX * STONE)
        root.add(steps[i].root)
      }
      const y = horizon * (1 - d)
      steps[i].root.position.set(x, y, -800 + (horizon - y) * 0.8 - 2)
      steps[i].root.scale.setScalar(STONE * sizeAt(d))
    })
  }

  /** The grass there is at this age, by every stone, round the hump and along the near bank. */
  function sow() {
    const here = new Set<string>()
    const at = (by: By, i: number, x: number, y: number, s: number, dz: number) => {
      const name = `${by} ${i}`
      const tufts = grassBy(by, i, years)
      if (!tufts.length) return
      here.add(name)
      const key = tufts.map((t) => `${t.variant} ${t.size.toFixed(2)}`).join()
      let g = grass.get(name)
      if (g?.key !== key) {
        if (g) unlay(g.mesh)
        const pictures = tufts.map((t) => ({ name: 'sedge' as const, variant: t.variant, x: t.x, y: t.y, scale: t.size }))
        const mesh = buildStanding({ pictures, sway: { ground: 0, tall: 24 }, foot: 4 }, paints, BANK_PX, BANK_PX * s)
        mesh.setMirror(mirrors)
        root.add(mesh.root)
        g = { mesh, key, sway: g?.sway ?? swayOf('leaf', mesh.height, (i * 0.37) % 1) }
        grass.set(name, g)
      }
      g.mesh.root.position.set(x, y, -800 + (horizon - y) * 0.8 + dz)
      g.mesh.root.scale.setScalar(s)
    }
    steps.forEach((m, i) => at('stone', i, m.root.position.x, m.root.position.y, m.root.scale.x, 1))
    const hump = where('willow')
    at('hump', 0, hump.x, hump.y, hump.s, 4)
    // Down at the very front, their feet out of sight.
    NEAR.forEach((x, i) => underLanding(x * width, width) || at('near', i, x * width, -2, 1.3, 6))
    for (const [name, g] of grass)
      if (!here.has(name)) {
        unlay(g.mesh)
        grass.delete(name)
      }
  }

  function unlay(m: BankMesh) {
    m.dispose()
    root.remove(m.root)
  }

  function drop(l: Live) {
    l.curtain?.dispose()
    l.mesh.dispose()
    root.remove(l.mesh.root)
    live.delete(l.kind)
  }

  /** The log has run into something: it rocks, and whoever keeps the water is told. */
  const bumped: Knock = (at) => {
    const l = live.get('driftwood')
    if (l) {
      l.rock.knock(-at.end * 26 * Math.min(1, at.hard * 2), 0)
      if (l.float) l.float.dipV += 8 * Math.min(1, at.hard * 2)
    }
    knock(at)
  }

  /** A stone has struck it. */
  function struck(l: Live, { hard, vx, vo, x, y }: Blow) {
    if (calm) return
    const p = where(l.kind)
    if (l.kind === 'driftwood') {
      // A stone weighs nothing to a log; but it rolls and dips where it was struck.
      log.shove(vx * 0.02, vo * 0.02, (x - p.x) / (50 * p.s))
      if (l.float) l.float.dipV += 12 + 26 * hard
    } else if (l.float) {
      l.float.dipV += 20 + 40 * hard
      push(l.float, vx * metreAt(1 - p.y / horizon), vo * metreAt(1 - p.y / horizon), 0.7)
    } else if (l.weed) {
      if (scatter(l.weed.specks, (x - p.x) / p.s, (y - p.y) / p.s / WEED_SLANT)) l.weed.moving = true
    } else if (l.sway) l.sway.bendV += Math.sign(vx || 1) * (0.25 + 0.5 * hard) * (GIVE[l.kind] ?? 1)
    else if (l.curtain) {
      // The tree shakes, and its strands with it.
      const at = within(p, { x, y: y + 40 * p.s })
      l.curtain.brush({ x: at.x - 8, y: at.y }, { x: at.x + 8, y: at.y }, 160 * Math.sign(vx || 1), 0)
    }
  }

  /** A point of the pond in something's own drawing: units, y down. */
  const within = (p: { x: number; y: number; s: number }, q: { x: number; y: number }) => ({
    x: (q.x - p.x) / p.s / BANK_PX,
    y: (p.y - q.y) / p.s / BANK_PX,
  })

  return {
    root,
    set(born, at, opts = {}) {
      years = yearsOld(born, at)
      const mossy = stageAt('steppingStones', years)
      if (mossy !== stepStage) {
        for (const m of steps) unlay(m)
        steps = []
        stepStage = mossy
      }
      layPath()
      for (const kind of BANK_KINDS) {
        if (kind === 'steppingStones') continue
        const stage = stageAt(kind, years)
        const was = live.get(kind)
        if (was?.stage === stage) {
          place(was)
          continue
        }
        if (was) drop(was)
        const seen = BANK_PX * where(kind).s
        const hung = kind === 'willow' ? (runs: Run[], album: Album) => hangStill(stage, album, BANK_PX, seen, runs) : undefined
        const mesh = buildStanding(drawBank(kind, stage), paints, BANK_PX, seen, hung)
        mesh.setMirror(mirrors)
        const curtain = kind === 'willow' ? createCurtain(paints, stage, BANK_PX, seen) : null
        if (curtain) mesh.root.add(curtain.root)
        root.add(mesh.root)
        const l: Live = {
          kind,
          stage,
          mesh,
          sway: STILL.has(kind) ? null : swayOf('leaf', mesh.height, kind.length / 14),
          grow: was && opts.grow && !calm ? SWELL : 1,
          float: AFLOAT[kind] ? tether() : null,
          rock: new Rock(kind === 'driftwood'),
          weed: kind === 'duckweed' ? weedOf(mesh, stage) : null,
          curtain,
        }
        live.set(kind, l)
        place(l)
      }
      sow()
      lap.set(edges(), heap())
    },
    layout(w, hz) {
      width = w
      horizon = hz
      layPath()
      layLanding()
      // Another size of water is another pond to it: somewhere on that.
      lookRound()
      log.place(width, horizon, round)
      for (const l of live.values()) place(l)
      if (stepStage >= 0) sow()
      lap.setHorizon(horizon)
      lap.set(edges(), heap())
    },
    step(dt, t, wind, sea) {
      if (!calm) {
        lookIn -= dt
        if (lookIn <= 0) {
          lookIn = 0.4
          lookRound()
        }
        log.step(dt, drive, width, horizon, round, bumped)
      }
      if (!calm)
        for (const g of grass.values()) {
          swayStep(g.sway, wind.at(g.mesh.root.position.x, t) * 0.8, dt)
          g.mesh.pose(g.sway.bend)
        }
      for (const l of live.values()) {
        if (l.grow < 1) {
          l.grow = Math.min(1, l.grow + dt / 1.4)
          place(l)
        }
        if (calm) continue
        if (l.float && (l.kind === 'driftwood' || !settled(l.float) || sea.moving || l.rock.busy)) {
          const p = where(l.kind)
          const { r, slack, y } = AFLOAT[l.kind]!
          drift(l.float, dt, slack * p.s)
          l.rock.step(dt, sea, p.x + l.float.dx, p.y + l.float.dy * SLANT + y * p.s, r * p.s, SLANT, sizeAt(1 - p.y / horizon))
          if (settled(l.float)) Object.assign(l.float, tether())
          if (l.kind === 'driftwood') {
            buoy.step(dt)
            behind = Math.max(-0.2, Math.min(0.25, ((sea.swell?.(p.x, p.y) ?? 0) * livesAt(1 - p.y / horizon) - l.rock.lift) / (LOG_THICK * BANK_PX * p.s))) * LOG_THICK
          }
          place(l)
        }
        if (l.weed && live.has('driftwood')) {
          // The log goes through it, and it makes way.
          const [at, p] = [log.at(width, horizon), where(l.kind)]
          const s = LOG * livesAt(at.d)
          const [half, up] = [50 * BANK_PX * s * Math.cos(at.lean), 50 * BANK_PX * s * Math.sin(at.lean)]
          const to = (x: number, y: number) => [(at.x + x - p.x) / p.s, (at.y + 9 * s + y - p.y) / p.s / WEED_SLANT] as const
          if (keepOff(l.weed.specks, ...to(-half, -up), ...to(half, up), (17 * s) / p.s / WEED_SLANT)) l.weed.moving = true
        }
        if (l.weed && (l.weed.moving || l.weed.lifted || sea.moving)) {
          l.weed.moving = weedStep(l.weed.specks, dt)
          // A speck weighs nothing: it is where the water is.
          l.weed.lifted = sea.moving
          const p = where(l.kind)
          const high = (LIFT * sizeAt(BANK_AT[l.kind].y)) / p.s
          l.weed.specks.forEach((s, i) => {
            const up = sea.moving ? high * sea.level(p.x + (s.x + s.dx) * p.s, p.y + (s.y + s.dy) * WEED_SLANT * p.s) : 0
            l.weed!.pieces.move(i, s.dx, s.dy * WEED_SLANT + up)
          })
        }
        if (l.curtain) {
          const { x, s } = where(l.kind)
          l.curtain.step(dt, t, (dx, ago) => wind.at(x + dx * BANK_PX * s, t - ago))
        }
        if (!l.sway) continue
        // About a third of a lotus's swing: these are rooted on land.
        swayStep(l.sway, wind.at(l.mesh.root.position.x, t) * 0.35, dt)
        l.mesh.pose(l.sway.bend)
      }
      if (calm) return
      if (live.has('driftwood')) lap.move(steps.length + EDGED.indexOf('driftwood'), edgeOf('driftwood'))
      lap.step(dt, t, sea)
    },
    setColors: (c, night) => lap.setColors(c, night),
    spot(kind) {
      return live.has(kind) ? where(kind) : null
    },
    seat() {
      const l = live.get('driftwood')
      if (!l) return null
      const { position, rotation, scale } = l.mesh.root
      const p = where('driftwood')
      const [c, s] = [Math.cos(rotation.z), Math.sin(rotation.z)]
      const to = (x: number, y: number) => {
        const [dx, dy] = [x * BANK_PX * scale.x, y * BANK_PX * scale.y]
        return { x: position.x + dx * c - dy * s, y: position.y + dx * s + dy * c }
      }
      const end = to(SEAT.end, 0)
      return { ...to(SEAT.x, SEAT.y), lean: rotation.z, s: p.s, side: { x: end.x, y: end.y + buoy.deep * BANK_PX * p.s }, water: p.y }
    },
    bear(load) {
      buoy.bear(load, SEAT.x)
      const l = live.get('driftwood')
      if (!calm || !l) return
      buoy.rest()
      place(l)
    },
    round: () => round,
    standing: () => standing,
    landmarks: () => ownBut('willow'),
    has: (kind) => live.has(kind),
    drifting() {
      if (!live.has('driftwood')) return null
      const p = where('driftwood')
      return { x: p.x, y: p.y, r: 44 * BANK_PX * p.s * log.at(width, horizon).long }
    },
    solids() {
      const out: Solid[] = []
      for (const l of live.values()) {
        const p = where(l.kind)
        const at = offsetOf(l)
        const k = BANK_PX * p.s
        for (const b of BULK[l.kind] ?? [])
          out.push({ ...b, id: b, x: p.x + at.x + b.x * k, y: p.y + at.y - b.y * k, rx: b.rx * k * (l.kind === 'driftwood' ? log.at(width, horizon).long : 1), ry: b.ry * k, top: b.top * k, hit: (blow) => struck(l, blow) })
      }
      for (const m of steps) {
        const k = BANK_PX * m.root.scale.x
        out.push({ ...SLAB, id: m, x: m.root.position.x, y: m.root.position.y - SLAB.y * k, rx: SLAB.rx * k, ry: SLAB.ry * k, top: SLAB.top * k })
      }
      if (landing) for (const { x, y } of landingRound(width)) out.push({ ...PLANKS, id: landing, x, y, rx: PLANKS.rx * BANK_PX, ry: PLANKS.ry * BANK_PX, top: PLANKS.top * BANK_PX })
      return out
    },
    path: () => ({ stones: steps.map((m) => ({ x: m.root.position.x, y: m.root.position.y, s: m.root.scale.x })), hump: where('willow') }),
    drag(stroke) {
      if (calm) return
      const { a, b, vx, vy } = stroke
      for (const l of live.values()) {
        const p = where(l.kind)
        const give = GIVE[l.kind]
        const afloat = AFLOAT[l.kind]
        // Through its strands, wherever the hand is in them.
        if (l.curtain) l.curtain.brush(within(p, a), within(p, b), vx / p.s / BANK_PX, -vy / p.s / BANK_PX)
        if (l.sway && give) {
          // Through it somewhere between its foot and its top, however quick the hand.
          const lo = Math.max(Math.min(a.x, b.x), p.x - 58 * p.s)
          const hi = Math.min(Math.max(a.x, b.x), p.x + 58 * p.s)
          if (lo > hi) continue
          const y = Math.abs(vx) > 1 ? a.y + ((b.y - a.y) * ((lo + hi) / 2 - a.x)) / (b.x - a.x) : b.y
          const h = (y - p.y) / (110 * p.s)
          if (h < 0 || h > 1.05) continue
          l.sway.bendV += (Math.max(-1, Math.min(1, vx / 900)) * give * (0.3 + 0.7 * h) - l.sway.bendV) * 0.35
        } else if (l.float && afloat) {
          const at = offsetOf(l)
          const d = toSegment(p.x + at.x, (p.y + at.y + afloat.y * p.s) / SLANT, a.x, a.y / SLANT, b.x, b.y / SLANT)
          const reach = 1 - Math.max(0, d - afloat.r * p.s * 0.5) / (afloat.r * p.s * 0.5 + 10)
          if (l.kind === 'driftwood') {
            // Sent off, and not to come back.
            const metre = metreAt(1 - p.y / horizon)
            const now = { ...tether(), vx: log.vx * metre, vy: log.vo * metre }
            push(now, vx, vy / SLANT, reach)
            log.shove(now.vx / metre - log.vx, now.vy / metre - log.vo, (b.x - p.x) / (50 * p.s))
          } else push(l.float, vx, vy / SLANT, reach)
        } else if (l.weed) {
          const to = (q: { x: number; y: number }) => [(q.x - p.x) / p.s, (q.y - p.y) / p.s / WEED_SLANT] as const
          if (part(l.weed.specks, ...to(a), ...to(b))) l.weed.moving = true
        }
      }
    },
    tap(x, y) {
      if (calm) return
      for (const l of live.values()) {
        const p = where(l.kind)
        const dx = (x - p.x) / p.s
        const dy = (y - p.y) / p.s
        const give = GIVE[l.kind]
        const afloat = AFLOAT[l.kind]
        // A finger through them: aside, and back.
        if (l.curtain) {
          const at = within(p, { x, y })
          l.curtain.brush({ x: at.x - 5, y: at.y }, { x: at.x + 5, y: at.y }, dx < 0 ? 220 : -220, 0)
        }
        if (l.sway && give) {
          if (Math.abs(dx) < 50 && dy > 0 && dy < 110) l.sway.bendV += (dx < 0 ? 1 : -1) * give * 0.5
        } else if (l.float && afloat) {
          if (Math.hypot(dx, (dy - afloat.y) / SLANT) < afloat.r) l.float.dipV += 34
        } else if (l.weed && scatter(l.weed.specks, dx, dy / WEED_SLANT)) l.weed.moving = true
      }
    },
    setMirror(on) {
      mirrors = on
      for (const l of live.values()) l.mesh.setMirror(on)
      for (const g of grass.values()) g.mesh.setMirror(on)
    },
    dispose() {
      for (const l of [...live.values()]) drop(l)
      for (const g of grass.values()) unlay(g.mesh)
      for (const m of steps) unlay(m)
      steps = []
    },
  }
}
