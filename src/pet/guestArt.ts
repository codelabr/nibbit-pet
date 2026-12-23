/**
 * The pond's guests as Appendix A draws them (`docs/tools/cast.py`, "Guests"),
 * one drawing per pose, ported mark for mark like the lotus (`lotus.ts`).
 * Pure: a pose is a list of marks; `guests.ts` turns them into meshes and
 * moves them.
 *
 * A guest's poses are a flip-book rather than a rig. Each of these animals
 * does two or three things in the corner — flies, perches, gulps, hides — and
 * a frame per thing, swapped at the right moment, is what Appendix A already
 * draws. Bones would buy motion nobody at 20 pixels can see.
 *
 * Two departures from the drawings, both forced by the desktop being the
 * background rather than a page:
 * - A wing's fill is really see-through (`{ tone, alpha }` with no `over`),
 *   because what is behind it is somebody's spreadsheet and cannot be mixed in
 *   advance. Every other translucent mark lies on a fill of the drawing's own
 *   and is mixed as it is everywhere else.
 * - Water, rings and motion lines are left out: the corner's own water draws
 *   rings where something touches it (`pad.ts`), and the pond window will draw
 *   its own.
 */

import { type Drawing } from './lotus.ts'
import { clipConvex, ellipse, mul, type Paint, Pen, type Pt, rotate, scale, Sheet, translate } from './ink.ts'

export type GuestKind =
  | 'dragonfly'
  | 'butterfly'
  | 'fish'
  | 'snail'
  | 'firefly'
  | 'tadpole'
  | 'turtle'
  | 'kingfisher'
  | 'heron'

export const GUESTS: GuestKind[] = [
  'dragonfly',
  'butterfly',
  'fish',
  'snail',
  'firefly',
  'tadpole',
  'turtle',
  'kingfisher',
  'heron',
]

const SW = 2.6

// ── The pen, the way cast.py holds it ───────────────────────────────────────

type Fill = Paint | null

function ell(s: Sheet, cx: number, cy: number, rx: number, ry: number, fill: Fill, sw = SW, stroke: Fill = 'line') {
  const run = ellipse(cx, cy, rx, ry, Math.max(16, Math.round(Math.max(rx, ry) * 2.2)))
  if (fill) s.fill(fill, [run])
  if (stroke) s.stroke(stroke, [run], sw, !!fill)
}

const circ = (s: Sheet, cx: number, cy: number, r: number, fill: Fill, sw = SW, stroke: Fill = 'line') =>
  ell(s, cx, cy, r, r, fill, sw, stroke)

function draw(s: Sheet, runs: Pt[][], fill: Fill, sw = SW, stroke: Fill = 'line') {
  if (fill) s.fill(fill, runs)
  if (stroke) s.stroke(stroke, runs, sw, !!fill)
}

/** `seg()`: a capsule from p1 (radius r1) to p2 (radius r2). */
function seg([x1, y1]: Pt, r1: number, [x2, y2]: Pt, r2: number): Pt[][] {
  const dx = x2 - x1
  const dy = y2 - y1
  const n = Math.hypot(dx, dy) || 1
  const a = Math.atan2(dx / n, -dy / n)
  const out: Pt[] = []
  for (let i = 0; i <= 10; i += 1) {
    const t = a - (Math.PI * i) / 10
    out.push([x2 + r2 * Math.cos(t), y2 + r2 * Math.sin(t)])
  }
  for (let i = 0; i <= 10; i += 1) {
    const t = a + Math.PI - (Math.PI * i) / 10
    out.push([x1 + r1 * Math.cos(t), y1 + r1 * Math.sin(t)])
  }
  out.push(out[0])
  return [out]
}

/** `limb()`: a bent stroke with an outline. */
function limb(s: Sheet, x1: number, y1: number, x2: number, y2: number, w: number, bend: number, fill: Paint) {
  const dx = x2 - x1
  const dy = y2 - y1
  const n = Math.hypot(dx, dy) || 1
  const run = new Pen()
    .M(x1, y1)
    .Q((x1 + x2) / 2 - (dy / n) * bend, (y1 + y2) / 2 + (dx / n) * bend, x2, y2)
    .done()
  s.stroke('line', run, w + 2 * SW)
  s.stroke(fill, run, w)
}

