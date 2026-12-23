import * as THREE from 'three'
import {
  bounds,
  ellipse,
  type Mark,
  type Mat,
  mul,
  type Paint,
  Pen,
  type Pt,
  ribbon,
  rotate,
  scale,
  Sheet,
  translate,
} from './ink.ts'
import type { PetColors } from './model.ts'

/**
 * A lotus at each stage of its life, drawn the way Appendix A draws it
 * (`lotus_stage` and `standing_leaf` in `docs/tools/cast.py`), for the corner
 * pond and the big one alike: a bloom in the corner and a bloom in the pond are
 * one object (architecture §10).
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
 * Three parts, so that wind (M2-08) can move them differently: the `base` (the
 * ring where the stem meets the water, which does not sway), the `stem`, and
 * the `head`, hung in its own group at the top of the stem.
 */

export type LotusStage = 1 | 2 | 3 | 4 | 5 | 6

export interface Drawing {
  marks: Mark[]
  /** Where the head hangs from: the top of the stem, in drawing units. */
  anchor: Pt
}

/** The frog's outline width at the drawing's scale (`SW` in cast.py). */
const SW = 2.6

// ── The drawing ─────────────────────────────────────────────────────────────

/** `limb()`: a bent stroke with an outline, which is what a stem is. */
function stem(s: Sheet, x1: number, y1: number, x2: number, y2: number, bend = 0, w = 3.4) {
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  const dx = x2 - x1
  const dy = y2 - y1
  const n = Math.hypot(dx, dy) || 1
  const cx = mx - (dy / n) * bend
  const cy = my + (dx / n) * bend
  const run = new Pen().M(x1, y1).Q(cx, cy, x2, y2).done()
  s.as('stem', () => {
    s.stroke('line', run, w + 2 * SW)
    s.stroke('pad', run, w)
  })
}

/** Where the stem meets the water: a thin ring lying on the surface. */
function ring(s: Sheet) {
  s.as('base', () => s.stroke('water', [ellipse(0, 0, 16, 16 * 0.24)], 1.5))
}

function petal(s: Sheet, x: number, y: number, ang: number, length: number, w: number, fill: Paint = 'eye', sw = 2.2) {
  const run = new Pen()
    .M(0, 0)
    .C(-w, -length * 0.3, -w * 0.85, -length * 0.82, 0, -length)
    .C(w * 0.85, -length * 0.82, w, -length * 0.3, 0, 0)
    .Z()
    .done()
  s.within(mulAll(translate(x, y), rotate(ang)), () => s.shape(fill, run, sw))
}

function sepals(s: Sheet, y: number) {
  petal(s, 0, y, -58, 12, 4, 'pad', 2)
  petal(s, 0, y, 58, 12, 4, 'pad', 2)
}

/** The pod's top, its rim and its seed holes: stage 4 shows it between the petals, stage 5 is it. */
function pod(s: Sheet, fill: 'pad' | 'spot', dry: boolean) {
  s.shape(fill, new Pen().M(-20, -26).L(-9, 0).H(9).L(20, -26).Z().done(), 2.4)
  s.shape(fill, [ellipse(0, -26, 20, 6.5)], 2.4)
  for (const [x, y] of [
    [-10, -27],
    [0, -29],
    [10, -27],
    [-4, -23.5],
    [6, -23.5],
  ])
    s.fill('line', [ellipse(x, y, dry ? 2.6 : 2.2, dry ? 2.6 : 2.2, 12)])
  if (dry) s.stroke({ tone: 'line', over: 'spot', alpha: 0.6 }, new Pen().M(-14, -18).l(4, 10).M(12, -16).l(-3, 9).done(), 1.2)
}

