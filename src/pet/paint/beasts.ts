import { type Ctx, fill, oval, poly, type Pt, type Rand, rim, shade, stroke, TAU, tone, type Trace, within } from './brush.ts'
import { limb, wet } from './land.ts'
import type { Subject } from './plants.ts'

/**
 * The ponds' guests, painted in parts: a body, a wing, a head, a leg, each
 * about the joint it turns on. `pet/beast.ts` puts them together and moves
 * them; nothing here knows how one stands. All look the way `FACING` says.
 *
 * Seen at twenty to eighty pixels, so what is painted is what still reads
 * there: the big shapes of light and dark, one highlight, and a texture that
 * only breaks them up.
 */

const jig = (r: Rand, by: number) => (r() - 0.5) * 2 * by

/** A closed shape drawn smoothly through its points. */
export const smooth =
  (at: Pt[]): Trace =>
  (c) => {
    const n = at.length
    c.moveTo(...at[0])
    for (let i = 0; i < n; i += 1) {
      const [a, b, d, e] = [at[(i + n - 1) % n], at[i], at[(i + 1) % n], at[(i + 2) % n]]
      c.bezierCurveTo(b[0] + (d[0] - a[0]) / 6, b[1] + (d[1] - a[1]) / 6, d[0] - (e[0] - b[0]) / 6, d[1] - (e[1] - b[1]) / 6, ...d)
    }
    c.closePath()
  }

const line = (...at: Pt[]): Trace => (c) => at.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
const bow = (a: Pt, b: Pt, d: Pt): Trace => (c) => {
  c.moveTo(...a)
  c.quadraticCurveTo(...b, ...d)
}

/** Something round about (x, y): lit from the top left, dark where it turns away, with the thin edge of light along its back. */
function round(c: Ctx, shape: Trace, x: number, y: number, rx: number, ry: number, light: number, inside?: () => void) {
  const big = Math.max(rx, ry)
  const g = c.createRadialGradient(x - rx * 0.35, y - ry * 0.5, big * 0.05, x, y, big * 1.15)
  g.addColorStop(0, tone(light + 0.24))
  g.addColorStop(0.45, tone(light))
  g.addColorStop(1, tone(light - 0.26))
  fill(c, shape, g)
  within(c, shape, () => {
    inside?.()
    c.fillStyle = shade(c, x - rx * 0.3, y - ry, x + rx * 0.35, y + ry, [[0, 1, 0.16], [0.45, 0.5, 0], [1, 0.02, 0.42]])
    c.fillRect(x - rx * 1.6, y - ry * 1.6, rx * 3.2, ry * 3.2)
    stroke(c, shape, tone(0.95, 0.3), Math.max(0.8, big * 0.06))
  })
}

/** A shining dark eye. */
function eye(c: Ctx, x: number, y: number, r: number, ring = 0.8) {
  fill(c, oval(x, y, r * 1.35, r * 1.3), tone(ring))
  fill(c, oval(x, y, r, r), tone(0.02))
  fill(c, oval(x - r * 0.3, y - r * 0.38, r * 0.34, r * 0.3), tone(1))
}

const legs = (c: Ctx, all: Pt[][], light: number, width: number) => {
  for (const l of all) stroke(c, line(...l), tone(light), width)
}

// ── In the air ──────────────────────────────────────────────────────────────

function dragonflyBody(c: Ctx, r: Rand) {
  // The abdomen, along x from the thorax back.
  c.save()
  c.translate(-6, 1)
  c.rotate(-0.19)
  const w = (t: number) => 3.5 - 1.9 * t ** 0.7 + 0.7 * Math.sin(t * Math.PI * 1.9) * (1 - t)
  const n = 30
  const side = (s: number) => Array.from({ length: n + 1 }, (_, i): Pt => [(-50 * i) / n, s * w(i / n)])
  const tail = poly([...side(-1), ...side(1).reverse()])
  fill(c, tail, shade(c, 0, -3.6, 0, 3.6, [[0, 0.72], [0.35, 0.42], [1, 0.08]]))
  within(c, tail, () => {
    for (let i = 1; i < 10; i += 1) {
      const x = -50 * (i / 10) ** 0.92
      stroke(c, line([x, -4], [x - 0.6, 4]), tone(0.03, 0.85), 1.1)
      fill(c, oval(x + 2.6, -w(-x / 50) * 0.35, 1.5, 0.8), tone(0.96, 0.55))
    }
  })
  legs(c, [[[-49, 0], [-53, -1.4]], [[-49, 0.5], [-53, 1.8]]], 0.08, 0.9)
  c.restore()
  // The thorax, humped, with its two pale stripes.
  const hump = smooth([[-9.5, 0], [-7, -6], [0, -8], [7, -6], [10, -1], [7, 5.5], [0, 7.5], [-7, 5.5]])
  round(c, hump, 0, 0, 10, 7.8, 0.34, () => {
    for (const x of [-3, 3.4]) stroke(c, bow([x + 2, -8], [x - 2, 0], [x + 1.5, 8]), tone(0.86, 0.6), 1.7)
    for (let i = 0; i < 60; i += 1) fill(c, oval(jig(r, 10), jig(r, 8), 0.5, 0.35), tone(r() < 0.5 ? 0.05 : 0.8, 0.22))
  })
  // The head is two great eyes and little else.
  fill(c, oval(16, 1.4, 3.6, 3.4), tone(0.62))
  round(c, oval(12, -2.6, 6.6, 6.4), 12, -2.6, 6.6, 6.4, 0.2, () => {
    for (let i = 0; i < 40; i += 1) fill(c, oval(12 + jig(r, 6), -2.6 + jig(r, 6), 0.4, 0.4), tone(0.6, 0.18))
  })
  fill(c, oval(10, -5.4, 2.4, 1.7), tone(1, 0.85))
  stroke(c, line([16.6, -5.4], [19.5, -8]), tone(0.08), 0.6)
}