/** `shaded()`: a two-band toon fill, the lit side up and left as the key light falls. */
function shaded(s: Sheet, cx: number, cy: number, rx: number, ry: number, fill: Paint = 'skin', shade: Paint = 'spot', sw = SW, k: [number, number] = [0.13, 0.16]) {
  ell(s, cx, cy, rx, ry, shade, 0, null)
  s.fill(fill, [clipConvex(ellipse(cx - rx * k[0], cy - ry * k[1], rx * 0.93, ry * 0.88, 40), ellipse(cx, cy, rx, ry, 40))])
  s.stroke('line', [ellipse(cx, cy, rx, ry, 40)], sw, true)
}

/** A wing, seen through: its own see-through fill, an outline and a vein. */
function wing(s: Sheet, x: number, y: number, ang: number, length: number, w: number, op = 0.78, sw = 1.3) {
  const d = new Pen()
    .M(0, 0)
    .C(length * 0.2, -w, length * 0.8, -w, length, 0)
    .C(length * 0.8, w * 0.8, length * 0.2, w * 0.8, 0, 0)
    .Z()
    .done()
  s.within(mul(translate(x, y), rotate(ang)), () => {
    draw(s, d, { tone: 'eye', alpha: op }, sw)
    s.stroke({ tone: 'line', alpha: 0.45 }, new Pen().M(length * 0.1, 0).H(length * 0.85).done(), 0.9)
  })
}

const line = (s: Sheet, d: Pen, sw: number, paint: Paint = 'line') => s.stroke(paint, d.done(), sw)

// ── The guests ──────────────────────────────────────────────────────────────

function dragonflyFlying(s: Sheet, flutter: boolean) {
  s.within(mul(translate(6, 12), rotate(-6)), () => {
    if (flutter)
      for (const [x, a, l] of [
        [2, 196, 42],
        [8, 188, 46],
        [2, 160, 40],
        [8, 150, 44],
      ])
        wing(s, x, -1, a, l, 7, 0.16, 0.9)
    wing(s, 5, -2, -112, 38, 7, 0.42, 1.1)
    wing(s, 11, -2, -96, 42, 7, 0.42, 1.1)
    draw(s, seg([-2, 6], 3.8, [-58, 16], 2.0), 'spot', 2)
    for (const [x, y, h] of [
      [-12, 7.8, 3.4],
      [-22, 9.5, 3.1],
      [-32, 11.3, 2.8],
      [-42, 13, 2.5],
      [-50, 14.4, 2.2],
    ])
      line(s, new Pen().M(x, y - h).l(0, 2 * h), 1, { tone: 'line', over: 'spot', alpha: 0.55 })
    line(s, new Pen().M(4, 10).l(-3, 8).l(4, 3).M(9, 10).l(0, 9).l(5, 2).M(13, 9).l(4, 7).l(5, 1), 1.3)
    ell(s, 7, 4, 10, 7.5, 'skin', 2)
    line(s, new Pen().M(2, 0).Q(7, -3, 12, 0), 1.6, 'spot')
    circ(s, 19, 1, 7.6, 'puff', 1.9)
    circ(s, 21, -1.5, 2, 'eye', 0, null)
    wing(s, 5, -2, -128, 44, 8)
    wing(s, 11, -2, -106, 48, 8)
  })
}

function dragonflyPerched(s: Sheet) {
  wing(s, -2, -6, 188, 46, 6, 0.7)
  wing(s, -2, -2, 176, 40, 6, 0.7)
  limb(s, -6, 2, -52, 8, 4.5, 2, 'spot')
  for (const [x, y] of [
    [-18, 1],
    [-28, 3],
    [-38, 4],
  ])
    line(s, new Pen().M(x, y).l(0, 4), 1, { tone: 'line', over: 'spot', alpha: 0.6 })
  line(s, new Pen().M(2, 6).l(-2, 8).M(6, 6).l(1, 8).M(10, 5).l(3, 7), 1.4)
  ell(s, 4, 0, 8, 6, 'skin', 2)
  circ(s, 14, -2, 6.5, 'puff', 1.8)
}

