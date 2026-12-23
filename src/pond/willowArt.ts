/**
 * The weeping willow (`willow_crown` in `docs/tools/cast.py`, with a trunk to
 * hold it up and earth to stand on): one round crown, its boughs mostly hidden
 * in it, and long strands of narrow leaves falling out of it all the way
 * across. The strands behind are paler and thinner, which is all the depth a
 * flat willow has.
 *
 * The tree is one drawing. The strands are numbers — where each hangs, how
 * long, where its leaves are — because on the pond they move one by one
 * (`curtain.ts`). `drawStrands` draws them hanging still. Pure.
 */

import { ellipse, Pen, type Pt, type Sheet } from '../pet/ink.ts'
import { bush, mound, moundTop, tuft } from './groundArt.ts'
import { dice } from './weather.ts'

type Curve = [Pt, Pt, Pt, Pt]

const MOUND = { w: 64, h: 18 }
const TRUNK: Curve = [[-7, -9], [-13, -30], [-7, -48], [-1, -70]]
/** Up out of the trunk and into the crown. */
const BOUGHS: Curve[] = [
  [[-4, -56], [-16, -72], [-24, -78], [-38, -78]],
  [[-2, -64], [10, -78], [22, -82], [38, -80]],
  [[-3, -62], [-3, -76], [2, -88], [8, -96]],
]
/** The top of the crown at x. */
const crownTop = (x: number) => -106 + 38 * (Math.abs(x) / 56) ** 2
/** How big the rounds of leaf are there, and so where the crown ends and the strands come out of it. */
const crownBig = (x: number) => 14 - 3.5 * (Math.abs(x) / 50)
const crownFoot = (x: number) => crownTop(x) + 1.6 * crownBig(x)

function on([a, b, c, d]: Curve, t: number): Pt {
  const u = 1 - t
  return [0, 1].map((k) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]) as Pt
}

/** A limb that thins from `w0` to `w1` on the way. */
function taper(c: Curve, w0: number, w1: number): Pt[] {
  const left: Pt[] = []
  const right: Pt[] = []
  for (let i = 0; i <= 14; i += 1) {
    const t = i / 14
    const [x, y] = on(c, t)
    const [ax, ay] = on(c, Math.max(0, t - 0.02))
    const [bx, by] = on(c, Math.min(1, t + 0.02))
    const n = Math.hypot(bx - ax, by - ay) || 1
    const w = (w0 + (w1 - w0) * t) / 2
    left.push([x - ((by - ay) / n) * w, y + ((bx - ax) / n) * w])
    right.push([x + ((by - ay) / n) * w, y - ((bx - ax) / n) * w])
  }
  return [...left, ...right.reverse(), left[0]]
}

export interface StrandSpec {
  x: number
  y: number
  len: number
  /** Behind: paler, thinner, and behind the wood. */
  far: boolean
  /** How far its end hangs off the straight, units: no strand is ruled with a ruler. */
  curl: number
  /** Down the strand (0..1), and how each leaf is turned off it, radians. */
  leaves: { at: number; turn: number; size: number }[]
}

/** How many places there are in the crown for a strand, and how many are taken at a stage. */
const PLACES = 37
const strandsAt = (level: number) => 22 + 7 * level

/** The strands at a stage: the same ones, and more in between. */
export function willowStrands(level: number): StrandSpec[] {
  const out: StrandSpec[] = []
  for (let i = 0; i < PLACES; i += 1) {
    // Taken evenly out of the full crown, so a stage more fills the gaps.
    if ((i * 11) % PLACES >= strandsAt(level)) continue
    const r = dice(977 + i * 17)
    const x = -55 + (110 * (i + 0.2 + 0.6 * r())) / PLACES
    const far = i % 3 === 1
    // Out of the crown at different heights, not off one line like a fringe.
    const y = crownFoot(x) - (far ? 10 : 1 + 6 * r())
    // Down to the grass over the mound, and to just off the water past it.
    const room = moundTop(x, MOUND.w, MOUND.h) - 3 - y
    // Fewer hang all the way down in front of the trunk, or there is no tree in there.
    const trunk = Math.abs(x + 5) < 13 ? 0.6 : 1
    const len = room * (0.62 + 0.36 * r()) * (far ? 0.92 : 1) * trunk
    const count = Math.max(4, Math.round(len / 4.8))
    const leaves = Array.from({ length: count }, (_, k) => ({
      at: k === count - 1 ? 1 : (k + 0.7) / count,
      turn: k === count - 1 ? 0 : ((k % 2 ? 1 : -1) * (20 + 14 * r()) * Math.PI) / 180,
      size: 6.4 + 2 * r(),
    }))
    out.push({ x, y, len, far, curl: (r() - 0.5) * 7, leaves })
  }
  return out
}

