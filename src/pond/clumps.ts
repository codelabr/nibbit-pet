import * as THREE from 'three'
import { GROUND_PX } from '../pet/geometry'
import { boxOf, buildLotus, type LotusMesh, type LotusPaints, type Pieces, piecesIn } from '../pet/lotus'
import { step as swayStep, type Sway, swayOf } from '../pet/sway'
import { drift, push as pushLeaf, settled, type Tether, tether, toSegment } from '../pet/touch'
import { meshRuns, type Run } from '../pet/paint/sprites'
import type { Wind } from '../pet/wind'
import { drawFloats, FORE, growClump } from './clumpArt'
import { type Clump, clumpKey, clumpYear, type Own, ownKey } from './data'
import { buildFarYear, type FarYear, flattenClump } from './farYear'
import { metreAt } from './far'
import { SLANT, type Stroke } from './hand'
import { Rock, type Sea } from './rock'
import type { Solid } from './skip'
import { rightOfPath } from './stepping'
import { livesAt } from './depth'
import { clearOfLanding } from './landing'
import { type Band, clearOfLeaf, NEAR_MARGIN, placeIn, tiers } from './tiers'
import type { Season } from './weather'

/**
 * The months' clumps, laid out by year (`tiers.ts`): this year and last as
 * plants that sway, every year before that as one still picture each
 * (`farYear.ts`). All of it stands at its own depth, and the scene's haze does
 * the rest.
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
/** How hard a leaf slides down the side of a wave, px a second squared on a slope of one. */
const SLIDE = 900

const idOf = (o: Own) => (o.kind === 'plant' ? `plant${o.plant.id}` : `pod${o.pod.id}`)
/** Room about a flower's head that still counts as pointing at it, px. */
const HEAD_ROOM = 8

interface Live {
  key: string
  clump: Clump
  year: number
  group: THREE.Group
  floats: LotusMesh
  /** What the water shows of it. */
  mirror: THREE.Group
  /** The floating leaves, each on its own stalk: where it grows and how wide, px at full size. */
  leaves: { x: number; y: number; r: number; at: Tether; rock: Rock }[]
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
  /** It is leaving for the far bank: once there, it is part of its year's picture. */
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
  /** Where each of them stands and how wide it is, px, for whoever wants to go round. */
  spots: () => { x: number; y: number; r: number }[]
  /** The pond's clumps, laid out with `now` as this year. */
  set: (clumps: Clump[], now: number, opts?: { grow?: boolean; move?: boolean }) => void
  /** `leaf` is the home leaf's middle, from the left and from the horizon down: nothing grows over it. */
  layout: (width: number, horizon: number, leaf: { x: number; y: number }) => void
  step: (dt: number, t: number, wind: Wind, sea: Sea) => void
  /** The floating leaves and the stems, for a thrown stone to run into. */
  solids: () => Solid[]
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
  setSeason: (season: Season) => void
  /** Whether the water shows them upside down. */
  setMirror: (on: boolean) => void
  busy: () => boolean
  dispose: () => void
}