const FORE = () =>
  new Pen().M(0, 0).C(2, -20, 4, -42, -4, -52).C(-18, -54, -32, -42, -32, -28).C(-24, -16, -12, -6, 0, 0).Z().done()
const HIND = () =>
  new Pen().M(-2, 2).C(-10, -6, -24, -22, -36, -20).C(-44, -10, -34, 6, -18, 10).C(-10, 10, -4, 6, -2, 2).Z().done()

function butterflyFlying(s: Sheet, open: number) {
  s.within(translate(6, 18), () => {
    s.within(mul(rotate(20), translate(3, -1)), () => {
      draw(s, HIND(), 'spot', 1.8)
      draw(s, FORE(), 'spot', 1.8)
    })
    draw(s, seg([-16, 7], 3.6, [8, 2], 3.0), 'line', 1.2)
    circ(s, 12, 0.5, 4.4, 'line', 0, null)
    line(s, new Pen().M(13, -3).Q(18, -14, 28, -18).M(11, -3).Q(14, -16, 22, -23), 1.3)
    circ(s, 28, -18, 1.9, 'line', 0, null)
    circ(s, 22, -23, 1.9, 'line', 0, null)
    line(s, new Pen().M(-4, 9).l(-3, 7).M(2, 8).l(0, 8).M(7, 6).l(4, 7), 1.2)
    // The near pair, folded down by `open` (1 is the drawing, wings up in a V).
    s.within(scale(1, open), () => {
      draw(s, HIND(), 'belly', 2)
      draw(s, FORE(), 'belly', 2)
      circ(s, -17, -34, 5.4, 'spot', 0, null)
      circ(s, -17, -34, 2, 'belly', 0, null)
      circ(s, -26, -6, 3.6, 'spot', 0, null)
      line(
        s,
        new Pen().M(-2, -4).Q(-10, -26, -10, -46).M(-3, -2).Q(-18, -18, -28, -30).M(-5, 3).Q(-20, -6, -32, -14),
        1,
        { tone: 'line', over: 'belly', alpha: 0.42 },
      )
      line(s, new Pen().M(-4, -52).C(-18, -54, -32, -42, -32, -28), 3.2, { tone: 'spot', over: 'belly', alpha: 0.55 })
    })
  })
}

/** Turned to look the way it flies. */
function butterflyPerched(s: Sheet) {
  s.within(mul(scale(-1, 1), translate(-4, 20)), () => {
    draw(s, new Pen().M(0, 0).C(-8, -30, 8, -58, 30, -50).C(42, -32, 26, -8, 0, 0).Z().done(), 'belly', 2)
    draw(s, new Pen().M(0, 0).C(10, -6, 26, -10, 30, 4).C(24, 14, 8, 10, 0, 0).Z().done(), 'belly', 2)
    circ(s, 16, -34, 5, 'spot', 0, null)
    limb(s, -16, 2, 10, 2, 4.5, 0, 'line')
    circ(s, -18, -1, 4, 'line', 0, null)
    line(s, new Pen().M(-19, -4).Q(-26, -18, -34, -20), 1.3)
    circ(s, -34, -20, 1.8, 'line', 0, null)
    line(s, new Pen().M(-8, 4).l(-2, 6).M(0, 4).l(0, 6), 1.3)
  })
}

/** `tail` is how much of its tail shows: swept to one side it is seen from its edge. */
function fishBody(s: Sheet, fill: Paint, stroke: Fill, tail = 1) {
  draw(s, new Pen().M(28, 0).L(28 + 20 * tail, -14).L(28 + 16 * tail, 0).L(28 + 20 * tail, 14).Z().done(), fill, 2, stroke)
  draw(s, new Pen().M(-40, 0).C(-26, -16, 10, -16, 30, 0).C(10, 16, -26, 16, -40, 0).Z().done(), fill, 2.2, stroke)
  draw(s, new Pen().M(-6, -10).Q(4, -22, 14, -12).done(), fill, 1.8, stroke)
}

