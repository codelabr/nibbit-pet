import * as THREE from 'three'
import {
  applyStep,
  CORNER_PODS,
  type Corner,
  type CornerPlant,
  type CornerPod,
  drawingStage,
  EMPTY,
  jitterOf,
  LOTUS_PX,
  podAt,
  PULL,
  pullAt,
  type PondStep,
  SLIDE_AT,
  SLOT_AT,
} from './corner'
import { buildLotus, drawLotus, type LotusMesh, type LotusPaints } from './lotus'
import { type LilyPad, PAD_R, waterAt } from './pad'
import { type Body, step as swayStep, still, type Sway, swayOf } from './sway'
import { lateBy, ride } from './swell'
import { brush, near, type Sample } from './touch'
import { Wake, WakeMesh } from './wake'
import { Wind } from './wind'

/**
 * The corner pond drawn: the plants in their three places and the row of dry
 * pods, rooted in the mud beside the leaf — in the pad's group, so they go
 * where the leaf is put down, but not in the part that floats, so they do not
 * go up and down with it.
 *
 * They move four ways and no more (architecture §"Gió", §"Chạm"): the water,
 * which rocks the leaf, goes up and down on their stems and pushes them over
 * (`swell.ts`); the
 * corner's breeze, which adds under 2° to that; a gust, only when the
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
  /** Where it is rooted, across and back on the water, and how late it answers it. */
  spot: { u: number; v: number }
  /** Where it is going to stand, for a pod moving along the row. */
  to: { u: number; v: number }
  late: number
  /** The water round its foot. */
  wake: Wake
  rings: WakeMesh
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
  /**
   * A harvest in its parts, before `play` ends it: the plant is picked and its
   * pod is in the frog's hand; then a place is made for it in the row, the
   * oldest pod leaving a full one; then it goes from the hand to that place.
   * `play` puts everything right at whatever point it is called.
   */
  pick: (step: PondStep) => void
  /** False if the row had room as it was. */
  makeRoom: () => boolean
  plant: () => void
  /** Where the frog's two hands and its belly are, in the world: called each frame while a pod is about. */
  hands: (hold: THREE.Vector3, reach: THREE.Vector3, belly: THREE.Vector3) => void
  /** Whether a pod is in a hand, or on its way from one place to another. */
  readonly busy: boolean
  /** Where a step's plant is, in world pixels: its root on the water and its head. */
  where: (step: PondStep) => { x: number; top: number } | null
  /**
   * Where a guest may perch: the head of a plant, the tallest first. Asked
   * again every frame, because the head moves; null once the plant has gone.
   */
  perch: () => (() => { x: number; y: number } | null) | null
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
/** The drawn stem ends in a round end just below the water. This much of it is under, px, so that it stands in its ring and not on it. */
const DIP = 1.5
/** A pod in the air: its stem ends at its foot, with no water to run on down to. */
const DRY = 0
/** How far up its stem a pod is held, in shares of the stem. */
const GRIP = 0.42
/** Seconds for a pod to go from the hand to its place in the row. */
export const PLANT_FOR = 0.45

