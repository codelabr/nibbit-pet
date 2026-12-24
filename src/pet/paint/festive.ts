import { type Ctx, fill, oval, petal, poly, type Pt, type Rand, shade, stroke, TAU, tone, type Trace, within } from './brush.ts'
import type { Subject } from './plants.ts'

/**
 * Tết, painted: the branch that comes in from the edge of the screen, a petal
 * let go from it, and the envelope. Where things are is the drawing's
 * (`blossom.ts`); there is no pink and no red here either, so what says peach
 * and apricot is thin round petals on bare dark wood, and what says lucky
 * money is the flap, the seal and the flower printed on it.
 */

/** Runs of wood: its line, and how thick it is at either end. The first is the bough. */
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

const jig = (r: Rand, by: number) => (r() - 0.5) * 2 * by

/** Points along a line through `pts`, rounded at the joints, `t` 0 to 1 all the way. */
function along(pts: Pt[], n: number): Pt[] {
  const out: Pt[] = []
  const last = pts.length - 1
  for (let i = 0; i <= n; i += 1) {
    const s = Math.min(last - 1e-6, (i / n) * last)
    const k = Math.floor(s)
    const f = s - k
    const p = (j: number) => pts[Math.min(last, Math.max(0, j))]
    const at = (a: 0 | 1) => {
      const [p0, p1, p2, p3] = [p(k - 1)[a], p(k)[a], p(k + 1)[a], p(k + 2)[a]]
      return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3)
    }
    out.push([at(0), at(1)])
  }
  return out
}

/** Old wood: round, lit from above, ringed and flecked. */
function wood(c: Ctx, r: Rand, pts: Pt[], w0: number, w1: number) {
  const line = along(pts, 40)
  // Knots: it is nowhere quite as thick as it should be.
  const knots = line.map((_, i) => 1 + 0.12 * Math.sin(i * 0.9 + w0) + jig(r, 0.05))
  const at = (i: number) => (w0 + ((w1 - w0) * i) / 40) * knots[i]
  for (const [by, wide, light] of [
    [0, 1.12, 0.1],
    [0.1, 0.86, 0.2],
    [0.2, 0.56, 0.32],
    [0.29, 0.24, 0.48],
  ])
    for (let i = 1; i < line.length; i += 1) {
      const w = at(i)
      stroke(
        c,
        (p) => {
          p.moveTo(line[i - 1][0] - by * w * 0.5, line[i - 1][1] - by * w)
          p.lineTo(line[i][0] - by * w * 0.5, line[i][1] - by * w)
        },
        tone(light + jig(r, 0.035)),
        w * wide,
      )
    }
  for (let i = 2; i < line.length; i += 1) {
    if (r() < 0.45) continue
    const w = at(i)
    const dx = line[i][0] - line[i - 1][0]
    const dy = line[i][1] - line[i - 1][1]
    const n = Math.hypot(dx, dy) || 1
    const [x, y] = line[i]
    const from = jig(r, 0.3)
    const to = from + 0.12 + 0.2 * r()
    stroke(
      c,
      (p) => {
        p.moveTo(x - (dy / n) * w * from, y + (dx / n) * w * from)
        p.lineTo(x - (dy / n) * w * to, y + (dx / n) * w * to)
      },
      tone(r() < 0.6 ? 0.06 : 0.6, 0.55),
      0.5,
    )
  }
}

/** Five thin round petals, a spray of threads, a dark eye. */
function flower(c: Ctx, r: Rand, x: number, y: number, size: number, turn: number) {
  c.save()
  c.translate(x, y)
  c.rotate((turn * Math.PI) / 180)
  // Never quite facing you.
  c.scale(1, 0.86 + jig(r, 0.06))
  for (const k of [0, 2, 4, 1, 3]) {
    const a = (k / 5) * TAU + jig(r, 0.07)
    petal(c, 0, 0, a, size * (1.06 + jig(r, 0.05)), size * 0.68, { light: 0.93, inner: true, shade: 0.4, full: 0.72, cast: 0.8 })
  }
  fill(c, oval(0, 0, size * 0.2, size * 0.2), tone(0.3, 0.9))
  for (let i = 0; i < 13; i += 1) {
    const a = (i / 13) * TAU + jig(r, 0.2)
    const d = size * (0.36 + 0.2 * r())
    const [tx, ty] = [Math.cos(a) * d, Math.sin(a) * d]
    stroke(
      c,
      (p) => {
        p.moveTo(0, 0)
        p.lineTo(tx, ty)
      },
      tone(0.3, 0.55),
      0.28,
    )
    fill(c, oval(tx, ty, 0.42, 0.42), tone(0.16, 0.85))
  }
  c.restore()
}

function branch(c: Ctx, r: Rand) {
  const [bough, ...twigs] = BRANCH
  for (const [pts, w0, w1] of twigs) wood(c, r, pts, w0, w1)
  // On past the edge of the screen, or its end would show when it sways.
  wood(c, r, [[-73, -53], ...bough[0]], bough[1], bough[2])
  for (const [x, y, turn] of BRANCH_BUDS) {
    const a = (turn * Math.PI) / 180
    const [bx, by] = [x - Math.sin(a) * 3, y + Math.cos(a) * 3]
    petal(c, bx, by, a - 0.12, 6.6, 3.2, { light: 0.76, shade: 0.3, full: 0.5 })
    petal(c, bx, by, a + 0.14, 6.4, 3, { light: 0.9, shade: 0.34, full: 0.5 })
    for (const s of [-0.6, 0.6]) petal(c, bx, by, a + s, 2.4, 1.4, { light: 0.3, shade: 0.1, cast: 0.5 })
  }
  for (const [x, y, size, turn] of BRANCH_FLOWERS) flower(c, r, x, y, size, turn)
}

