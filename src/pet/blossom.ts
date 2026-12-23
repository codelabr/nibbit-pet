import * as THREE from 'three'
import { ellipse, mul, Pen, type Pt, rotate, Sheet, translate } from './ink.ts'
import { buildLotus, type Drawing, type LotusMesh, type LotusPaints } from './lotus.ts'

/**
 * Tết in the corner (UX §9, "Tết âm lịch"; plan M2-13): a blossoming branch
 * reaching in from the left edge of the screen, a petal let go now and then,
 * and the frog sitting with a lucky-money envelope held to its belly until
 * the pond is opened.
 *
 * Ported mark for mark from `docs/tools/cast.py` ("New year"). Ink has no pink
 * and no yellow, so a peach branch and an apricot branch are one drawing: five
 * round petals on bare dark wood, for the north of Vietnam, the south, China
 * and Korea alike. And there is no red: the envelope is known by its shape —
 * the flap, the round seal and the flower printed on it.
 */

const SW = 2.6

function ell(s: Sheet, cx: number, cy: number, rx: number, ry: number, fill: 'eye' | 'belly' | 'spot' | null, sw = SW, rot = 0) {
  const run = ellipse(0, 0, rx, ry, 24)
  s.within(mul(translate(cx, cy), rotate(rot, 0, 0)), () => {
    if (fill) s.fill(fill, [run])
    if (sw > 0) s.stroke('line', [run], sw, !!fill)
  })
}

/** Five round petals, a dark eye, and five fine lines from it (`blossom`). */
function flower(s: Sheet, x: number, y: number, r: number, rot: number, fill: 'eye' | 'spot' = 'eye') {
  s.within(mul(translate(x, y), rotate(rot, 0, 0)), () => {
    for (let a = -90; a < 270; a += 72) {
      const t = (a * Math.PI) / 180
      ell(s, 0.6 * r * Math.cos(t), 0.6 * r * Math.sin(t), 0.5 * r, 0.5 * r, fill, 1.2)
    }
    s.fill('spot', [ellipse(0, 0, 0.3 * r, 0.3 * r, 16)])
    const p = new Pen()
    for (let a = -54; a < 306; a += 72) {
      const t = (a * Math.PI) / 180
      p.M(0, 0).L(0.46 * r * Math.cos(t), 0.46 * r * Math.sin(t))
    }
    s.stroke('line', p.done(), 0.8)
  })
}

const bud = (s: Sheet, x: number, y: number, rot: number, r = 2.6) => ell(s, x, y, r, r * 1.35, 'belly', 1.2, rot)

/** A petal on its own, falling or fallen (`fallen_petal`). */
export function drawPetal(): Drawing {
  const s = new Sheet()
  s.as('head', () => ell(s, 0, 0, 2.8, 1.8, 'eye', 1))
  return { marks: s.marks, anchor: [0, 0] }
}

/** Tapered wood, every segment's ink first and then every fill, so a twig meets its bough with no seam. */
function wood(s: Sheet, segs: [Pt[], number, number][]) {
  const ink: [Pt, Pt, number][] = []
  for (const [pts, w0, w1] of segs) {
    const n = pts.length - 1
    for (let i = 0; i < n; i += 1) ink.push([pts[i], pts[i + 1], w0 + ((w1 - w0) * (i + 0.5)) / n])
  }
  for (const [a, b, w] of ink) s.stroke('line', [[a, b]], w + 2.6)
  for (const [a, b, w] of ink) s.stroke('spot', [[a, b]], w)
}

const BRANCH: [Pt[], number, number][] = [
  [[[-66, -50], [-44, -42], [-20, -33], [4, -28], [26, -17], [48, -6]], 7.5, 2.2],
  [[[-30, -36], [-24, -50], [-12, -59]], 3.4, 1.6],
  [[[-2, -29], [6, -43], [18, -49]], 3.0, 1.4],
  [[[16, -22], [22, -8], [18, 6]], 3.0, 1.4],
  [[[-46, -43], [-42, -26], [-48, -12]], 3.4, 1.5],
]
/** x, y, radius, turn: where the open flowers are, which is where a petal falls from. */
export const BRANCH_FLOWERS: [number, number, number, number][] = [
  [-12, -59, 6.4, 10],
  [18, -49, 6, -8],
  [48, -6, 6.4, 20],
  [18, 6, 5.4, 0],
  [-48, -12, 5.8, 30],
  [-28, -45, 5.2, -12],
  [6, -35, 4.8, 14],
  [32, -14, 5, -20],
]
const BRANCH_BUDS: [number, number, number][] = [
  [-6, -56, -30],
  [24, -45, 40],
  [40, -12, 60],
  [-40, -30, -20],
  [12, -2, 10],
  [-20, -38, 0],
]

/** The branch, its base at (-66, -50) — which is where the screen's edge goes. */
export function drawBranch(): Drawing {
  const s = new Sheet()
  s.as('head', () => {
    wood(s, BRANCH)
    for (const [x, y, r] of BRANCH_BUDS) bud(s, x, y, r)
    for (const [x, y, r, a] of BRANCH_FLOWERS) flower(s, x, y, r, a)
  })
  return { marks: s.marks, anchor: [-66, -50] }
}

