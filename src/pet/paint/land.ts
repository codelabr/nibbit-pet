import { type Ctx, fill, oval, poly, type Pt, rand, type Rand, shade, stroke, TAU, tone, type Trace, within } from './brush.ts'
import type { Subject } from './plants.ts'

/**
 * What grows at the pond's bank, painted: the willow, the bamboo and the ferns
 * on their humps of earth, and the reeds and cattails that stand in the water.
 * Each is one picture a stage, standing on y = 4, the water's edge; how high
 * the ground in it is and how it sways is `pond/bankArt.ts`'s business.
 *
 * Anything here twice is painted from a seed of its own, so that a stage more
 * adds to a plant and does not paint another one.
 */

const jig = (r: Rand, by: number) => (r() - 0.5) * 2 * by

type Curve = [Pt, Pt, Pt, Pt]
export function along([a, b, c, d]: Curve, t: number): Pt {
  const u = 1 - t
  return [0, 1].map((k) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]) as Pt
}

// ── Brushes of the bank ──

/** A narrow leaf or a blade of grass from (x, y), `long` along `a` (0 is up), falling over to the side it leans. */
export function leaf(c: Ctx, x: number, y: number, a: number, long: number, wide: number, style: string | CanvasGradient, fall = 0) {
  const [s, k] = [Math.sin(a), -Math.cos(a)]
  const at = (u: number, v: number): Pt => [x + s * long * u - k * wide * v, y + k * long * u + s * wide * v + fall * long * u * u]
  const [p1, p2, q1, q2, tip] = [at(0.3, 0.55), at(0.72, 0.5), at(0.3, -0.55), at(0.72, -0.5), at(1, 0)]
  fill(
    c,
    (p) => {
      p.moveTo(x, y)
      p.bezierCurveTo(...p1, ...p2, ...tip)
      p.bezierCurveTo(...q2, ...q1, x, y)
    },
    style,
  )
}

/** A run of wood through `at`, thinning from `w0` to `w1`: round, ridged, lit from the top left. */
export function limb(c: Ctx, r: Rand, at: (t: number) => Pt, w0: number, w1: number, light = 0.36, n = 26) {
  const line = Array.from({ length: n + 1 }, (_, i) => at(i / n))
  const wide = line.map((_, i) => (w0 + ((w1 - w0) * i) / n) * (1 + 0.05 * Math.sin(i * 1.1 + w0) + jig(r, 0.03)))
  const side = line.map((_, i): Pt => {
    const [ax, ay] = line[Math.max(0, i - 1)]
    const [bx, by] = line[Math.min(n, i + 1)]
    const d = Math.hypot(bx - ax, by - ay) || 1
    const s: Pt = [-(by - ay) / d, (bx - ax) / d]
    return s[0] * -0.8 + s[1] * -0.6 < 0 ? [-s[0], -s[1]] : s
  })
  /** A band of it from `u` to `v` across, -1 the dark side and 1 the lit one. */
  const band = (u: number, v: number): Trace =>
    poly([
      ...line.map(([x, y], i): Pt => [x + side[i][0] * wide[i] * 0.5 * u, y + side[i][1] * wide[i] * 0.5 * u]),
      ...line.map(([x, y], i): Pt => [x + side[i][0] * wide[i] * 0.5 * v, y + side[i][1] * wide[i] * 0.5 * v]).reverse(),
    ])
  fill(c, band(-1, 1), tone(light * 0.42))
  for (const [u, l] of [[-0.55, 0.66], [-0.15, 0.95], [0.25, 1.25], [0.55, 1.5]]) fill(c, band(u, 0.96), tone(light * l, 0.75))
  within(c, band(-1, 1), () => {
    for (let i = 0; i < n * 3; i += 1) {
      const k = Math.floor(r() * n)
      const u = jig(r, 0.95)
      const long = Math.min(n, k + 1 + Math.floor(3 * r()))
      const spot = (j: number, v: number): Pt => [line[j][0] + side[j][0] * wide[j] * 0.5 * v, line[j][1] + side[j][1] * wide[j] * 0.5 * v]
      const [a, b] = [spot(k, u), spot(long, u + jig(r, 0.18))]
      stroke(
        c,
        (p) => {
          p.moveTo(...a)
          p.lineTo(...b)
        },
        tone(r() < 0.6 ? 0.06 : light * 1.9, 0.4),
        0.35 + 0.4 * r(),
      )
    }
  })
}