export function createGarden(pad: LilyPad, paints: LotusPaints, calm: boolean, seed: number): Garden {
  const root = new THREE.Group()
  pad.root.add(root)
  let corner: Corner = EMPTY
  const grown = new Map<string, Grown>()
  const at = new THREE.Vector3()
  /** The pod just picked: in the hand, then `down` seconds into being put in the row. */
  let carried: { mesh: LotusMesh; t: number; down: number | null; held: THREE.Vector3 } | null = null
  /** The oldest pod on its way to the pouch, and where it stood. */
  let pulled: { g: Grown; t: number; from: THREE.Vector3 } | null = null
  /** A place at the head of the row is being kept for the pod in the hand. */
  let gap = false
  const grip = new THREE.Vector3()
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
    const mesh = buildLotus(drawLotus(stage, { variant: id }), paints, LOTUS_PX)
    const holder = new THREE.Group()
    holder.add(mesh.root)
    waterAt(u, v, holder.position)
    root.add(holder)
    const own = jitterOf(id)
    // Not in the holder: the plant tips and the water does not.
    const rings = new WakeMesh(paints.water)
    root.add(rings.root)
    return {
      key,
      mesh,
      holder,
      sway: swayOf(body, mesh.height, own),
      spot: { u, v },
      to: { u, v },
      late: lateBy(own),
      wake: new Wake(own),
      rings,
      pop: 1,
      popV: 0,
      leaving: false,
      item,
    }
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
      const spot = podAt(i, gap)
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
    lineUp()
    // Captions follow the newest facts.
    for (const p of corner.plants) {
      const g = grown.get(plantKey(p))
      if (g) g.item = { kind: 'plant', plant: p }
    }
  }

  function lineUp() {
    corner.pods.forEach((p, i) => {
      const g = grown.get(podKey(p))
      if (g) g.to = podAt(i, gap)
    })
  }

  function away(g: Grown) {
    g.holder.removeFromParent()
    g.mesh.dispose()
    g.rings.root.removeFromParent()
    g.rings.dispose()
  }

  function drop(key: string) {
    const g = grown.get(key)
    if (!g) return
    away(g)
    grown.delete(key)
  }

  /** Whatever was in the air is put away. */
  function letGo() {
    carried?.mesh.root.removeFromParent()
    carried?.mesh.dispose()
    carried = null
    if (pulled) away(pulled.g)
    pulled = null
    gap = false
  }

  /** Puts a pod's stem in a hand at `h` (world), leaning `lean` to the right, and says where its foot is then. */
  function footFrom(h: THREE.Vector3, mesh: LotusMesh, lean: number, out: THREE.Vector3) {
    root.worldToLocal(out.copy(h))
    out.x -= Math.sin(lean) * mesh.height * GRIP
    out.y -= Math.cos(lean) * mesh.height * GRIP
    return out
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
      letGo()
      corner = next
      sync()
    },
    get busy() {
      return carried !== null || pulled !== null
    },
    pick(step) {
      if (step.step !== 'harvest') return
      corner = { ...corner, plants: corner.plants.filter((p) => p.id !== step.plant) }
      const mesh = buildLotus(drawLotus(6, { variant: step.pod }), paints, LOTUS_PX)
      mesh.wet(DRY)
      mesh.root.visible = false
      root.add(mesh.root)
      carried = { mesh, t: 0, down: null, held: new THREE.Vector3() }
      sync()
    },
    makeRoom() {
      const full = corner.pods.length >= CORNER_PODS
      if (full) {
        const oldest = corner.pods[corner.pods.length - 1]
        corner = { ...corner, pods: corner.pods.slice(0, -1) }
        const g = grown.get(podKey(oldest))
        if (g) {
          grown.delete(podKey(oldest))
          pulled = { g, t: 0, from: g.holder.position.clone() }
        }
      } else {
        gap = true
        lineUp()
      }
      return full
    },
    plant() {
      if (carried) carried.down = 0
    },
    hands(hold, reach, belly) {
      if (carried) {
        const { mesh } = carried
        mesh.root.visible = true
        // Shaken twice, for the seeds, and then only carried.
        const shake = 0.3 * Math.sin(carried.t * 22) * Math.max(0, 1 - carried.t / 0.9)
        mesh.pose(-shake * 0.6, shake)
        // It lets go from where it is: the arm comes down without the pod.
        if (carried.down === null) carried.held.copy(hold)
        footFrom(carried.held, mesh, 0.12 + shake * 0.5, mesh.root.position)
        mesh.root.rotation.z = -(0.12 + shake * 0.5)
        if (carried.down !== null) {
          const k = Math.min(1, carried.down / PLANT_FOR)
          const s = k * k * (3 - 2 * k)
          const spot = podAt(0, false)
          waterAt(spot.u, spot.v, grip)
          // Over, and down into the mud from a little above.
          grip.y += 16 * (1 - s)
          mesh.root.position.lerp(grip, s)
          mesh.root.rotation.z *= 1 - s
          // It goes in behind the leaf, so it is not wet until it is there.
          if (k > 0.8) mesh.wet(DIP)
        }
      }
      if (pulled) {
        const { g, t, from } = pulled
        const { rise, hand, pouch, size } = pullAt(t)
        const lean = -0.5 * hand
        g.mesh.wet(hand > 0 ? DRY : DIP - Math.max(0, rise))
        const p = g.holder.position.copy(from)
        p.y += rise
        g.holder.rotation.z = -lean
        g.holder.scale.setScalar(size)
        if (hand > 0) p.lerp(footFrom(reach, g.mesh, lean, grip), hand)
        // Up and over on the way, rather than through the leaf.
        p.y += 14 * Math.sin(Math.PI * hand) * (1 - pouch)
        if (pouch > 0) p.lerp(root.worldToLocal(grip.copy(belly)), pouch)
      }
    },
    play(step, time) {
      const before = plantGrown(step.plant)
      const planted = carried !== null && carried.down !== null
      if (step.step === 'harvest') letGo()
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
      // Out of the hand and into the mud at its full size: it only settles.
      if (step.step === 'harvest' && planted && !calm) {
        const g = grown.get(podKey({ id: step.pod, at: time, seeds: step.seeds }))
        if (g) {
          g.pop = 0.92
          g.popV = -1.5
          g.sway.bendV += 1.2
        }
      }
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
      const on = best
      return () => {
        if (grown.get(on.key) !== on) return null
        headOf(on, at)
        return { x: at.x, y: at.y }
      }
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
      wind.advance(now, quiet)
      const t = now
      if (carried) {
        carried.t += dt
        if (carried.down !== null) carried.down += dt
      }
      if (pulled) {
        pulled.t += dt
        pulled.g.rings.root.scale.setScalar(Math.max(0.001, 1 - pulled.t / PULL.hand))
        if (!gap && pulled.t >= SLIDE_AT) {
          gap = true
          lineUp()
        }
        if (pulled.t >= PULL.end) {
          away(pulled.g)
          pulled = null
        }
      }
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
        if (g.spot !== g.to) {
          const k = calm ? 1 : 1 - Math.exp(-7 * dt)
          g.spot = { u: g.spot.u + (g.to.u - g.spot.u) * k, v: g.spot.v + (g.to.v - g.spot.v) * k }
          if (Math.abs(g.to.u - g.spot.u) < 0.05) g.spot = g.to
        }
        // It grows up out of the water, so it scales from its root.
        g.holder.scale.set(1 + (g.pop - 1) * 0.35, Math.max(0.001, g.pop), 1)
        waterAt(g.spot.u, g.spot.v, g.holder.position)
        g.rings.root.position.copy(g.holder.position)
        // Under the leaf, whose rim tips as far as this behind the water's plane.
        g.rings.root.position.z -= 24
        g.rings.root.scale.setScalar(Math.max(0.001, Math.min(1, g.pop)))
        if (calm) {
          // Still water: the rim round the stem, and nothing shed from it.
          g.mesh.pose(0, 0)
          g.mesh.wet(DIP)
          g.rings.draw(g.wake.rings())
          continue
        }
        // The water stands where it stands now; the stem gives way a moment after.
        const level = pad.flow(g.spot.u, g.spot.v, 0).rise
        g.rings.root.position.y += level
        g.mesh.wet(level + DIP)
        const water = ride(pad.flow(g.spot.u, g.spot.v, g.late).current)
        g.holder.position.x += water.x
        g.holder.rotation.z = water.turn
        g.holder.getWorldPosition(at)
        swayStep(g.sway, wind.at(at.x - pad.x, t), dt, 0, water.lean)
        g.mesh.pose(g.sway.bend, g.sway.head, g.sway.flip)
        g.wake.step(dt, water.x, 0.5 * g.sway.bend * g.mesh.height)
        g.rings.draw(g.wake.rings())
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
        g.mesh.extent(box)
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
      letGo()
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