/** The envelope, shut or torn open (`envelope_svg`), centred on (0, 0). */
export function drawEnvelope(opened = false): Drawing {
  const s = new Sheet()
  s.as('head', () => {
    const body = new Pen().M(-11, -14).Q(-11, -16, -9, -16).L(9, -16).Q(11, -16, 11, -14).L(11, 14).Q(11, 16, 9, 16).L(-9, 16).Q(-11, 16, -11, 14).Z().done()
    if (opened) {
      s.shape('spot', new Pen().M(-11, -15).L(0, -29).L(11, -15).done(), 2)
      ell(s, 0, -16, 5.4, 7, 'belly', 1.8)
      s.fill('spot', [ellipse(0, -22.4, 1.8, 1.2, 12)])
      s.shape('belly', body, 2.2)
      s.stroke('line', new Pen().M(-11, -15).L(11, -15).done(), 1.6)
    } else {
      s.shape('belly', body, 2.2)
      s.stroke('line', new Pen().M(-11, -15).L(0, -3).L(11, -15).done(), 1.8)
      ell(s, 0, -3, 3.3, 3.3, 'spot', 1.4)
    }
    flower(s, 0, 7, 4.6, 0, 'spot')
  })
  return { marks: s.marks, anchor: [0, 0] }
}

// ── Drawn ───────────────────────────────────────────────────────────────────

/** How big the branch is drawn, px a unit: about 180px from the screen's edge to its tip. */
export const BRANCH_PX = 1.6
/** How high its base comes in from the left edge, above the ground. */
export const BRANCH_Y = 210

interface Petal {
  mesh: LotusMesh
  x: number
  y: number
  vx: number
  vy: number
  spin: number
  age: number
  phase: number
  /** Seconds on the ground; null while falling. */
  down: number | null
}

export interface Blossom {
  root: THREE.Group
  setShown: (on: boolean) => void
  /** The wind's lean at the branch, for its sway and the petals' drift. */
  step: (dt: number, wind: number) => void
  dispose: () => void
}

/**
 * The branch and its petals. A petal leaves now and then — every half a
 * minute to a minute and a half, which is rare on purpose: the corner is
 * quiet in working hours (UX §9) — and flutters down, drifting with the
 * corner's breeze, to the ground, where it is gone.
 */
export function createBlossom(paints: LotusPaints, calm: boolean): Blossom {
  const root = new THREE.Group()
  root.visible = false
  const branch = buildLotus(drawBranch(), paints, BRANCH_PX)
  // Its anchor is the base: put that on the screen's edge.
  branch.root.position.set(-branch.head.position.x, -branch.head.position.y, 0)
  const pivot = new THREE.Group()
  pivot.add(branch.root)
  pivot.position.set(0, BRANCH_Y, -40)
  root.add(pivot)
  const petals: Petal[] = []
  let nextIn = 6
  let sway = 0
  let swayV = 0

  function drop() {
    const [x, y] = BRANCH_FLOWERS[Math.floor(Math.random() * BRANCH_FLOWERS.length)]
    const mesh = buildLotus(drawPetal(), paints, BRANCH_PX)
    root.add(mesh.root)
    petals.push({
      mesh,
      x: (x + 66) * BRANCH_PX,
      y: BRANCH_Y - (y + 50) * BRANCH_PX,
      vx: 0,
      vy: 0,
      spin: Math.random() * Math.PI,
      age: 0,
      phase: Math.random() * Math.PI * 2,
      down: null,
    })
  }
  const remove = (p: Petal) => {
    p.mesh.root.removeFromParent()
    p.mesh.dispose()
  }

  return {
    root,
    setShown(on) {
      root.visible = on
      if (!on) {
        for (const p of petals) remove(p)
        petals.length = 0
      }
    },
    step(dt, wind) {
      if (!root.visible) return
      if (!calm) {
        // A branch held at one end: a slow spring, the wind its rest angle.
        const target = -wind * 0.6
        swayV += (14 * (target - sway) - 2.2 * swayV) * dt
        sway += swayV * dt
        pivot.rotation.z = sway
        nextIn -= dt
        if (nextIn <= 0 && petals.length < 3) {
          drop()
          nextIn = 30 + Math.random() * 60
        }
      }
      for (let i = petals.length - 1; i >= 0; i -= 1) {
        const p = petals[i]
        p.age += dt
        if (p.down === null) {
          // Falling as a leaf falls: slowly, side to side, with the breeze.
          p.vy = -22
          p.vx = 14 + 260 * wind + 18 * Math.sin(p.age * 2.3 + p.phase)
          p.x += p.vx * dt
          p.y += p.vy * dt
          p.spin += dt * 1.7
          if (p.y <= 2) {
            p.y = 2
            p.down = 0
          }
        } else {
          // On the ground it lies a moment, then shrinks away.
          p.down += dt
          const left = Math.min(1, Math.max(0, 1 - (p.down - 1.5) / 1.5))
          p.mesh.root.scale.setScalar(left)
          if (left <= 0.02) {
            remove(p)
            petals.splice(i, 1)
            continue
          }
        }
        p.mesh.root.position.set(p.x, p.y, -39)
        p.mesh.root.rotation.z = Math.sin(p.spin) * 0.9
      }
    },
    dispose() {
      for (const p of petals) remove(p)
      branch.dispose()
      root.removeFromParent()
    },
  }
}

/**
 * The envelope in the frog's hands, in the frog's own units (1 is its
 * height): held to its belly the way `cast-frog-envelope` holds it. Flattened
 * in depth, so its paint order does not reach back through the frog.
 */
export function buildEnvelope(paints: LotusPaints, opened = false): LotusMesh {
  const mesh = buildLotus(drawEnvelope(opened), paints, 1.6 / 100)
  mesh.root.position.set(-mesh.head.position.x, 0.33 - mesh.head.position.y, 0.47)
  mesh.root.scale.z = 0.05
  return mesh
}