function dragonflyWing(c: Ctx, r: Rand, hind: boolean) {
  const wide = hind ? 1.25 : 1
  const shape = smooth([[0, -0.8], [9, -4.2], [26, -6.2], [41, -5.6], [48, -2], [45, 3], [30, 4.4 * wide], [13, 4 * wide], [0, 0.9]])
  fill(c, shape, shade(c, 0, -6, 48, 5, [[0, 0.8, 0.5, 1], [0.4, 1, 0.42, 1], [1, 0.9, 0.5, 1]]))
  within(c, shape, () => {
    // The light lying in it.
    fill(c, poly([[8, -6], [18, -7], [34, 6], [24, 6]]), tone(1, 0.3, 1))
    for (const [y0, y1, a] of [[-1.6, -3.6, 0.6], [-0.4, -1.2, 0.55], [0.3, 1, 0.45], [0.8, 2.8, 0.4]]) stroke(c, bow([0, y0 * 0.3], [20, y1 * 1.3], [47, y1 * 0.6]), tone(0.1, a), 0.55)
    for (let i = 0; i < 34; i += 1) {
      const x = 5 + 41 * r()
      const y = jig(r, 4.4)
      stroke(c, line([x, y], [x + jig(r, 0.8), y + 1.7]), tone(0.14, 0.34), 0.35)
    }
  })
  stroke(c, shape, tone(0.12, 0.62), 0.55)
  stroke(c, bow([0, -0.8], [22, -8], [44, -4.9]), tone(0.07, 0.9), 1)
  fill(c, poly([[36.5, -6.2], [41.6, -5.6], [41.2, -4.1], [36.4, -4.6]]), tone(0.05, 0.92))
}

const FORE: Trace = (c) => {
  c.moveTo(0, 0)
  c.bezierCurveTo(2, -20, 4, -42, -4, -52)
  c.bezierCurveTo(-18, -54, -32, -42, -32, -28)
  c.bezierCurveTo(-24, -16, -12, -6, 0, 0)
}
const HIND: Trace = (c) => {
  c.moveTo(-2, 2)
  c.bezierCurveTo(-10, -6, -24, -22, -36, -20)
  c.bezierCurveTo(-44, -10, -34, 6, -18, 10)
  c.bezierCurveTo(-10, 10, -4, 6, -2, 2)
}

/** One side's pair of wings, held up; `far` is the other side's, in the shade of this one. */
function butterflyWing(c: Ctx, r: Rand, far: boolean) {
  const dim = far ? 0.26 : 0
  const one = (shape: Trace, x: number, y: number, tip: Pt, ribs: Pt[]) => {
    const g = c.createRadialGradient(x, y, 2, x, y, Math.hypot(tip[0] - x, tip[1] - y))
    g.addColorStop(0, tone(0.24 - dim * 0.4, 1, 0.3))
    g.addColorStop(0.3, tone(0.66 - dim, 1, 0.7))
    g.addColorStop(0.68, tone(0.92 - dim, 1, 0.9))
    g.addColorStop(0.84, tone(0.56 - dim, 1, 0.5))
    g.addColorStop(1, tone(0.12, 1, 0.2))
    fill(c, shape, g)
    within(c, shape, () => {
      for (const [ex, ey] of ribs) stroke(c, bow([x, y], [(x + ex) / 2 + 2, (y + ey) / 2 - 2], [ex, ey]), tone(0.1, 0.5, 0.3), 0.8)
      stroke(c, shape, tone(0.07, 0.75, 0.1), 6)
      for (let i = 0; i < 60; i += 1) fill(c, oval(-22 + jig(r, 24), -22 + jig(r, 32), 0.7, 0.45), tone(r() < 0.5 ? 0.1 : 1, 0.16, 0.5))
    })
  }
  one(HIND, -2, 2, [-41, -13], [[-36, -20], [-40, -10], [-32, 4], [-18, 10]])
  fill(c, oval(-29, -5.5, 3.6, 3.4), tone(0.08, 0.85))
  fill(c, oval(-29.6, -6.2, 1.3, 1.2), tone(1 - dim))
  one(FORE, 0, 0, [-14, -53], [[-4, -52], [-16, -50], [-27, -42], [-32, -28]])
  fill(c, oval(-17, -34, 5, 4.8), tone(0.08, 0.88))
  fill(c, oval(-18, -35, 1.9, 1.7), tone(1 - dim))
  // The pale dots along the edge.
  for (const [x, y] of [[-8, -49.4], [-15, -48.6], [-21.5, -45], [-26.5, -39.6], [-29.2, -33], [-37.4, -15], [-37.6, -8.5], [-33.5, -1.6]]) fill(c, oval(x, y, 1.1, 1), tone(0.98 - dim, 0.9, 0.9))
  if (!far) stroke(c, FORE, tone(1, 0.22, 1), 0.7)
}

function butterflyBody(c: Ctx, r: Rand) {
  legs(c, [[[-4, 8], [-7, 12], [-6, 16]], [[2, 7], [3, 11.5], [2, 16]], [[7, 5], [10, 9], [11, 14]]], 0.08, 1)
  round(c, smooth([[-18, 8.4], [-12, 4.4], [-3, 2.2], [6, -0.4], [9.5, 1.6], [7, 5.4], [-3, 8.6], [-12, 10.4]]), -4, 5, 14, 5, 0.22, () => {
    for (let i = 0; i < 7; i += 1) stroke(c, line([-16 + i * 2.6, 2], [-15 + i * 2.6, 11]), tone(0.7, 0.35), 0.7)
    for (let i = 0; i < 50; i += 1) stroke(c, line([jig(r, 4) + 4, 3 + jig(r, 4)], [jig(r, 4) + 3, 5 + jig(r, 4)]), tone(0.75, 0.25), 0.4)
  })
  round(c, oval(12, 0.5, 4.3, 4.1), 12, 0.5, 4.3, 4.1, 0.18)
  fill(c, oval(13.4, -0.4, 1.9, 2), tone(0.02))
  fill(c, oval(12.8, -1.2, 0.7, 0.6), tone(1))
  for (const [m, e] of [[[18, -14], [27, -18]], [[14.5, -16], [21, -22]]] as [Pt, Pt][]) {
    stroke(c, bow([12.5, -3], m, e), tone(0.08), 0.8)
    fill(c, oval(e[0], e[1], 1.7, 1.4), tone(0.06))
  }
}