export function drawLotus(stage: LotusStage, options: { double?: boolean } = {}): Drawing {
  const s = new Sheet()
  ring(s)
  let anchor: Pt = [0, 0]
  switch (stage) {
    case 1:
      stem(s, 0, 0, 0, -34, 2)
      anchor = [0, -32]
      sepals(s, -32)
      s.shape('belly', new Pen().M(0, -30).C(-10, -36, -11, -52, 0, -64).C(11, -52, 10, -36, 0, -30).Z().done(), 2.2)
      s.stroke({ tone: 'line', over: 'belly', alpha: 0.5 }, new Pen().M(0, -33).C(4, -42, 4, -52, 0, -60).done(), 1.4)
      break
    case 2:
      stem(s, 0, 0, 0, -50, 3)
      anchor = [0, -48]
      sepals(s, -48)
      s.shape('belly', new Pen().M(0, -46).C(-18, -56, -20, -82, 0, -106).C(20, -82, 18, -56, 0, -46).Z().done(), 2.4)
      s.fill({ tone: 'puff', over: 'belly', alpha: 0.7 }, new Pen().M(0, -46).C(14, -56, 16, -78, 4, -98).C(10, -76, 8, -58, 0, -46).Z().done())
      s.stroke(
        { tone: 'line', over: 'belly', alpha: 0.55 },
        new Pen().M(0, -48).C(-8, -62, -8, -86, 0, -104).M(0, -48).C(8, -62, 9, -80, 4, -96).done(),
        1.4,
      )
      break
    case 3:
      stem(s, 0, 0, 0, -46, 3)
      anchor = [0, -44]
      sepals(s, -44)
      petal(s, 0, -44, 0, 58, 13, 'belly')
      petal(s, 0, -44, -46, 46, 12)
      petal(s, 0, -44, 46, 46, 12)
      petal(s, 0, -44, -14, 40, 10)
      petal(s, 0, -44, 14, 40, 10)
      break
    case 4:
      stem(s, 0, 0, 0, -40, 3)
      anchor = [0, -42]
      for (const a of [-30, 0, 30]) petal(s, 0, -42, a, 48, 12, 'belly')
      if (options.double) {
        // A second ring behind the open front, and a crown of short upright
        // petals where the pod would show: a double lotus has no pod to see.
        for (const a of [-56, -18, 18, 56]) petal(s, 0, -42, a, 44, 11, 'belly')
      } else {
        s.shape('pad', [ellipse(0, -64, 11, 3.6)], 2)
        s.stroke('line', new Pen().M(-12, -63).l(-3, -6).M(-8, -63).l(-2, -6).M(8, -63).l(2, -6).M(12, -63).l(3, -6).done(), 1.2)
      }
      for (const [a, l] of [
        [-74, 44],
        [74, 44],
        [-46, 40],
        [46, 40],
        [-16, 34],
        [16, 34],
      ])
        petal(s, 0, -42, a, l, 12)
      if (options.double)
        for (const [a, l] of [
          [-34, 28],
          [34, 28],
          [-11, 30],
          [11, 30],
        ])
          petal(s, 0, -42, a, l, 9)
      break
    case 5:
      stem(s, 0, 0, 0, -56, 2)
      anchor = [0, -58]
      s.within(translate(0, -58), () => pod(s, 'pad', false))
      break
    case 6:
      stem(s, 0, 0, 14, -54, -10)
      anchor = [14, -54]
      s.within(mulAll(translate(16, -58), rotate(32)), () => pod(s, 'spot', true))
      break
  }
  return { marks: s.marks, anchor }
}

/**
 * A leaf held up out of the water on its stalk (`standing_leaf`). Not flat: a
 * shallow bowl, so from a little above you see the inside through a wavy rim,
 * and below the near rim the underside bulging down to the stalk. `tip` tilts
 * the whole bowl in degrees, so a clump is not a row of identical saucers.
 *
 * Drawn standing on the water at x = 0: `h` is how high the bowl's rim is.
 */