/** The top of a hump of earth `w` to each side and `h` high, at x. */
export const moundTop = (x: number, w: number, h: number) => 4 - h * Math.max(0, 1 - (x / w) ** 2) ** 0.62

/** The hump: grass on top, bare and wet where it goes into the water. */
export function mound(c: Ctx, w: number, h: number) {
  const r = rand(Math.round(w * 31 + h))
  const top: Pt[] = []
  for (let i = 0; i <= 40; i += 1) {
    const x = -w + (2 * w * i) / 40
    top.push([x, moundTop(x, w, h) + 0.6 * Math.sin(x * 0.35) + jig(r, 0.3)])
  }
  const foot: Pt[] = []
  for (let i = 1; i < 24; i += 1) {
    const u = i / 24
    foot.push([w - 2 * w * u, 4 + 5 * Math.sin(Math.PI * u) ** 0.6 + jig(r, 0.4)])
  }
  // The shade it lays on the water all along its foot.
  for (let i = 4; i > 0; i -= 1) fill(c, oval(1, 5.5, w * 0.98 + i * 0.5, 3.6 + i * 0.5), tone(0.05, 0.13))
  const earth = poly([...top, ...foot])
  fill(c, earth, shade(c, 0, 4 - h, 0, 9, [[0, 0.5], [0.45, 0.34], [0.8, 0.2], [1, 0.07]]))
  within(c, earth, () => {
    c.fillStyle = shade(c, -w, 0, w, 0, [[0, 0.8, 0.12], [0.5, 0.4, 0], [1, 0.02, 0.3]])
    c.fillRect(-w - 1, -h, 2 * w + 2, h + 12)
    // Clods and small stones.
    for (let i = 0; i < w * 3; i += 1) {
      const x = jig(r, w)
      const y0 = moundTop(x, w, h)
      const y = y0 + (0.25 + 0.75 * r()) * (8 - y0)
      fill(c, oval(x, y, 0.5 + 1.3 * r(), 0.3 + 0.5 * r()), tone(r() < 0.55 ? 0.08 : 0.55, 0.35))
    }
  })
  // Short grass, back to front, down the side of it; thin at the edges.
  const many = Math.round(w * h * 0.42)
  for (let i = 0; i < many; i += 1) {
    const u = i / many
    const x = jig(r, w * 0.97)
    const y0 = moundTop(x, w, h)
    const y = y0 + u * 0.62 * (7 - y0) + 0.8
    const near = 0.6 + 0.4 * u
    leaf(c, x, y, jig(r, 0.7), (2.4 + 3 * r()) * near * (1 - 0.5 * (Math.abs(x) / w) ** 3), 0.8, tone(0.2 + 0.42 * r() * (1 - 0.35 * (x / w)), 0.9, 0.3))
  }
}

/** A tuft of long grass, its foot at (x, y). */
export function tuft(c: Ctx, x: number, y: number, h: number, seed: number) {
  const r = rand(seed * 101 + 17)
  fill(c, oval(x + 1, y, h * 0.34, h * 0.09), tone(0.05, 0.3))
  const blades = Math.round(9 + h * 0.4)
  for (let i = 0; i < blades; i += 1) {
    const u = ((i * 7) % blades) / (blades - 1) - 0.5
    const long = h * (0.6 + 0.5 * r()) * (1 - Math.abs(u) * 0.35)
    const l = 0.18 + (0.34 * i) / blades + jig(r, 0.05)
    leaf(c, x + u * h * 0.34, y + r() * 0.6, u * 1.15 + jig(r, 0.16), long, 1.05, shade(c, 0, y, 0, y - long, [[0, l * 0.4, 1, 0.2], [0.5, l, 1, 0.5], [1, l + 0.2, 1, 0.8]]), 0.1 + Math.abs(u) * 0.35)
  }
}