function fireflyBody(c: Ctx, r: Rand) {
  legs(c, [[[-9, 4], [-12, 7]], [[-1, 5], [-2, 8]], [[6, 5], [8, 8]]], 0.1, 1)
  // The lamp, dull until it is lit.
  round(c, smooth([[4, -4], [13, -5], [18, 0], [13, 5], [4, 5]]), 11, 0, 8, 5.4, 0.8)
  for (const x of [8, 12]) stroke(c, line([x, -5], [x + 0.6, 5]), tone(0.4, 0.6), 0.8)
  round(c, smooth([[-15, 0], [-12, -6.5], [0, -9], [11, -5], [9, 0], [0, 4], [-11, 4]]), -2, -1, 14, 6.6, 0.24, () => {
    stroke(c, bow([-12, -3], [0, -4], [11, -2.5]), tone(0.03, 0.8), 1)
    for (let i = 0; i < 30; i += 1) stroke(c, line([jig(r, 12), jig(r, 7)], [jig(r, 12) + 3, jig(r, 7)]), tone(0.8, 0.12), 0.5)
  })
  fill(c, oval(-7, -4.6, 3.4, 1.4), tone(0.95, 0.5))
  round(c, oval(-15.6, -1.6, 4.4, 4), -15.6, -1.6, 4.4, 4, 0.16)
  for (const e of [[-30, -14], [-24, -19]] as Pt[]) stroke(c, bow([-17, -5], [e[0] + 6, e[1] + 1], e), tone(0.1), 1)
}

function glow(c: Ctx) {
  for (let i = 12; i > 0; i -= 1) {
    const k = i / 12
    fill(c, oval(0, 0, 32 * k, 32 * k), tone(1, 0.05 + 0.1 * (1 - k) ** 2, 1))
  }
  fill(c, oval(0, 0, 6, 5), tone(1, 0.95, 1))
}

/** Feathers laid in a row, from `a` to `b`, each `long`, pointing `turn` (0 is up). */
function plumes(c: Ctx, r: Rand, a: Pt, b: Pt, n: number, turn: [number, number], long: [number, number], wide: number, light: [number, number]) {
  for (let i = 0; i < n; i += 1) {
    const u = n > 1 ? i / (n - 1) : 0
    const [x, y] = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
    const t = turn[0] + (turn[1] - turn[0]) * u
    const l = (long[0] + (long[1] - long[0]) * u) * (1 + jig(r, 0.05))
    const k = light[0] + (light[1] - light[0]) * u + jig(r, 0.04)
    c.save()
    c.translate(x, y)
    c.rotate(t)
    const f = smooth([[0, 0], [-wide * 0.55, -l * 0.3], [-wide * 0.5, -l * 0.85], [0, -l], [wide * 0.5, -l * 0.85], [wide * 0.55, -l * 0.3]])
    fill(c, f, shade(c, -wide * 0.6, 0, wide * 0.6, 0, [[0, k + 0.16, 1, 0.3], [0.5, k, 1, 0.3], [1, k - 0.16, 1, 0.3]]))
    stroke(c, line([0, -l * 0.05], [0, -l * 0.94]), tone(k + 0.24, 0.5), wide * 0.1)
    stroke(c, f, tone(0.04, 0.35), wide * 0.09)
    c.restore()
  }
}

function kingfisherBody(c: Ctx, r: Rand) {
  plumes(c, r, [-6, 14], [0, 14], 4, [Math.PI + 0.62, Math.PI + 0.42], [24, 21], 6, [0.18, 0.32])
  const torso = smooth([[-3, -24], [-11, -18], [-14.6, -5], [-11.5, 9], [-5, 17], [2, 17.4], [9, 11], [14, -1], [12.6, -14], [7, -22.5]])
  round(c, torso, 0, -4, 15, 20.5, 0.4, () => {
    // The back dark, the breast pale and warm.
    const breast = smooth([[4, -23], [1, -10], [3, 4], [0, 20], [18, 16], [18, -20]])
    fill(c, breast, shade(c, 0, -20, 14, 14, [[0, 0.96], [0.6, 0.8], [1, 0.56]]))
    for (let i = 0; i < 130; i += 1) {
      const [x, y] = [jig(r, 15), -4 + jig(r, 20)]
      stroke(c, line([x, y], [x + jig(r, 0.7) - 0.4, y + 2.2]), tone(x > 2 ? (r() < 0.5 ? 1 : 0.5) : r() < 0.4 ? 0.7 : 0.05, 0.3), 0.7)
    }
  })
}

function kingfisherFeet(c: Ctx) {
  for (const x of [-2, 4]) {
    stroke(c, line([x, 0], [x + 0.4, 8]), tone(0.3), 2.2)
    legs(c, [[[x + 0.4, 8], [x + 4, 9.4]], [[x + 0.4, 8], [x - 2.4, 9.6]], [[x + 0.4, 8], [x + 1.6, 10]]], 0.2, 1.4)
  }
}