export function drawStandingLeaf(h: number, rx = 17, bend = 4, tip = 0): Drawing {
  const s = new Sheet()
  const top = -h
  const cx = bend
  const ry = rx * 0.36
  const depth = rx * 0.62
  const rim: Pt[] = []
  for (let i = 0; i <= 48; i += 1) {
    const a = (2 * Math.PI * i) / 48
    const w = 1 + 0.028 * Math.sin(7 * a + rx)
    rim.push([cx + rx * w * Math.cos(a), top + ry * w * Math.sin(a)])
  }
  const low: Pt = [cx, top + ry * 0.38]
  ring(s)
  stem(s, 0, 0, cx, top + depth, bend * 0.4, 3)
  s.within(tip ? rotate(tip, cx, top) : scale(1), () => {
    const belly = new Pen()
      .M(cx - rx, top)
      .C(cx - rx * 0.72, top + depth * 1.35, cx + rx * 0.72, top + depth * 1.35, cx + rx, top)
      .Z()
      .done()
    s.shape('padVein', belly, 2.2)
    s.stroke(
      { tone: 'pad', over: 'padVein', alpha: 0.6 },
      new Pen()
        .M(cx - rx * 0.5, top + depth * 0.5)
        .Q(cx, top + depth * 0.98, cx + rx * 0.5, top + depth * 0.5)
        .done(),
      1.4,
    )
    s.fill('padVein', [rim])
    // Inside the bowl the far wall is in its own shade along the rim and the
    // floor is lit: a lit copy pushed down and in leaves exactly that crescent,
    // which is what says "hollow" rather than "lid".
    s.within(mulAll(translate(cx, top + ry * 0.3), scale(0.9, 0.78), translate(-cx, -top)), () => s.fill('pad', [rim]))
    const veins = new Pen()
    for (const a of [160, 190, 215, 240, 270, 300, 325, 350, 20]) {
      const r = (a * Math.PI) / 180
      veins.M(low[0], low[1]).L(cx + rx * 0.86 * Math.cos(r), top + ry * 0.86 * Math.sin(r))
    }
    s.stroke({ tone: 'padVein', over: 'pad', alpha: 0.8 }, veins.done(), 1.1)
    s.stroke('line', [rim], 2.2)
    s.fill('padVein', [ellipse(low[0], low[1], 1.6, 1.6, 10)])
  })
  return { marks: s.marks, anchor: [cx, top + depth] }
}

/** Transforms applied left to right as written, as in an SVG `transform` list. */
const mulAll = (...ms: Mat[]): Mat => ms.reduce(mul)

/** How tall a drawing stands above the water, in drawing units. */
export const heightOf = (d: Drawing) => -bounds(d.marks).y0

// ── The meshes ──────────────────────────────────────────────────────────────

const key = (p: Paint) => (typeof p === 'string' ? p : `${p.tone}~${p.over ?? ''}~${p.alpha}`)

/** One flat material per paint, shared by every plant in a pond. */
export interface LotusPaints {
  get: (paint: Paint) => THREE.MeshBasicMaterial
  /**
   * A material of the plant's own for its stem, with the bend in its vertex
   * shader. A stem has two paints, so this is two materials a plant: the
   * program is shared (one cache key), only the three numbers differ.
   */
  bendable: (paint: Paint) => {
    material: THREE.MeshBasicMaterial
    bend: { value: number }
    height: { value: number }
    foot: { value: number }
  }
  /** Gives back what `bendable` made, when the plant goes. */
  release: (material: THREE.MeshBasicMaterial) => void
  setColors: (colors: PetColors) => void
  dispose: () => void
}