/** Grass that has come up at the water's edge by itself: long blades that bend over, and on some of them the seed. */
function sedge(c: Ctx, v: number) {
  const r = rand(880 + v)
  const seeds = v > 3
  fill(c, oval(0.8, 0.6, 6.5, 1.5), tone(0.04, 0.35))
  tuft(c, -2.4, -0.2, 9 + 3 * r(), 90 + v)
  for (let i = 0; i < 11 + (v % 3) * 2; i += 1) {
    const side = i % 2 ? 1 : -1
    const a = side * (0.06 + 0.5 * r() ** 1.3)
    const long = 13 + 8 * r()
    const l = 0.2 + 0.34 * r()
    leaf(c, jig(r, 3.4), 0.6 * r(), a, long, 1.25, shade(c, 0, 0, 0, -long, [[0, l * 0.4, 1, 0.2], [0.5, l, 1, 0.5], [1, l + 0.24, 1, 0.8]]), side * (0.12 + 0.3 * r()))
  }
  tuft(c, 3, 0.4, 7 + 3 * r(), 96 + v)
  if (seeds)
    for (let i = 0; i < 3 + (v % 2); i += 1) {
      const [x, a, long] = [jig(r, 2.6), jig(r, 0.3), 19 + 5 * r()]
      const at = (t: number): Pt => [x + Math.sin(a) * long * t + a * 5 * t * t, -long * t]
      stroke(
        c,
        (p) => {
          p.moveTo(...at(0))
          p.quadraticCurveTo(...at(0.5), ...at(1))
        },
        tone(0.3, 0.9),
        0.5,
      )
      for (let k = 0; k < 9; k += 1) {
        const [px, py] = at(0.72 + 0.031 * k)
        fill(c, oval(px + (k % 2 ? 0.55 : -0.55), py, 0.55, 1.05), tone(0.5 + 0.2 * r(), 0.95))
      }
    }
}

/**
 * A heap of small leaves: `heaps` of `[x, y, rx, ry]`, dark inside and under,
 * light where each stands up towards the sun.
 */
function foliage(c: Ctx, r: Rand, heaps: [number, number, number, number][], size: number, thick: number, hang = 0) {
  // The dark of it, dense in the middle and open at the edge: no heap of leaves has an outline.
  for (const [x, y, rx, ry] of heaps) for (const k of [0.8, 0.66, 0.5]) fill(c, oval(x, y + ry * 0.1, rx * k, ry * k), tone(0.13, 0.34, 0.15))
  for (const [light, dx, dy, k, share] of [
    [0.13, 0.05, 0.08, 1.04, 1.3],
    [0.24, -0.02, 0, 1, 1.1],
    [0.36, -0.1, -0.14, 0.88, 0.8],
    [0.5, -0.18, -0.26, 0.7, 0.5],
    [0.66, -0.26, -0.38, 0.48, 0.24],
  ])
    for (const [x, y, rx, ry] of heaps) {
      const many = Math.round(((rx * ry * thick) / size ** 2) * share)
      for (let i = 0; i < many; i += 1) {
        const a = r() * TAU
        const d = Math.sqrt(r()) * k
        const [px, py] = [x + (dx + Math.cos(a) * d) * rx, y + (dy + Math.sin(a) * d) * ry]
        // Leaves turn every way, but more of them hang.
        const turn = hang ? Math.PI + jig(r, 1.1 - 0.7 * hang) + (px > x ? -0.2 : 0.2) : r() * TAU
        leaf(c, px, py, turn, size * (0.7 + 0.7 * r()), size * (hang ? 0.36 : 0.55), tone(light + jig(r, 0.07), 0.94, 0.35 + light * 0.6))
      }
    }
}

/** A low round bush, its foot at (x, y). */
export function bush(c: Ctx, x: number, y: number, r0: number, seed: number) {
  const r = rand(seed * 211 + 5)
  fill(c, oval(x + r0 * 0.15, y + 0.4, r0 * 1.15, r0 * 0.2), tone(0.04, 0.4))
  const lobes = [
    [-0.75, -0.35, 0.55],
    [0.75, -0.35, 0.52],
    [-0.35, -0.8, 0.62],
    [0.4, -0.75, 0.58],
    [0, -0.4, 0.75],
  ].map(([a, b, k]): [number, number, number, number] => [x + a * r0, y + b * r0, k * r0 * (0.95 + 0.14 * r()), k * r0 * 0.84])
  foliage(c, r, lobes, 1.7, 2.6)
}

// ── The willow ──

