import * as THREE from 'three'
import {
  applyStep,
  type Corner,
  type CornerPlant,
  type CornerPod,
  drawingStage,
  EMPTY,
  jitterOf,
  LOTUS_PX,
  POD_AT,
  type PondStep,
  SLOT_AT,
} from './corner'
import { buildLotus, drawLotus, type LotusMesh, type LotusPaints } from './lotus'
import { type LilyPad, PAD_R, waterAt } from './pad'
import { type Body, step as swayStep, still, type Sway, swayOf } from './sway'
import { brush, near, type Sample } from './touch'
import { Wind } from './wind'

/**
 * The corner pond drawn: the plants in their three places and the row of dry
 * pods, rooted in the mud beside the leaf — in the pad's group, so they go
 * where the leaf is put down, but not in the part that floats, so they do not
 * bob with the frog's weight.
 *
 * They move three ways and no more (architecture §"Gió", §"Chạm"): the
 * corner's breeze, which never leans anything past 2°; a gust, only when the
 * pointer comes near and only every twenty seconds; and a hand passing
 * through them. And they *pop* when the frog touches one: the plant jumps a
 * little and settles at its new stage, which is the whole of the reward.
 */

/** What the pointer is over, for the caption (M2-14). */
export type Caption = { kind: 'plant'; plant: CornerPlant } | { kind: 'pod'; pod: CornerPod }

interface Grown {
  key: string
  mesh: LotusMesh
  holder: THREE.Group
  sway: Sway
  /** Scale about its root, springing to 1: the pop. */
  pop: number
  popV: number
  /** Going: shrinks to nothing, then is dropped. */
  leaving: boolean
  item: Caption
}

/** A box in CSS pixels from the overlay's top-left corner. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface Garden {
  root: THREE.Group
  /** What there is, as Rust says. Plants already standing keep their sway. */
  set: (corner: Corner) => void
  readonly corner: Corner
  /** One step of a break, acted: the plant it is about pops to its new stage. */
  play: (step: PondStep, at: string) => void
  /** Where a step's plant is, in world pixels: its root on the water and its head. */
  where: (step: PondStep) => { x: number; top: number } | null
  /** Where a guest may perch: the head of a plant, the tallest first. */
  perch: () => { x: number; y: number } | null
  /** The pointer moved, in world pixels (y up from the ground). */
  stroke: (a: Sample, b: Sample) => void
  step: (dt: number, now: number, quiet: boolean) => void
  /** A gust through the corner: refused within 20s of the last, or when quiet. */
  gust: (now: number, quiet: boolean) => void
  /** The boxes that take the pointer, in CSS pixels, with what each is. */
  boxes: (height: number) => { box: Box; item: Caption }[]
  setCalm: (on: boolean) => void
  dispose: () => void
}

const POP_K = 260
const POP_C = 11

