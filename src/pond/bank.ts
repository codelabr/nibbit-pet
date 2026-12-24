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
import { part, scatter, type Speck, speck, step as weedStep } from './duckweed'
import { sizeAt } from './depth'
import { SLANT, type Stroke } from './hand'
import { LIFT, Rock, type Sea } from './rock'
import { steppingStones } from './stepping'

/**
 * The bank: twelve things, each in its fixed place from the day the pond is
 * born, as big and as many as the pond is old (`age.ts`). What grows sways a little, bending
 * from the ground up; the willow's strands hang and swing (`curtain.ts`); stones
 * do neither.
 *
 * A hand gets the same answers (UX "Chạm vào ao"): what is rooted bows and
 * comes back, what floats is dragged and drifts home, the duckweed parts, and
 * a stone is a stone.
 */

const STILL = new Set<BankKind>(['willow', 'stone', 'bridge', 'pebbles', 'duckweed', 'waterLily', 'driftwood', 'steppingStones'])
export const BANK_PX = 1.25
/** A stage more swells out of the one before it: how much of `grow` that one already was. */
const SWELL = 0.5
/** Drawn to about one size, and made as big as they are, against a boat of four and a half metres: a willow of seven, bamboo of six, a bridge to walk over, a fern to the waist. */
const BIG: Partial<Record<BankKind, number>> = { willow: 1.5, bamboo: 1.55, bridge: 1.25, waterLily: 0.8, fern: 0.6 }

/** The duckweed's plane is tipped less than the water's: at its true slant a lane drawn across it is four pixels wide, and nobody would see it part. */
const WEED_SLANT = 0.6

/** How far each gives under a hand: bamboo is stiffest. */
const GIVE: Partial<Record<BankKind, number>> = { reeds: 1, cattail: 0.9, fern: 0.8, bamboo: 0.3 }
/** What floats: how wide it is on the water, px, and how far it can be dragged. */
const AFLOAT: Partial<Record<BankKind, { r: number; slack: number; y: number }>> = {
  waterLily: { r: 58, slack: 26, y: -8 },
  driftwood: { r: 58, slack: 16, y: 4 },
}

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
  /** Where something stands, for a guest that sits on it. */
  spot: (kind: BankKind) => { x: number; y: number; s: number } | null
  /** How far something floating is off its place now, for whoever sits on it. */
  offset: (kind: BankKind) => { x: number; y: number }
  drag: (s: Stroke) => void
  tap: (x: number, y: number) => void
  /** Whether the water shows them upside down. */
  setMirror: (on: boolean) => void
  dispose: () => void
}

/** The duckweed's specks where they were drawn, on the water's plane. */
function weedOf(mesh: BankMesh, stage: number): Live['weed'] {
  const specks = duckweedAt(stage).map(({ x, y }) => speck(x * BANK_PX, (-y * BANK_PX) / WEED_SLANT))
  return { specks, pieces: piecesIn(mesh.meshes), moving: false, lifted: false }
}

export function createBank(paints: LotusPaints, calm: boolean): Bank {
  const root = new THREE.Group()
  const live = new Map<BankKind, Live>()
  /** The path to the willow, stone by stone. */
  let steps: BankMesh[] = []
  let stepStage = -1
  let years = 0
  let width = 1
  let horizon = 1
  let mirrors = true

  const where = (kind: BankKind) => {
    const at = BANK_AT[kind]
    const depth = at.y * horizon
    // As big as a lotus would be there, and a little over: these are the pond's landmarks.
    const s = 1.15 * sizeAt(at.y) * (BIG[kind] ?? 1) * sizeAtAge(kind, years)
    return { x: at.x * width, y: horizon - depth, s }
  }

  const offsetOf = (l: Live) => (l.float ? { x: l.float.dx, y: l.float.dy * SLANT - l.float.dip + l.rock.lift } : { x: 0, y: 0 })

  function place(l: Live) {
    const p = where(l.kind)
    const g = l.grow >= 1 ? 1 : 1 - (1 - l.grow) ** 3
    const at = offsetOf(l)
    // A log nudged at one end turns a little as it goes.
    const afloat = AFLOAT[l.kind]
    if (afloat) l.mesh.root.rotation.z = (l.kind === 'driftwood' ? at.x * -0.004 : 0) + Math.atan(l.rock.across / (afloat.r * p.s))
    l.mesh.root.position.set(p.x + at.x, p.y + at.y, -800 + (horizon - p.y) * 0.8 + (BANK_AT[l.kind].flat ? -2 : 2))
    l.mesh.root.scale.setScalar(p.s * g)
  }

  function layPath() {
    const path = steppingStones(width, horizon)
    while (steps.length > path.length) unlay(steps.pop()!)
    path.forEach(({ x, d }, i) => {
      if (!steps[i]) {
        steps[i] = buildStanding(drawStep(i, stepStage), paints, BANK_PX, BANK_PX * 1.15)
        root.add(steps[i].root)
      }
      const y = horizon * (1 - d)
      steps[i].root.position.set(x, y, -800 + (horizon - y) * 0.8 - 2)
      steps[i].root.scale.setScalar(1.15 * sizeAt(d))
    })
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
          rock: new Rock(),
          weed: kind === 'duckweed' ? weedOf(mesh, stage) : null,
          curtain,
        }
        live.set(kind, l)
        place(l)
      }
    },
    layout(w, hz) {
      width = w
      horizon = hz
      for (const l of live.values()) place(l)
      layPath()
    },
    step(dt, t, wind, sea) {
      for (const l of live.values()) {
        if (l.grow < 1) {
          l.grow = Math.min(1, l.grow + dt / 1.4)
          place(l)
        }
        if (calm) continue
        if (l.float && (!settled(l.float) || sea.moving || l.rock.busy)) {
          const p = where(l.kind)
          const { r, slack, y } = AFLOAT[l.kind]!
          drift(l.float, dt, slack * p.s)
          l.rock.step(dt, sea, p.x + l.float.dx, p.y + l.float.dy * SLANT + y * p.s, r * p.s, SLANT, sizeAt(BANK_AT[l.kind].y))
          if (settled(l.float)) Object.assign(l.float, tether())
          place(l)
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
    },
    spot(kind) {
      return live.has(kind) ? where(kind) : null
    },
    offset(kind) {
      const l = live.get(kind)
      return l ? offsetOf(l) : { x: 0, y: 0 }
    },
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
          push(l.float, vx, vy / SLANT, 1 - Math.max(0, d - afloat.r * p.s * 0.5) / (afloat.r * p.s * 0.5 + 10))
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
    },
    dispose() {
      for (const l of [...live.values()]) drop(l)
      for (const m of steps) unlay(m)
      steps = []
    },
  }
}
