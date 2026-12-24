import { blade, type Ctx, fill, oval, petal, poly, type Pt, rand, type Rand, rim, shade, stroke, TAU, tone, type Trace, within } from './brush.ts'
import { along, limb, tuft, wet } from './land.ts'
import type { Subject } from './plants.ts'

/**
 * What lies and stands at the bank and does not sway, painted: stones, the
 * bridge, a log, the water lily and the duckweed, and the little things of the
 * two games. Where a stone meets the water it is dark and wet, and it lays its
 * shade on it: that is most of what makes it stand in a pond.
 */

const jig = (r: Rand, by: number) => (r() - 0.5) * 2 * by

/** A stone worn round, resting in the water at its own foot. */
function cobble(c: Ctx, seed: number, x: number, y: number, rx: number, ry: number, light: number, sunk = 0.5) {
  const r = rand(seed)
  for (let i = 3; i > 0; i -= 1) fill(c, oval(x + rx * 0.05, y + ry * 0.42, rx * (1 + i * 0.03) + 0.5, ry * 0.72 + i * 0.4), tone(0.04, 0.16))
  const edge = rim(r, rx, ry, 0.09, undefined, 0, 40).map(([a, b]): Pt => [x + a, y + Math.min(b, ry * sunk + 0.12 * (b - ry * sunk))])
  const shape = poly(edge)
  const g = c.createRadialGradient(x - rx * 0.4, y - ry * 0.6, rx * 0.05, x, y, rx * 1.2)
  g.addColorStop(0, tone(light + 0.26))
  g.addColorStop(0.45, tone(light))
  g.addColorStop(1, tone(light - 0.3))
  fill(c, shape, g)
  within(c, shape, () => {
    for (let i = 0; i < rx * 5; i += 1) fill(c, oval(x + jig(r, rx), y + jig(r, ry), 0.3 + 0.5 * r(), 0.2 + 0.3 * r()), tone(r() < 0.5 ? 0.08 : 0.9, 0.22))
    // A vein through it, and the wet up to where the water has been.
    const lean = jig(r, 0.8)
    stroke(
      c,
      (p) => {
        p.moveTo(x - rx, y + lean * ry)
        p.quadraticCurveTo(x, y - ry * 0.5, x + rx, y - lean * ry * 0.4)
      },
      tone(light + 0.3, 0.25),
      ry * 0.14,
    )
    c.fillStyle = shade(c, 0, y - ry * 0.1, 0, y + ry * sunk, [[0, 0.05, 0], [0.5, 0.05, 0.36], [1, 0.02, 0.6]])
    c.fillRect(x - rx * 1.2, y - ry * 0.1, rx * 2.4, ry * 1.4)
  })
  stroke(c, (p) => p.ellipse(x, y - ry * 0.03, rx * 0.92, ry * 0.92, 0, Math.PI * 1.08, Math.PI * 1.62), tone(1, 0.3), Math.max(0.4, ry * 0.07))
}

