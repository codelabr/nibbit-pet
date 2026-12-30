import { blade, type Ctx, drop, fill, oval, petal, poly, type Pt, type Rand, rim, shade, stroke, TAU, tone, type Trace, within } from './brush.ts'

/**
 * The lotus and its leaves, painted. Each picture stands on the point it hangs
 * from: a flower on the tip of its stem, a leaf on its middle. Units are
 * Appendix A's, y down, and so are the sizes: what changed is how a lotus is
 * painted, not what a lotus is.
 */

export interface Subject {
  /** What it covers, `[x0, y0, x1, y1]` about its own point, not counting the room left round it. */
  box: [number, number, number, number]
  variants: number
  paint: (c: Ctx, r: Rand, variant: number) => void
  /** Painted right up to the top and bottom of its picture, for a strip that is laid along a curve. */
  strip?: boolean
}

const jig = (r: Rand, by: number) => (r() - 0.5) * 2 * by

/** The young bud and the full one: a petal wrapped over two others, in small sepals. */
function bud(c: Ctx, r: Rand, long: number, wide: number) {
  for (const [a, l] of [
    [-0.15, 0.74],
    [0.16, 0.68],
  ])
    petal(c, a * wide * 0.8, 0, a * 0.8 + jig(r, 0.03), long * 0.95, wide * 0.98, { light: l, shade: 0.34, full: 0.4, bend: -a * 0.9 })
  petal(c, 0, long * 0.02, 0.02 + jig(r, 0.03), long, wide, { light: 0.88, shade: 0.36, bend: jig(r, 0.12), full: 0.42 })
  for (const a of [-0.75, 0.75]) petal(c, 0, long * 0.04, a, long * 0.24, wide * 0.36, { light: 0.42, shade: 0.12 })
}

function opening(c: Ctx, r: Rand) {
  for (const a of [-0.34, 0.34]) petal(c, a * 6, 0, a + jig(r, 0.04), 50, 12, { light: 0.68, inner: true, shade: 0.34 })
  petal(c, 0, 0, jig(r, 0.04), 58, 13, { light: 0.78, inner: true, shade: 0.34 })
  for (const a of [-0.8, 0.8]) petal(c, a * 3, 0, a + jig(r, 0.05), 46, 12, { light: 0.9, bend: a * 0.25 })
  for (const a of [-0.25, 0.25]) petal(c, a * 6, 1, a + jig(r, 0.04), 41, 12, { light: 0.95, bend: a * 0.2 })
  for (const a of [-1.05, 1.05]) petal(c, 0, 1, a, 12, 4.5, { light: 0.42, shade: 0.12 })
}

/** Open: into the far petals, onto the backs of the near ones, the pod and its threads between. */
function bloom(c: Ctx, r: Rand, double: boolean) {
  const ring = (list: [number, number][], y: number, wide: number, o: { light: number; inner?: boolean }) => {
    for (const [a, long] of list)
      petal(c, a * 4, y, a + jig(r, 0.05), long * (1 + jig(r, 0.05)), wide, {
        ...o,
        shade: o.inner ? 0.36 : 0.3,
        bend: o.inner ? 0 : a * 0.22,
      })
  }
  ring([[-1.1, 43], [1.08, 43], [-0.76, 46], [0.74, 46]], 0, 11, { light: 0.7, inner: true })
  ring([[-0.44, 49], [0.42, 49], [-0.13, 51], [0.16, 50]], -1.5, 11.5, { light: 0.76, inner: true })
  if (double) {
    ring([[-0.9, 37], [0.9, 37], [-0.55, 39], [0.55, 39], [-0.18, 40], [0.2, 40]], -1, 9.5, { light: 0.84, inner: true })
    ring([[-0.66, 30], [0.66, 30], [-0.3, 32], [0.32, 32], [0, 33]], 0, 8.5, { light: 0.92 })
  } else {
    // The pod, in among its threads.
    fill(c, oval(0, -22, 9.5, 3.4), tone(0.4))
    fill(c, oval(-0.6, -22.6, 8.4, 2.6), tone(0.62))
    for (let i = 0; i < 44; i += 1) {
      const a = (i / 43 - 0.5) * 2.2
      const long = 17 + 6 * r()
      stroke(
        c,
        (p) => {
          p.moveTo(a * 4, -10)
          p.quadraticCurveTo(a * 9, -10 - long * 0.6, a * 13, -8.5 - long * Math.cos(a * 0.7))
        },
        tone(0.34 + 0.5 * r(), 0.9),
        0.8,
      )
    }
  }
  ring([[-1.4, 42], [1.38, 42], [-0.94, 42], [0.95, 41]], 1, 12, { light: 0.9 })
  ring(double ? [[-0.56, 31], [0.58, 31]] : [[-0.55, 35], [0.58, 35]], 2, 12.5, { light: 0.93 })
  ring([[0.03, double ? 25 : 29]], 3, 12.5, { light: 0.97 })
}

