import * as THREE from 'three'
import type { Album } from './paint/sprites.ts'
import type { SpriteName } from './paint/catalog.ts'

/**
 * A creature cut out of paper: painted parts, each about its own joint, laid
 * anew every frame. One buffer for the lot, so an animal of ten parts is one
 * draw and moving a wing is a few sums; a part that bends (a tail, a neck) is
 * cut in slices and each slice put where the bend has it.
 *
 * Units are the paintings', y down; the scene's are px, y up.
 */

/** A 2×3 matrix, columns first, the way a canvas has it. */
export type Mat = [number, number, number, number, number, number]

/** Put at (x, y), turned by `turn` degrees clockwise and stretched. */
export function joint(x: number, y: number, turn = 0, sx = 1, sy = 1): Mat {
  const a = (turn * Math.PI) / 180
  const [c, s] = [Math.cos(a), Math.sin(a)]
  return [c * sx, s * sx, -s * sy, c * sy, x, y]
}

/** `b` within `a`. */
export const within = (a: Mat, b: Mat): Mat => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]

export const at = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

export interface PartSpec {
  name: SpriteName
  variant?: number
  /** In how many slices it bends, and which way it is long. */
  cuts?: number
  along?: 'x' | 'y'
}

interface Part {
  /** Which mesh, and its first corner in it. */
  mesh: number
  from: number
  corners: [number, number][]
  box: [number, number, number, number]
  shown: boolean
}

export interface Box {
  left: number
  right: number
  bottom: number
  top: number
}

/** How much shorter a thing is in the water than above it (`mirrored`). */
const SQUAT = 0.8

export class Puppet {
  readonly root = new THREE.Group()
  private readonly parts: Part[] = []
  private readonly meshes: { xyz: THREE.BufferAttribute; look: THREE.BufferAttribute; under: THREE.BufferAttribute | null }[] = []
  private readonly geometries: THREE.BufferGeometry[] = []
  private readonly reflection = new THREE.Group()
  private readonly px: number
  private box: Box | null = null
  /** How high the water comes on it, units, y down; far below it, when it is not in any. */
  water = 1000

  /** Back to front. `seen` is px a unit on the screen; `mirror`: it stands in the water, at y = 0. */
  constructor(specs: PartSpec[], album: Album, px: number, seen: number, mirror = false) {
    this.px = px
    const built: { page: number; uv: number[]; index: number[] }[] = []
    for (const s of specs) {
      const sprite = album.sprite(s.name, s.variant ?? 0, seen)
      let run = built.at(-1)
      if (!run || run.page !== sprite.page) built.push((run = { page: sprite.page, uv: [], index: [] }))
      const from = run.uv.length / 2
      const [x0, y0, x1, y1] = sprite.frame
      const [u0, v0, u1, v1] = sprite.uv
      const corners: [number, number][] = []
      const n = s.cuts ?? 1
      const tall = s.along === 'y'
      for (let i = 0; i <= n; i += 1) {
        const t = i / n
        for (const w of [0, 1]) {
          const [a, b] = tall ? [w, t] : [t, w]
          corners.push([x0 + (x1 - x0) * a, y0 + (y1 - y0) * b])
          run.uv.push(u0 + (u1 - u0) * a, v1 + (v0 - v1) * b)
        }
        const k = from + 2 * i
        if (i) run.index.push(k - 2, k - 1, k, k, k - 1, k + 1)
      }
      this.parts.push({ mesh: built.length - 1, from, corners, box: sprite.box, shown: false })
    }
    built.forEach((run, i) => {
      const n = run.uv.length / 2
      const buffer = (size: number) => new THREE.BufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage)
      const uv = new THREE.Float32BufferAttribute(run.uv, 2)
      const make = (xyz: THREE.BufferAttribute, material: THREE.Material, look?: THREE.BufferAttribute) => {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', xyz)
        g.setAttribute('uv', uv)
        if (look) g.setAttribute('aPart', look)
        g.setIndex(run.index)
        this.geometries.push(g)
        const mesh = new THREE.Mesh(g, material)
        // It is never where its first frame had it.
        mesh.frustumCulled = false
        mesh.position.z = i * 0.01
        return mesh
      }
      const [xyz, look, under] = [buffer(3), buffer(3), mirror ? buffer(3) : null]
      this.root.add(make(xyz, album.parts(run.page), look))
      if (under) this.reflection.add(make(under, album.mirror(run.page)))
      this.meshes.push({ xyz, look, under })
    })
    this.reflection.position.z = -4
    if (mirror) this.root.add(this.reflection)
  }

  /** Lays part `i`: `show` 0..1 how much of it is there, `lit` how much lighter; `bend` moves a point of it first. */
  put(i: number, m: Mat, show = 1, lit = 0, bend?: (x: number, y: number) => [number, number]) {
    const p = this.parts[i]
    const { xyz, look, under } = this.meshes[p.mesh]
    const px = this.px
    p.shown = show > 0.02
    for (const [k, c] of p.corners.entries()) {
      const v = p.from + k
      if (!p.shown) {
        xyz.setXYZ(v, 0, 0, 0)
        look.setXYZ(v, 0, 0, 0)
        under?.setXYZ(v, 0, 0, 0)
        continue
      }
      const [x, y] = at(m, ...(bend ? bend(...c) : c))
      xyz.setXYZ(v, x * px, -y * px, 0)
      look.setXYZ(v, show, lit, (this.water - y) * px)
      under?.setXYZ(v, x * px, y * px * SQUAT, Math.max(0, -y * px))
    }
    if (!p.shown) return
    const [x0, y0, x1, y1] = p.box
    for (const c of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as [number, number][]) {
      const [x, y] = at(m, ...c)
      this.box ??= { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity }
      this.box.left = Math.min(this.box.left, x * px)
      this.box.right = Math.max(this.box.right, x * px)
      this.box.bottom = Math.min(this.box.bottom, -y * px)
      this.box.top = Math.max(this.box.top, -y * px)
    }
  }

  /** Before the first `put` of a frame. */
  begin() {
    this.box = null
  }

  /** After the last. */
  end() {
    for (const m of this.meshes) {
      m.xyz.needsUpdate = true
      m.look.needsUpdate = true
      if (m.under) m.under.needsUpdate = true
    }
  }

  /** What it covers, px about its own point, y up. */
  get bounds(): Box | null {
    return this.box
  }

  setMirror(on: boolean) {
    this.reflection.visible = on
  }

  dispose() {
    for (const g of this.geometries) g.dispose()
    this.root.removeFromParent()
  }
}