export const WILLOW_MOUND = { w: 64, h: 18 }
const TRUNK: Curve = [[-7, -9], [-13, -30], [-7, -48], [-1, -70]]
/** Up out of the trunk and into the crown. */
const BOUGHS: Curve[] = [
  [[-4, -56], [-16, -72], [-24, -78], [-38, -78]],
  [[-2, -64], [10, -78], [22, -82], [38, -80]],
  [[-3, -62], [-3, -76], [2, -88], [8, -96]],
]
/** The top of the crown at x. */
export const crownTop = (x: number) => -106 + 38 * (Math.abs(x) / 56) ** 2
/** How big the rounds of leaf are there, and so where the crown ends and the strands come out of it. */
const crownBig = (x: number) => 14 - 3.5 * (Math.abs(x) / 50)
/** How far to either side the crown goes at a stage, 0 to 6: a young willow is a slim one. */
export const crownWide = (stage: number) => [34, 40, 45, 49, 52, 54, 56][Math.min(6, stage)]
export const crownFoot = (x: number) => crownTop(x) + 1.6 * crownBig(x)

/** The tree without its strands, which move by themselves (`pond/curtain.ts`). */
function willow(c: Ctx, stage: number) {
  const { w, h } = WILLOW_MOUND
  const foot = (x: number) => moundTop(x, w, h) + 2
  mound(c, w, h)
  const wide = crownWide(stage)
  // The wood of it gets thick, and its boughs go where the leaves are.
  const thick = 0.6 + 0.09 * stage
  if (stage >= 1) bush(c, 24, foot(24), 9, 3)
  // Roots, into the grass; the shade of the crown on it.
  fill(c, oval(6, -9, 0.62 * wide, 4.5), tone(0.03, 0.2 + 0.03 * stage))
  const r = rand(4211)
  for (const [x, y] of [[-19, -9], [5, -8], [-9, -7]]) limb(c, r, (t) => along([[-7, -22], [-8, -14], [(x - 7) / 2, y - 2], [x, y]], t), 6 * thick, 1.4, 0.3, 10)
  for (const b of BOUGHS) limb(c, r, (t) => along(b.map(([x, y]) => [x * (wide / 52), y]) as Curve, t), 5.4 * thick, 1.8, 0.3)
  limb(c, r, (t) => along(TRUNK, t), 14 * thick, 6.5 * thick, 0.4, 40)
  // The crown: boughs of small hanging leaves, open enough to see it is not one lump.
  const heaps: [number, number, number, number][] = []
  for (let i = 0; i < 15; i += 1) {
    const x = -52.5 + 7.5 * i + jig(r, 1.5)
    const big = crownBig(x) + jig(r, 1.8)
    if (Math.abs(x) < wide) heaps.push([x, crownTop(x) + big * 0.85, big * 0.8, big * 0.8])
  }
  for (const [x, up] of [[-38, 13], [-26, 15], [-6, 18], [18, 16], [34, 14], [44, 11]]) if (Math.abs(x) < wide) heaps.push([x, crownTop(x) + up, 10, 8])
  // Year by year it closes: boughs under the first ones, until there is hardly sky in it.
  const later = [[-17, 23], [9, 24], [27, 21], [-34, 20], [0, 29], [-46, 15], [38, 20], [-24, 30], [18, 31], [49, 14], [-10, 35], [31, 28]]
  for (const [x, up] of later.slice(0, 2 * stage)) heaps.push([x, crownTop(x) + up, 10.5, 8])
  foliage(c, r, heaps, 3.2, 1.9 + 0.22 * stage, 0.8)
  bush(c, -40, foot(-40) + 1, 11, 1)
  tuft(c, -13, foot(-13) + 4, 13, 2)
  tuft(c, -4, foot(-4) + 5, 10, 7)
  tuft(c, 9, foot(9) + 2, 15, 4)
  tuft(c, 38, foot(38) + 2, 13, 6)
  if (stage >= 1) tuft(c, -56, foot(-56) + 1, 11, 8)
  if (stage >= 2) {
    bush(c, 51, foot(51) + 1, 8, 5)
    tuft(c, 27, foot(27) + 4, 13, 9)
  }
}