/** The seed pod: a cup with a flat top and a seed in every hole; dry, it is dark, ribbed and out of shape. */
function pod(c: Ctx, r: Rand, dry: boolean) {
  const l = dry ? -0.16 : 0
  const w = dry ? 19 : 20
  const slack = dry ? 2.2 : 0
  const cup: Trace = (p) => {
    p.moveTo(-3.6, 2)
    p.bezierCurveTo(-8 + slack, -8, -w, -15 - slack, -w, -26)
    p.lineTo(w, -26 + slack * 0.5)
    p.bezierCurveTo(w, -15 + slack, 8 - slack, -7, 3.6, 2)
    p.closePath()
  }
  fill(c, cup, shade(c, -w, 0, w, 0, [[0, 0.36 + l], [0.28, 0.6 + l], [0.62, 0.36 + l], [1, 0.15]]))
  within(c, cup, () => {
    for (let i = -8; i <= 8; i += 1)
      stroke(
        c,
        (p) => {
          p.moveTo(i * 0.4, 2)
          p.quadraticCurveTo(i * 1.4, -10, i * 2.5, -28)
        },
        tone(i % 2 ? 0.1 : 0.62 + l, dry ? 0.5 : 0.26),
        0.8,
      )
  })
  fill(c, oval(0, -25.2, w + 0.8, 7), tone(0.2 + l * 0.5))
  fill(c, oval(0, -26.4, w - 0.4, 6.2), shade(c, -w, -33, w * 0.9, -20, [[0, 0.74 + l], [1, 0.42 + l]]))
  for (const [x, y] of [[-12, -26.6], [-5.5, -29.4], [3, -30], [10.5, -28], [13.5, -25], [-3.6, -25.6], [5, -25.8], [-8.4, -23.2], [1, -21.8], [8.6, -22.8]]) {
    const px = x + jig(r, dry ? 0.8 : 0.35)
    fill(c, oval(px, y, dry ? 2.7 : 2.4, 1.3), tone(0.06))
    if (!dry) fill(c, oval(px - 0.2, y + 0.3, 1.5, 0.75), tone(0.46))
    stroke(c, (p) => p.ellipse(px, y + 0.2, 2.6, 1.4, 0, 0.3, 2.8), tone(0.9 + l, 0.6), 0.5)
  }
  stroke(c, (p) => p.ellipse(0, -26.4, w - 0.2, 6.2, 0, Math.PI * 0.95, Math.PI * 1.75), tone(0.95 + l, 0.7), 0.8)
}

/** A pod long dry: shrunk, creased, its flat top fallen in and its rim ragged. Painted upright. */
function husk(c: Ctx, r: Rand, w: number) {
  const lip = Array.from({ length: 13 }, (_, i): Pt => {
    const a = Math.PI + (i / 12) * Math.PI
    return [Math.cos(a) * w * (1 + jig(r, 0.07)), -21 + Math.sin(a) * 4.4 + jig(r, 1)]
  })
  const cup: Trace = (p) => {
    p.moveTo(-2.6, 2)
    p.bezierCurveTo(-4.5, -5, -w * 0.62, -8, -w * 0.8, -13)
    p.bezierCurveTo(-w * 0.86, -16, -w * 1.02, -17, -w, -21)
    p.lineTo(w, -20.4)
    p.bezierCurveTo(w * 0.86, -16, w * 0.98, -13.5, w * 0.7, -11)
    p.bezierCurveTo(w * 0.42, -7, 4.6, -5, 2.6, 2)
    p.closePath()
  }
  fill(c, cup, shade(c, -w, 0, w, 0, [[0, 0.16], [0.3, 0.4], [0.6, 0.2], [1, 0.07]]))
  within(c, cup, () => {
    for (let i = -7; i <= 7; i += 1)
      stroke(
        c,
        (p) => {
          p.moveTo(i * 0.3, 2)
          p.bezierCurveTo(i * 0.8 + jig(r, 1), -6, i * 1.3 + jig(r, 1.4), -12, i * 2.1, -23)
        },
        tone(i % 2 ? 0.04 : 0.5, 0.6),
        i % 2 ? 1.1 : 0.6,
      )
  })
  const rag: Trace = (p) => lip.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)))
  const top: Trace = (p) => {
    rag(p)
    p.bezierCurveTo(w * 0.7, -16.4, -w * 0.6, -16, ...lip[0])
  }
  fill(c, top, shade(c, -w, -26, w, -17, [[0, 0.42], [0.6, 0.24], [1, 0.14]]))
  for (const [x, y] of [[-8.6, -21.4], [-4, -23.4], [2.4, -23.6], [8, -21.8], [-2.4, -20], [4.4, -19.8]])
    fill(c, oval(x + jig(r, 0.7), y + jig(r, 0.4), 2, 1.2), tone(0.03))
  stroke(c, rag, tone(0.6, 0.6), 0.7)
}