/** `fog` off: these are hazed already, and stay out of the scene's. */
export function lotusPaints(colors: PetColors, { fog = true } = {}): LotusPaints {
  const made = new Map<string, { paint: Paint; material: THREE.MeshBasicMaterial }>()
  const own = new Map<THREE.MeshBasicMaterial, Paint>()
  let now = colors
  const tint = (paint: Paint, m: THREE.MeshBasicMaterial) => {
    if (typeof paint === 'string') m.color.set(now[paint])
    else if (paint.over) m.color.set(now[paint.over]).lerp(new THREE.Color(now[paint.tone]), paint.alpha)
    else {
      m.color.set(now[paint.tone])
      m.transparent = true
      m.opacity = paint.alpha
      m.depthWrite = false
    }
  }
  return {
    get(paint) {
      const k = key(paint)
      let hit = made.get(k)
      if (!hit) {
        // Both faces: the y flip turns the drawing's winding over, and a
        // plant is never seen from behind anyway.
        hit = { paint, material: new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog }) }
        tint(paint, hit.material)
        made.set(k, hit)
      }
      return hit.material
    },
    bendable(paint) {
      const bend = { value: 0 }
      const height = { value: 1 }
      const foot = { value: 0 }
      const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog })
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uBend = bend
        shader.uniforms.uHeight = height
        shader.uniforms.uFoot = foot
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uBend;\nuniform float uHeight;\nuniform float uFoot;')
          .replace('#include <begin_vertex>', BEND_GLSL)
      }
      material.customProgramCacheKey = () => 'lotus-bend'
      tint(paint, material)
      own.set(material, paint)
      return { material, bend, height, foot }
    },
    release(material) {
      if (own.delete(material)) material.dispose()
    },
    setColors(colors) {
      now = colors
      for (const { paint, material } of made.values()) tint(paint, material)
      for (const [material, paint] of own) tint(paint, material)
    },
    dispose() {
      for (const { material } of made.values()) material.dispose()
      for (const material of own.keys()) material.dispose()
      made.clear()
      own.clear()
    },
  }
}

/**
 * A stem bends from the root up, not about its root like a stick: the offset
 * at height y is ½·θ·y²/h, which leaves the base upright and the tip leaning
 * at exactly θ. The small drop keeps its length about right as it leans.
 *
 * Before that, its foot is put where the water is: the round end of the drawn
 * stem slides to the waterline and nothing is left below it, so on rising
 * water there is less stem to see and on falling water more. The head does not
 * move.
 */
const BEND_GLSL = `#include <begin_vertex>
transformed.y = transformed.y < 0.01 ? transformed.y + uFoot : max(transformed.y, uFoot);
float bendS = clamp(transformed.y / uHeight, 0.0, 1.0);
transformed.x += 0.5 * uBend * uHeight * bendS * bendS;
transformed.y -= 0.1667 * uBend * uBend * uHeight * bendS * bendS * bendS;`

/** Depth between two marks, in pixels: enough to sort, nothing anyone could see. */
const Z_STEP = 0.02

/**
 * The separate things inside one still drawing — a clump's floating leaves,
 * the duckweed's specks — moved about one by one without a mesh each. A mark's
 * depth says which mark it is, and so which thing it belongs to.
 */
export interface Pieces {
  readonly count: number
  /** Puts piece `i` this far from where it was drawn, px, y up. */
  move: (i: number, dx: number, dy: number) => void
}

/** `marks` is how many marks each piece is drawn with, every piece alike. */
export function piecesOf(mesh: LotusMesh, marks: number): Pieces {
  const at = new Map<number, { attr: THREE.BufferAttribute; base: Float32Array; from: number; to: number }[]>()
  let count = 0
  mesh.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const attr = o.geometry.getAttribute('position') as THREE.BufferAttribute
    attr.setUsage(THREE.DynamicDrawUsage)
    // Its bounds were measured with everything at home.
    o.frustumCulled = false
    const base = Float32Array.from(attr.array)
    for (let v = 0; v < attr.count; v += 1) {
      const i = Math.floor(Math.round(base[v * 3 + 2] / Z_STEP) / marks)
      count = Math.max(count, i + 1)
      const list = at.get(i) ?? []
      at.set(i, list)
      const last = list.at(-1)
      if (last && last.attr === attr && last.to === v) last.to = v + 1
      else list.push({ attr, base, from: v, to: v + 1 })
    }
  })
  return {
    count,
    move(i, dx, dy) {
      for (const r of at.get(i) ?? []) {
        for (let v = r.from; v < r.to; v += 1) r.attr.setXY(v, r.base[v * 3] + dx, r.base[v * 3 + 1] + dy)
        r.attr.needsUpdate = true
      }
    },
  }
}