function fishGulp(s: Sheet) {
  s.within(translate(0, -18), () => {
    draw(s, new Pen().M(-26, 40).C(-26, 10, -14, -10, 0, -16).C(14, -10, 26, 10, 26, 40).Z().done(), 'belly', 2.4)
    circ(s, -14, 8, 6, 'spot', 0, null)
    circ(s, 14, 22, 5, 'spot', 0, null)
    ell(s, 0, -12, 7, 4.5, 'line', 1.6)
    circ(s, -10, 2, 3.4, 'eye', 1.4)
    circ(s, 10, 2, 3.4, 'eye', 1.4)
    circ(s, -10, 2.4, 1.6, 'line', 0, null)
    circ(s, 10, 2.4, 1.6, 'line', 0, null)
  })
  for (const [x, y] of [
    [-30, -14],
    [28, -22],
    [34, -8],
  ])
    circ(s, x, y, 2.4, 'eye', 1)
}

function snail(s: Sheet, inside = false) {
  // Drawn in, all that shows under the shell is the edge of its foot.
  if (inside) draw(s, new Pen().M(-14, 10).Q(4, 4, 24, 10).C(28, 12, 28, 17, 24, 18).L(-12, 17).Q(-18, 15, -14, 10).Z().done(), 'belly', 2.2)
  else draw(s, new Pen().M(-36, 16).C(-38, 6, -30, 0, -24, 2).L(24, 10).C(30, 12, 32, 16, 28, 18).Z().done(), 'belly', 2.2)
  if (!inside) {
    line(s, new Pen().M(-30, 4).L(-38, -14).M(-24, 3).L(-28, -16), 2)
    circ(s, -38, -15, 2.8, 'line', 0, null)
    circ(s, -28, -17, 2.8, 'line', 0, null)
  }
  shaded(s, 6, -8, 20, 19, 'puff', 'spot')
  // The coil: a spiral in from the shell's middle.
  const coil = new Pen().M(3, -8)
  for (let i = 1; i <= 40; i += 1) {
    const t = i / 40
    const a = Math.PI + t * Math.PI * 3.2
    const r = 3 + 9 * t
    coil.L(6 + r * Math.cos(a), -8 - r * Math.sin(a))
  }
  line(s, coil, 1.8)
}

function firefly(s: Sheet, lit: boolean) {
  if (lit)
    for (const [r, o] of [
      [34, 0.08],
      [22, 0.14],
      [13, 0.3],
    ])
      circ(s, 14, 0, r, { tone: 'eye', alpha: o }, 0, null)
  ell(s, -2, 0, 14, 6, 'skin', 2)
  draw(s, new Pen().M(-14, -4).C(-6, -12, 8, -10, 10, -3).L(-12, -2).Z().done(), 'spot', 1.8)
  ell(s, 12, 0, 6, 5.5, lit ? 'eye' : 'belly', 1.8)
  circ(s, -16, -2, 4, 'line', 0, null)
  line(s, new Pen().M(-18, -5).Q(-24, -14, -30, -14).M(-17, -6).Q(-20, -16, -24, -20), 1.2)
  wing(s, -6, -6, 200, 18, 5, 0.55, 1)
}