/** Points along a curve from `a` to `b`, `m` its handle. */
const along = (a: Pt, m: Pt, b: Pt): Pt[] =>
  Array.from({ length: 13 }, (_, i) => {
    const t = i / 12
    const q = 1 - t
    return [q * q * a[0] + 2 * q * t * m[0] + t * t * b[0], q * q * a[1] + 2 * q * t * m[1] + t * t * b[1]]
  })

/** A dead stalk through these points, thinning from `from` to `to`, lit down its left. */
function reed(c: Ctx, points: Pt[], from: number, to: number) {
  const last = points.length - 1
  const strip = (k: number, over: number): Trace => {
    const edge = (side: number) =>
      points.map(([x, y], i): Pt => {
        const [p, q] = [points[Math.max(0, i - 1)], points[Math.min(last, i + 1)]]
        const n = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
        const w = (from + ((to - from) * i) / last) / 2
        return [x - ((q[1] - p[1]) / n) * w * side + over * w, y + ((q[0] - p[0]) / n) * w * side]
      })
    return poly([...edge(k), ...edge(-k).reverse()])
  }
  fill(c, strip(1, 0), tone(0.08))
  fill(c, strip(0.62, -0.16), tone(0.27))
  fill(c, strip(0.2, -0.36), tone(0.44, 0.75))
}

/** The threads a stalk leaves standing where it broke, paler than its skin. */
function torn(c: Ctx, r: Rand, x: number, y: number, n: number, long: number) {
  for (let i = 0; i < n; i += 1)
    stroke(
      c,
      (p) => {
        p.moveTo(x + jig(r, 0.9), y + 1)
        p.lineTo(x + jig(r, long * 0.6), y - long * (0.6 + 0.4 * r()))
      },
      tone(0.48, 0.8),
      0.6,
    )
}

/** Withered: the stalk has given at the top, and the shrunk pod hangs head down on the `k` side of it. */
function nodding(c: Ctx, r: Rand, k: 1 | -1) {
  reed(c, [...along([0, 4], [-4 * k, -34], [2 * k, -50]), ...along([2 * k, -50], [9 * k, -63], [19 * k, -44]).slice(1)], 3.6, 2.3)
  c.save()
  c.translate(19 * k, -45)
  c.rotate(k * (2.88 + jig(r, 0.12)))
  husk(c, r, 14.5)
  c.restore()
}

/** Broken: the stalk snapped part way up, and the pod down on the water on the `k` side. */
function snapped(c: Ctx, r: Rand, k: 1 | -1) {
  reed(c, along([-2 * k, -33], [9 * k, -28], [25 * k, -13]), 2.8, 2.1)
  reed(c, along([0, 4], [3 * k, -16], [-2 * k, -33]), 3.5, 2.9)
  torn(c, r, -2 * k, -33, 5, 5)
  c.save()
  c.translate(25 * k, -14)
  c.rotate(k * (2.35 + jig(r, 0.15)))
  husk(c, r, 12)
  c.restore()
}

/** The stalk is all that is left: a stick, one of them with its end folded over. */
function bare(c: Ctx, r: Rand, variant: number) {
  const [h, lean] = ([[40, 5], [27, -6], [34, -3], [21, 4]] as const)[variant]
  if (variant === 2) reed(c, along([lean, -h], [lean - 5, -h + 1], [lean - 10, -h + 9]), 2.2, 1.7)
  reed(c, along([0, 4], [-lean * 0.5, -h * 0.5], [lean, -h]), 3.3, 2.3)
  torn(c, r, lean, -h, 3, 3)
}