/** The rock: broken, not worn, with moss where it is not too steep for it. */
function boulder(c: Ctx, r: Rand) {
  wet(c, 1, 8, 34, 4.4)
  const outline: Pt[] = [[-25, 9], [-24.5, -2], [-21, -14], [-14, -21], [-10, -29], [-1, -33], [8, -31], [13, -25], [20, -18], [23, -7], [26, 1], [25, 9], [10, 11.5], [-10, 11.5]]
  const shape = poly(outline)
  fill(c, shape, shade(c, -20, -30, 22, 10, [[0, 0.6], [0.5, 0.4], [1, 0.16]]))
  within(c, shape, () => {
    // Its faces: each turned its own way to the light.
    const faces: [Pt[], number][] = [
      [[[-14, -21], [-10, -29], [-1, -33], [-3, -19]], 0.78],
      [[[-1, -33], [8, -31], [13, -25], [6, -17], [-3, -19]], 0.6],
      [[[-24.5, -2], [-21, -14], [-14, -21], [-3, -19], [-9, -3]], 0.56],
      [[[-3, -19], [6, -17], [8, 0], [-9, -3]], 0.42],
      [[[13, -25], [20, -18], [23, -7], [16, 0], [8, 0], [6, -17]], 0.28],
      [[[23, -7], [26, 1], [25, 12], [8, 12], [8, 0], [16, 0]], 0.17],
      [[[-25, 12], [-24.5, -2], [-9, -3], [8, 0], [8, 12]], 0.3],
    ]
    for (const [f, l] of faces) {
      fill(c, poly(f), tone(l, 0.72))
      stroke(c, poly(f), tone(l - 0.16, 0.3), 0.9)
    }
    for (let i = 0; i < 260; i += 1) fill(c, oval(jig(r, 27), -34 + 46 * r(), 0.3 + 0.9 * r(), 0.25 + 0.4 * r()), tone(r() < 0.55 ? 0.06 : 0.85, 0.16))
    for (const line of [[[-8, -27], [-3, -18], [-6, -9], [-2, 2]], [[13, -24], [9, -13], [12, -3]]] as Pt[][]) {
      stroke(c, (p) => line.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))), tone(0.05, 0.75), 0.8)
      stroke(c, (p) => line.forEach(([x, y], i) => (i ? p.lineTo(x + 0.8, y + 0.2) : p.moveTo(x + 0.8, y + 0.2))), tone(0.8, 0.35), 0.5)
    }
    // Moss on the shoulders.
    for (let i = 0; i < 240; i += 1) {
      const x = -16 + 30 * r()
      const top = x < -10 ? -21 - (x + 14) * 1.6 : x < 6 ? -31 : -30 + (x - 6) * 1.1
      const d = r() * r() * 9
      fill(c, oval(x, top + d, 0.7 + 0.7 * r(), 0.5 + 0.4 * r()), tone(0.2 + 0.26 * r() - d * 0.01, 0.6))
    }
    c.fillStyle = shade(c, 0, -4, 0, 11, [[0, 0.04, 0], [0.45, 0.04, 0.42], [1, 0.02, 0.72]])
    c.fillRect(-30, -4, 60, 18)
  })
  tuft(c, -21, 8.4, 9, 41)
  tuft(c, 22, 8.6, 7, 43)
}

/** Rail and deck, as curves: where a bird sits on the rail is `perchOn`'s. */
const arch =
  (x: number, y: number, up: number) =>
  (t: number): Pt => [-x + 2 * x * t, y * (1 - 2 * t * (1 - t)) + up * 2 * t * (1 - t)]
