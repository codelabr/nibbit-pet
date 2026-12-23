import * as THREE from 'three'
import { buildLotus, type LotusMesh, type LotusPaints, type Pieces, piecesOf } from '../pet/lotus'
import { step as swayStep, type Sway, swayOf } from '../pet/sway'
import { drift, push, settled, type Tether, tether, toSegment } from '../pet/touch'
import type { Wind } from '../pet/wind'
import { BANK_AT, type BankKind, drawBank, DUCKWEED_MARKS } from './bankArt'
import { type BankItem, bankStage } from './data'
import { part, scatter, type Speck, speck, step as weedStep } from './duckweed'
import { SLANT, type Stroke } from './hand'

/**
 * The bank: one thing a month, each in its fixed place, a stage bigger each
 * time its month comes round again. What grows sways a little — the reeds,
 * the willow's strands, the bamboo — about its foot; stones do not.
 *
 * A hand gets the same answers (UX "Chạm vào ao"): what is rooted bows and
 * comes back, what floats is dragged and drifts home, the duckweed parts, and
 * a stone is a stone.
 */

const STILL = new Set<BankKind>(['stone', 'bridge', 'pebbles', 'duckweed', 'waterLily', 'driftwood', 'steppingStones'])
const BANK_PX = 1.25

/** The duckweed's plane is tipped less than the water's: at its true slant a lane drawn across it is four pixels wide, and nobody would see it part. */
const WEED_SLANT = 0.6

/** How far each gives under a hand: bamboo is stiffest, the willow is a curtain. */
const GIVE: Partial<Record<BankKind, number>> = { reeds: 1, cattail: 0.9, fern: 0.8, willow: 1.2, bamboo: 0.3 }
/** What floats: how wide it is on the water, px, and how far it can be dragged. */
const AFLOAT: Partial<Record<BankKind, { r: number; slack: number; y: number }>> = {
  waterLily: { r: 58, slack: 26, y: -8 },
  driftwood: { r: 58, slack: 16, y: 4 },
}

interface Live {
  kind: BankKind
  stage: number
  mesh: LotusMesh
  sway: Sway | null
  grow: number
  float: Tether | null
  weed: { specks: Speck[]; pieces: Pieces; moving: boolean } | null
}

export interface Bank {
  root: THREE.Group
  set: (items: BankItem[], opts?: { grow?: boolean }) => void
  layout: (width: number, horizon: number) => void
  step: (dt: number, t: number, wind: Wind) => void
  /** Where something stands, for a guest that sits on it. */
  spot: (kind: BankKind) => { x: number; y: number; s: number } | null
  hit: (x: number, y: number) => BankItem | null
  /** How far something floating is off its place now, for whoever sits on it. */
  offset: (kind: BankKind) => { x: number; y: number }
  drag: (s: Stroke) => void
  tap: (x: number, y: number) => void
  dispose: () => void
}

/** The duckweed's specks where they were drawn, on the water's plane. */
function weedOf(mesh: LotusMesh, stage: number): Live['weed'] {
  const specks = drawBank('duckweed', stage)
    .marks.filter((_, i) => i % DUCKWEED_MARKS === 0)
    .map((m) => {
      const run = m.runs[0]
      const mid = run.reduce((s, [x, y]) => [s[0] + x / run.length, s[1] + y / run.length], [0, 0])
      return speck(mid[0] * BANK_PX, (-mid[1] * BANK_PX) / WEED_SLANT)
    })
  return { specks, pieces: piecesOf(mesh, DUCKWEED_MARKS), moving: false }
}