/** How long a strand is painted, from its tip at (0, 0) up: longer than any is. */
export const STRAND = 84
/** One strand of the willow, hanging: a thread and its narrow leaves, all falling the same way. */
function strand(c: Ctx, r: Rand) {
  const bow = (y: number) => 0.7 * Math.sin(y * 0.09)
  stroke(
    c,
    (p) => {
      p.moveTo(bow(-STRAND), -STRAND)
      for (let y = -STRAND + 4; y <= 0; y += 4) p.lineTo(bow(y), y)
    },
    tone(0.3, 0.95, 0.2),
    0.75,
  )
  let side = 1
  for (let y = -STRAND + 1; y < -5; y += 1.7 + 1.1 * r()) {
    side = r() < 0.85 ? -side : side
    const long = 6 + 3.4 * r()
    const l = 0.32 + 0.34 * r() + side * -0.06
    leaf(c, bow(y), y, Math.PI - side * (0.24 + 0.34 * r()), Math.min(long, -y), 1.35, shade(c, 0, y, 0, y + long, [[0, l - 0.12, 0.95, 0.5], [1, l + 0.12, 0.95, 0.9]]))
  }
  for (const a of [-0.2, 0.16, 0]) leaf(c, 0, -6.4, Math.PI + a, 6.4, 1.3, tone(0.62 + a, 0.95, 0.9))
}

// ── The others ──

function fern(c: Ctx, stage: number) {
  mound(c, 34, 9)
  const fronds: [number, number, number, number][] = [
    [-4, -40, -52, -40],
    [0, -14, -18, -76],
    [4, 20, 30, -78],
    [6, 44, 54, -36],
  ]
  if (stage >= 1) fronds.push([-2, -30, -40, -62])
  if (stage >= 2) fronds.push([2, 34, 46, -60])
  // Small ones low down behind, so that the big ones come up out of something.
  fronds.unshift([-2, -14, -34, -16], [2, 16, 36, -18], [0, 2, 6, -46])
  fronds.forEach(([x0, cx, x1, y1], n) => {
    const r = rand(900 + Math.round(x1 * 7))
    const l = 0.24 + 0.05 * (n % 4) + (x1 < 0 ? 0.06 : 0)
    const y0 = -2
    const on = (t: number): Pt => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * (y1 * 0.96) + t * t * y1]
    const long = Math.hypot(x1 - x0, y1 - y0)
    const pairs = Math.round(long / 2.5)
    for (let i = 1; i < pairs; i += 1) {
      const t = 0.14 + 0.86 * (i / pairs)
      const [x, y] = on(t)
      const [bx, by] = on(Math.min(1, t + 0.02))
      const [ax, ay] = on(t - 0.02)
      const way = Math.atan2(bx - ax, -(by - ay))
      // Widest a third of the way up, and nothing at the tip.
      const reach = long * 0.2 * Math.sin(Math.PI * (0.2 + 0.8 * t) ** 0.8) + 1.2
      for (const s of [-1, 1]) {
        const lit = s * Math.cos(way) < 0 ? 0.12 : -0.05
        const a = way + s * (1.15 - 0.35 * t) + jig(r, 0.08)
        leaf(c, x, y, a, reach * (0.92 + 0.16 * r()), 1.9 * (1 - 0.45 * t), shade(c, x, y, x + Math.sin(a) * reach, y - Math.cos(a) * reach, [[0, l + lit - 0.1, 1, 0.4], [1, l + lit + 0.2, 1, 0.8]]), 0.14)
      }
    }
    stroke(
      c,
      (p) => {
        p.moveTo(x0, y0)
        p.quadraticCurveTo(cx, y1 * 0.96, x1, y1)
      },
      tone(l + 0.24, 0.9, 0.4),
      0.8,
    )
  })
  tuft(c, -22, moundTop(-22, 34, 9) + 2, 10, 11)
  tuft(c, 19, moundTop(19, 34, 9) + 3, 12, 12)
}