/** `tadpole()`, with the tail's S moved along by `phase` so it can swim. */
function tadpole(s: Sheet, phase: number) {
  const L = 50
  const top: Pt[] = []
  const bot: Pt[] = []
  const mid: [number, number, number][] = []
  for (let i = 0; i < 25; i += 1) {
    const t = i / 24
    const x = 2 + L * t
    const y = 2.0 * Math.sin(t * Math.PI * 1.5 + phase) * Math.min(1, t * 3)
    const r = 5.6 * (1 - t) ** 0.9 + 0.5
    const h = 7 * Math.sin(Math.PI * Math.min(t * 1.1, 1)) ** 0.7 * (1 - 0.3 * t)
    top.push([x, y - r - h])
    bot.push([x, y + r + h * 0.85])
    mid.push([x, y, r])
  }
  s.within(translate(-10, 2), () => {
    const fin = [...top, ...bot.reverse()]
    fin.push(fin[0])
    // The fin is glassy, but it lies over water in both ponds.
    draw(s, [fin], { tone: 'eye', over: 'water', alpha: 0.55 }, 1.5)
    const muscle: Pt[] = [...mid.map(([x, y, r]): Pt => [x, y - r]), ...mid.reverse().map(([x, y, r]): Pt => [x, y + r])]
    muscle.push(muscle[0])
    draw(s, [muscle], 'skin', 1.8)
    mid.reverse()
    s.stroke({ tone: 'spot', over: 'skin', alpha: 0.8 }, [mid.slice(0, 20).map(([x, y, r]): Pt => [x, y - r * 0.45])], 2)
    shaded(s, -12, 0, 15, 12, 'skin', 'spot', SW, [0.06, 0.22])
    circ(s, -12, 2, 1.1, 'spot', 0, null)
    circ(s, -4, -3, 1.2, 'spot', 0, null)
    const er = 3.6
    circ(s, -14, -10.5, er * 0.8, 'skin', 1.4)
    circ(s, -19, -6, er, 'eye', 1.5)
    circ(s, -20.2, -6.2, er * 0.55, 'line', 0, null)
    circ(s, -20.8, -7, er * 0.18, 'eye', 0, null)
    line(s, new Pen().M(-27, 1).Q(-25, 3, -23, 2), 1.4)
  })
}

function rock(s: Sheet, cx: number, cy: number, w: number, h: number) {
  const d = new Pen()
    .M(cx - w, cy)
    .C(cx - w, cy - h * 1.2, cx + w * 0.6, cy - h * 1.4, cx + w, cy)
    .C(cx + w * 0.4, cy + h * 0.25, cx - w * 0.5, cy + h * 0.25, cx - w, cy)
    .Z()
    .done()
  s.fill('spot', d)
  // The lit face, clipped to the rock (which is convex: a dome on a shallow belly).
  s.fill('puff', [clipConvex(ellipse(cx - w * 0.2, cy - h * 0.6, w * 0.85, h * 0.85, 40), d[0])])
  s.stroke('line', d, 2.4, true)
}

function turtle(s: Sheet, hidden: boolean) {
  rock(s, 0, 22, 58, 26)
  if (!hidden) {
    limb(s, 26, -8, 46, -20, 9, -4, 'belly')
    ell(s, 50, -22, 10, 8, 'belly', 2.2)
    circ(s, 54, -24, 2.2, 'line', 0, null)
    line(s, new Pen().M(54, -18).Q(57, -17, 59, -19), 1.4)
    ell(s, -26, 2, 8, 5, 'belly', 2)
    ell(s, 22, 2, 8, 5, 'belly', 2)
  }
  draw(s, new Pen().M(-34, -4).C(-32, -40, 30, -40, 34, -4).Z().done(), 'skin', 2.4)
  line(
    s,
    new Pen().M(-18, -4).L(-12, -22).H(10).L(16, -4).M(-12, -22).L(0, -32).L(10, -22).M(-26, -16).L(-12, -22).M(24, -16).L(10, -22),
    1.6,
    { tone: 'line', over: 'skin', alpha: 0.7 },
  )
  line(s, new Pen().M(-38, -4).H(38), 4 + 2 * SW)
  line(s, new Pen().M(-38, -4).H(38), 4, 'belly')
  if (hidden) {
    ell(s, 32, -8, 6, 4, 'line', 0, null)
    circ(s, 30, -9, 1.3, 'eye', 0, null)
    circ(s, 34, -9, 1.3, 'eye', 0, null)
  }
}