function kingfisherHead(c: Ctx, r: Rand) {
  // The beak, two halves, and the light along the upper one.
  fill(c, poly([[7, -8], [42, -3], [8, 1.6]]), shade(c, 0, -8, 0, 2, [[0, 0.34], [0.5, 0.12], [1, 0.02]]))
  stroke(c, line([10, -7], [38, -3.6]), tone(0.85, 0.5), 0.8)
  stroke(c, line([9, -2.4], [41, -3]), tone(0.7, 0.4), 0.5)
  // The ragged crest.
  plumes(c, r, [-6, -8], [-7, 0], 4, [-0.95, -1.8], [11, 8], 3.4, [0.16, 0.22])
  const head = smooth([[-10.5, 3], [-12, -5], [-7.5, -14], [1, -17], [9, -13], [12, -5.5], [9.5, 2.6], [2, 7], [-5, 7]])
  round(c, head, 0, -5, 12, 12, 0.32, () => {
    for (let i = 0; i < 60; i += 1) fill(c, oval(jig(r, 12), -11 + jig(r, 6), 0.9, 0.5), tone(r() < 0.5 ? 0.9 : 0.05, 0.35))
    fill(c, smooth([[-4, 0], [2, 1.4], [11, 1.6], [8, 9], [-6, 9]]), tone(0.95))
    fill(c, smooth([[-11, -3], [-5, -4.6], [-3.6, 0.4], [-9, 3.4]]), tone(0.92))
    stroke(c, bow([10, -4], [2, -3], [-6, -2]), tone(0.04, 0.8), 2.6)
  })
  eye(c, 4.2, -7, 2.3, 0.5)
}

/** Folded, from the shoulder down along its side. */
function kingfisherWing(c: Ctx, r: Rand) {
  plumes(c, r, [-1, 6], [3, 8], 5, [Math.PI + 0.36, Math.PI + 0.1], [30, 20], 4.4, [0.12, 0.26])
  plumes(c, r, [-3, 2], [4, 4], 5, [Math.PI + 0.3, Math.PI - 0.05], [16, 13], 4.6, [0.3, 0.44])
  round(c, smooth([[-4.6, 0], [-3, -4.6], [2, -5], [5.6, 0], [4.4, 8], [0, 11], [-4, 8]]), 0, 2, 6, 8, 0.46, () => {
    for (let i = 0; i < 26; i += 1) fill(c, oval(jig(r, 5), 2 + jig(r, 8), 0.8, 0.6), tone(0.98, 0.5))
  })
}

/** Open, standing up from the shoulder, the way it flies to the right. */
function kingfisherSpread(c: Ctx, r: Rand) {
  plumes(c, r, [-3, -4], [3, -28], 9, [-1.35, -0.34], [18, 15], 5.4, [0.2, 0.12])
  plumes(c, r, [2, -26], [6, -30], 4, [-0.24, 0.2], [14, 11], 4.2, [0.14, 0.1])
  plumes(c, r, [0, -2], [5, -27], 8, [-1.2, -0.3], [10, 8], 5, [0.42, 0.34])
  round(c, smooth([[-4, 3], [0, -14], [3, -30], [6.5, -33], [9, -28], [8, -12], [6, 2], [1, 5]]), 3, -14, 6, 19, 0.44, () => {
    for (let i = 0; i < 40; i += 1) fill(c, oval(3 + jig(r, 6), -14 + jig(r, 18), 0.8, 0.6), tone(0.98, 0.5))
  })
}

function kingfisherBranch(c: Ctx, r: Rand) {
  limb(c, r, (t) => [-58 + 114 * t, 42 - 24 * t - 9 * Math.sin(t * Math.PI) * (1 - t)], 6.4, 3.4, 0.4)
  limb(c, r, (t) => [28 + 11 * t, 21 - 12 * t], 2.4, 1, 0.4, 8)
  for (const [x, y, a] of [[38, 9, 0.7], [35, 13, -0.6], [55, 17, 1.3]]) plumes(c, r, [x, y], [x, y], 1, [a, a], [9, 9], 3.4, [0.5, 0.5])
}

// ── On its legs ─────────────────────────────────────────────────────────────

function heronBody(c: Ctx, r: Rand) {
  plumes(c, r, [-24, -10], [-22, -16], 5, [-1.98, -1.72], [22, 19], 5, [0.36, 0.56])
  const body = smooth([[-33, -11], [-26, -21], [-12, -27], [4, -27.4], [16, -23], [20, -15], [15, -6], [2, -1.4], [-14, -1.6], [-27, -5]])
  round(c, body, -6, -14, 26, 13, 0.84, () => {
    // The wing folded over it: rows of grey feathers, longer and darker towards the tail.
    for (let row = 0; row < 4; row += 1)
      plumes(c, r, [6 - row * 9, -24 + row * 0.6], [4 - row * 9, -8 + row * 1.2], 6, [-1.6, -1.94], [13, 15], 5, [0.86 - row * 0.09, 0.58 - row * 0.1])
    for (let i = 0; i < 70; i += 1) stroke(c, line([jig(r, 26) - 4, -14 + jig(r, 13)], [jig(r, 26) - 7, -13 + jig(r, 13)]), tone(1, 0.12), 0.6)
  })
  // Loose plumes at the breast.
  for (let i = 0; i < 9; i += 1) {
    const x = 11 + i
    stroke(c, bow([x, -20 + i * 0.7], [x + 3, -10], [x - 2 + jig(r, 1), -4 + jig(r, 2) + Math.abs(4 - i) * -0.6]), tone(0.98 - i * 0.02, 0.8), 0.9)
  }
}

/** Upright from (0, 0), 44 long; the rig gives it its S. */
function heronNeck(c: Ctx, r: Rand) {
  const w = (t: number) => 5.2 - 1.9 * t ** 0.6
  const side = (s: number) => Array.from({ length: 13 }, (_, i): Pt => [s * w(i / 12), 2 - 46 * (i / 12)])
  const neck = poly([...side(-1), ...side(1).reverse()])
  fill(c, neck, shade(c, -5, 0, 5, 0, [[0, 1], [0.45, 0.9], [1, 0.42]]))
  within(c, neck, () => {
    for (let i = 0; i < 60; i += 1) {
      const [x, y] = [jig(r, 5), 2 - 46 * r()]
      stroke(c, line([x, y], [x * 0.9, y + 3]), tone(r() < 0.6 ? 0.55 : 1, 0.4), 0.6)
    }
    for (let i = 0; i < 9; i += 1) stroke(c, line([2 + jig(r, 0.6), -4 - i * 4], [1.7 + jig(r, 0.6), -1.6 - i * 4]), tone(0.1, 0.7), 0.9)
  })
}

