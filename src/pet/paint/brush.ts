/**
 * The brushes the ponds are painted with (architecture §"Nét tả thực").
 *
 * What they leave on a canvas is not a colour. **Red is how light a spot is,
 * green how much light comes through it, alpha its shape**; the shader gives
 * the lightness the theme's own inks (`light.ts`), so one painting serves
 * paper, night and every hour between, and there is no colour in here to fall
 * out of step with the tokens.
 *
 * Light comes from the top left, as it does on the frog.
 *
 * No `Path2D` and no DOM: these run in a worker, on the page when there is no
 * worker, and in Node for the tests.
 */

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Pt = [number, number]
export type Rand = () => number
/** Lays a path on the canvas, ready to fill, stroke or clip. */
export type Trace = (c: Ctx) => void

export const TAU = Math.PI * 2

/** The same painting every time for the same seed. */
export function rand(seed: number): Rand {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)))

/** `light` 0 (ink) to 1 (the white of the frog's eye); `see` how much light it lets through. */
export const tone = (light: number, alpha = 1, see = 0) =>
  `rgba(${byte(light)},${byte(see)},0,${Math.min(1, Math.max(0, alpha)).toFixed(3)})`

export function fill(c: Ctx, trace: Trace, style: string | CanvasGradient) {
  c.beginPath()
  trace(c)
  c.fillStyle = style
  c.fill()
}

export function stroke(c: Ctx, trace: Trace, style: string, width: number) {
  c.beginPath()
  trace(c)
  c.strokeStyle = style
  c.lineWidth = width
  c.stroke()
}

/** Paints `inside` only where the shape is. */
export function within(c: Ctx, trace: Trace, inside: () => void) {
  c.save()
  c.beginPath()
  trace(c)
  c.clip()
  inside()
  c.restore()
}

/** A gradient along (x0, y0) → (x1, y1): `[at, light, alpha?, see?]` a stop. */
export function shade(c: Ctx, x0: number, y0: number, x1: number, y1: number, stops: [number, number, number?, number?][]) {
  const g = c.createLinearGradient(x0, y0, x1, y1)
  for (const [at, light, alpha, see] of stops) g.addColorStop(at, tone(light, alpha, see))
  return g
}

export const poly =
  (points: Pt[]): Trace =>
  (c) => {
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    c.closePath()
  }

export const oval =
  (x: number, y: number, rx: number, ry: number): Trace =>
  (c) =>
    c.ellipse(x, y, rx, ry, 0, 0, TAU)

/**
 * One petal, its base at (x, y), pointing up and turned by `turn` radians.
 * It is hollow like a spoon: one side catches the light, the other is in its
 * own shade, and it drops a little shade on whatever is already painted.
 */
export interface Petal {
  light: number
  /** The tip leans this share of its width to one side. */
  bend?: number
  /** We are looking into it, not at its back. */
  inner?: boolean
  /** How much darker it is down by the base. */
  shade?: number
  /** Shade on what is behind it. */
  cast?: number
  /** Where it is widest, up its length: 0.62 for a petal laid open, lower for one closed round a bud. */
  full?: number
}

export function petal(c: Ctx, x: number, y: number, turn: number, long: number, wide: number, o: Petal) {
  const { light, bend = 0, inner = false, shade: dark = 0.3, cast = 1, full = 0.62 } = o
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  const tip = bend * wide
  const shape: Trace = (k) => {
    k.moveTo(0, 0)
    k.bezierCurveTo(-wide * (1.12 - full), -long * 0.12, -wide * 1.18, -long * full, tip - wide * 0.1, -long)
    k.bezierCurveTo(tip + wide * 0.02, -long * 0.985, wide * 1.18, -long * full, 0, 0)
  }
  // On what is painted there already, and not on the air beside it.
  c.globalCompositeOperation = 'source-atop'
  for (let i = 4; i > 0; i -= 1) stroke(c, shape, tone(0.12, 0.08 * cast), i * wide * 0.18)
  c.globalCompositeOperation = 'source-over'
  fill(
    c,
    shape,
    shade(c, 0, 0, 0, -long, [
      [0, light - dark, 1, 0.5],
      [0.35, light - (inner ? 0.12 : 0.04), 1, 0.7],
      [0.8, light + 0.08, 1, 0.9],
      [1, light - 0.12, 1, 0.8],
    ]),
  )
  within(c, shape, () => {
    const side = Math.sin(turn)
    c.fillStyle = shade(c, -wide, 0, wide, 0, [
      [0, 1, inner ? 0.05 : 0.4 - side * 0.2, 0.8],
      [0.45, 0.8, 0, 0.8],
      [1, 0.3, 0.36 + side * 0.14, 0.5],
    ])
    c.fillRect(-wide * 1.3, -long, wide * 2.6, long)
    for (let i = -4; i <= 4; i += 1) {
      const k = i / 4
      stroke(
        c,
        (p) => {
          p.moveTo(0, 0)
          p.bezierCurveTo(k * wide * 0.5, -long * 0.15, k * wide * 1.1, -long * 0.62, tip + k * wide * 0.1, -long * 0.99)
        },
        tone(0.42, 0.13, 0.6),
        wide * 0.05,
      )
    }
  })
  // The thin edge the light catches, all round it but strongest at the tip.
  stroke(c, shape, tone(1, 0.5, 1), Math.max(0.5, wide * 0.06))
  c.restore()
}