function kingfisherBody(s: Sheet) {
  draw(s, new Pen().M(-8, 12).L(-22, 34).L(-12, 36).Z().done(), 'skin', 2)
  shaded(s, 0, -4, 15, 20, 'skin', 'spot', SW, [0.1, 0.1])
  draw(s, new Pen().M(8, -14).C(14, -2, 12, 10, 4, 14).C(10, 2, 10, -8, 8, -14).Z().done(), 'belly', 1.6)
  draw(s, new Pen().M(10, -30).L(42, -26).L(10, -22).Z().done(), 'line', 1.6)
  circ(s, 0, -28, 12, 'skin', 2.2)
  circ(s, 4, -31, 4, 'eye', 1.4)
  circ(s, 5, -30.6, 2, 'line', 0, null)
  line(s, new Pen().M(-12, -2).Q(-4, 10, 6, 8), 1.4, { tone: 'line', over: 'skin', alpha: 0.6 })
}

function kingfisherPerched(s: Sheet) {
  const branch = new Pen().M(-60, 44).Q(-10, 30, 60, 20).done()
  s.stroke('line', branch, 6 + 2 * SW)
  s.stroke('spot', branch, 6)
  line(s, new Pen().M(30, 24).l(12, -14).M(36, 22).l(4, -8), 2)
  s.within(translate(-4, 2), () => {
    kingfisherBody(s)
    line(s, new Pen().M(-2, 16).l(0, 10).M(4, 16).l(0, 10), 2)
  })
}

/** On a lotus rather than its willow branch: the corner has no branch to bring. */
function kingfisherSitting(s: Sheet) {
  kingfisherBody(s)
  line(s, new Pen().M(-2, 16).l(0, 10).M(4, 16).l(0, 10), 2)
}

function kingfisherDiving(s: Sheet) {
  s.within(mul(translate(0, -4), rotate(100)), () => kingfisherBody(s))
}

function heron(s: Sheet, foot: 0 | 1) {
  s.within(mul(translate(-4, 6), scale(0.9)), () => {
    // Standing on one leg, and once in a while on the other.
    const x = foot ? 6 : -2
    line(s, new Pen().M(x, -2).L(x, 46), 2.6)
    line(s, new Pen().M(x - 6, 46).H(x + 6).M(x, 46).l(-6, 4), 2)
    line(s, new Pen().M(foot ? -4 : 4, -2).L(foot ? -14 : 14, 10).L(foot ? -2 : 2, 16), 2.6)
    shaded(s, -6, -14, 26, 13, 'eye', 'puff')
    draw(s, new Pen().M(-30, -14).L(-46, -4).L(-30, -6).Z().done(), 'eye', 2)
    limb(s, 14, -20, 14, -58, 7, -12, 'eye')
    ell(s, 16, -60, 9, 6.5, 'eye', 2.2)
    draw(s, new Pen().M(22, -62).L(52, -57).L(22, -56).Z().done(), 'spot', 1.6)
    circ(s, 17, -61, 1.6, 'line', 0, null)
    line(s, new Pen().M(10, -62).Q(0, -66, -8, -60), 1.6)
  })
}

// ── Poses ───────────────────────────────────────────────────────────────────

export type Pose =
  | 'fly'
  | 'flutter'
  | 'perch'
  | 'open'
  | 'swim'
  | 'sweep'
  | 'swept'
  | 'gulp'
  | 'crawl'
  | 'lit'
  | 'tail0'
  | 'tail1'
  | 'tail2'
  | 'hide'
  | 'dive'
  | 'sit'
  | 'stand'
  | 'swap'

/**
 * Each guest's poses, and where the drawing touches what it is on (`anchor`):
 * a perch's feet, a swimmer's middle at the waterline. Coordinates are the
 * drawing's, y down, `-60..60` in each direction.
 */