function heronHead(c: Ctx, r: Rand) {
  // The long plume behind, black.
  for (const [y, k] of [[-3.6, 0], [-2.8, 2.6]]) stroke(c, bow([-3, y], [-14, -7 + k], [-22 + k, 1 + k * 0.4]), tone(0.06, 0.95), 1.3 - k * 0.2)
  fill(c, poly([[8, -5.4], [36, 0.6], [8, 1.8]]), shade(c, 0, -5, 0, 2, [[0, 0.72], [0.5, 0.42], [1, 0.14]]))
  stroke(c, line([10, -1.4], [35, 0.7]), tone(0.05, 0.7), 0.6)
  round(c, smooth([[-6, 1.4], [-6.4, -4], [-1, -8.4], [6, -7.4], [11, -3.4], [10, 1], [4, 3.6], [-2, 4]]), 2, -2, 9, 6.4, 0.9, () => {
    fill(c, smooth([[-9, -6], [0, -8.8], [5, -6.4], [2, -4.4], [-8, -2]]), tone(0.06, 0.94))
    for (let i = 0; i < 24; i += 1) stroke(c, line([jig(r, 7), jig(r, 5)], [jig(r, 7) - 2, jig(r, 5)]), tone(0.6, 0.2), 0.5)
  })
  eye(c, 6, -3.6, 1.3, 0.9)
}

/** Half a leg, 24 long from the joint at its top. */
function heronLeg(c: Ctx) {
  stroke(c, line([0, 0], [0, 24]), tone(0.2), 2.6)
  stroke(c, line([-0.6, 1], [-0.6, 23]), tone(0.66, 0.8), 0.8)
  fill(c, oval(0, 0.6, 2, 2.2), tone(0.26))
}

function heronFoot(c: Ctx) {
  legs(c, [[[0, 0], [7.6, 1.6]], [[0, 0], [4.6, 3.4]], [[0, 0], [-6.4, 2.4]]], 0.18, 1.5)
}

function turtleShell(c: Ctx, r: Rand) {
  const dome = smooth([[-36, -3], [-33, -14], [-23, -26], [-8, -32], [8, -32], [23, -26], [33, -14], [36, -3], [18, -1], [0, 0], [-18, -1]])
  round(c, dome, 0, -14, 36, 18, 0.36, () => {
    // The plates: each a little hill of its own, ringed like a tree.
    const plates: Pt[][] = [
      [[-13, -7], [-10, -22], [0, -28], [10, -22], [13, -7]],
      [[-33, -6], [-27, -18], [-11, -22], [-14, -7]],
      [[33, -6], [27, -18], [11, -22], [14, -7]],
      [[-25, -20], [-10, -33], [-1, -29], [-11, -23]],
      [[25, -20], [10, -33], [1, -29], [11, -23]],
    ]
    for (const p of plates) {
      const mx = p.reduce((a, [x]) => a + x, 0) / p.length
      const my = p.reduce((a, [, y]) => a + y, 0) / p.length
      const l = 0.4 - mx * 0.006 - (my + 14) * 0.006
      fill(c, poly(p), tone(l, 0.9))
      for (const k of [0.8, 0.58, 0.34]) {
        const ring = poly(p.map(([x, y]): Pt => [mx + (x - mx) * k, my + (y - my) * k]))
        fill(c, ring, tone(l + (1 - k) * 0.32, 0.5))
        stroke(c, ring, tone(0.05, 0.28), 0.5)
      }
      stroke(c, poly(p), tone(0.03, 0.85), 1.3)
    }
    for (let i = 0; i < 90; i += 1) fill(c, oval(jig(r, 35), -16 + jig(r, 15), 0.9, 0.5), tone(r() < 0.5 ? 0.05 : 0.9, 0.16))
  })
  // Where the sky lies on it.
  fill(c, oval(-13, -26, 7, 2.2), tone(1, 0.3))
  // The skirt all round it.
  const skirt = smooth([[-39, -3], [-30, -6.4], [0, -7.6], [30, -6.4], [39, -3], [30, 0.6], [0, 2], [-30, 0.6]])
  fill(c, skirt, shade(c, 0, -7, 0, 2, [[0, 0.72], [0.5, 0.46], [1, 0.12]]))
  within(c, skirt, () => {
    for (let i = 0; i < 13; i += 1) stroke(c, line([-36 + i * 6, -8], [-37 + i * 6.1, 3]), tone(0.04, 0.6), 0.9)
  })
}

/** Neck and head from where it comes out of the shell. */
function turtleHead(c: Ctx, r: Rand) {
  const skin = () => {
    for (let i = 0; i < 4; i += 1) stroke(c, bow([-4, 2 - i * 3], [12, -2 - i * 3], [34, -18 + i * 3.6]), tone(0.94, 0.5), 0.9)
    for (let i = 0; i < 60; i += 1) fill(c, oval(14 + jig(r, 20), -8 + jig(r, 13), 0.7, 0.5), tone(r() < 0.5 ? 0.05 : 0.9, 0.2))
  }
  round(c, smooth([[-5, 5], [-5, -5], [6, -8], [16, -17], [24, -17], [23, -7], [13, 2], [3, 6]]), 8, -5, 16, 10, 0.4, skin)
  round(c, smooth([[14, -14], [17, -21], [25, -22.6], [32, -19], [35.4, -13.6], [32, -8.6], [23, -7], [16, -9]]), 25, -15, 11, 8, 0.48, skin)
  stroke(c, bow([26, -9.6], [31, -9], [35, -12.4]), tone(0.03, 0.85), 1)
  fill(c, oval(34, -15.4, 0.6, 0.5), tone(0.03))
  eye(c, 28, -16.6, 1.9, 0.82)
}