/** `shared` is the big pond's wind, blowing on everything there alike; without it the garden has the corner's breeze to itself. */
export function createGarden(pad: LilyPad, paints: LotusPaints, calm: boolean, seed: number, shared?: Wind): Garden {
  const root = new THREE.Group()
  pad.root.add(root)
  let corner: Corner = EMPTY
  const grown = new Map<string, Grown>()
  const at = new THREE.Vector3()
  const wind = new Wind({
    seed,
    kind: 'breezy',
    dir: seed % 2 ? 1 : -1,
    mode: 'corner',
    span: [-160, 160],
  })

  const plantKey = (p: CornerPlant) => `plant:${p.id}:${drawingStage(p)}`
  const podKey = (p: CornerPod) => `pod:${p.id}`

  function make(key: string, stage: 1 | 2 | 3 | 4 | 5 | 6, u: number, v: number, body: Body, id: number, item: Caption): Grown {
    const mesh = buildLotus(drawLotus(stage), paints, LOTUS_PX)
    const holder = new THREE.Group()
    holder.add(mesh.root)
    waterAt(u, v, holder.position)
    root.add(holder)
    return { key, mesh, holder, sway: swayOf(body, mesh.height, jitterOf(id)), pop: 1, popV: 0, leaving: false, item }
  }

  const bodyOf = (stage: number): Body => (stage >= 4 ? 'bloom' : 'bud')

  /** Brings the meshes in line with `corner`. `fresh` keys pop in from nothing. */
  function sync(fresh: Set<string> = new Set()) {
    const want = new Map<string, () => Grown>()
    for (const p of corner.plants) {
      const spot = SLOT_AT[p.slot] ?? SLOT_AT[0]
      const item: Caption = { kind: 'plant', plant: p }
      want.set(plantKey(p), () => make(plantKey(p), drawingStage(p), spot.u, spot.v, bodyOf(p.stage), p.id, item))
    }
    corner.pods.forEach((p, i) => {
      const spot = POD_AT[i] ?? POD_AT[POD_AT.length - 1]
      const item: Caption = { kind: 'pod', pod: p }
      want.set(podKey(p), () => make(podKey(p), 6, spot.u, spot.v, 'dry', p.id, item))
    })
    for (const [key, g] of grown) {
      if (!want.has(key) && !g.leaving) {
        g.leaving = true
        if (calm) drop(key)
      }
    }
    for (const [key, build] of want) {
      const had = grown.get(key)
      // Same plant, same stage: it keeps its sway. A pod moves along the row.
      if (had && !had.leaving) continue
      if (had) drop(key)
      const g = build()
      if (fresh.has(key) && !calm) {
        g.pop = 0.05
        g.popV = 0
      }
      grown.set(key, g)
    }
    // Pods keep their place in the row by age, newest nearest the middle.
    corner.pods.forEach((p, i) => {
      const g = grown.get(podKey(p))
      const spot = POD_AT[i]
      if (g && spot) waterAt(spot.u, spot.v, g.holder.position)
    })
    // Captions follow the newest facts.
    for (const p of corner.plants) {
      const g = grown.get(plantKey(p))
      if (g) g.item = { kind: 'plant', plant: p }
    }
  }

  function drop(key: string) {
    const g = grown.get(key)
    if (!g) return
    g.holder.removeFromParent()
    g.mesh.dispose()
    grown.delete(key)
  }

  function headOf(g: Grown, out: THREE.Vector3) {
    return g.mesh.head.getWorldPosition(out)
  }

  function plantGrown(id: number): Grown | null {
    for (const g of grown.values()) if (g.item.kind === 'plant' && g.item.plant.id === id && !g.leaving) return g
    return null
  }

  return {
    root,
    get corner() {
      return corner
    },
    set(next) {
      corner = next
      sync()
    },
    play(step, time) {
      const before = plantGrown(step.plant)
      corner = applyStep(corner, step, time)
      const fresh = new Set<string>()
      if (step.step === 'sprout') {
        const p = corner.plants.find((q) => q.id === step.plant)
        if (p) fresh.add(plantKey(p))
      } else if (step.step === 'grow') {
        const p = corner.plants.find((q) => q.id === step.plant)
        if (p) fresh.add(plantKey(p))
      } else {
        fresh.add(podKey({ id: step.pod, at: time, seeds: step.seeds }))
      }
      sync(fresh)
      // A grown plant does not start from nothing: it jumps from where it was.
      if (step.step === 'grow' && before && !calm) {
        const p = corner.plants.find((q) => q.id === step.plant)
        const g = p ? grown.get(plantKey(p)) : undefined
        if (g) {
          g.pop = 0.72
          g.popV = 3.5
          still(g.sway)
        }
      }
    },
    where(step) {
      const g = plantGrown(step.plant)
      if (g) {
        g.holder.getWorldPosition(at)
        const x = at.x
        headOf(g, at)
        return { x, top: at.y }
      }
      if (step.step === 'sprout') {
        const spot = SLOT_AT[step.slot] ?? SLOT_AT[0]
        waterAt(spot.u, spot.v, at)
        root.localToWorld(at)
        return { x: at.x, top: at.y }
      }
      return null
    },
    perch() {
      let best: Grown | null = null
      for (const g of grown.values()) {
        if (g.leaving || g.item.kind !== 'plant') continue
        if (!best || g.mesh.height > best.mesh.height) best = g
      }
      if (!best) return null
      headOf(best, at)
      return { x: at.x, y: at.y }
    },
    stroke(a, b) {
      if (calm) return
      for (const g of grown.values()) {
        if (g.leaving) continue
        headOf(g, at)
        const push = brush(a, b, at.x, at.y)
        if (push) g.sway.bendV += push
      }
    },
    step(dt, now, quiet) {
      if (!shared) wind.advance(now, quiet)
      const t = now
      for (const [key, g] of grown) {
        if (g.leaving) {
          g.pop -= dt * 4
          if (g.pop <= 0.02) {
            drop(key)
            continue
          }
        } else if (g.pop !== 1 || g.popV !== 0) {
          // A spring to full size, under-damped: it overshoots once and settles.
          const a = POP_K * (1 - g.pop) - POP_C * g.popV
          g.popV += a * Math.min(dt, 0.033)
          g.pop += g.popV * Math.min(dt, 0.033)
          if (Math.abs(1 - g.pop) < 0.002 && Math.abs(g.popV) < 0.01) {
            g.pop = 1
            g.popV = 0
          }
        }
        // It grows up out of the water, so it scales from its root.
        g.holder.scale.set(1 + (g.pop - 1) * 0.35, Math.max(0.001, g.pop), 1)
        if (calm) {
          g.mesh.pose(0, 0)
          continue
        }
        g.holder.getWorldPosition(at)
        swayStep(g.sway, shared ? shared.at(at.x, t) : wind.at(at.x - pad.x, t), dt)
        g.mesh.pose(g.sway.bend, g.sway.head, g.sway.flip)
      }
    },
    gust(now, quiet) {
      if (calm) return
      wind.gust(now, quiet)
    },
    boxes(height) {
      const out: { box: Box; item: Caption }[] = []
      const box = new THREE.Box3()
      for (const g of grown.values()) {
        if (g.leaving) continue
        box.setFromObject(g.mesh.head, true)
        g.holder.getWorldPosition(at)
        const pad4 = 4
        const left = Math.min(box.min.x, at.x - 6) - pad4
        const right = Math.max(box.max.x, at.x + 6) + pad4
        const top = box.max.y + pad4
        // The head and the top of its stem: grabbing a plant by the water line
        // is reaching into the pond, which is the leaf's business.
        const bottom = Math.max(box.min.y - 12, at.y + 6)
        out.push({ box: { x: left, y: height - top, w: right - left, h: top - bottom }, item: g.item })
      }
      return out
    },
    setCalm(on) {
      calm = on
    },
    dispose() {
      for (const key of [...grown.keys()]) drop(key)
      root.removeFromParent()
    },
  }
}

/** Is the pointer near the corner? `box` in world pixels, as `near` wants it. */
export function nearCorner(pad: LilyPad, x: number, y: number): boolean {
  const reach = PAD_R + 60
  // World y runs up, so the box's "top" here is its lower edge: `near` only
  // needs the smaller number first.
  return near(x, y, { left: pad.x - reach, right: pad.x + reach, top: pad.y - 10, bottom: pad.y + 170 })
}