/** A leaf held up: a shallow bowl on its stalk, seen a little from above, its underside showing below the near rim. */
export const BOWL = 17
function bowl(c: Ctx, r: Rand, light: number) {
  const rx = BOWL
  const ry = rx * 0.38
  const deep = rx * 0.5
  const edge = rim(r, rx, ry, 0.13)
  const half = edge.length >> 1
  const under: Trace = (p) => {
    p.moveTo(...edge[0])
    for (let i = 1; i <= half; i += 1) p.lineTo(...edge[i])
    p.bezierCurveTo(-rx * 0.78, deep * 0.7, -rx * 0.3, deep * 0.98, 0, deep)
    p.bezierCurveTo(rx * 0.3, deep * 0.98, rx * 0.78, deep * 0.7, ...edge[0])
  }
  fill(c, under, shade(c, -rx, 0, rx, 0, [[0, light - 0.08, 1, 0.7], [0.35, light + 0.04, 1, 0.8], [1, light - 0.26, 1, 0.5]]))
  within(c, under, () => {
    c.fillStyle = shade(c, 0, ry * 0.2, 0, deep, [[0, 0.05, 0.4], [0.5, 0.1, 0.05], [1, 0.1, 0.3]])
    c.fillRect(-rx * 1.2, 0, rx * 2.4, deep * 1.2)
    for (let i = 0; i <= 12; i += 1) {
      const [ex, ey] = edge[Math.round((0.04 + (i / 12) * 0.92) * half)]
      stroke(
        c,
        (p) => {
          p.moveTo(0, deep)
          p.quadraticCurveTo(ex * 0.7, deep * 0.8, ex, ey)
        },
        tone(light + 0.26, 0.35, 0.8),
        0.4,
      )
    }
  })
  blade(c, r, edge, -rx * 0.03, ry * 0.24, rx, ry, { light })
  // The pale eye in the middle, where every vein starts.
  fill(c, oval(-rx * 0.03, ry * 0.24, rx * 0.1, rx * 0.05), tone(light + 0.4, 0.9, 0.6))
  // Hollow: the near wall of the bowl is turned from the light.
  within(c, poly(edge), () => {
    c.fillStyle = shade(c, 0, -ry, 0, ry, [[0, 0.02, 0.26], [0.45, 0.2, 0], [1, 1, 0.12]])
    c.fillRect(-rx * 1.2, -ry * 1.3, rx * 2.4, ry * 2.6)
  })
}

/** A leaf lying on the water, notched where its stalk comes up. */
export const FLAT = 18
/** Where the notch of each variant is, degrees. */
export const NOTCHES = [32, 58, 84, 110, 136, 158]
function flat(c: Ctx, r: Rand, variant: number) {
  const rx = FLAT
  const ry = rx * 0.27
  // The shade it lays on the water under its near edge.
  for (let i = 4; i > 0; i -= 1) fill(c, oval(rx * 0.03, ry * 0.12 + i * 0.35, rx * (1 + i * 0.012), ry * (1 + i * 0.05)), tone(0.06, 0.14))
  const edge = rim(r, rx, ry, 0.035, (NOTCHES[variant] * Math.PI) / 180, 0.19)
  blade(c, r, edge, 0, 0, rx, ry, { light: 0.31 + 0.035 * (variant % 3), ribs: 13 })
  for (let i = 0; i < 2; i += 1) {
    const a = r() * TAU
    const d = 0.25 + 0.4 * r()
    drop(c, Math.cos(a) * d * rx, Math.sin(a) * d * ry, 0.7 + 0.5 * r())
  }
}

/**
 * The frog's own leaf, seen from straight above; `pad.ts` lays it down on the
 * water. Its units are pixels, and its rim is where the frog's feet slip off,
 * so it is as round as a leaf can be and still be one.
 */
