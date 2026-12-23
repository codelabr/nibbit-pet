import * as THREE from 'three'
import { GROUND_PX } from '../pet/geometry'
import { bounds } from '../pet/ink'
import { buildLotus, type LotusMesh, lotusPaints, type LotusPaints, type Pieces, piecesOf } from '../pet/lotus'
import type { PetColors } from '../pet/model'
import { step as swayStep, type Sway, swayOf } from '../pet/sway'
import { drift, push as pushLeaf, settled, type Tether, tether, toSegment } from '../pet/touch'
import type { Wind } from '../pet/wind'
import { drawFarYear, drawFloats, FLOAT_MARKS, FORE, growClump } from './clumpArt'
import { type Clump, clumpKey, clumpYear, type Own, ownKey } from './data'
import { SLANT, type Stroke } from './hand'
import { type Band, clearOfLeaf, placeIn, tiers } from './tiers'
import { mix, type Season } from './weather'

/**
 * The months' clumps, laid out by year (`tiers.ts`): this year and last as
 * plants that sway, every year before that as one flat strip each, hazed
 * towards the water's colour by how far off it is.
 *
 * A clump keeps its key for ever (`clumpKey`), so a new pond — a sowing, a
 * frame of the rewind — only builds what is new and drops what has gone. The
 * month's own clump is built again when it has grown.
 */

/** Pixels per drawing unit for a clump in the near water. */
export const CLUMP_PX = 1.45
const GROW_S = 1.5
/** Where on the way up a clump that has only grown a little starts: a swell, not a sprouting. */
const SWELL = 0.3
const MOVE_S = 2.8

const idOf = (o: Own) => (o.kind === 'plant' ? `plant${o.plant.id}` : `pod${o.pod.id}`)
/** Room about a flower's head that still counts as pointing at it, px. */
const HEAD_ROOM = 8

interface Live {
  key: string
  clump: Clump
  year: number
  group: THREE.Group
  floats: LotusMesh
  /** The floating leaves, each on its own stalk: where it grows and how wide, px at full size. */
  leaves: { x: number; y: number; r: number; at: Tether }[]
  pieces: Pieces
  /** Some leaf is off its place. */
  adrift: boolean
  plants: { mesh: LotusMesh; sway: Sway; holder: THREE.Group; tilt: number; own?: Own }[]
  /** What of it is there to point at, px at full size from where it stands: a clump coming up may be one leaf off to a side. */
  box: { x0: number; x1: number; top: number }
  from: { x: number; y: number; s: number }
  to: { x: number; y: number; s: number }
  /** 0..1 of the way from `from` to `to`. */
  move: number
  grow: number
  phase: number
  /** It is leaving for the far bank: shrink it out, the strip takes over. */
  leaving: boolean
}

export interface ClumpHit {
  kind: 'clump' | 'year'
  clump?: Clump
  /** The flower or pod of theirs that is pointed at, in that clump. */
  own?: Own
  year: number
  /** Where a caption points, in world px. */
  x: number
  y: number
}

export interface Clumps {
  root: THREE.Group
  bands: () => Band[]
  /** The pond's clumps, laid out with `now` as this year. */
  set: (clumps: Clump[], now: number, opts?: { grow?: boolean; move?: boolean }) => void
  /** `leaf` is the home leaf's middle, from the left and from the horizon down: nothing grows over it. */
  layout: (width: number, horizon: number, leaf: { x: number; y: number }) => void
  step: (dt: number, t: number, wind: Wind) => void
  /** A hand passing over the water: plants near x lean away from it. */
  brush: (x: number, y: number, vx: number) => void
  /** A hand through the water: the floating leaves it goes over are dragged along, as far as their stalks let them. */
  drag: (s: Stroke) => void
  /** A tap: a floating leaf dips, a stalk nods. */
  tap: (x: number, y: number) => void
  hit: (x: number, y: number) => ClumpHit | null
  /**
   * A click as a spot in `year`'s band, 0..1 each way — for sowing — or null
   * when it is outside that band. December's seeds, sown in January, belong
   * to last year and grow in last year's band, so that is where they are
   * aimed. A year with no band yet is sown in the near water's.
   */
  sowAt: (x: number, y: number, year: number) => { x: number; y: number } | null
  setColors: (colors: PetColors, water: string) => void
  setSeason: (season: Season) => void
  busy: () => boolean
  dispose: () => void
}