function turtleLeg(c: Ctx, r: Rand) {
  round(c, smooth([[-6, -4], [4, -4], [7.4, 2], [9.4, 5.4], [6, 7.6], [-3, 7.6], [-7, 4]]), 0, 2, 8, 6, 0.38, () => {
    for (let i = 0; i < 30; i += 1) fill(c, oval(jig(r, 8), 2 + jig(r, 6), 1, 0.7), tone(r() < 0.5 ? 0.08 : 0.85, 0.3))
  })
  for (const x of [2.4, 5, 7.6]) stroke(c, line([x, 6.4], [x + 1.4, 7.8]), tone(0.9), 1.1)
}

/** What looks out of the shell once it is all drawn in. */
function turtlePeep(c: Ctx) {
  fill(c, oval(0, 0, 6.4, 4.2), tone(0.02))
  for (const x of [-2.2, 2.2]) {
    fill(c, oval(x, -0.6, 1.4, 1.4), tone(0.95))
    fill(c, oval(x + 0.3, -0.6, 0.6, 0.8), tone(0.02))
  }
}

function turtleRock(c: Ctx, r: Rand) {
  wet(c, 1, 27, 60, 5)
  const edge = rim(r, 57, 23, 0.05, undefined, 0, 44).map(([x, y]): Pt => [x, 18 + Math.min(y, 9 + 0.12 * (y - 9))])
  round(c, poly(edge), 0, 14, 57, 20, 0.44, () => {
    for (let i = 0; i < 260; i += 1) fill(c, oval(jig(r, 56), 12 + jig(r, 18), 0.4 + 1.1 * r(), 0.3 + 0.5 * r()), tone(r() < 0.55 ? 0.06 : 0.92, 0.2))
    for (const at of [[[-40, 2], [-22, 12], [-30, 26]], [[18, -4], [28, 10], [24, 26]]] as Pt[][]) {
      stroke(c, line(...at), tone(0.05, 0.5), 1)
      stroke(c, line(...at.map(([x, y]): Pt => [x + 1.1, y + 0.4])), tone(0.9, 0.25), 0.7)
    }
    c.fillStyle = shade(c, 0, 14, 0, 28, [[0, 0.04, 0], [0.4, 0.04, 0.4], [1, 0.02, 0.62]])
    c.fillRect(-64, 14, 128, 20)
  })
}

function snailFoot(c: Ctx, r: Rand) {
  round(c, smooth([[-37, 15], [-37, 6], [-30.5, 0.6], [-23, 3], [-10, 8], [16, 9], [31, 16], [24, 18.4], [-10, 18.6], [-31, 18.2]]), -8, 11, 28, 8, 0.66, () => {
    for (let i = 0; i < 90; i += 1) fill(c, oval(-3 + jig(r, 34), 9 + jig(r, 9), 1.2, 0.7), tone(r() < 0.5 ? 0.22 : 1, 0.32))
    stroke(c, bow([-34, 16.4], [0, 14.6], [28, 16.6]), tone(0.14, 0.45), 1)
  })
  // Wet along the top.
  stroke(c, bow([-34, 4.4], [-28, 1.6], [-19, 6]), tone(1, 0.75), 1.3)
}

function snailHorns(c: Ctx) {
  for (const [a, b] of [[[-3, 1], [-10, -16.6]], [[2, 1], [0, -18]]] as [Pt, Pt][]) {
    stroke(c, line(a, b), tone(0.5), 2.4)
    stroke(c, line([a[0] - 0.5, a[1]], [b[0] - 0.5, b[1]]), tone(0.95, 0.6), 0.8)
    fill(c, oval(b[0], b[1], 2.4, 2.3), tone(0.08))
    fill(c, oval(b[0] - 0.7, b[1] - 0.8, 0.8, 0.7), tone(0.95))
  }
}

function snailShell(c: Ctx, r: Rand) {
  round(c, oval(0, 0, 20.4, 19.2), 0, 0, 20.4, 19.2, 0.5, () => {
    // The lines it grew by, across the coil.
    for (let i = 0; i < 46; i += 1) {
      const a = (i / 46) * TAU
      stroke(c, bow([Math.cos(a) * 9, Math.sin(a) * 8.6], [Math.cos(a + 0.16) * 15, Math.sin(a + 0.16) * 14], [Math.cos(a + 0.1) * 21, Math.sin(a + 0.1) * 20]), tone(r() < 0.5 ? 0.12 : 0.85, 0.34), 0.8)
    }
    // The coil in from the mouth, dark in the groove and light on the shoulder above it.
    const coil = (by: number): Pt[] =>
      Array.from({ length: 64 }, (_, i) => {
        const t = i / 63
        const [a, d] = [0.5 + t * TAU * 2.1, 19 * (1 - t) ** 0.9 + by]
        return [-1.5 + d * Math.cos(a), 0.5 + 0.94 * d * Math.sin(a)]
      })
    stroke(c, line(...coil(0)), tone(0.03, 0.85), 1.9)
    stroke(c, line(...coil(-1.7)), tone(0.98, 0.42), 1.2)
  })
  fill(c, oval(-8, -11, 4.6, 2.6), tone(1, 0.6))
}

// ── In the water ────────────────────────────────────────────────────────────