/** Where a strand hangs when nothing moves it, `u` of the way down. */
export const restAt = (q: StrandSpec, u: number): Pt => [q.x + q.curl * u ** 1.6, q.y + q.len * u]

/** One leaf, pointing down its strand from (0, 0): across, along. */
export const LEAF: Pt[] = [[0, 0], [0.13, 0.25], [0.15, 0.5], [0.09, 0.78], [0, 1], [-0.09, 0.78], [-0.15, 0.5], [-0.13, 0.25]]

/** Strands hanging still, for where nobody is close enough to see them move. */
export function drawStrands(s: Sheet, level: number, far: boolean) {
  for (const q of willowStrands(level)) {
    if (q.far !== far) continue
    const pen = new Pen().M(q.x, q.y)
    for (let i = 1; i <= 8; i += 1) pen.L(...restAt(q, i / 8))
    s.stroke('line', pen.done(), far ? 0.8 : 1.1)
    for (const l of q.leaves) {
      const [x, y] = restAt(q, l.at)
      const c = Math.cos(l.turn)
      const n = Math.sin(l.turn)
      const run = [...LEAF, LEAF[0]].map(([a, b]): Pt => [x + (a * c + b * n) * l.size, y + (b * c - a * n) * l.size])
      if (far) s.fill('padVein', [run])
      else s.shape('pad', [run], 0.8)
    }
  }
}

/** The crown: rounds of leaf in one outline, lit from above, with the fall of the leaves drawn on it. */
function crown(s: Sheet) {
  const r = dice(4211)
  const rounds = Array.from({ length: 9 }, (_, i) => {
    const x = -50 + 12.5 * i
    const big = crownBig(x) + 1.5 * r() - 0.75
    return { x, y: crownTop(x) + big * 0.8, big }
  })
  for (const { x, y, big } of rounds) s.stroke('line', [ellipse(x, y, big, big * 0.82, 20)], 3.2)
  for (const { x, y, big } of rounds) s.fill('padVein', [ellipse(x, y, big, big * 0.82, 20)])
  for (const { x, y, big } of rounds) s.fill('pad', [ellipse(x - big * 0.08, y - big * 0.14, big * 0.88, big * 0.64, 20)])
  for (let i = 0; i < 22; i += 1) {
    const x = -50 + (100 * (i + r())) / 22
    const y = crownTop(x) + 5 + 0.75 * crownBig(x) * r()
    s.stroke({ tone: 'line', over: 'pad', alpha: 0.5 }, new Pen().M(x, y).Q(x * 1.03, y + 3, x * 1.04, y + 6).done(), 0.9)
  }
}

/** The tree without its strands: earth, wood, and what grows round its foot. */
export function drawWillowTree(s: Sheet, level: number) {
  const foot = (x: number) => moundTop(x, MOUND.w, MOUND.h) + 2
  mound(s, MOUND.w, MOUND.h)
  if (level >= 1) bush(s, 24, foot(24), 9, 3)
  s.as('base', () => {
    const wood = [taper(TRUNK, 13, 7), taper(BOUGHS[0], 5, 2), taper(BOUGHS[1], 5, 2), taper(BOUGHS[2], 4, 2)]
    // One outline round all of it, then the wood: a fork has no line across it.
    for (const w of wood) s.stroke('line', [w], 3.2)
    for (const w of wood) s.fill('spot', [w])
    s.stroke({ tone: 'line', over: 'spot', alpha: 0.5 }, new Pen().M(-9, -16).Q(-13, -32, -6, -50).M(-4, -14).Q(-8, -26, -5, -36).done(), 1.1)
    crown(s)
  })
  bush(s, -40, foot(-40) + 1, 11, 1)
  tuft(s, -13, foot(-13) + 4, 13, 2)
  tuft(s, -4, foot(-4) + 5, 10, 7)
  tuft(s, 9, foot(9) + 2, 15, 4)
  tuft(s, 38, foot(38) + 2, 13, 6)
  if (level >= 1) tuft(s, -56, foot(-56) + 1, 11, 8)
  if (level >= 2) {
    bush(s, 51, foot(51) + 1, 8, 5)
    tuft(s, 27, foot(27) + 4, 13, 9)
  }
}

/** Where a bird can sit in it: three places on top of the crown. */
export const WILLOW_PERCH: Pt[] = [-34, 12, 40].map((x) => [x, crownTop(x) + 2])
