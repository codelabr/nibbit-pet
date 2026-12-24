import * as THREE from 'three'
import { type Album, meshRuns, mirrored, putSprite, putStem, type Run } from '../pet/paint/sprites.ts'
import { type ClumpPart, drawFloats, FORE } from './clumpArt.ts'

/**
 * The clumps of a year long gone, all of them one still picture: the very
 * clumps they were near by — the same leaves, the same flowers — at the size
 * things are over there, with the pond's own haze over them. So a year that
 * goes back a band only goes; nothing is swapped for something else on the
 * way, and nothing there costs more than a few triangles.
 */

/** Where a clump stands: px from the left, px up from the ground, how deep in the scene, and how big. */
export interface At {
  x: number
  y: number
  z: number
  s: number
}

/**
 * A clump's parts as pictures, drawing units, y up, from where it stands. `px`
 * is how big a unit is seen; `below` for what the water shows of what stands
 * in it, upside down.
 */
export function flattenClump(parts: ClumpPart[], album: Album, px: number, runs: Run[], below = false): void {
  const standing = parts.filter((p) => p.kind !== 'float')
  for (const p of standing) {
    const { art, anchor } = p.drawing
    const from = runs.length ? runs[runs.length - 1].xyz.length : 0
    const first = Math.max(0, runs.length - 1)
    if (art.stem) {
      const { name, variant, mid, wide } = art.stem
      putStem(runs, album.sprite(name, variant, px * p.scale), mid, anchor, 1, wide)
    }
    for (const h of art.head ?? []) putSprite(runs, { ...h, seen: px * p.scale }, album, 1)
    // From its own foot to the clump's middle, tipped as it stands.
    const a = (-p.tilt * Math.PI) / 180
    const cos = Math.cos(a) * p.scale
    const sin = Math.sin(a) * p.scale
    for (let r = first; r < runs.length; r += 1) {
      const { xyz } = runs[r]
      for (let i = r === first ? from : 0; i < xyz.length; i += 3) {
        const [x, y] = [xyz[i], xyz[i + 1]]
        xyz[i] = p.x + x * cos - y * sin
        xyz[i + 1] = -p.dy * FORE + x * sin + y * cos
      }
      if (below) mirrored(runs[r], -p.dy * FORE, r === first ? from : 0)
    }
  }
  if (below) return
  // Over the stems' feet, as near by.
  for (const f of drawFloats(parts).art.base ?? []) putSprite(runs, { ...f, seen: px }, album, 1)
}

export interface FarYear {
  readonly year: number
  /** What it was built of: the same again needs no building. */
  readonly made: string
  readonly root: THREE.Group
  /** Where its clumps are to stand, in the order they were given; `glide` to go there in time. */
  aim: (at: At[], glide: boolean) => void
  /** `u` 0..1 of the way there. */
  step: (u: number) => void
  dispose: () => void
}

/** `clumps` are their parts, farthest first; `unit` px a drawing unit at the front of the pond, `seen` how big they will be there. */
export function buildFarYear(year: number, made: string, clumps: ClumpPart[][], album: Album, unit: number, seen: number): FarYear {
  const root = new THREE.Group()
  const runs: Run[] = []
  /** Which clump each corner is of, a run at a time. */
  const owner: number[][] = []
  clumps.forEach((parts, c) => {
    flattenClump(parts, album, unit * seen, runs)
    runs.forEach((run, r) => {
      const of = (owner[r] ??= [])
      while (of.length < run.xyz.length / 3) of.push(c)
    })
  })
  const meshes = meshRuns(runs, album)
  const base = runs.map((r) => Float32Array.from(r.xyz))
  for (const m of meshes) {
    m.frustumCulled = false
    root.add(m)
  }
  let from: At[] = []
  let to: At[] = []
  let now: At[] = []

  function put(at: At[]) {
    now = at
    // As deep as its nearest, for what is drawn before what.
    root.position.z = Math.max(...at.map((a) => a.z))
    meshes.forEach((m, r) => {
      const attr = m.geometry.getAttribute('position') as THREE.BufferAttribute
      for (let v = 0; v < attr.count; v += 1) {
        const a = at[owner[r][v]]
        const k = unit * a.s
        attr.setXYZ(v, a.x + base[r][v * 3] * k, a.y + base[r][v * 3 + 1] * k, a.z - root.position.z)
      }
      attr.needsUpdate = true
    })
  }
  const between = (a: number, b: number, u: number) => a + (b - a) * u
  return {
    year,
    made,
    root,
    aim(at, glide) {
      to = at
      from = glide && now.length ? now : at
      put(from)
    },
    step(u) {
      put(
        to.map((b, i) => {
          const a = from[i]
          return { x: between(a.x, b.x, u), y: between(a.y, b.y, u), z: between(a.z, b.z, u), s: between(a.s, b.s, u) }
        }),
      )
    },
    dispose() {
      for (const m of meshes) m.geometry.dispose()
    },
  }
}
