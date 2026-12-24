import * as THREE from 'three'
import type { LotusPaints } from '../pet/lotus'
import { STRAND } from '../pet/paint/land'
import type { Album, Run } from '../pet/paint/sprites'
import { brushStrand, fall, hang, NODES, STEP, type Strand } from './strand'
import { restAt, willowStrands } from './willowArt'

/**
 * A willow's strands, hanging and moving (`strand.ts`): every one its own rope,
 * with a painted strand laid along it as a ribbon, its tip at the rope's end.
 * Two meshes, behind the wood and in front of it, drawn again each frame.
 */

/** Pieces a ribbon bends in. */
const ROWS = 14
/** How much later the wind gets to the tip than to the bough, seconds. */
const LATE = 0.22
/** How much darker those behind are, and how much lighter one may be than the next. */
const SHADE = 0.13
const UNEVEN = 0.09

export interface Curtain {
  root: THREE.Group
  /** `wind` is the field where the tree is, at an x in drawing units off its middle, some seconds ago. */
  step: (dt: number, t: number, wind: (x: number, ago: number) => number) => void
  /** A hand from a to b, drawing units with y down, and its speed in them. */
  brush: (a: { x: number; y: number }, b: { x: number; y: number }, vx: number, vy: number) => void
  dispose: () => void
}

/** The strands at rest as pictures, `px` a unit, y up: for the water to show. */
export function hangStill(level: number, album: Album, px: number, seen: number, runs: Run[]) {
  willowStrands(level).forEach((q, i) => {
    const s = album.sprite('strand', i, seen)
    let run = runs.at(-1)
    if (run?.page !== s.page) runs.push((run = { page: s.page, xyz: [], uv: [], index: [] }))
    const at = run.xyz.length / 3
    const [x0, , x1, y1] = s.frame
    const [u0, v0, u1] = s.uv
    for (const [k, v] of [[0, q.len / STRAND], [1, 0]]) {
      const [x, y] = restAt(q, k)
      for (const [side, u] of [[x0, u0], [x1, u1]]) {
        run.xyz.push((x + side) * px, -y * px, 0)
        run.uv.push(u, v0 + ((s.uv[3] - v0) * (y1 + v * STRAND)) / (y1 - s.frame[1]))
      }
    }
    run.index.push(at, at + 2, at + 1, at + 1, at + 2, at + 3)
  })
}

export function createCurtain(paints: LotusPaints, level: number, px: number, seen: number): Curtain {
  const root = new THREE.Group()
  const specs = willowStrands(level)
  const ropes: Strand[] = specs.map((q) => hang(q.x, q.y, q.len))
  const sheets: { attr: THREE.BufferAttribute; ribbons: { rope: number; x0: number; x1: number }[]; geometry: THREE.BufferGeometry }[] = []

  for (const far of [true, false]) {
    // Strands of one page together; they all are, unless the page was full.
    const pages = new Map<number, number[]>()
    specs.forEach((q, i) => {
      if (q.far !== far) return
      const { page } = paints.album.sprite('strand', i, seen)
      pages.set(page, [...(pages.get(page) ?? []), i])
    })
    for (const [page, mine] of pages) {
      const uv: number[] = []
      const lit: number[] = []
      const index: number[] = []
      const ribbons = mine.map((i, n) => {
        const s = paints.album.sprite('strand', i, seen)
        const [u0, v0, u1, v1] = s.uv
        for (let k = 0; k <= ROWS; k += 1) {
          // Measured from the tip: a short strand is the end of a long one.
          const up = (1 - k / ROWS) * specs[i].len
          const v = v0 + ((v1 - v0) * (s.frame[3] + up)) / (s.frame[3] - s.frame[1])
          const l = (far ? -SHADE : 0) + (((i * 7) % 5) / 4 - 0.5) * UNEVEN
          uv.push(u0, v, u1, v)
          lit.push(l, l)
          const at = (n * (ROWS + 1) + k) * 2
          if (k) index.push(at - 2, at, at - 1, at - 1, at, at + 1)
        }
        return { rope: i, x0: s.frame[0], x1: s.frame[2] }
      })
      const geometry = new THREE.BufferGeometry()
      const attr = new THREE.BufferAttribute(new Float32Array(ribbons.length * (ROWS + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage)
      geometry.setAttribute('position', attr)
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      geometry.setAttribute('aLit', new THREE.Float32BufferAttribute(lit, 1))
      geometry.setIndex(index)
      const mesh = new THREE.Mesh(geometry, paints.album.sheet(page))
      mesh.frustumCulled = false
      mesh.position.z = far ? -1 : 1
      root.add(mesh)
      sheets.push({ attr, ribbons, geometry })
    }
  }

  function draw(t: number, blow: number) {
    const shiver = Math.min(0.55, 0.05 + blow * 3.5)
    for (const { attr, ribbons } of sheets) {
      const out = attr.array as Float32Array
      let o = 0
      for (const { rope, x0, x1 } of ribbons) {
        const r = ropes[rope]
        const q = specs[rope]
        for (let row = 0; row <= ROWS; row += 1) {
          const at = row / ROWS
          const f = Math.min(NODES - 1.0001, at * (NODES - 1))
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
          const n = Math.hypot(dx, dy) || 1
          // Its leaves shiver on the thread, more in more wind.
          const shake = Math.sin(t * (5 + (rope % 4)) + row * 1.9 + rope) * shiver * at
          const cx = x + restAt(q, at)[0] - q.x + shake
          for (const side of [x0, x1]) {
            out[o] = (cx + (side * dy) / n) * px
            out[o + 1] = -(y - (side * dx) / n) * px
            o += 3
          }
        }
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
      for (const { geometry } of sheets) geometry.dispose()
    },
  }
}