/** A carp from the side, as we look over the water at it, head to the left: straight here, and the rig swims it. */
function fish(c: Ctx, r: Rand) {
  /** A fin: its edge, and its rays from `root` to `rim`. */
  const fin = (edge: Pt[], root: [Pt, Pt], rim: [Pt, Pt], rays: number, light = 0.34) => {
    fill(c, smooth(edge), tone(light, 0.72, 0.8))
    within(c, smooth(edge), () => {
      for (let i = 0; i <= rays; i += 1) {
        const u = i / rays
        const on = ([a, b]: [Pt, Pt]): Pt => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
        stroke(c, line(on(root), on(rim)), tone(i % 2 ? 0.1 : 0.7, 0.42), 0.6)
      }
    })
  }
  // The tail, forked; the long fin on its back; the far one of the pair at its breast.
  fin([[29, -1.6], [38, -7], [48, -14.6], [46.4, -7], [42.4, 0], [46, 7], [47.4, 13.6], [38, 7], [29, 2]], [[29, 0], [31, 0]], [[49, -14], [48, 13]], 12)
  fin([[-13, -10.6], [-11, -15.4], [-4, -14.6], [6, -12.2], [15, -10.4], [18, -6.4], [2, -8]], [[-14, -8], [16, -5]], [[-10, -17], [21, -10]], 11, 0.28)
  fin([[-17, 7], [-9, 13.4], [-7, 9]], [[-18, 6], [-15, 6]], [[-10, 15], [-5, 9]], 4, 0.24)
  const body = smooth([[-41, 1.4], [-37, -3.4], [-30, -7.6], [-20, -10.8], [-8, -11.8], [6, -9.4], [20, -5], [31, -2.6], [31.6, 2.6], [20, 4.8], [8, 8.2], [-6, 10.4], [-20, 9.6], [-32, 6.8], [-38.6, 4.2]])
  // Dark along the back, a sheen on its flank, pale below: what a fish is so as not to be seen.
  fill(c, body, shade(c, 0, -12, 0, 10.5, [[0, 0.1], [0.24, 0.2], [0.42, 0.52], [0.62, 0.62], [0.82, 0.86], [1, 0.6]]))
  within(c, body, () => {
    for (let row = 0; row < 9; row += 1)
      for (let i = 0; i < 17; i += 1) {
        const x = -21 + i * 3.2 + (row % 2 ? 1.6 : 0)
        const v = (row - 4.4) / 5
        const y = v * (v < 0 ? 11.4 : 9.6) * (1 - Math.max(0, x + 6) / 52)
        stroke(c, (p) => p.ellipse(x, y, 1.7, 1.3, 0, -1.4, 1.4), tone(row < 3 ? 0.62 : row < 6 ? 0.95 : 0.4, row < 6 ? 0.4 : 0.28), 0.6)
      }
    // The line along its side.
    stroke(c, bow([-22, -2.4], [2, 0.2], [30, 0]), tone(0.08, 0.5), 0.8)
    for (let i = 0; i < 40; i += 1) fill(c, oval(-6 + jig(r, 34), -5 + jig(r, 6), 1, 0.6), tone(r() < 0.6 ? 0.04 : 0.8, 0.18))
    // The head is smooth, and the cover of the gill stands off it.
    fill(c, smooth([[-42, 2], [-37, -4], [-28, -9], [-23.4, -4], [-22.6, 2], [-26, 9], [-36, 7]]), shade(c, 0, -9, 0, 9, [[0, 0.14], [0.45, 0.44], [1, 0.8]]))
    stroke(c, bow([-27, -8.6], [-19.6, 0.6], [-27, 8.6]), tone(0.03, 0.75), 1.3)
    stroke(c, bow([-28.4, -7], [-21.8, 0.6], [-28.4, 7]), tone(0.95, 0.35), 0.8)
  })
  // The mouth, a little open; the barbel at its corner.
  stroke(c, bow([-40.8, 1.8], [-38.4, 2.6], [-36.6, 4]), tone(0.03, 0.8), 0.9)
  stroke(c, bow([-37.4, 4], [-37.2, 6.4], [-38.8, 7.6]), tone(0.2, 0.7), 0.7)
  eye(c, -33, -1.8, 1.7, 0.88)
  // The fins on this side of it.
  fin([[-24, 5], [-14, 7.4], [-10.6, 12.4], [-17, 11]], [[-24, 5], [-22, 7]], [[-9, 8], [-13, 14]], 5, 0.44)
  fin([[0, 8.4], [9, 9.8], [11, 14.6], [4, 13]], [[0, 8], [3, 9]], [[12, 10], [9, 16]], 4, 0.4)
  fin([[17, 5], [25, 4.4], [28, 10], [22, 9]], [[17, 4], [22, 4]], [[24, 11], [29, 9]], 4, 0.4)
}

/** Its head come up out of the water, mouth open; its neck runs out into the water it stands in. */
function fishGulp(c: Ctx, r: Rand) {
  const head = smooth([[-23, 21], [-22, 4], [-16, -14], [-9, -28], [0, -33], [9, -28], [16, -14], [22, 4], [23, 21], [0, 24]])
  round(c, head, 0, -4, 23, 30, 0.44, () => {
    for (let row = 0; row < 5; row += 1) for (let i = -4; i <= 4; i += 1) stroke(c, (p) => p.ellipse(i * 5.6 + (row % 2 ? 2.8 : 0), 4 + row * 4, 2.8, 2.6, 0, Math.PI * 1.1, Math.PI * 1.9), tone(0.92, 0.45), 0.9)
    for (const s of [-1, 1]) stroke(c, bow([s * 21, -4], [s * 9, 6], [s * 14, 20]), tone(0.04, 0.5), 1.4)
    for (let i = 0; i < 70; i += 1) fill(c, oval(jig(r, 20), -4 + jig(r, 26), 1.1, 0.8), tone(r() < 0.5 ? 0.06 : 0.95, 0.18))
    c.globalCompositeOperation = 'destination-out'
    c.fillStyle = shade(c, 0, 2, 0, 20, [[0, 0, 0], [1, 0, 1]])
    c.fillRect(-26, 2, 52, 26)
    c.globalCompositeOperation = 'source-over'
  })
  // The round lips, and the dark of the mouth.
  round(c, oval(0, -28, 9.4, 6.4), 0, -28, 9.4, 6.4, 0.72)
  fill(c, oval(0.3, -27.8, 6, 3.7), tone(0.02))
  for (const s of [-1, 1]) {
    stroke(c, bow([s * 8, -25], [s * 14, -22], [s * 13, -16]), tone(0.3), 1.1)
    eye(c, s * 11.4, -13.6, 2.3, 0.86)
  }
}