/** The rim of a leaf: `n + 1` points, uneven by `loose`; open at the notch if it has one (radians). */
export function rim(r: Rand, rx: number, ry: number, loose: number, notch?: number, gap = 0.16, n = 96): Pt[] {
  const a0 = r() * TAU
  const a1 = r() * TAU
  const a2 = r() * TAU
  const out: Pt[] = []
  for (let i = 0; i <= n; i += 1) {
    const a = notch === undefined ? (i / n) * TAU : notch + gap + (i / n) * (TAU - 2 * gap)
    const k = 1 + loose * (0.5 * Math.sin(3 * a + a0) + 0.35 * Math.sin(5 * a + a1) + 0.25 * Math.sin(9 * a + a2))
    out.push([rx * k * Math.cos(a), ry * k * Math.sin(a) + loose * ry * 1.6 * Math.sin(4 * a + a1)])
  }
  return out
}

export interface Blade {
  /** How light it is on the whole. */
  light: number
  /** Main veins; between two of them the leaf stands up a little. */
  ribs?: number
  /** How strong the veins and the hollows are, 1 as usual. */
  relief?: number
}

/**
 * The face of a lotus leaf, `edge` its rim about (0, 0) and the stalk at
 * (cx, cy): lit from the top left, puckered between its veins.
 */
export function blade(c: Ctx, r: Rand, edge: Pt[], cx: number, cy: number, rx: number, ry: number, o: Blade) {
  const { light, ribs = 17, relief = 1 } = o
  const n = edge.length - 1
  const open = Math.hypot(edge[0][0] - edge[n][0], edge[0][1] - edge[n][1]) > rx * 0.02
  const shape = poly(open ? [[cx, cy], ...edge] : edge)
  const g = c.createRadialGradient(cx - rx * 0.4, cy - ry * 0.6, rx * 0.05, cx, cy, rx * 1.15)
  g.addColorStop(0, tone(light + 0.22, 1, 0.5))
  g.addColorStop(0.5, tone(light + 0.06, 1, 0.45))
  g.addColorStop(1, tone(light - 0.1, 1, 0.4))
  fill(c, shape, g)
  within(c, shape, () => {
    // Away from the light it turns down towards the water.
    c.fillStyle = shade(c, -rx * 0.8, -ry, rx * 0.8, ry, [
      [0, 1, 0.14, 0.5],
      [0.5, 0.5, 0, 0.4],
      [1, 0.05, 0.3, 0.3],
    ])
    c.fillRect(-rx * 1.2, -ry * 1.4, rx * 2.4, ry * 2.8)
    const at = (k: number) => edge[Math.min(n, Math.max(0, Math.round(k * n)))]
    for (let i = 0; i < ribs; i += 1) {
      const wedge = (from: number, to: number, l: number, a: number) =>
        fill(c, poly([[cx, cy], at((i + from) / ribs), at((i + (from + to) / 2) / ribs), at((i + to) / ribs)]), tone(l, a * relief, 0.4))
      wedge(0, 0.45, light - 0.2, 0.26)
      wedge(0.45, 0.85, light + 0.3, 0.16)
      const [ex, ey] = at(i / ribs)
      const mx = cx + (ex - cx) * 0.62
      const my = cy + (ey - cy) * 0.62 - ry * 0.05
      const vein = tone(light + 0.32, 0.55 * relief, 0.6)
      stroke(
        c,
        (p) => {
          p.moveTo(cx, cy)
          p.quadraticCurveTo(cx + (ex - cx) * 0.3, cy + (ey - cy) * 0.3 - ry * 0.06, mx, my)
        },
        vein,
        rx * 0.022,
      )
      for (const k of [-0.32, 0.32]) {
        const [fx, fy] = at((i + k) / ribs)
        stroke(
          c,
          (p) => {
            p.moveTo(mx, my)
            p.lineTo(fx, fy)
          },
          vein,
          rx * 0.013,
        )
      }
    }
    for (let i = 0; i < 70; i += 1) {
      const a = r() * TAU
      const d = Math.sqrt(r())
      c.fillStyle = tone(r() < 0.5 ? light - 0.2 : light + 0.3, 0.15, 0.4)
      c.fillRect(cx + Math.cos(a) * d * rx, cy + Math.sin(a) * d * ry, rx * 0.03, rx * 0.02)
    }
  })
  // Lit along the far edge, in its own shade along the near one.
  stroke(c, shape, tone(light + 0.4, 0.5, 0.8), rx * 0.03)
}

/** A drop lying on a leaf: dark under, light through, one point of sky. */
export function drop(c: Ctx, x: number, y: number, size: number) {
  fill(c, oval(x + size * 0.35, y + size * 0.4, size * 1.1, size * 0.7), tone(0.1, 0.4))
  fill(c, oval(x, y, size, size * 0.66), tone(0.66, 0.9, 1))
  fill(c, oval(x - size * 0.35, y - size * 0.25, size * 0.28, size * 0.2), tone(1, 1, 1))
}