const POSES: Record<GuestKind, Partial<Record<Pose, { draw: (s: Sheet) => void; anchor: Pt }>>> = {
  dragonfly: {
    fly: { draw: (s) => dragonflyFlying(s, false), anchor: [12, 20] },
    flutter: { draw: (s) => dragonflyFlying(s, true), anchor: [12, 20] },
    perch: { draw: dragonflyPerched, anchor: [6, 14] },
  },
  butterfly: {
    fly: { draw: (s) => butterflyFlying(s, 1), anchor: [6, 34] },
    flutter: { draw: (s) => butterflyFlying(s, 0.35), anchor: [6, 34] },
    perch: { draw: butterflyPerched, anchor: [8, 30] },
    open: { draw: (s) => s.within(translate(-14, 14), () => butterflyFlying(s, 1)), anchor: [-8, 30] },
  },
  fish: {
    swim: { draw: (s) => fishBody(s, { tone: 'line', alpha: 0.22 }, null), anchor: [0, 0] },
    sweep: { draw: (s) => fishBody(s, { tone: 'line', alpha: 0.22 }, null, 0.78), anchor: [0, 0] },
    swept: { draw: (s) => fishBody(s, { tone: 'line', alpha: 0.22 }, null, 0.52), anchor: [0, 0] },
    gulp: { draw: fishGulp, anchor: [0, 4] },
  },
  snail: {
    crawl: { draw: (s) => snail(s), anchor: [-4, 17] },
    hide: { draw: (s) => snail(s, true), anchor: [-4, 17] },
  },
  firefly: {
    perch: { draw: (s) => firefly(s, false), anchor: [-2, 6] },
    lit: { draw: (s) => firefly(s, true), anchor: [-2, 6] },
  },
  tadpole: {
    tail0: { draw: (s) => tadpole(s, 0), anchor: [-20, 0] },
    tail1: { draw: (s) => tadpole(s, (2 * Math.PI) / 3), anchor: [-20, 0] },
    tail2: { draw: (s) => tadpole(s, (4 * Math.PI) / 3), anchor: [-20, 0] },
  },
  turtle: {
    stand: { draw: (s) => turtle(s, false), anchor: [0, 30] },
    hide: { draw: (s) => turtle(s, true), anchor: [0, 30] },
  },
  kingfisher: {
    perch: { draw: kingfisherPerched, anchor: [0, 33] },
    sit: { draw: kingfisherSitting, anchor: [1, 26] },
    dive: { draw: kingfisherDiving, anchor: [4, 30] },
  },
  heron: {
    stand: { draw: (s) => heron(s, 0), anchor: [-4, 50] },
    swap: { draw: (s) => heron(s, 1), anchor: [-4, 50] },
  },
}

/** The poses a guest has. */
export const posesOf = (kind: GuestKind) => Object.keys(POSES[kind]) as Pose[]

/**
 * Which way each is drawn looking, + to the right. Whoever moves one turns it
 * by this as well as by where it is going, or it goes there backwards.
 */
export const FACING: Record<GuestKind, 1 | -1> = {
  dragonfly: 1,
  butterfly: 1,
  firefly: -1,
  kingfisher: 1,
  fish: -1,
  tadpole: -1,
  turtle: 1,
  heron: 1,
  snail: -1,
}

/**
 * The guests small enough in the corner to be drawn flat, with no outline:
 * at 30 pixels a thing is mostly its own outline (Appendix A's rule for small
 * things), and a 20px snail in 2.1px ink is a smudge with a shell.
 */
export const FLAT = new Set<GuestKind>(['snail', 'firefly', 'tadpole'])

/**
 * One pose as a drawing, anchored where the guest touches its perch or the
 * water. `flat` drops every outline and keeps the fills and the small marks
 * inside them — the eyes, the stripes, the spiral.
 */
export function drawGuest(kind: GuestKind, pose: Pose, flat = false): Drawing {
  const p = POSES[kind][pose]
  if (!p) throw new Error(`${kind} has no ${pose}`)
  const s = new Sheet()
  // A guest is one piece: no stem to sway, so every mark is its head.
  s.as('head', () => p.draw(s))
  return { marks: flat ? s.marks.filter((m) => !m.outline) : s.marks, anchor: p.anchor }
}

/**
 * How big each guest is beside a 72px frog: Appendix A's "Cỡ" for each, as
 * pixels per drawing unit at the normal pet size. The firefly really is a
 * speck; that is the point of it in daylight.
 */
export const GUEST_PX: Record<GuestKind, number> = {
  dragonfly: 0.42,
  butterfly: 0.4,
  fish: 0.6,
  snail: 0.3,
  firefly: 0.16,
  tadpole: 0.27,
  turtle: 0.72,
  kingfisher: 0.6,
  heron: 0.62,
}
