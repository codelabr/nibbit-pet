import * as THREE from 'three'
import type { LotusPaints } from '../pet/lotus.ts'
import { type Album, type AfloatMaterial, meshRuns, mirrored, type Placed, putSprite, type Run, type StandMaterial } from '../pet/paint/sprites.ts'

/**
 * One painted thing that stands on the bank: a picture, bending from its own
 * ground up if it sways, and under it what the water shows of it. Used by the
 * bank (`bank.ts`), the river's banks (`hopview.ts`) and its mouth.
 */

export interface Standing {
  pictures: Placed[]
  /** Units, y down: how far up the ground it grows from is, and how tall what sways is; null: it does not. */
  sway: { ground: number; tall: number } | null
  /** Where the water's edge is under it, units, y down; null: it lies flat, and shows nothing below. */
  foot: number | null
  /** It floats: how deep it lies in the water changes (`float`). */
  afloat?: boolean
}

export interface BankMesh {
  root: THREE.Group
  /** What sways, px high. */
  height: number
  /** Where the pictures are, for what moves them one by one. */
  meshes: THREE.Mesh[]
  pose: (bend: number) => void
  /** How high the water comes on it, px of its own, and how much higher each px to its right. */
  float: (line: number, slope: number) => void
  /** Whether the water shows it. */
  setMirror: (on: boolean) => void
  dispose: () => void
}

/** Rows a swaying picture is cut in. */
const ROWS = 12

/** The same picture in rows, so that it can bend. */
function cut(run: Run): Run {
  const out: Run = { page: run.page, xyz: [], uv: [], index: [] }
  for (let q = 0; q < run.xyz.length / 12; q += 1) {
    const v = (k: number, i: number) => run.xyz[q * 12 + k * 3 + i]
    const w = (k: number, i: number) => run.uv[q * 8 + k * 2 + i]
    for (let r = 0; r <= ROWS; r += 1) {
      const t = r / ROWS
      const at = out.xyz.length / 3
      // Corners 0 and 1 are its top, 3 and 2 its foot.
      for (const [a, b] of [[0, 3], [1, 2]]) {
        out.xyz.push(v(a, 0) + (v(b, 0) - v(a, 0)) * t, v(a, 1) + (v(b, 1) - v(a, 1)) * t, 0)
        out.uv.push(w(a, 0) + (w(b, 0) - w(a, 0)) * t, w(a, 1) + (w(b, 1) - w(a, 1)) * t)
      }
      if (r) out.index.push(at - 2, at, at - 1, at - 1, at, at + 1)
    }
  }
  return out
}

/** `px` a unit; `seen` is how big a unit is on the screen, for how finely it is painted. */
export function buildStanding(s: Standing, paints: LotusPaints, px: number, seen: number, below?: (runs: Run[], album: Album) => void): BankMesh {
  const root = new THREE.Group()
  const { album } = paints
  const runs: Run[] = []
  for (const p of s.pictures) putSprite(runs, { ...p, seen }, album, px)
  const stands: StandMaterial[] = []
  const height = s.sway ? (s.sway.tall - s.sway.ground) * px : 1
  const meshes = meshRuns(s.sway ? runs.map(cut) : runs, album)
  if (s.sway)
    for (const m of meshes) {
      const stand = album.stand(runs[stands.length].page)
      stand.height.value = height
      stand.foot.value = s.sway.ground * px
      m.material = stand.material
      stands.push(stand)
    }
  root.add(...meshes)
  const floats: AfloatMaterial[] = s.afloat ? runs.map((run) => album.afloat(run.page)) : []
  floats.forEach((f, i) => (meshes[i].material = f.over))

  const mirror = new THREE.Group()
  if (s.foot !== null) {
    const under: Run[] = []
    for (const p of s.pictures) putSprite(under, { ...p, seen }, album, px)
    below?.(under, album)
    // What floats is turned over by its own material, about a waterline that moves.
    if (!s.afloat) for (const run of under) mirrored(run, -s.foot * px)
    const shown = meshRuns(under, album, 'mirror')
    floats.forEach((f, i) => (shown[i].material = f.mirror))
    mirror.add(...shown)
    mirror.position.z = -4
    root.add(mirror)
  }

  return {
    root,
    height,
    meshes,
    pose(bend) {
      for (const m of stands) m.bend.value = bend
      mirror.rotation.z = bend * 0.4
    },
    float(line, slope) {
      for (const f of floats) f.line.value.set(line, slope)
    },
    setMirror(on) {
      mirror.visible = on
    },
    dispose() {
      for (const m of [...meshes, ...(mirror.children as THREE.Mesh[])]) m.geometry.dispose()
      for (const m of stands) m.material.dispose()
      for (const f of floats) {
        f.over.dispose()
        f.mirror.dispose()
      }
    },
  }
}
