import * as THREE from 'three'
import type { LotusPaints } from '../pet/lotus'
import type { Paint } from '../pet/ink'
import { brushStrand, fall, hang, NODES, STEP, type Strand } from './strand'
import { LEAF, restAt, type StrandSpec, willowStrands } from './willowArt'

/**
 * A willow's strands, hanging and moving (`strand.ts`): every one its own rope,
 * and all of them five meshes, drawn again each frame along the ropes. A leaf
 * keeps its place down its strand and turns with it.
 */

/** Rows of the thread down a strand. */
const ROWS = 14
/** How much later the wind gets to the tip than to the bough, seconds. */
const LATE = 0.22

export interface Curtain {
  root: THREE.Group
  /** `wind` is the field where the tree is, at an x in drawing units off its middle, some seconds ago. */
  step: (dt: number, t: number, wind: (x: number, ago: number) => number) => void
  /** A hand from a to b, drawing units with y down, and its speed in them. */
  brush: (a: { x: number; y: number }, b: { x: number; y: number }, vx: number, vy: number) => void
  dispose: () => void
}

interface Sheet {
  attr: THREE.BufferAttribute
  /** For each vertex: its place on a strand, and how far across and along from there, px. */
  at: { station: number; u: number; v: number }[]
}

export function createCurtain(paints: LotusPaints, level: number, px: number): Curtain {
  const root = new THREE.Group()
  const specs = willowStrands(level)
  const ropes: Strand[] = specs.map((q) => hang(q.x, q.y, q.len))
  // Every place on a strand that something is drawn at.
  const stations: { rope: number; at: number; rest: number; flutter: number }[] = []
  const station = (rope: number, at: number, flutter = 0) =>
    stations.push({ rope, at, rest: restAt(specs[rope], at)[0] - specs[rope].x, flutter }) - 1
  const sheets: Sheet[] = []
  const geometries: THREE.BufferGeometry[] = []

  function sheet(paint: Paint, z: number, fill: (at: Sheet['at'], index: number[]) => void) {
    const at: Sheet['at'] = []
    const index: number[] = []
    fill(at, index)
    if (!at.length) return
    const xyz = new Float32Array(at.length * 3)
    for (let i = 0; i < at.length; i += 1) xyz[i * 3 + 2] = z + stations[at[i].station].rope * 0.03
    const geometry = new THREE.BufferGeometry()
    const attr = new THREE.BufferAttribute(xyz, 3)
    attr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('position', attr)
    geometry.setIndex(index)
    geometries.push(geometry)
    const mesh = new THREE.Mesh(geometry, paints.get(paint))
    mesh.frustumCulled = false
    root.add(mesh)
    sheets.push({ attr, at })
  }

  const mine = (far: boolean) => specs.map((q, i): [StrandSpec, number] => [q, i]).filter(([q]) => q.far === far)
  const thread = (far: boolean) => (at: Sheet['at'], index: number[]) => {
    for (const [, i] of mine(far)) {
      const from = at.length
      const w = (far ? 0.8 : 1.1) / 2
      for (let k = 0; k <= ROWS; k += 1) {
        const st = station(i, k / ROWS)
        at.push({ station: st, u: -w * px, v: 0 }, { station: st, u: w * px, v: 0 })
        if (k) index.push(from + k * 2 - 2, from + k * 2 - 1, from + k * 2, from + k * 2, from + k * 2 - 1, from + k * 2 + 1)
      }
    }
  }
  const onLeaf = new Map<string, number>()
  const leaves = (far: boolean, grown: number) => (at: Sheet['at'], index: number[]) => {
    for (const [q, i] of mine(far))
      q.leaves.forEach((l, k) => {
        const id = `${i}:${k}`
        const st = onLeaf.get(id) ?? station(i, l.at, 0.6 + ((i * 7 + k * 3) % 5) * 0.2)
        onLeaf.set(id, st)
        const c = Math.cos(l.turn)
        const n = Math.sin(l.turn)
        const from = at.length
        // `grown` is the outline's: the same leaf that much bigger all round.
        for (const [a, b] of LEAF) {
          const across = (a * l.size + Math.sign(a) * grown) * px
          const along = (b * l.size + (b === 0 ? -grown : b === 1 ? grown : 0)) * px
          at.push({ station: st, u: across * c + along * n, v: along * c - across * n })
        }
        for (let e = 1; e + 1 < LEAF.length; e += 1) index.push(from, from + e, from + e + 1)
      })
  }
  // Behind the wood, then in front of it; the wood's own marks are within 2 of zero.
  sheet('line', -3, thread(true))
  sheet('padVein', -2.99, leaves(true, 0))
  sheet('line', 3, thread(false))
  sheet('line', 3.01, leaves(false, 0.45))
  sheet('pad', 3.02, leaves(false, 0))

  const X = new Float32Array(stations.length)
  const Y = new Float32Array(stations.length)
  const TX = new Float32Array(stations.length)
  const TY = new Float32Array(stations.length)
  function draw(t: number, blow: number) {
    stations.forEach((s, i) => {
      const r = ropes[s.rope]
      const f = Math.min(NODES - 1.0001, s.at * (NODES - 1))
      const k = Math.floor(f)
      const u = f - k
      const a = Math.max(0, k - 1)
      const d = Math.min(NODES - 1, k + 2)
      // A smooth curve through the points (Catmull-Rom), and the way it runs.
      const curve = (p: Float64Array) => {
        const m1 = (p[k + 1] - p[a]) / (k + 1 - a)
        const m2 = (p[d] - p[k]) / (d - k)
        const c2 = 3 * (p[k + 1] - p[k]) - 2 * m1 - m2
        const c3 = m1 + m2 - 2 * (p[k + 1] - p[k])
        return [p[k] + u * (m1 + u * (c2 + u * c3)), m1 + u * (2 * c2 + 3 * u * c3)]
      }
      const [x, dx] = curve(r.x)
      const [y, dy] = curve(r.y)
      // A leaf shivers on its stalk, more in more wind.
      const shake = s.flutter ? Math.sin(t * (4 + s.flutter) + i * 1.7) * Math.min(0.3, 0.03 + blow * 2) : 0
      const way = Math.atan2(dx, dy) + shake
      X[i] = (x + s.rest) * px
      Y[i] = -y * px
      TX[i] = Math.sin(way)
      TY[i] = -Math.cos(way)
    })
    for (const { attr, at } of sheets) {
      const out = attr.array as Float32Array
      for (let i = 0; i < at.length; i += 1) {
        const { station: s, u, v } = at[i]
        out[i * 3] = X[s] + TX[s] * v - TY[s] * u
        out[i * 3 + 1] = Y[s] + TY[s] * v + TX[s] * u
      }
      attr.needsUpdate = true
    }
  }
  draw(0, 0)

  let owed = 0
  return {
    root,
    step(dt, t, wind) {
      owed = Math.min(owed + dt, 0.034)
      const n = Math.floor(owed / STEP)
      owed -= n * STEP
      let blow = 0
      specs.forEach((q, i) => {
        const top = wind(q.x, 0)
        const tip = wind(q.x, LATE)
        blow = Math.max(blow, Math.abs(tip))
        for (let k = 0; k < n; k += 1) fall(ropes[i], top, tip)
      })
      draw(t, blow)
    },
    brush(a, b, vx, vy) {
      for (const r of ropes) brushStrand(r, a, b, vx, vy)
    },
    dispose() {
      for (const g of geometries) g.dispose()
    },
  }
}