export const BAMBOO_MOUND = { w: 60, h: 11 }
const CANES: [number, number, number][] = [
  [-34, -4, 6],
  [-16, 3, 7],
  [4, -2, 6],
  [22, 5, 7],
  [38, 1, 5.4],
]
function cane(c: Ctx, x0: number, y0: number, x1: number, y1: number, w: number, seed: number, light = 0.46) {
  const r = rand(seed)
  const joints = 5
  for (let i = 0; i < joints; i += 1) {
    // Shorter between joints near the ground, as bamboo is.
    const at = (k: number) => (k / joints) ** 0.88
    const [a, b] = [at(i), at(i + 1)]
    const p = (t: number): Pt => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]
    const [[ax, ay], [bx, by]] = [p(a), p(b)]
    const [wa, wb] = [w * (1 - 0.6 * a ** 1.6), w * (1 - 0.6 * b ** 1.6)]
    const l = light + jig(r, 0.05) + 0.06 * a
    fill(
      c,
      poly([[ax - wa / 2, ay], [bx - wb / 2, by], [bx + wb / 2, by], [ax + wa / 2, ay]]),
      shade(c, (ax + bx) / 2 - w / 2, 0, (ax + bx) / 2 + w / 2, 0, [[0, l - 0.08], [0.26, l + 0.3], [0.52, l], [1, l - 0.32]]),
    )
    // The bloom under a joint, the joint, and the dark line in it.
    fill(c, poly([[bx - wb / 2, by], [bx + wb / 2, by], [bx + wb / 2, by + 3], [bx - wb / 2, by + 3]]), tone(0.86, 0.22))
    stroke(c, (q) => q.ellipse(bx, by, wb * 0.56, 0.9, 0, 0, TAU), tone(l - 0.26, 0.95), 0.7)
    stroke(c, (q) => q.ellipse(bx, by - 0.7, wb * 0.54, 0.8, 0, Math.PI, TAU), tone(l + 0.34, 0.9), 0.55)
  }
}
function spray(c: Ctx, x: number, y: number, way: number, long: number, seed: number, light: number) {
  const r = rand(seed)
  const [tx, ty] = [x + Math.sin(way) * long, y - Math.cos(way) * long * 0.8]
  stroke(
    c,
    (p) => {
      p.moveTo(x, y)
      p.quadraticCurveTo((x + tx) / 2, (y + ty) / 2 - 3, tx, ty)
    },
    tone(0.24, 0.95),
    0.6,
  )
  for (let i = 0; i < 9; i += 1) {
    const t = 0.35 + (0.65 * i) / 8
    const [lx, ly] = [x + (tx - x) * t, y + (ty - y) * t - 3 * t * (1 - t) * 2]
    // Bamboo's leaves hang out and down from the twig.
    const a = way + (i % 2 ? 1 : -1) * (0.5 + 0.5 * r()) + Math.sign(way || 1) * 0.55
    const size = 9 + 6 * r()
    leaf(c, lx, ly, a, size, 1.9, tone(light + jig(r, 0.1), 0.96, 0.6), 0.3)
  }
}
function bamboo(c: Ctx, stage: number) {
  const { w, h } = BAMBOO_MOUND
  mound(c, w, h)
  const foot = (x: number) => moundTop(x, w, h) + 3
  // Thin ones behind, in the shade of the rest.
  for (const [x, lean, wide] of [[-26, -7, 3.4], [-6, 5, 3.6], [13, 8, 3.2], [31, -5, 3.4]]) cane(c, x, foot(x), x + lean, -90, wide, 70 + x, 0.26)
  for (const [x, y, a, i] of [[-44, -86, -0.9, 1], [-22, -92, 0.7, 2], [2, -90, -0.5, 3], [18, -94, 0.8, 4], [36, -88, 1, 5], [-8, -72, 0.9, 6]]) spray(c, x, y, a, 15, 300 + i, 0.24)
  const canes = [...CANES]
  if (stage >= 1) canes.push([-46, -6, 5.2])
  if (stage >= 2) canes.push([50, 4, 5.2])
  for (const [x, lean, wide] of canes) cane(c, x, foot(x), x + lean, -98, wide, 40 + x)
  // Where a bird can sit (`perchOn`): a dead twig off the nearest cane.
  for (const x of [-27, 0, 27]) limb(c, rand(60 + x), (t) => [x - 9 + 16 * t, -46.5 - 2.4 * t], 1.7, 0.8, 0.34, 6)
  const sprays: [number, number, number][] = [
    [-38, -96, -0.7],
    [-37, -70, -1.2],
    [-14, -96, 0.6],
    [-13, -82, 1.1],
    [3, -97, -0.8],
    [4, -62, -1.1],
    [26, -96, 0.3],
    [26, -76, 1.2],
    [39, -92, 1],
    [39, -58, 1.3],
    [-19, -44, 1.3],
    [-34, -30, -1.3],
    [-30, -98, 0.8],
    [-22, -90, -0.9],
    [12, -98, 0.9],
    [18, -88, -1],
    [34, -99, -0.6],
    [48, -80, 1.2],
    [-46, -84, -1],
    [6, -86, 1.2],
    [28, -66, -1.2],
  ]
  sprays.forEach(([x, y, a], i) => spray(c, x, y, a, 11 + (i % 3) * 3, 500 + i, 0.36 + 0.05 * (i % 4)))
  bush(c, -44, foot(-44), 7.5, 21)
  tuft(c, -8, foot(-8) + 2, 12, 22)
  tuft(c, 31, foot(31) + 2, 13, 23)
}