export const HOME = 86
/** Where its notch opens: down and a little to the right, clear of the frog. */
const HOME_NOTCH = Math.PI / 2 - 0.38
function home(c: Ctx, r: Rand) {
  const rx = HOME
  const edge = rim(r, rx, rx, 0.022, HOME_NOTCH, 0.13, 240)
  const l = 0.4
  blade(c, r, edge, 0, 0, rx, rx, { light: l, ribs: 19, relief: 0.85 })
  within(c, poly([[0, 0], ...edge]), () => {
    // The small veins between the big ones, and the wear of a leaf lived on.
    for (let i = 0; i < 260; i += 1) {
      const a = r() * TAU
      const d = rx * (0.2 + 0.78 * Math.sqrt(r()))
      const long = 3 + 5 * r()
      const b = a + jig(r, 0.9)
      stroke(
        c,
        (p) => {
          p.moveTo(Math.cos(a) * d, Math.sin(a) * d)
          p.lineTo(Math.cos(a) * d + Math.cos(b) * long, Math.sin(a) * d + Math.sin(b) * long)
        },
        tone(l + (r() < 0.6 ? 0.26 : -0.2), 0.16, 0.5),
        0.7,
      )
    }
    for (let i = 0; i < 26; i += 1) {
      const a = r() * TAU
      const d = rx * (0.25 + 0.7 * r())
      fill(c, oval(Math.cos(a) * d, Math.sin(a) * d, 1.4 + 2.6 * r(), 1.2 + 2 * r()), tone(r() < 0.6 ? 0.16 : 0.7, 0.08))
    }
    // The rim turns up a little all round: lit on the far side from the light, shaded on the near.
    for (let i = 1; i <= 5; i += 1) stroke(c, poly([[0, 0], ...edge]), shadeOf(i), i * 2.2)
  })
  // Where the stalk joins, under the frog.
  fill(c, oval(0, 0, 4.5, 4.5), tone(l + 0.3, 0.8, 0.6))
  // Its edge: thin, and only as light as what is behind it lets it be.
  within(c, poly([[0, 0], ...edge]), () => stroke(c, poly([[0, 0], ...edge]), tone(l + 0.02, 0.85, 0.5), 5))
  stroke(c, poly([[0, 0], ...edge]), tone(l + 0.02, 0.9, 0.5), 2)
  stroke(c, poly([[0, 0], ...edge]), tone(l + 0.3, 0.55, 0.8), 0.7)
}
const shadeOf = (i: number) => tone(0.05, 0.05 + 0.008 * (5 - i))

/** How long a piece of stalk is painted, and half its width. */
export const STALK = 64
export const STALK_W = 2.5
function stalk(c: Ctx, r: Rand, dry: boolean) {
  const l = dry ? -0.12 : 0
  const w = STALK_W
  c.fillStyle = shade(c, -w, 0, w, 0, [[0, 0.22 + l], [0.3, 0.5 + l], [0.55, 0.28 + l], [1, 0.08]])
  c.fillRect(-w, -STALK - 20, w * 2, STALK + 40)
  // It is prickly, and a stem is never one even shade.
  for (let i = 0; i < 46; i += 1) {
    const y = 18 - r() * (STALK + 36)
    fill(c, oval(jig(r, w * 0.8), y, 0.45, 0.6), tone(r() < 0.6 ? 0.06 : 0.62 + l, 0.4))
  }
  for (let i = 0; i < 7; i += 1) {
    c.fillStyle = tone(r() < 0.5 ? 0.1 : 0.75 + l, 0.12)
    c.fillRect(-w, 10 - r() * (STALK + 20), w * 2, 5 + 9 * r())
  }
}

const upright = (h: number, w: number): Subject['box'] => [-w, -h, w, 5]

export const PLANTS = {
  shoot: { box: upright(35, 10), variants: 2, paint: (c, r) => bud(c, r, 34, 9) },
  bud: { box: upright(61, 17), variants: 2, paint: (c, r) => bud(c, r, 60, 15.5) },
  opening: { box: [-42, -60, 42, 9], variants: 2, paint: opening },
  bloom: { box: [-46, -56, 46, 10], variants: 3, paint: (c, r) => bloom(c, r, false) },
  double: { box: [-46, -56, 46, 10], variants: 2, paint: (c, r) => bloom(c, r, true) },
  pod: { box: [-22, -34, 22, 3], variants: 2, paint: (c, r) => pod(c, r, false) },
  dry: { box: [-22, -34, 22, 3], variants: 3, paint: (c, r) => pod(c, r, true) },
  nodRight: { box: [-6, -64, 40, 6], variants: 2, paint: (c, r) => nodding(c, r, 1) },
  nodLeft: { box: [-40, -64, 6, 6], variants: 2, paint: (c, r) => nodding(c, r, -1) },
  snapRight: { box: [-7, -42, 50, 9], variants: 2, paint: (c, r) => snapped(c, r, 1) },
  snapLeft: { box: [-50, -42, 7, 9], variants: 2, paint: (c, r) => snapped(c, r, -1) },
  bare: { box: [-15, -45, 9, 6], variants: 4, paint: bare },
  bowl: { box: [-19, -9, 19, 10], variants: 4, paint: (c, r, v) => bowl(c, r, 0.3 + 0.04 * (v % 3)) },
  flat: { box: [-20, -7, 20, 8], variants: NOTCHES.length, paint: flat },
  home: { box: [-88, -88, 88, 88], variants: 1, paint: home },
  stalk: { box: [-STALK_W, -STALK, STALK_W, 0], variants: 2, strip: true, paint: (c, r) => stalk(c, r, false) },
  dryStalk: { box: [-STALK_W, -STALK, STALK_W, 0], variants: 1, strip: true, paint: (c, r) => stalk(c, r, true) },
} satisfies Record<string, Subject>

