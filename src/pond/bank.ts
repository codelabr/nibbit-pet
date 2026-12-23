import * as THREE from 'three'
import { buildLotus, type LotusMesh, type LotusPaints } from '../pet/lotus'
import { step as swayStep, type Sway, swayOf } from '../pet/sway'
import type { Wind } from '../pet/wind'
import { BANK_AT, type BankKind, drawBank } from './bankArt'
import { type BankItem, bankStage } from './data'

/**
 * The bank: one thing a month, each in its fixed place, a stage bigger each
 * time its month comes round again. What grows sways a little — the reeds,
 * the willow's strands, the bamboo — about its foot; stones do not.
 */

const STILL = new Set<BankKind>(['stone', 'bridge', 'pebbles', 'duckweed', 'waterLily', 'driftwood', 'steppingStones'])
const BANK_PX = 1.25

interface Live {
  kind: BankKind
  stage: number
  mesh: LotusMesh
  sway: Sway | null
  grow: number
}

export interface Bank {
  root: THREE.Group
  set: (items: BankItem[], opts?: { grow?: boolean }) => void
  layout: (width: number, horizon: number) => void
  step: (dt: number, t: number, wind: Wind) => void
  /** Where something stands, for a guest that sits on it. */
  spot: (kind: BankKind) => { x: number; y: number; s: number } | null
  hit: (x: number, y: number) => BankItem | null
  dispose: () => void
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

  function place(l: Live) {
    const p = where(l.kind)
    const g = l.grow >= 1 ? 1 : 1 - (1 - l.grow) ** 3
    l.mesh.root.position.set(p.x, p.y, -800 + (horizon - p.y) * 0.8 + (BANK_AT[l.kind].flat ? -2 : 2))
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
        if (!l.sway || calm) continue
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
    dispose() {
      for (const l of live.values()) l.mesh.dispose()
      live.clear()
    },
  }
}