/** Where stalks go into the water: a dark ring of wet, soft at the edge. */
export function wet(c: Ctx, x: number, y: number, rx: number, ry: number) {
  for (let i = 9; i > 0; i -= 1) fill(c, oval(x, y, rx * (0.46 + i * 0.07), ry * (0.46 + i * 0.07)), tone(0.05, 0.05))
}

function reeds(c: Ctx, stage: number) {
  const stalks: [number, number, number][] = [
    [-30, 70, -6],
    [-16, 84, 4],
    [-4, 64, -2],
    [8, 78, 8],
    [22, 58, 2],
    [34, 72, -4],
  ]
  if (stage >= 1) stalks.push([-24, 60, -8], [2, 90, 0], [28, 80, 6])
  if (stage >= 2) stalks.push([-38, 52, -10], [-10, 74, 3], [16, 66, -3], [40, 60, 8])
  wet(c, 0, 4.4, 46, 3.4)
  // Leaves behind, by themselves.
  const back = rand(77)
  for (let i = 0; i < 16; i += 1) leaf(c, -40 + 5.2 * i + jig(back, 2), 4, jig(back, 0.34), 34 + 24 * back(), 2.6, tone(0.17 + 0.08 * back(), 0.95, 0.3), 0.06)
  for (const [x, h, lean] of stalks.sort((a, b) => b[1] - a[1])) {
    const r = rand(1300 + x)
    const l = 0.42 + jig(r, 0.06)
    const top: Pt = [x + lean, 4 - h]
    const on = (t: number): Pt => [(1 - t) ** 2 * x + 2 * (1 - t) * t * (x + lean * 0.3) + t * t * top[0], 4 - h * t]
    stroke(
      c,
      (p) => {
        p.moveTo(x, 4)
        p.quadraticCurveTo(x + lean * 0.3, 4 - h / 2, ...top)
      },
      tone(l - 0.22),
      1.9,
    )
    stroke(
      c,
      (p) => {
        p.moveTo(x - 0.35, 3)
        p.quadraticCurveTo(x + lean * 0.3 - 0.35, 4 - h / 2, top[0] - 0.3, top[1])
      },
      tone(l + 0.16),
      0.7,
    )
    // Long leaves off the stalk, bent over by their own weight.
    const first = r() < 0.5 ? 1 : -1
    for (const [k, s] of [[0.26, first], [0.44, -first], [0.62, first]]) {
      const [lx, ly] = on(k + jig(r, 0.07))
      const long = 24 + 9 * r()
      const a = s * (0.24 + 0.36 * r())
      leaf(c, lx, ly, a, long, 2.2, shade(c, lx, ly, lx + Math.sin(a) * long, ly - long, [[0, l - 0.16, 1, 0.3], [0.6, l + 0.08, 1, 0.7], [1, l + 0.22, 1, 0.9]]), 0.34)
    }
    // The plume: all fine threads, thicker below, nodding to one side.
    const nod = Math.sign(lean || 1) * 0.16
    for (let i = 0; i < 90; i += 1) {
      const u = r()
      const y = top[1] + 5 - u * 23
      const out = 4.6 * Math.sin(Math.PI * (0.12 + 0.82 * u)) * jig(r, 1)
      const px = top[0] + nod * (top[1] + 5 - y) * (0.4 + u)
      const lit = 0.5 + 0.34 * r() - 0.03 * out
      leaf(c, px, y, nod * 2 * u + out * 0.14, 5 + 3 * r(), 0.8, tone(lit, 0.75, 0.8), 0.08)
    }
  }
}