export function createBank(paints: LotusPaints, calm: boolean): Bank {
  const root = new THREE.Group()
  const live = new Map<BankKind, Live>()
  let items: BankItem[] = []
  let width = 1
  let horizon = 1

  const where = (kind: BankKind) => {
    const at = BANK_AT[kind]
    const depth = at.y * horizon
    // Nearer is bigger, the way the clumps are.
    const s = 0.55 + 0.6 * at.y
    return { x: at.x * width, y: horizon - depth, s }
  }

  const offsetOf = (l: Live) => (l.float ? { x: l.float.dx, y: l.float.dy * SLANT - l.float.dip } : { x: 0, y: 0 })

  function place(l: Live) {
    const p = where(l.kind)
    const g = l.grow >= 1 ? 1 : 1 - (1 - l.grow) ** 3
    const at = offsetOf(l)
    // A log nudged at one end turns a little as it goes.
    if (l.kind === 'driftwood') l.mesh.root.rotation.z = at.x * -0.004
    l.mesh.root.position.set(p.x + at.x, p.y + at.y, -800 + (horizon - p.y) * 0.8 + (BANK_AT[l.kind].flat ? -2 : 2))
    l.mesh.root.scale.setScalar(p.s * g)
  }

  return {
    root,
    set(next, opts = {}) {
      items = next
      const want = new Map(next.map((b) => [b.kind, bankStage(b)]))
      for (const [kind, l] of [...live]) {
        if (want.get(kind) === l.stage) continue
        l.mesh.dispose()
        root.remove(l.mesh.root)
        live.delete(kind)
      }
      for (const [kind, stage] of want) {
        if (live.has(kind)) continue
        const mesh = buildLotus(drawBank(kind, stage), paints, BANK_PX)
        root.add(mesh.root)
        const l: Live = {
          kind,
          stage,
          mesh,
          sway: STILL.has(kind) ? null : swayOf('leaf', mesh.height * BANK_PX, kind.length / 14),
          grow: opts.grow && !calm ? 0 : 1,
          float: AFLOAT[kind] ? tether() : null,
          weed: kind === 'duckweed' ? weedOf(mesh, stage) : null,
        }
        live.set(kind, l)
        place(l)
      }
    },
    layout(w, hz) {
      width = w
      horizon = hz
      for (const l of live.values()) place(l)
    },
    step(dt, t, wind) {
      for (const l of live.values()) {
        if (l.grow < 1) {
          l.grow = Math.min(1, l.grow + dt / 1.4)
          place(l)
        }
        if (calm) continue
        if (l.float && !settled(l.float)) {
          drift(l.float, dt, AFLOAT[l.kind]!.slack * where(l.kind).s)
          if (settled(l.float)) Object.assign(l.float, tether())
          place(l)
        }
        if (l.weed?.moving) {
          l.weed.moving = weedStep(l.weed.specks, dt)
          l.weed.specks.forEach((s, i) => l.weed!.pieces.move(i, s.dx, s.dy * WEED_SLANT))
        }
        if (!l.sway) continue
        // About a third of a lotus's swing: these are rooted on land.
        swayStep(l.sway, wind.at(l.mesh.root.position.x, t) * 0.35, dt)
        l.mesh.pose(l.sway.bend, 0)
      }
    },
    spot(kind) {
      return live.has(kind) ? where(kind) : null
    },
    hit(x, y) {
      for (const l of live.values()) {
        const p = where(l.kind)
        const s = p.s
        if (Math.abs(x - p.x) < 60 * s && y > p.y - 18 * s && y < p.y + 100 * s) return items.find((b) => b.kind === l.kind) ?? null
      }
      return null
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
        if (l.sway && give) {
          if (Math.abs(dx) < 50 && dy > 0 && dy < 110) l.sway.bendV += (dx < 0 ? 1 : -1) * give * 0.5
        } else if (l.float && afloat) {
          if (Math.hypot(dx, (dy - afloat.y) / SLANT) < afloat.r) l.float.dipV += 34
        } else if (l.weed && scatter(l.weed.specks, dx, dy / WEED_SLANT)) l.weed.moving = true
      }
    },
    dispose() {
      for (const l of live.values()) l.mesh.dispose()
      live.clear()
    },
  }
}
