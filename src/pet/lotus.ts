import * as THREE from 'three'
import type { PetColors } from './model.ts'
import type { Pt } from './paint/brush.ts'
import { type SpriteName, subject } from './paint/catalog.ts'
import { BOWL } from './paint/plants.ts'
import { type Album, type AlbumOptions, createAlbum, type Placed, placeSprites, placeStem, type StemMaterial } from './paint/sprites.ts'

/**
 * A lotus at each stage of its life, put together from its paintings
 * (`paint/plants.ts`), for the corner pond and the big one alike: a bloom in
 * the corner and a bloom in the pond are one object (architecture §10). How
 * big each is and where its head hangs are Appendix A's.
 *
 * | stage | | |
 * |---|---|---|
 * | 1 | young bud | nosing out of the water beside the leaf; a third of the frog |
 * | 2 | full bud | big, pointing straight up; the first day's bud starts here |
 * | 3 | half open | three front petals out, the middle one still closed |
 * | 4 | in bloom | and it stays so until it is picked, however long; ¾ of the frog |
 * | 5 | seed pod | what the frog picks and shakes the seeds out of |
 * | 6 | dry pod | stuck in beside the leaf after picking; the corner keeps three |
 *
 * plus the **double bloom** (`double`), stage 4's second form for a Tết clump:
 * two more rings of petals and the pod hidden.
 *
 * **The flowers face the camera.** Laid in the water plane like the leaf they
 * would be foreshortened to 47% and their petals would be slivers (see the
 * note in `pad.ts`): the leaves lie down and the flowers look up at you, which
 * is what every painting of a pond does. A plant is therefore a flat drawing
 * standing on the water at the depth it grows from.
 *
 * Three parts, so that wind (M2-08) can move them differently: the `base` (what
 * lies on the water, which does not sway), the `stem`, and the `head`, hung in
 * its own group at the top of the stem. Units are Appendix A's: y down, the
 * water at 0.
 */

export type LotusStage = 1 | 2 | 3 | 4 | 5 | 6

/**
 * A dry pod growing old where it stands, only in the big pond: 7 withered and
 * hanging head down, 8 broken over with the pod on the water, 9 a bare stalk.
 */
export type OldStage = 7 | 8 | 9

export interface Drawing {
  /** Where the head hangs from: the top of the stem, in drawing units. */
  anchor: Pt
  art: Art
}

/** The painted pictures a drawing is put together from. */
export interface Art {
  /** What lies on the water, back to front; one picture a piece (`piecesIn`). */
  base?: Placed[]
  /** The stem, from (0, 0) through `mid` (its curve's handle) to the anchor. */
  stem?: { name: SpriteName; variant: number; mid: Pt; wide?: number }
  head?: Placed[]
}

// ── The drawing ─────────────────────────────────────────────────────────────

/** The handle of a stem's curve, `bend` out to the side of the middle. */
function handle(x1: number, y1: number, x2: number, y2: number, bend: number): Pt {
  const dx = x2 - x1
  const dy = y2 - y1
  const n = Math.hypot(dx, dy) || 1
  return [(x1 + x2) / 2 - (dy / n) * bend, (y1 + y2) / 2 + (dx / n) * bend]
}

/** Each stage: which picture, the top of its stem, and how the stem bows. The dry pod hangs over to one side. */
const STAGES: Record<LotusStage, { name: SpriteName; top: Pt; bow: number; turn?: number; at?: Pt }> = {
  1: { name: 'shoot', top: [0, -32], bow: 2 },
  2: { name: 'bud', top: [0, -48], bow: 3 },
  3: { name: 'opening', top: [0, -44], bow: 3 },
  4: { name: 'bloom', top: [0, -42], bow: 3 },
  5: { name: 'pod', top: [0, -58], bow: 2 },
  6: { name: 'dry', top: [15.5, -57.3], bow: -10, turn: 32, at: [0.5, -0.7] },
}

/** `variant`: which of the few paintings of that stage; `head`: how big what the stem carries is, 1 as in the corner. */
export function drawLotus(stage: LotusStage, options: { double?: boolean; variant?: number; head?: number } = {}): Drawing {
  const { name, top, bow, turn, at: [dx, dy] = [0, 0] } = STAGES[stage]
  const variant = options.variant ?? 0
  return {
    anchor: top,
    art: {
      stem: { name: stage === 6 ? 'dryStalk' : 'stalk', variant, mid: handle(0, 0, ...top, bow), wide: 0.82 },
      head: [{ name: options.double && stage === 4 ? 'double' : name, variant, x: top[0] + dx, y: top[1] + dy, turn, scale: options.head }],
    },
  }
}