function cattail(c: Ctx, stage: number) {
  const stalks: [number, number, number][] = [
    [-22, 74, -4],
    [-4, 88, 2],
    [16, 68, 6],
  ]
  if (stage >= 1) stalks.push([30, 60, 8])
  if (stage >= 2) stalks.push([-36, 56, -8])
  wet(c, 0, 4.4, 42, 3.2)
  const r = rand(431)
  const blades = (n: number, l: number, spread: number) => {
    for (let i = 0; i < n; i += 1) {
      const x = -34 + (68 * (i + 0.5)) / n + jig(r, 3)
      const a = (x / 34) * spread + jig(r, 0.12)
      const long = 48 + 30 * r()
      const light = l + jig(r, 0.05) - 0.05 * (x / 34)
      leaf(c, x * 0.82, 4, a, long, 3.6, shade(c, x, 4, x + Math.sin(a) * long, 4 - long, [[0, light - 0.18, 1, 0.2], [0.4, light, 1, 0.5], [1, light + 0.26, 1, 0.9]]), 0.05 + 0.12 * Math.abs(a))
      // A crease down the middle of it, where the light turns.
      stroke(
        c,
        (p) => {
          p.moveTo(x * 0.82, 2)
          p.quadraticCurveTo(x * 0.82 + Math.sin(a) * long * 0.4, 4 - long * 0.45, x * 0.82 + Math.sin(a) * long * 0.86, 4 - long * 0.8)
        },
        tone(light + 0.24, 0.4, 0.6),
        0.5,
      )
    }
  }
  blades(9, 0.2, 0.34)
  for (const [x, h, lean] of stalks) {
    const top = 4 - h
    limb(c, r, (t) => [x + lean * t, 4 - h * t], 1.9, 1.1, 0.42, 12)
    const cx = x + lean * 0.86
    // The brown cigar, soft as felt; above it the thin dry tip.
    const [y0, y1, w] = [top + 34, top + 10, 4.7]
    const cap: Trace = (p) => {
      p.moveTo(cx - w, y1 + 4)
      p.quadraticCurveTo(cx - w, y1, cx, y1)
      p.quadraticCurveTo(cx + w, y1, cx + w, y1 + 4)
      p.lineTo(cx + w * 0.94, y0 - 4)
      p.quadraticCurveTo(cx + w * 0.9, y0, cx, y0)
      p.quadraticCurveTo(cx - w * 0.9, y0, cx - w * 0.94, y0 - 4)
      p.closePath()
    }
    fill(c, cap, shade(c, cx - w, 0, cx + w, 0, [[0, 0.2], [0.3, 0.42], [0.6, 0.2], [1, 0.05]]))
    within(c, cap, () => {
      for (let i = 0; i < 150; i += 1) {
        c.fillStyle = tone(r() < 0.55 ? 0.05 : 0.6, 0.3)
        c.fillRect(cx + jig(r, w), y1 + (y0 - y1) * r(), 0.5, 0.9)
      }
    })
    limb(c, r, (t) => [cx + lean * 0.1 * t, y1 + 1 - 13 * t], 1.7, 0.6, 0.5, 6)
  }
  blades(8, 0.32, 0.42)
}

export const LAND = {
  willow: { box: [-68, -110, 68, 12], variants: 7, paint: (c, _, v) => willow(c, v) },
  strand: { box: [-8, -STRAND, 8, 1], variants: 4, paint: (c, r) => strand(c, r) },
  sedge: { box: [-16, -27, 16, 4], variants: 6, paint: (c, _, v) => sedge(c, v) },
  fern: { box: [-62, -86, 64, 10], variants: 3, paint: (c, _, v) => fern(c, v) },
  bamboo: { box: [-70, -114, 71, 12], variants: 3, paint: (c, _, v) => bamboo(c, v) },
  reeds: { box: [-62, -112, 62, 9], variants: 3, paint: (c, _, v) => reeds(c, v) },
  cattail: { box: [-60, -90, 60, 9], variants: 3, paint: (c, _, v) => cattail(c, v) },
} satisfies Record<string, Subject>