function bridge(c: Ctx, r: Rand) {
  const deck = arch(58, -6, -46)
  const rail = arch(50, -30, -64)
  for (const [x, y] of [[-48, 4], [48, 4], [-20, -1], [20, -1]]) wet(c, x, y, 7, 1.8)
  // Far side of it: rail and posts, in the shade.
  limb(c, r, (t) => [rail(t)[0] + 3, rail(t)[1] - 3.4], 1.9, 1.9, 0.2)
  for (const [x, y0, y1] of [[-17, -28, -2], [23, -28, -2]]) limb(c, r, (t) => [x, y0 + (y1 - y0) * t], 3, 3, 0.2, 8)
  // Under the deck it is dark.
  fill(c, poly([...Array.from({ length: 21 }, (_, i): Pt => { const [x, y] = deck(i / 20); return [x, y - 2] }), ...Array.from({ length: 21 }, (_, i): Pt => { const [x, y] = deck(1 - i / 20); return [x * 0.97, y + 6.4] })]), tone(0.1))
  for (const [x, y0, y1] of [[-48, -13, 5], [48, -13, 5], [-20, -24, 0], [20, -24, 0]]) {
    limb(c, r, (t) => [x, y0 + (y1 - y0) * t], 4.4, 4.8, 0.36, 10)
    // Wet, up to where the water has been.
    fill(c, poly([[x - 2.4, y1 - 6], [x + 2.4, y1 - 6], [x + 2.4, y1], [x - 2.4, y1]]), shade(c, 0, y1 - 6, 0, y1, [[0, 0.04, 0], [1, 0.03, 0.75]]))
  }
  // The planks, their ends towards us, each its own age.
  const planks = 24
  for (let i = 0; i < planks; i += 1) {
    const [a, b] = [deck(i / planks), deck((i + 0.9) / planks)]
    const l = 0.44 + jig(r, 0.1) - (i / planks) * 0.08
    fill(c, poly([[a[0], a[1] - 4.6], [b[0], b[1] - 4.6], [b[0] - 0.4, b[1] - 1], [a[0] - 0.4, a[1] - 1]]), tone(l + 0.26))
    fill(c, poly([[a[0] - 0.4, a[1] - 1], [b[0] - 0.4, b[1] - 1], [b[0] - 0.4, b[1] + 2.6], [a[0] - 0.4, a[1] + 2.6]]), shade(c, 0, a[1] - 1, 0, a[1] + 3, [[0, l], [1, l - 0.2]]))
  }
  limb(c, r, (t) => [deck(t)[0], deck(t)[1] + 4.4], 3.4, 3.4, 0.3, 40)
  // Near posts and rail.
  for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const [x, y] = rail(t)
    const under = deck((x + 58) / 116)[1]
    limb(c, r, (u) => [x, y - 2.6 + (under + 2 - y + 2.6) * u], 2.4, 2.6, 0.42, 6)
  }
  limb(c, r, (t) => [rail(t)[0], rail(t)[1] + 8], 1.5, 1.5, 0.34, 40)
  limb(c, r, rail, 2.9, 2.9, 0.5, 40)
}

/** The stones at each stage: x, y, how wide, how high, how light. */
const PEBBLES: [number, number, number, number, number][] = [
  [-30, 2, 12, 7, 0.4],
  [-12, 6, 9, 5, 0.66],
  [6, 0, 14, 8, 0.52],
  [26, 6, 8, 5, 0.36],
  [40, 0, 10, 6, 0.6],
  [-44, 8, 7, 4, 0.5],
  [52, 6, 7, 4, 0.42],
  [-56, 2, 8, 5, 0.62],
]
function pebbles(c: Ctx, stage: number) {
  const all = PEBBLES.slice(0, 6 + stage).map((p, i): [number, ...typeof p] => [i, ...p])
  const r = rand(12)
  // Small ones in among them.
  for (let i = 0; i < 11 + stage * 2; i += 1) all.push([20 + i, jig(r, 48), 3 + 7 * r(), 2 + 2.4 * r(), 1.3 + 1.2 * r(), 0.3 + 0.4 * r()])
  for (const [i, x, y, rx, ry, l] of all.sort((a, b) => a[2] - b[2])) cobble(c, 60 + i, x, y, rx, ry * 0.96, l, 0.62)
}

const SLABS: [number, number, number, number][] = [
  [-36, 12, 17, 6.5],
  [-10, -4, 14, 5.4],
  [12, -18, 12, 4.6],
  [30, -32, 10, 3.8],
  [44, -44, 8, 3.2],
  [56, -54, 7, 2.8],
]
function slabs(c: Ctx, stage: number) {
  for (const [i, [x, y, rx, ry]] of [...SLABS.slice(0, 4 + stage).entries()].reverse()) {
    const r = rand(140 + i)
    const deep = ry * 0.62
    for (let k = 4; k > 0; k -= 1) fill(c, oval(x + 0.6, y + deep + 0.5, rx + 0.4 + k * 0.5, ry + k * 0.35), tone(0.04, 0.13))
    const top = rim(r, rx, ry, 0.05, undefined, 0, 48)
    // Its side, wet and dark, then the top of it, dry.
    fill(c, poly(top.map(([a, b]): Pt => [x + a * 1.01, y + b + deep])), tone(0.12))
    fill(c, poly(top.map(([a, b]): Pt => [x + a * 1.005, y + b + deep * 0.5])), shade(c, x - rx, 0, x + rx, 0, [[0, 0.36], [0.4, 0.24], [1, 0.1]]))
    const face = poly(top.map(([a, b]): Pt => [x + a, y + b]))
    fill(c, face, shade(c, x - rx, y - ry, x + rx, y + ry, [[0, 0.74], [0.5, 0.56], [1, 0.4]]))
    within(c, face, () => {
      for (let k = 0; k < rx * 9; k += 1) fill(c, oval(x + jig(r, rx), y + jig(r, ry), 0.4 + 1.3 * r(), 0.2 + 0.3 * r()), tone(r() < 0.5 ? 0.2 : 0.92, 0.17))
      const a = jig(r, 0.5)
      stroke(
        c,
        (p) => {
          p.moveTo(x - rx * 0.7, y + a * ry)
          p.lineTo(x - rx * 0.1, y + a * ry * 0.4 + 0.6)
          p.lineTo(x + rx * 0.5, y - a * ry)
        },
        tone(0.16, 0.45),
        0.5,
      )
    })
    stroke(c, face, tone(0.95, 0.35), 0.45)
  }
}