/** An old pod, bowed or broken over to `side` (1 the right). One picture, stalk and all: it no longer bends. */
export function drawOldPod(stage: OldStage, side: 1 | -1, variant = 0): Drawing {
  const name: SpriteName = stage === 9 ? 'bare' : stage === 8 ? (side > 0 ? 'snapRight' : 'snapLeft') : side > 0 ? 'nodRight' : 'nodLeft'
  return { anchor: [0, 0], art: { head: [{ name, variant, x: 0, y: 0 }] } }
}

/**
 * A leaf held up out of the water on its stalk (`standing_leaf`). Not flat: a
 * shallow bowl, so from a little above you see the inside through a wavy rim,
 * and below the near rim the underside bulging down to the stalk. `tip` tilts
 * the whole bowl in degrees, so a clump is not a row of identical saucers.
 *
 * Drawn standing on the water at x = 0: `h` is how high the bowl's rim is.
 */
export function drawStandingLeaf(h: number, rx = 17, bend = 4, tip = 0, variant = 0): Drawing {
  const depth = rx * 0.62
  const anchor: Pt = [bend, depth - h]
  // Painted about its middle, and tipped about it. A leaf hangs out over its
  // stalk further than a saucer does: a little wider.
  return {
    anchor,
    art: {
      stem: { name: 'stalk', variant, mid: handle(0, 0, ...anchor, bend * 0.4), wide: 0.62 },
      head: [{ name: 'bowl', variant, x: bend, y: depth * 0.45 - h, scale: (1.3 * rx) / BOWL, turn: tip }],
    },
  }
}

/** The box a drawing's pictures are in, drawing units: what is on the water and what the stem holds up. */
export function boxOf({ art }: Drawing): { x0: number; y0: number; x1: number; y1: number } {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const p of [...(art.base ?? []), ...(art.head ?? [])])
    for (const [x, y] of cornersOf(p)) {
      box.x0 = Math.min(box.x0, x)
      box.y0 = Math.min(box.y0, y)
      box.x1 = Math.max(box.x1, x)
      box.y1 = Math.max(box.y1, y)
    }
  return box
}

/** The corners of a picture where it is put down, turned and scaled. */
function cornersOf(p: Placed): Pt[] {
  const [x0, y0, x1, y1] = subject(p.name).box
  const a = ((p.turn ?? 0) * Math.PI) / 180
  const [cos, sin] = [Math.cos(a) * (p.scale ?? 1), Math.sin(a) * (p.scale ?? 1)]
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [p.x + x * cos - y * sin, p.y + x * sin + y * cos])
}

// ── The meshes ──────────────────────────────────────────────────────────────

/** What a pond's plants are made of: the painted pictures, and the light on its water. */
export interface LotusPaints {
  /** The painted pictures, made at the first one asked for. */
  readonly album: Album
  /** The rings on the water, one colour for all of them: it follows the theme by itself. */
  readonly water: THREE.Color
  setColors: (colors: PetColors) => void
  dispose: () => void
}

export function lotusPaints(colors: PetColors, options: AlbumOptions = {}): LotusPaints {
  let pictures: Album | null = null
  let now = colors
  const water = new THREE.Color(colors.water)
  return {
    get album() {
      pictures ??= createAlbum(now, options)
      return pictures
    },
    water,
    setColors(colors) {
      now = colors
      water.set(colors.water)
      pictures?.setColors(colors)
    },
    dispose() {
      pictures?.dispose()
      pictures = null
    },
  }
}

/**
 * The separate things in one still mesh — a clump's floating leaves, the
 * duckweed — moved about one by one without a mesh each.
 */
export interface Pieces {
  readonly count: number
  /** Puts piece `i` this far from where it was put down, px, y up. */
  move: (i: number, dx: number, dy: number) => void
  /** The same, and its right side `across` px higher than its middle, and its far side `along`. */
  tip: (i: number, dx: number, dy: number, across: number, along: number) => void
}