/** The envelope, shut or torn open, centred on (0, 0). */
function envelope(c: Ctx, r: Rand, opened: boolean) {
  const body: Trace = (p) => {
    p.moveTo(-11, -14)
    p.quadraticCurveTo(-11, -16, -9, -16)
    p.lineTo(9, -16)
    p.quadraticCurveTo(11, -16, 11, -14)
    p.lineTo(11, 14)
    p.quadraticCurveTo(11, 16, 9, 16)
    p.lineTo(-9, 16)
    p.quadraticCurveTo(-11, 16, -11, 14)
    p.closePath()
  }
  if (opened) {
    const flap = poly([[-11, -15], [0, -29], [11, -15]])
    fill(c, flap, shade(c, 0, -29, 0, -15, [[0, 0.5], [1, 0.26]]))
    stroke(c, flap, tone(0.86, 0.5), 0.5)
    // What was inside, half out.
    fill(c, oval(0.6, -15.6, 5.8, 7.3), tone(0.05, 0.4))
    fill(c, oval(0, -16, 5.4, 7), shade(c, -4, -22, 4, -12, [[0, 0.95], [1, 0.6]]))
    stroke(c, oval(0, -16, 3.9, 5.4), tone(0.3, 0.4), 0.5)
    fill(c, oval(0, -20, 1.7, 1.2), tone(0.2, 0.8))
  }
  // Stiff paper, a little bowed: lighter where it stands up to the light.
  fill(c, body, shade(c, -11, -16, 11, 16, [[0, 0.88], [0.35, 0.74], [0.75, 0.66], [1, 0.46]]))
  within(c, body, () => {
    for (let i = 0; i < 90; i += 1) {
      c.fillStyle = tone(r() < 0.5 ? 0.3 : 1, 0.1)
      c.fillRect(-11 + 22 * r(), -16 + 32 * r(), 0.4 + 1.6 * r(), 0.35)
    }
    stroke(c, poly([[-8.6, -13.6], [8.6, -13.6], [8.6, 13.6], [-8.6, 13.6]]), tone(0.3, 0.35), 0.5)
    if (opened) {
      c.fillStyle = shade(c, 0, -16, 0, -10, [[0, 0.05, 0.5], [1, 0.05, 0]])
      c.fillRect(-11, -16, 22, 6)
    } else {
      // The flap, and the shade under its edge.
      for (let i = 3; i > 0; i -= 1) stroke(c, poly([[-13, -17], [0, -2.4], [13, -17]]), tone(0.05, 0.12), i * 1.1)
      fill(c, poly([[-12, -17], [0, -3.2], [12, -17]]), shade(c, -6, -16, 5, -4, [[0, 0.93], [1, 0.62]]))
      stroke(
        c,
        (p) => {
          p.moveTo(-11, -15.6)
          p.lineTo(0, -3.2)
          p.lineTo(11, -15.6)
        },
        tone(1, 0.7),
        0.45,
      )
    }
  })
  if (!opened) {
    // The seal, pressed into it.
    fill(c, oval(0.5, -2.3, 3.6, 3.6), tone(0.05, 0.35))
    fill(c, oval(0, -3, 3.4, 3.4), shade(c, -2.4, -5.4, 2.4, -0.6, [[0, 0.5], [1, 0.14]]))
    stroke(c, oval(0, -3, 2.2, 2.2), tone(0.7, 0.35), 0.5)
    fill(c, oval(-1.1, -4.3, 0.9, 0.55), tone(0.95, 0.75))
  }
  // The flower, printed: flat, in one grey.
  for (let k = 0; k < 5; k += 1) {
    const a = (k / 5) * TAU
    fill(c, oval(2.7 * Math.sin(a), 7 - 2.7 * Math.cos(a), 2.15, 2.15), tone(0.24, 0.9))
  }
  for (let k = 0; k < 5; k += 1) {
    const a = ((k + 0.5) / 5) * TAU
    stroke(
      c,
      (p) => {
        p.moveTo(0, 7)
        p.lineTo(4.2 * Math.sin(a), 7 - 4.2 * Math.cos(a))
      },
      tone(0.72, 0.8),
      0.5,
    )
  }
  fill(c, oval(0, 7, 1.1, 1.1), tone(0.78))
  stroke(c, body, tone(1, 0.55), 0.6)
}

export const FESTIVE = {
  branch: { box: [-76, -68, 57, 14], variants: 1, paint: branch },
  petal: { box: [-3.5, -2.5, 3.5, 2.5], variants: 2, paint: (c, r, v) => petal(c, -3, v ? 0.4 : -0.2, Math.PI / 2, 6, 2.1, { light: v ? 0.84 : 0.95, inner: v === 1, shade: 0.3, full: 0.6, bend: jig(r, 0.2) }) },
  envelope: { box: [-12, -30, 12, 17], variants: 2, paint: (c, r, v) => envelope(c, r, v === 1) },
} satisfies Record<string, Subject>