function tadpole(c: Ctx, r: Rand) {
  // The tail: a glassy fin with the muscle down the middle of it.
  const edge = (s: number) =>
    Array.from({ length: 21 }, (_, i): Pt => {
      const t = i / 20
      return [-10 + 52 * t, 2 + s * (4.6 * (1 - t) ** 0.9 + 0.3 + 6.4 * Math.sin(Math.PI * Math.min(1, t * 1.08)) ** 0.7 * (1 - 0.3 * t))]
    })
  const tail = poly([...edge(-1), ...edge(1).reverse()])
  fill(c, tail, shade(c, -10, 0, 42, 0, [[0, 0.5, 0.75, 0.8], [1, 0.86, 0.5, 1]]))
  within(c, tail, () => {
    for (let i = 0; i < 26; i += 1) {
      const x = -6 + 46 * r()
      stroke(c, line([x, 2], [x + 6, 2 + (r() < 0.5 ? -1 : 1) * 11]), tone(0.12, 0.28), 0.5)
    }
  })
  stroke(c, tail, tone(1, 0.35, 1), 0.7)
  fill(c, smooth([[-10, -3], [8, -1.6], [40, 1.9], [40, 2.4], [8, 5.8], [-10, 7]]), shade(c, 0, -3, 0, 7, [[0, 0.46], [0.4, 0.26], [1, 0.08]]))
  round(c, smooth([[-36.6, 3], [-34, -5], [-26, -9.6], [-15, -8.6], [-7.6, -2], [-7.6, 6], [-15, 12.4], [-26, 13.4], [-34, 10]]), -22, 2, 15, 12, 0.28, () => {
    for (let i = 0; i < 70; i += 1) fill(c, oval(-22 + jig(r, 15), 2 + jig(r, 12), 0.9, 0.6), tone(r() < 0.5 ? 0.04 : 0.8, 0.3))
    fill(c, smooth([[-31, 8], [-20, 6], [-10, 8], [-14, 14], [-28, 15]]), tone(0.72, 0.6))
  })
  fill(c, oval(-24, -5.6, 5, 2), tone(1, 0.4))
  eye(c, -29.4, -2.4, 2.4, 0.9)
  stroke(c, bow([-36, 5], [-33.6, 6.6], [-31.4, 5.8]), tone(0.03, 0.8), 1)
}

export const BEASTS = {
  dragonfly: { box: [-60, -10, 21, 13], variants: 1, paint: dragonflyBody },
  dragonflyWing: { box: [-1, -9, 50, 7], variants: 2, paint: (c, r, v) => dragonflyWing(c, r, v === 1) },
  dragonflyLegs: { box: [-7, -1, 14, 13], variants: 1, paint: (c) => legs(c, [[[-3, 0], [-6, 5], [-4, 12]], [[1, 0], [1, 6], [3, 12]], [[5, 0], [9, 4], [11, 11]]], 0.07, 1.1) },
  butterfly: { box: [-19, -24, 30, 17], variants: 1, paint: butterflyBody },
  butterflyWing: { box: [-42, -54, 3, 11], variants: 2, paint: (c, r, v) => butterflyWing(c, r, v === 1) },
  firefly: { box: [-31, -20, 19, 9], variants: 1, paint: fireflyBody },
  glow: { box: [-32, -32, 32, 32], variants: 1, paint: glow },
  kingfisher: { box: [-24, -25, 16, 38], variants: 1, paint: kingfisherBody },
  kingfisherHead: { box: [-20, -19, 43, 8], variants: 1, paint: kingfisherHead },
  kingfisherWing: { box: [-15, -6, 8, 38], variants: 1, paint: kingfisherWing },
  kingfisherSpread: { box: [-24, -46, 11, 6], variants: 1, paint: kingfisherSpread },
  kingfisherFeet: { box: [-5, -1, 9, 11], variants: 1, paint: kingfisherFeet },
  kingfisherBranch: { box: [-61, 3, 65, 46], variants: 1, paint: kingfisherBranch },
  heron: { box: [-46, -29, 22, 0], variants: 1, paint: heronBody },
  heronNeck: { box: [-6, -45, 6, 3], variants: 1, paint: heronNeck },
  heronHead: { box: [-24, -10, 37, 5], variants: 1, paint: heronHead },
  heronLeg: { box: [-2, -2, 2, 26], variants: 1, paint: heronLeg },
  heronFoot: { box: [-7, -1, 9, 5], variants: 1, paint: heronFoot },
  turtle: { box: [-40, -34, 40, 3], variants: 1, paint: turtleShell },
  turtleHead: { box: [-6, -24, 36, 7], variants: 1, paint: turtleHead },
  turtleLeg: { box: [-8, -5, 10, 9], variants: 1, paint: turtleLeg },
  turtlePeep: { box: [-7, -5, 7, 5], variants: 1, paint: turtlePeep },
  turtleRock: { box: [-62, -8, 63, 33], variants: 1, paint: turtleRock },
  snail: { box: [-38, -1, 32, 20], variants: 1, paint: snailFoot },
  snailHorns: { box: [-13, -21, 4, 3], variants: 1, paint: snailHorns },
  snailShell: { box: [-21, -20, 21, 20], variants: 1, paint: snailShell },
  fish: { box: [-42, -16, 49, 16], variants: 1, paint: fish },
  fishGulp: { box: [-24, -36, 24, 25], variants: 1, paint: fishGulp },
  tadpole: { box: [-38, -11, 44, 15], variants: 1, paint: tadpole },
} satisfies Record<string, Subject>