function log(c: Ctx, r: Rand) {
  wet(c, 0, 1, 56, 4)
  limb(c, r, (t) => along([[-20, -23], [-22, -28], [-25, -33], [-26, -39]], t), 4.4, 2.2, 0.38, 8)
  const body: Trace = (p) => {
    p.moveTo(-39, -25.4)
    p.bezierCurveTo(-20, -27, 10, -25, 37, -26.4)
    p.lineTo(39, 0.6)
    p.bezierCurveTo(12, 1.6, -18, 0.2, -40, 1)
    p.quadraticCurveTo(-46.5, -4, -44.6, -12)
    p.quadraticCurveTo(-46.4, -21, -39, -25.4)
    p.closePath()
  }
  fill(c, body, shade(c, 0, -26, 0, 1, [[0, 0.62], [0.24, 0.5], [0.6, 0.28], [1, 0.07]]))
  within(c, body, () => {
    // Bark in long plates, worn off in places.
    for (let i = 0; i < 190; i += 1) {
      const y = -26 + 27 * r()
      const x = -47 + 86 * r()
      const long = 5 + 14 * r()
      const lit = 0.55 - (y + 26) * 0.016
      stroke(
        c,
        (p) => {
          p.moveTo(x, y)
          p.quadraticCurveTo(x + long / 2, y + jig(r, 1), x + long, y + jig(r, 0.8))
        },
        tone(r() < 0.6 ? lit * 0.3 : lit * 1.5, 0.42),
        0.4 + 0.7 * r(),
      )
    }
    fill(c, oval(-6, -14, 9, 4.4), tone(0.56, 0.4))
    fill(c, oval(-22, -10, 2.8, 2.2), tone(0.08, 0.8))
    stroke(c, oval(-22, -10, 3.8, 3), tone(0.5, 0.5), 0.7)
    c.fillStyle = shade(c, 0, -8, 0, 1, [[0, 0.03, 0], [0.5, 0.03, 0.36], [1, 0.02, 0.7]])
    c.fillRect(-48, -8, 90, 11)
  })
  // The sawn end, its rings, and the split in it.
  fill(c, oval(38, -13, 8.2, 13.4), tone(0.2))
  fill(c, oval(38.4, -13, 7.3, 12.4), shade(c, 32, -24, 44, -2, [[0, 0.86], [1, 0.58]]))
  for (let i = 1; i < 7; i += 1) stroke(c, oval(38.4 + jig(r, 0.3), -13 + jig(r, 0.4), 7.3 * (i / 7), 12.4 * (i / 7)), tone(0.36, 0.5), 0.5)
  for (const [a, l] of [[0.4, 0.9], [2.6, 0.7], [4.3, 0.8]])
    stroke(
      c,
      (p) => {
        p.moveTo(38.4, -13)
        p.lineTo(38.4 + Math.cos(a) * 7 * l, -13 + Math.sin(a) * 12 * l)
      },
      tone(0.22, 0.7),
      0.6,
    )
  fill(c, poly([[31, -6], [46, -6], [45, 0.6], [32, 0.6]]), shade(c, 0, -6, 0, 0, [[0, 0.03, 0], [1, 0.02, 0.4]]))
  // Moss along the top.
  for (let i = 0; i < 130; i += 1) {
    const x = -38 + 34 * r()
    fill(c, oval(x, -26 + 3.6 * r() * r(), 0.8 + 0.8 * r(), 0.5 + 0.4 * r()), tone(0.18 + 0.26 * r(), 0.7))
  }
  tuft(c, -34, -24.6, 7, 51)
}