export function createClumps(paints: LotusPaints, startColors: PetColors, water: string, calm: boolean): Clumps {
  const root = new THREE.Group()
  const live = new Map<string, Live>()
  let width = 1
  let horizon = 1
  let leaf = { x: -9999, y: 0 }
  let now = new Date().getFullYear()
  let all: Clump[] = []
  let bands: Band[] = []
  let season: Season | undefined
  let colors: PetColors = startColors
  let waterColor = water
  /** The far years, one strip each, with paints of their own for the haze. */
  let far: { year: number; mesh: LotusMesh; paints: LotusPaints; alpha: number }[] = []
  let farDirty = false
  const head = new THREE.Box3()

  const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2)
  const back = (u: number) => {
    const c = 1.5
    return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2
  }

  function hazed(alpha: number): PetColors {
    const out = { ...colors }
    for (const k of Object.keys(out) as (keyof PetColors)[]) out[k] = mix(colors[k], waterColor, 1 - alpha)
    return out
  }

  function place(c: Clump, band: Band) {
    const p = placeIn(band, c.x, c.y, width, horizon)
    // Only the frog's own choice is moved: a Tết seed grows where it was put.
    const x = band.tier === 'near' && c.month ? clearOfLeaf(p, leaf, width) : p.x
    return { x, y: horizon - p.y, s: p.scale }
  }

  function build(c: Clump, year: number): Live {
    const parts = growClump(c.shape, { seeds: c.seeds, tet: c.tet !== undefined, season, grown: c.grown, own: c.own })
    const group = new THREE.Group()
    const floats = buildLotus(drawFloats(parts), paints, CLUMP_PX)
    floats.root.position.set(-floats.head.position.x, -floats.head.position.y, 0)
    group.add(floats.root)
    const plants: Live['plants'] = []
    const standing = parts.filter((p) => p.kind !== 'float')
    standing.forEach((p, i) => {
      const mesh = buildLotus(p.drawing, paints, CLUMP_PX * p.scale)
      const holder = new THREE.Group()
      holder.position.set(p.x * CLUMP_PX, -p.dy * FORE * CLUMP_PX, -3 - i * 0.8)
      holder.rotation.z = (-p.tilt * Math.PI) / 180
      holder.add(mesh.root)
      group.add(holder)
      plants.push({ mesh, holder, tilt: p.tilt, own: p.own === undefined ? undefined : c.own?.[p.own], sway: swayOf(p.body, mesh.height * CLUMP_PX, (c.shape % 97) / 97) })
    })
    // The floating leaves over the stems' feet: a stalk comes up from among
    // the leaves, not from on top of them.
    floats.root.position.z = 1
    root.add(group)
    const leaves = parts.flatMap((p) => (p.leaf ? [{ x: p.x * CLUMP_PX, y: -p.dy * FORE * CLUMP_PX, r: p.leaf.rx * CLUMP_PX, at: tether() }] : []))
    const box = { x0: Infinity, x1: -Infinity, top: 16 }
    for (const p of parts) {
      const b = bounds(p.drawing.marks)
      box.x0 = Math.min(box.x0, (p.x + b.x0 * p.scale) * CLUMP_PX)
      box.x1 = Math.max(box.x1, (p.x + b.x1 * p.scale) * CLUMP_PX)
      box.top = Math.max(box.top, (-b.y0 * p.scale - p.dy * FORE) * CLUMP_PX)
    }
    return {
      key: clumpKey(c),
      clump: c,
      year,
      group,
      floats,
      leaves,
      pieces: piecesOf(floats, FLOAT_MARKS),
      adrift: false,
      plants,
      box,
      from: { x: 0, y: 0, s: 1 },
      to: { x: 0, y: 0, s: 1 },
      move: 1,
      grow: 1,
      phase: (c.shape % 628) / 100,
      leaving: false,
    }
  }

  function drop(l: Live) {
    l.floats.dispose()
    for (const p of l.plants) p.mesh.dispose()
    root.remove(l.group)
    live.delete(l.key)
  }

  function rebuildFar() {
    for (const f of far) {
      f.mesh.dispose()
      root.remove(f.mesh.root)
      f.paints.dispose()
    }
    far = []
    for (const band of bands) {
      if (band.tier !== 'far') continue
      const mine = all.filter((c) => clumpYear(c) === band.year)
      if (!mine.length) continue
      const at = mine.map((c) => {
        const p = placeIn(band, c.x, c.y, width, horizon)
        return { x: p.x, y: p.y - band.top, s: p.scale * 3, shape: c.shape }
      })
      const own = lotusPaints(hazed(band.alpha), { fog: false })
      const mesh = buildLotus(drawFarYear(at), own, 1)
      // Drawn y down from the band's top; the world is y up from the ground.
      mesh.root.position.set(-mesh.head.position.x, horizon - band.top - mesh.head.position.y, -900 + band.bottom * 0.5)
      root.add(mesh.root)
      far.push({ year: band.year, mesh, paints: own, alpha: band.alpha })
    }
    farDirty = false
  }

  function arrange(move: boolean) {
    for (const l of live.values()) {
      const band = bands.find((b) => b.year === l.year)
      if (!band || band.tier === 'far') {
        if (move && band) {
          // Off to the far bank: it shrinks into its strip as it goes.
          const p = place(l.clump, band)
          l.from = currentOf(l)
          l.to = { ...p, s: p.s * 0.4 }
          l.move = 0
          l.leaving = true
        } else drop(l)
        continue
      }
      const p = place(l.clump, band)
      if (move) {
        l.from = currentOf(l)
        l.to = p
        l.move = 0
      } else {
        l.from = p
        l.to = p
        l.move = 1
      }
    }
  }

  function currentOf(l: Live) {
    const u = ease(Math.min(1, l.move))
    return {
      x: l.from.x + (l.to.x - l.from.x) * u,
      y: l.from.y + (l.to.y - l.from.y) * u,
      s: l.from.s + (l.to.s - l.from.s) * u,
    }
  }

  function apply(l: Live) {
    const p = currentOf(l)
    const g = l.grow >= 1 ? 1 : Math.max(0.001, back(Math.min(1, l.grow)))
    l.group.position.set(p.x, p.y, -800 + (horizon - p.y) * 0.8)
    l.group.scale.setScalar(p.s * g)
  }

  return {
    root,
    bands: () => bands,
    set(clumps, year, opts = {}) {
      all = clumps
      now = year
      const years = clumps.map(clumpYear).filter((y): y is number => y !== null)
      bands = tiers(years, now, horizon)
      const wanted = new Set<string>()
      for (const c of clumps) {
        const y = clumpYear(c)
        if (y === null || y > now) continue
        const band = bands.find((b) => b.year === y)
        if (!band || band.tier === 'far') continue
        const key = clumpKey(c)
        wanted.add(key)
        const was = live.get(key)
        if (was && was.clump.seeds === c.seeds && was.clump.grown === c.grown && ownKey(was.clump) === ownKey(c)) {
          // The same flowers, with the newest facts about them.
          was.clump = c
          for (const p of was.plants) p.own = c.own?.find((o) => p.own && idOf(o) === idOf(p.own))
          continue
        }
        const l = build(c, y)
        const p = place(c, band)
        l.from = p
        l.to = p
        if (was) {
          Object.assign(l, { from: was.from, to: was.to, move: was.move, leaving: was.leaving })
          drop(was)
        }
        if (opts.grow) l.grow = was ? SWELL : 0
        live.set(key, l)
        apply(l)
      }
      for (const l of [...live.values()]) {
        if (!wanted.has(l.key) && !(opts.move && clumps.some((c) => clumpKey(c) === l.key))) drop(l)
      }
      arrange(!!opts.move && !calm)
      if (opts.move && !calm) farDirty = true
      else rebuildFar()
    },
    layout(w, hz, at) {
      leaf = at
      width = w
      horizon = hz
      const years = all.map(clumpYear).filter((y): y is number => y !== null)
      bands = tiers(years, now, horizon)
      arrange(false)
      for (const l of live.values()) apply(l)
      rebuildFar()
    },
    step(dt, t, wind) {
      for (const l of [...live.values()]) {
        if (l.grow < 1) l.grow = calm ? 1 : Math.min(1, l.grow + dt / GROW_S)
        if (l.move < 1) {
          l.move = Math.min(1, l.move + dt / MOVE_S)
          if (l.move >= 1 && l.leaving) {
            drop(l)
            continue
          }
        }
        apply(l)
        if (calm) continue
        // The leaves ride the water; the stalks take the wind where they stand.
        l.floats.root.position.y = -l.floats.head.position.y + 0.6 * Math.sin(t * 1.4 + l.phase)
        if (l.adrift) {
          l.adrift = false
          l.leaves.forEach((f, i) => {
            if (settled(f.at)) {
              if (f.at.dx || f.at.dy || f.at.dip) Object.assign(f.at, tether())
            } else {
              // Half the leaf, and no further: the stalk holds it.
              drift(f.at, dt, f.r / 2)
              l.adrift = true
            }
            l.pieces.move(i, f.at.dx, f.at.dy * SLANT - f.at.dip)
          })
        }
        const w = wind.at(l.group.position.x, t)
        for (const p of l.plants) {
          swayStep(p.sway, w, dt)
          p.mesh.pose(p.sway.bend, p.sway.head, p.sway.flip)
        }
      }
      if (farDirty && ![...live.values()].some((l) => l.move < 1)) rebuildFar()
    },
    brush(x, y, vx) {
      if (calm) return
      for (const l of live.values()) {
        const dx = x - l.group.position.x
        const reach = 70 * l.group.scale.x
        if (Math.abs(dx) > reach || y < l.group.position.y - 10 || y > l.group.position.y + 110 * l.group.scale.x) continue
        const f = (1 - Math.abs(dx) / reach) * Math.max(-1, Math.min(1, vx / 900))
        for (const p of l.plants) p.sway.bendV += f * 0.9
      }
    },
    drag(stroke) {
      if (calm) return
      const { a, b, vx, vy } = stroke
      for (const l of live.values()) {
        const s = l.group.scale.x
        const gx = l.group.position.x
        const gy = l.group.position.y
        const wide = 110 * s
        if (Math.max(a.x, b.x) < gx - wide || Math.min(a.x, b.x) > gx + wide) continue
        if (Math.max(a.y, b.y) < gy - 40 * s || Math.min(a.y, b.y) > gy + 30 * s) continue
        for (const f of l.leaves) {
          // On the water's plane, where a leaf is round and its edge is `r` away.
          const x = gx + (f.x + f.at.dx) * s
          const y = (gy + f.y * s) / SLANT + f.at.dy * s
          const d = toSegment(x, y, a.x, a.y / SLANT, b.x, b.y / SLANT)
          const reach = 1 - Math.max(0, d - f.r * s * 0.5) / (f.r * s * 0.5 + 10)
          if (reach <= 0) continue
          pushLeaf(f.at, vx / s, vy / SLANT / s, reach)
          l.adrift = true
        }
      }
    },
    tap(x, y) {
      if (calm) return
      for (const l of live.values()) {
        const s = l.group.scale.x
        const gx = l.group.position.x
        const gy = l.group.position.y
        for (const f of l.leaves) {
          const d = Math.hypot(x - gx - (f.x + f.at.dx) * s, (y - gy - f.y * s) / SLANT)
          if (d > f.r * s) continue
          f.at.dipV += 34
          l.adrift = true
        }
        if (Math.abs(x - gx) > 62 * s || y < gy || y > gy + 105 * s) continue
        for (const p of l.plants) {
          const px = gx + p.holder.position.x * s
          const near = 1 - Math.abs(x - px) / (26 * s)
          // Flicked: the head goes down and away from the finger.
          if (near > 0) p.sway.headV += (px >= x ? 1 : -1) * near * 2.2
        }
      }
    },
    hit(x, y) {
      let best: { l: Live; z: number } | null = null
      for (const l of live.values()) {
        if (l.leaving) continue
        const s = l.group.scale.x
        const gx = l.group.position.x
        const gy = l.group.position.y
        if (x > gx + l.box.x0 * s && x < gx + l.box.x1 * s && y > gy - 22 * s && y < gy + (l.box.top + 6) * s) {
          if (!best || l.group.position.z > best.z) best = { l, z: l.group.position.z }
        }
      }
      if (best) {
        const { l } = best
        const s = l.group.scale.x
        // One of theirs, if the pointer is on its head or the top of its stem:
        // where two overlap, the one whose middle is nearer.
        let own: { is: Own; far: number; x: number; y: number } | null = null
        for (const p of l.plants) {
          if (!p.own) continue
          head.setFromObject(p.mesh.head, true)
          if (x < head.min.x - HEAD_ROOM || x > head.max.x + HEAD_ROOM || y < head.min.y - 12 * s || y > head.max.y + HEAD_ROOM) continue
          const mx = (head.min.x + head.max.x) / 2
          const far = Math.hypot(x - mx, y - (head.min.y + head.max.y) / 2)
          if (!own || far < own.far) own = { is: p.own, far, x: mx, y: head.max.y + 4 }
        }
        if (own) return { kind: 'clump', clump: l.clump, own: own.is, year: l.year, x: own.x, y: own.y }
        const mid = (l.box.x0 + l.box.x1) / 2
        return { kind: 'clump', clump: l.clump, year: l.year, x: l.group.position.x + mid * s, y: l.group.position.y + l.box.top * s }
      }
      const depth = horizon - y
      const band = bands.find((b) => b.tier === 'far' && depth >= b.top && depth < b.bottom)
      if (band && far.some((f) => f.year === band.year)) return { kind: 'year', year: band.year, x, y: horizon - band.top }
      return null
    },
    sowAt(x, y, year) {
      const near = bands.find((b) => b.year === year && b.tier !== 'far') ?? bands.find((b) => b.tier === 'near')
      if (!near) return null
      // Anywhere on the water will do, and lands at the nearest point of that
      // year's band: the band is not drawn, so a click just outside it that
      // did nothing would read as a broken pond.
      const raw = horizon - y
      if (raw < 0 || raw > horizon + GROUND_PX) return null
      const depth = Math.min(near.bottom, Math.max(near.top, raw))
      const margin = near.tier === 'near' ? 90 : 60
      const u = (x - margin) / (width - 2 * margin)
      const v = ((depth - near.top) / (near.bottom - near.top) - 0.15) / 0.75
      return { x: Math.min(1, Math.max(0, u)), y: Math.min(1, Math.max(0, v)) }
    },
    setColors(c, water) {
      colors = c
      waterColor = water
      for (const f of far) f.paints.setColors(hazed(f.alpha))
    },
    setSeason(s) {
      season = s
    },
    busy: () => [...live.values()].some((l) => l.move < 1 || l.grow < 1),
    dispose() {
      for (const l of [...live.values()]) drop(l)
      for (const f of far) {
        f.mesh.dispose()
        f.paints.dispose()
      }
      far = []
    },
  }
}