export interface LotusMesh {
  root: THREE.Group
  /** The drawn ring on the water. Hidden where the water moves and has rings of its own (`wake.ts`). */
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
  dispose: () => void
}

/**
 * A drawing as meshes, `px` pixels to a drawing unit, standing on its own
 * origin (the water). Every mark keeps its place in paint order through its
 * depth, so marks can be merged by paint into one mesh each per part — a plant
 * is a handful of draw calls, not forty.
 */
export function buildLotus(drawing: Drawing, paints: LotusPaints, px: number): LotusMesh {
  const root = new THREE.Group()
  const base = new THREE.Group()
  const stemGroup = new THREE.Group()
  const head = new THREE.Group()
  const [ax, ay] = drawing.anchor
  head.position.set(ax * px, -ay * px, 0)
  root.add(base, stemGroup, head)

  const buckets = new Map<string, { group: THREE.Group; paint: Paint; xyz: number[] }>()
  drawing.marks.forEach((mark, order) => {
    const z = order * Z_STEP
    const group = mark.part === 'head' ? head : mark.part === 'stem' ? stemGroup : base
    const [ox, oy] = mark.part === 'head' ? [ax, ay] : [0, 0]
    const k = `${mark.part}|${key(mark.paint)}`
    let bucket = buckets.get(k)
    if (!bucket) {
      bucket = { group, paint: mark.paint, xyz: [] }
      buckets.set(k, bucket)
    }
    const xy: number[] = []
    if (mark.width === undefined) {
      const contour = mark.runs[0].map(([x, y]) => new THREE.Vector2(x, y))
      if (contour.length > 2 && contour[0].distanceTo(contour[contour.length - 1]) < 1e-6) contour.pop()
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, []))
        for (const v of [contour[a], contour[b], contour[c]]) xy.push(v.x, v.y)
    } else {
      for (const run of mark.runs) xy.push(...ribbon(run, mark.width))
    }
    for (let i = 0; i < xy.length; i += 2) bucket.xyz.push((xy[i] - ox) * px, -(xy[i + 1] - oy) * px, z)
  })

  // The stem is as tall as its tip is high; a dry pod's bowed stem bends
  // about the same root and carries its pod along the same curve.
  const height = Math.max(1, -ay * px)
  const geometries: THREE.BufferGeometry[] = []
  const bends: { bend: { value: number }; foot: { value: number }; material: THREE.MeshBasicMaterial }[] = []
  for (const { group, paint, xyz } of buckets.values()) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3))
    geometries.push(geometry)
    let material = paints.get(paint)
    if (group === stemGroup) {
      const b = paints.bendable(paint)
      b.height.value = height
      bends.push(b)
      material = b.material
    }
    group.add(new THREE.Mesh(geometry, material))
  }
  const rest = head.position.clone()

  return {
    root,
    base,
    stem: stemGroup,
    head,
    px,
    height,
    pose(bend, tilt, flip = 0) {
      for (const b of bends) b.bend.value = bend
      // The tip of the bent stem, from the same curve as the shader.
      head.position.set(rest.x + 0.5 * bend * height, rest.y - 0.1667 * bend * bend * height, rest.z)
      head.rotation.set(-flip * 0.8, 0, -(bend + tilt))
    },
    wet(level) {
      for (const b of bends) b.foot.value = level
    },
    dispose() {
      for (const g of geometries) g.dispose()
      for (const b of bends) paints.release(b.material)
    },
  }
}