function lily(c: Ctx, r: Rand) {
  const rx = 46
  const ry = 11
  c.save()
  c.translate(0, 6)
  for (let i = 4; i > 0; i -= 1) fill(c, oval(1, 1.4 + i * 0.4, rx * (1 + i * 0.008), ry * (1 + i * 0.03)), tone(0.05, 0.13))
  // Its notch is a narrow one, and it lies flatter than a lotus's leaf.
  const edge = rim(r, rx, ry, 0.018, (120 * Math.PI) / 180, 0.13, 140)
  blade(c, r, edge, 0, 0, rx, ry, { light: 0.36, ribs: 21, relief: 0.8 })
  c.restore()
  // Its flower's shade on it, and the flower: low and wide, star upon star.
  for (let i = 3; i > 0; i -= 1) fill(c, oval(1, -1, 17 + i * 2, 3.4 + i * 0.7), tone(0.05, 0.13))
  c.save()
  c.translate(-4, -4)
  c.scale(1, 0.66)
  for (const [n, spread, long, y, light, inner] of [
    [9, 1.55, 23, 0, 0.66, true],
    [8, 1.2, 24, -1, 0.76, true],
    [7, 0.8, 22, -1, 0.84, true],
  ] as const)
    for (let i = 0; i < n; i += 1) {
      const a = ((i / (n - 1)) * 2 - 1) * spread
      petal(c, a * 2, y, a + jig(r, 0.05), long * (1 + jig(r, 0.05)), 5, { light, inner, shade: 0.3, full: 0.6 })
    }
  for (let i = 0; i < 26; i += 1) {
    const a = ((i / 25) * 2 - 1) * 1.1
    leafOf(c, a * 5, -3, a, 8 + 3 * r(), tone(0.36 + 0.4 * r()))
  }
  for (const [a, long, light] of [[-1.62, 23, 0.86], [1.62, 23, 0.84], [-1.2, 19, 0.92], [1.2, 19, 0.9], [-0.66, 14, 0.96], [0.66, 14, 0.95], [0, 12, 0.98]]) petal(c, a * 3, 3, a + jig(r, 0.04), long, 5.4, { light, shade: 0.3, full: 0.6, bend: a * 0.12 })
  c.restore()
}
const leafOf = (c: Ctx, x: number, y: number, a: number, long: number, style: string) =>
  stroke(
    c,
    (p) => {
      p.moveTo(x, y)
      p.lineTo(x + Math.sin(a) * long, y - Math.cos(a) * long)
    },
    style,
    0.9,
  )

/** One plant of duckweed: two or three round leaves the size of a match head, afloat. */
function weed(c: Ctx, r: Rand, v: number) {
  const turn = v * 1.3
  for (const i of v % 2 ? [0, 1, 2] : [0, 1]) {
    const a = turn + i * 2.2
    const [x, y] = [Math.cos(a) * 1.5, Math.sin(a) * 0.62]
    const k = 1 - i * 0.14
    fill(c, oval(x + 0.2, y + 0.55, 2 * k, 1 * k), tone(0.05, 0.5))
    fill(c, oval(x, y, 1.95 * k, 0.92 * k), shade(c, x - 2, y - 1, x + 2, y + 1, [[0, 0.7, 1, 0.4], [0.5, 0.5, 1, 0.4], [1, 0.32, 1, 0.3]]))
    fill(c, oval(x - 0.6, y - 0.3, 0.5, 0.2), tone(0.95, 0.5 + 0.2 * r()))
  }
}