/** Pictures laid by `placeSprites`: a piece each, four corners, in the order they were put down. */
export function piecesIn(meshes: THREE.Object3D[]): Pieces {
  const at: { attr: THREE.BufferAttribute; base: Float32Array; from: number }[] = []
  for (const mesh of meshes as THREE.Mesh[]) {
    const attr = (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage)
    // Its bounds were measured with everything at home.
    mesh.frustumCulled = false
    const base = Float32Array.from(attr.array)
    for (let from = 0; from < attr.count; from += 4) at.push({ attr, base, from })
  }
  return {
    count: at.length,
    move(i, dx, dy) {
      const r = at[i]
      if (!r) return
      for (let v = r.from; v < r.from + 4; v += 1) r.attr.setXY(v, r.base[v * 3] + dx, r.base[v * 3 + 1] + dy)
      r.attr.needsUpdate = true
    },
    tip(i, dx, dy, across, along) {
      const r = at[i]
      if (!r) return
      // Its corners, as `placeSprites` lays them: along the top, and back along the foot.
      for (let k = 0; k < 4; k += 1) {
        const v = r.from + k
        const up = (k === 1 || k === 2 ? across : -across) + (k < 2 ? along : -along)
        r.attr.setXY(v, r.base[v * 3] + dx, r.base[v * 3 + 1] + dy + up)
      }
      r.attr.needsUpdate = true
    },
  }
}

export interface LotusMesh {
  root: THREE.Group
  /** What lies on the water. */
  base: THREE.Group
  stem: THREE.Group
  /** Hangs from the top of the stem; rotate it to nod the flower. */
  head: THREE.Group
  /** Pixels per drawing unit. */
  readonly px: number
  /** The stem's height on screen, which is what its sway frequency is taken from. */
  readonly height: number
  /**
   * Leans it: `bend` is the stem tip's angle and `head` the head's own angle
   * on top of it (radians, + to the right), `flip` a standing leaf turned
   * over (0..1). This is `sway.ts`'s state, applied.
   */
  pose: (bend: number, head: number, flip?: number) => void
  /** Where the water stands on the stem, px above its own level. */
  wet: (level: number) => void
  /** The box its head is in, in the world: what is painted, not the room left round it. */
  extent: (out: THREE.Box3) => THREE.Box3
  dispose: () => void
}

/**
 * A drawing as meshes, `px` pixels to a drawing unit, standing on its own
 * origin (the water): a mesh for its stem and one for its head, whatever is on
 * them.
 */
export function buildLotus(drawing: Drawing, paints: LotusPaints, px: number): LotusMesh {
  const root = new THREE.Group()
  const base = new THREE.Group()
  const stemGroup = new THREE.Group()
  const head = new THREE.Group()
  const [ax, ay] = drawing.anchor
  head.position.set(ax * px, -ay * px, 0)
  root.add(base, stemGroup, head)

  const { art } = drawing
  // The stem is as tall as its tip is high; a dry pod's bowed stem bends
  // about the same root and carries its pod along the same curve.
  // One with no stem to it turns about its foot, and is as tall as its picture.
  const height = art.stem || !art.head ? Math.max(1, -ay * px) : -boxOf(drawing).y0 * px
  const geometries: THREE.BufferGeometry[] = []
  const add = (group: THREE.Group, meshes: THREE.Mesh[]) => {
    for (const m of meshes) {
      geometries.push(m.geometry)
      group.add(m)
    }
  }
  let bent: StemMaterial | null = null
  if (art.base) add(base, placeSprites(art.base, paints.album, px))
  if (art.stem) {
    const { mesh, stem } = placeStem(art.stem.name, art.stem.variant, art.stem.mid, drawing.anchor, paints.album, px, art.stem.wide)
    stem.height.value = height
    bent = stem
    add(stemGroup, [mesh])
  }
  if (art.head) {
    add(head, placeSprites(art.head, paints.album, px, ax, ay))
    // In front of its own stem, which it hides the end of.
    head.position.z = 0.1
  }
  const rest = head.position.clone()
  const corner = new THREE.Vector3()

  return {
    root,
    base,
    stem: stemGroup,
    head,
    px,
    height,
    pose(bend, tilt, flip = 0) {
      if (bent) bent.bend.value = bend
      // The tip of the bent stem, from the same curve as the shader.
      const arm = bent ? height : 0
      head.position.set(rest.x + 0.5 * bend * arm, rest.y - 0.1667 * bend * bend * arm, rest.z)
      head.rotation.set(-flip * 0.8, 0, -(bend + tilt))
    },
    wet(level) {
      if (bent) bent.foot.value = level
    },
    extent(out) {
      out.makeEmpty()
      head.updateWorldMatrix(true, false)
      for (const p of art.head ?? [])
        for (const [x, y] of cornersOf(p)) out.expandByPoint(corner.set((x - ax) * px, -(y - ay) * px, 0).applyMatrix4(head.matrixWorld))
      return out
    },
    dispose() {
      for (const g of geometries) g.dispose()
      bent?.material.dispose()
    },
  }
}