export function createClumps(paints: LotusPaints, calm: boolean): Clumps {
  const root = new THREE.Group()
  const live = new Map<string, Live>()
  let width = 1
  let horizon = 1
  let leaf = { x: -9999, y: 0 }
  let now = new Date().getFullYear()
  let all: Clump[] = []
  let bands: Band[] = []
  let season: Season | undefined
  let mirrors = true
  const far = new Map<number, FarYear>()
  /** 0..1 of the far years' way to where they are going. */
  let farMove = 1
  const head = new THREE.Box3()

  const bandsKey = () => bands.map((b) => `${b.year}:${b.top}`).join()
  const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2)
  const back = (u: number) => {
    const c = 1.5
    return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2
  }

  function place(c: Clump, band: Band) {
    const p = placeIn(band, c.x, c.y, width, horizon)
    // Only the frog's own choice is moved: a Tết seed grows where it was put.
    if (band.tier !== 'near' || !c.month) return { x: p.x, y: horizon - p.y, s: p.scale }
    const x = clearOfLeaf({ ...p, x: rightOfPath(p.x, p.y / Math.max(1, horizon), width, NEAR_MARGIN) }, leaf, width)
    const y = clearOfLanding(x, horizon - p.y, width, horizon - placeIn(band, 0, 0, width, horizon).y)
    return { x, y, s: livesAt(1 - y / Math.max(1, horizon)) }
  }

  const partsOf = (c: Clump) => growClump(c.shape, { seeds: c.seeds, tet: c.tet !== undefined, season, grown: c.grown, own: c.own })

  function build(c: Clump, year: number): Live {
    const parts = partsOf(c)
    const group = new THREE.Group()
    const floats = buildLotus(drawFloats(parts), paints, CLUMP_PX)
    floats.root.position.set(-floats.head.position.x, -floats.head.position.y, 0)
    group.add(floats.root)
    const plants: Live['plants'] = []
    const standing = parts.filter((p) => p.kind !== 'float')
    standing.forEach((p, i) => {
      const mesh = buildLotus(p.drawing, paints, CLUMP_PX * p.scale)
      const holder = new THREE.Group()
      holder.position.set(p.x * CLUMP_PX, -p.dy * FORE * CLUMP_PX, -3 - (standing.length - 1 - i) * 0.8)
      holder.rotation.z = (-p.tilt * Math.PI) / 180
      holder.add(mesh.root)
      group.add(holder)
      plants.push({ mesh, holder, tilt: p.tilt, own: p.own === undefined ? undefined : c.own?.[p.own], sway: swayOf(p.body, mesh.height * CLUMP_PX, (c.shape % 97) / 97) })
    })
    // The floating leaves over the stems' feet: a stalk comes up from among
    // the leaves, not from on top of them.
    floats.root.position.z = 1
    // In the water, under all of it: one still picture, that leans with the plants.
    const runs: Run[] = []
    flattenClump(parts, paints.album, CLUMP_PX, runs, true)
    const mirror = new THREE.Group()
    for (const m of meshRuns(runs, paints.album, 'mirror')) {
      m.scale.set(CLUMP_PX, CLUMP_PX, 1)
      mirror.add(m)
    }
    mirror.position.z = -14
    mirror.visible = mirrors
    group.add(mirror)
    root.add(group)
    const leaves = parts.flatMap((p) => (p.leaf ? [{ x: p.x * CLUMP_PX, y: -p.dy * FORE * CLUMP_PX, r: p.leaf.rx * CLUMP_PX, at: tether(), rock: new Rock() }] : []))
    const box = { x0: Infinity, x1: -Infinity, top: 16 }
    for (const p of parts) {
      const b = boxOf(p.drawing)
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
      mirror,
      leaves,
      pieces: piecesIn(floats.base.children),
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
    for (const m of l.mirror.children) (m as THREE.Mesh).geometry.dispose()
    root.remove(l.group)
    live.delete(l.key)
  }

  const depthAt = (y: number) => -800 + (horizon - y) * 0.8

  /**
   * The far years as the bands have them now; `glide` to have them go there.
   * A year still on its way out as plants is not built until they are there.
   */
  function layFar(glide: boolean) {
    const wanted = new Set<number>()
    let gliding = false
    for (const band of bands) {
      if (band.tier !== 'far') continue
      const mine = all.filter((c) => clumpYear(c) === band.year)
      if (!mine.length || [...live.values()].some((l) => l.year === band.year && l.leaving)) continue
      wanted.add(band.year)
      const at = mine.map((c) => ({ c, at: place(c, band) })).sort((a, b) => b.at.y - a.at.y)
      const made = `${season} ${at.map(({ c }) => `${clumpKey(c)}/${c.seeds}/${c.grown ?? ''}/${ownKey(c)}`).join(' ')}`
      let f = far.get(band.year)
      const was = f
      if (f?.made !== made) {
        if (f) dropFar(f)
        f = buildFarYear(band.year, made, at.map(({ c }) => partsOf(c)), paints.album, CLUMP_PX, band.scale)
        far.set(band.year, f)
        root.add(f.root)
      }
      f!.aim(at.map((a) => ({ ...a.at, z: depthAt(a.at.y) })), glide && f === was)
      if (glide && f === was) gliding = true
    }
    for (const f of [...far.values()]) if (!wanted.has(f.year)) dropFar(f)
    farMove = gliding ? 0 : 1
  }

  function dropFar(f: FarYear) {
    f.dispose()
    root.remove(f.root)
    far.delete(f.year)
  }

  function arrange(move: boolean) {
    for (const l of [...live.values()]) {
      const band = bands.find((b) => b.year === l.year)
      if (!band) {
        drop(l)
        continue
      }
      // The month after a new year began, and the pond is still moving over.
      const going = l.move < 1
      const p = place(l.clump, band)
      if (going && !move && p.x === l.to.x && p.y === l.to.y) continue
      if (band.tier === 'far') {
        if (!move) {
          drop(l)
          continue
        }
        l.leaving = true
      }
      l.from = move ? currentOf(l) : p
      l.to = p
      l.move = move ? 0 : 1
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
    l.group.position.set(p.x, p.y, depthAt(p.y))
    l.group.scale.setScalar(p.s * g)
  }

  return {
    root,
    bands: () => bands,
    spots: () =>
      all.flatMap((c) => {
        const band = bands.find((b) => b.year === clumpYear(c))
        if (!band) return []
        const { x, y, s } = place(c, band)
        return [{ x, y, r: 100 * s }]
      }),
    solids() {
      const out: Solid[] = []
      for (const l of live.values()) {
        const s = l.group.scale.x
        const gx = l.group.position.x
        const gy = l.group.position.y
        for (const f of l.leaves)
          out.push({
            id: f,
            x: gx + (f.x + f.at.dx) * s,
            y: gy + (f.y + f.at.dy * SLANT) * s,
            rx: f.r * s,
            ry: f.r * s * SLANT,
            top: 2 * s,
            kind: 'leaf',
            sound: 'leaf',
            keep: 0.6,
            hit({ hard, vx, vo, y }) {
              if (calm) return
              const metre = metreAt(1 - y / horizon) / s
              f.at.dipV += 24 + 50 * hard
              pushLeaf(f.at, vx * metre, vo * metre, 0.8)
              l.adrift = true
            },
          })
        for (const p of l.plants)
          out.push({
            id: p,
            x: gx + p.holder.position.x * s,
            y: gy + p.holder.position.y * s,
            rx: Math.max(3, 6 * s),
            ry: Math.max(2, 4 * s),
            top: 70 * s,
            kind: 'stalks',
            sound: 'leaf',
            keep: 0.72,
            hit({ hard, vx }) {
              if (calm) return
              p.sway.bendV += Math.sign(vx || 1) * (0.5 + 1.1 * hard)
              p.sway.headV += Math.sign(vx || 1) * (0.6 + 1.6 * hard)
            },
          })
      }
      return out
    },
    set(clumps, year, opts = {}) {
      all = clumps
      now = year
      const was = bandsKey()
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
        const old = live.get(key)
        if (old && old.clump.seeds === c.seeds && old.clump.grown === c.grown && ownKey(old.clump) === ownKey(c)) {
          // The same flowers, with the newest facts about them.
          old.clump = c
          for (const p of old.plants) p.own = c.own?.find((o) => p.own && idOf(o) === idOf(p.own))
          continue
        }
        const l = build(c, y)
        const p = place(c, band)
        l.from = p
        l.to = p
        if (old) {
          Object.assign(l, { from: old.from, to: old.to, move: old.move, leaving: old.leaving })
          drop(old)
        }
        if (opts.grow) l.grow = old ? SWELL : 0
        live.set(key, l)
        apply(l)
      }
      const going = (l: Live) => (opts.move || (l.leaving && l.move < 1)) && clumps.some((c) => clumpKey(c) === l.key)
      for (const l of [...live.values()]) if (!wanted.has(l.key) && !going(l)) drop(l)
      const move = !!opts.move && !calm
      // Between two frames of the rewind nothing far off has changed, and what was on its way still is.
      const underway = farMove < 1 && !move && was === bandsKey()
      arrange(move)
      if (!underway) layFar(move)
    },
    layout(w, hz, at) {
      leaf = at
      width = w
      horizon = hz
      const years = all.map(clumpYear).filter((y): y is number => y !== null)
      bands = tiers(years, now, horizon)
      for (const l of live.values()) l.move = 1
      arrange(false)
      for (const l of live.values()) apply(l)
      layFar(false)
    },
    step(dt, t, wind, sea) {
      let arrived = false
      for (const l of [...live.values()]) {
        if (l.grow < 1) l.grow = calm ? 1 : Math.min(1, l.grow + dt / GROW_S)
        if (l.move < 1) {
          l.move = Math.min(1, l.move + dt / MOVE_S)
          if (l.move >= 1 && l.leaving) {
            arrived = true
            continue
          }
        }
        apply(l)
        if (calm) continue
        // The leaves ride the water; the stalks take the wind where they stand.
        l.floats.root.position.y = -l.floats.head.position.y + 0.6 * Math.sin(t * 1.4 + l.phase)
        if (l.adrift || sea.moving) {
          l.adrift = false
          const { x: gx, y: gy } = l.group.position
          const s = l.group.scale.x
          l.leaves.forEach((f, i) => {
            if (settled(f.at)) {
              if (f.at.dx || f.at.dy || f.at.dip) Object.assign(f.at, tether())
            } else {
              // Half the leaf, and no further: the stalk holds it.
              drift(f.at, dt, f.r / 2)
              l.adrift = true
            }
            // Its middle over the wave, each side of it as high as the water is there.
            const { rock } = f
            rock.step(dt, sea, gx + (f.x + f.at.dx) * s, gy + (f.y + f.at.dy * SLANT) * s, f.r * s, SLANT, s)
            if (rock.busy) {
              l.adrift = true
              // It slides a little down whatever it lies on.
              f.at.vx -= ((rock.across / f.r) * SLIDE * dt) / s
              f.at.vy -= ((rock.along / f.r) * SLIDE * dt) / s
            }
            l.pieces.tip(i, f.at.dx, f.at.dy * SLANT - f.at.dip + rock.lift / s, rock.across / s, rock.along / s)
          })
        }
        const w = wind.at(l.group.position.x, t)
        for (const p of l.plants) {
          swayStep(p.sway, w, dt)
          p.mesh.pose(p.sway.bend, p.sway.head, p.sway.flip)
        }
        // Its far end goes the same way as theirs, and a little after.
        const lean = l.plants.length ? (0.5 * l.plants.reduce((sum, p) => sum + p.sway.bend, 0)) / l.plants.length : 0
        l.mirror.rotation.z += (lean - l.mirror.rotation.z) * Math.min(1, dt * 5)
      }
      if (farMove < 1) {
        farMove = Math.min(1, farMove + dt / MOVE_S)
        for (const f of far.values()) f.step(ease(farMove))
      }
      if (arrived) {
        for (const l of [...live.values()]) if (l.leaving && l.move >= 1) drop(l)
        layFar(false)
      }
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
          p.mesh.extent(head)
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
      if (band && far.has(band.year)) return { kind: 'year', year: band.year, x, y: horizon - band.top }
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
    setMirror(on) {
      mirrors = on
      for (const l of live.values()) l.mirror.visible = on
    },
    setSeason(s) {
      season = s
    },
    busy: () => [...live.values()].some((l) => l.move < 1 || l.grow < 1),
    dispose() {
      for (const l of [...live.values()]) drop(l)
      for (const f of [...far.values()]) dropFar(f)
    },
  }
}