/** The record pole: a length of bamboo, standing on (0, 0). */
export const POLE = 139
function pole(c: Ctx, r: Rand) {
  const w = 8.6
  const cuts = [0, 0.16, 0.36, 0.58, 0.8, 1]
  for (let i = 1; i < cuts.length; i += 1) {
    const [y0, y1] = [-POLE * cuts[i - 1], -POLE * cuts[i]]
    const l = 0.5 + jig(r, 0.05)
    c.fillStyle = shade(c, -w / 2, 0, w / 2, 0, [[0, l - 0.14], [0.26, l + 0.34], [0.55, l], [1, l - 0.36]])
    c.fillRect(-w / 2, y1, w, y0 - y1)
    for (let k = 0; k < 16; k += 1) {
      c.fillStyle = tone(r() < 0.5 ? 0.15 : 0.9, 0.16)
      c.fillRect(jig(r, w * 0.45), y1 + (y0 - y1) * r() * 0.7, 0.5, 4 + 8 * r())
    }
    if (i === cuts.length - 1) break
    c.fillStyle = tone(0.9, 0.3)
    c.fillRect(-w / 2, y1, w, 4)
    fill(c, oval(0, y1, w * 0.58, 1.5), tone(0.2))
    fill(c, oval(-0.4, y1 - 1, w * 0.54, 1.2), tone(0.78))
  }
  fill(c, oval(0, -POLE, w / 2, 1.8), tone(0.74))
  fill(c, oval(0, -POLE, w / 2 - 1.6, 1), tone(0.1))
}

/** A flat stone, to throw. */
export const FLINT = 15
function flint(c: Ctx, r: Rand, v: number) {
  const [rx, ry] = [FLINT, FLINT * 0.52]
  for (let i = 3; i > 0; i -= 1) fill(c, oval(0.6, 1.6 + i * 0.3, rx + i * 0.4, ry + i * 0.3), tone(0.04, 0.16))
  const edge = rim(r, rx, ry, 0.07, undefined, 0, 60)
  const face = poly(edge)
  fill(c, poly(edge.map(([x, y]): Pt => [x, y + 1.6])), tone(0.12))
  const l = [0.52, 0.42, 0.6][v]
  fill(c, face, shade(c, -rx, -ry, rx, ry, [[0, l + 0.3], [0.45, l], [1, l - 0.26]]))
  within(c, face, () => {
    for (let i = 0; i < 90; i += 1) fill(c, oval(jig(r, rx), jig(r, ry), 0.3 + 0.8 * r(), 0.2 + 0.4 * r()), tone(r() < 0.5 ? 0.1 : 0.95, 0.2))
    stroke(c, (p) => p.ellipse(rx * 0.2, ry * 0.9, rx * 1.1, ry * 1.1, 0, Math.PI, TAU), tone(0.95, 0.35), 1.1)
  })
  stroke(c, (p) => p.ellipse(0, 0, rx * 0.93, ry * 0.9, 0, Math.PI * 1.02, Math.PI * 1.6), tone(1, 0.45), 0.6)
}

export const THINGS = {
  stone: { box: [-37, -36, 37, 14], variants: 1, paint: (c, r) => boulder(c, r) },
  bridge: { box: [-62, -56, 62, 8], variants: 1, paint: (c, r) => bridge(c, r) },
  pebbles: { box: [-66, -10, 62, 14], variants: 3, paint: (c, _, v) => pebbles(c, v) },
  slabs: { box: [-56, -59, 66, 25], variants: 3, paint: (c, _, v) => slabs(c, v) },
  log: { box: [-58, -41, 58, 6], variants: 1, paint: (c, r) => log(c, r) },
  lily: { box: [-49, -23, 49, 21], variants: 1, paint: (c, r) => lily(c, r) },
  weed: { box: [-4, -2, 4, 3], variants: 4, paint: weed },
  pole: { box: [-6, -POLE - 2, 6, 1], variants: 1, paint: (c, r) => pole(c, r) },
  flint: { box: [-17, -9, 17, 12], variants: 3, paint: flint },
} satisfies Record<string, Subject>
