/**
 * Drawing the way `docs/tools/cast.py` draws, so the pond in three.js and the
 * pictures in Appendix A are the same drawing.
 *
 * Appendix A is SVG: each element is a fill with a stroke centred on its edge,
 * painted in document order, so a later petal's stroke lies over an earlier
 * petal's fill. This module keeps exactly that model and nothing more — a list
 * of marks, each a fill or a stroke, in the order they are painted — and
 * `lotus.ts` turns the list into meshes. It is pure (no three), so the shapes
 * can be measured in a Node test.
 *
 * Coordinates are the drawing's own: SVG units, y down, the water at y = 0.
 * A stroke is a ribbon with **round joins and round caps**, because that is
 * what `stroke-linejoin:round;stroke-linecap:round` in `sty()` asks for: a
 * petal's tip is a cusp, and a mitred cusp is a spike.
 *
 * Opacity is not drawn as transparency. The pet's scene is depth-tested and
 * sorted for opaque things; a half-transparent vein over a bud would have to be
 * sorted against everything else in the pond. Every translucent mark in the
 * drawing lies over one known fill, so it is painted in the colour it would
 * have come out as: a mix of the two (`mix`).
 */

export type Pt = [number, number]

/** The pet's tokens, by the names `PetColors` uses. */
export type Tone =
  | 'line'
  | 'skin'
  | 'belly'
  | 'eye'
  | 'pupil'
  | 'puff'
  | 'spot'
  | 'pad'
  | 'padVein'
  | 'water'

/**
 * A tone; or `over` showing through `tone` at `alpha`, which is what an
 * opacity would have painted over a known fill; or, with no `over`, a tone
 * that really is see-through. That last one is for the few marks with nothing
 * known behind them — an insect's wing over the desktop — and is drawn
 * transparent, so use it only where the mix cannot be worked out.
 */
export type Paint = Tone | { tone: Tone; over?: Tone; alpha: number }

/** Which part of a plant a mark belongs to, so wind can move them differently. */
export type Part = 'base' | 'stem' | 'head'

export interface Mark {
  paint: Paint
  /** One or more runs of points; a fill uses the first, closed. */
  runs: Pt[][]
  /** Present: a stroke this wide. Absent: a fill. */
  width?: number
  /** A stroke that is the outline of the fill just before it, which a small thing goes without. */
  outline?: boolean
  part: Part
}

/** An SVG transform matrix: x' = a x + c y + e, y' = b x + d y + f. */
export type Mat = [number, number, number, number, number, number]

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

export const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y]
export const scale = (sx: number, sy = sx): Mat => [sx, 0, 0, sy, 0, 0]
/** Degrees, clockwise on screen, as SVG's `rotate()`. */
export function rotate(deg: number, cx = 0, cy = 0): Mat {
  const a = (deg * Math.PI) / 180
  const r: Mat = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]
  return cx || cy ? mul(translate(cx, cy), mul(r, translate(-cx, -cy))) : r
}

export const apply = (m: Mat, [x, y]: Pt): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

/**
 * A path, written the way `cast.py` writes its `d` strings: absolute moves and
 * curves, plus the two relative ones it uses (`l`, `h`). Curves are sampled
 * finely enough that a petal stays a curve at three times the corner's size.
 */
export class Pen {
  runs: Pt[][] = []
  private at: Pt = [0, 0]
  private run: Pt[] = []

  M(x: number, y: number): this {
    this.flush()
    this.at = [x, y]
    this.run = [this.at]
    return this
  }
  L(x: number, y: number): this {
    this.at = [x, y]
    this.run.push(this.at)
    return this
  }
  l(dx: number, dy: number): this {
    return this.L(this.at[0] + dx, this.at[1] + dy)
  }
  H(x: number): this {
    return this.L(x, this.at[1])
  }
  C(x1: number, y1: number, x2: number, y2: number, x: number, y: number, steps = 12): this {
    const [x0, y0] = this.at
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps
      const u = 1 - t
      this.run.push([
        u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
        u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y,
      ])
    }
    this.at = [x, y]
    return this
  }
  Q(x1: number, y1: number, x: number, y: number, steps = 10): this {
    const [x0, y0] = this.at
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps
      const u = 1 - t
      this.run.push([u * u * x0 + 2 * u * t * x1 + t * t * x, u * u * y0 + 2 * u * t * y1 + t * t * y])
    }
    this.at = [x, y]
    return this
  }
  /** Closes the run; the fill and the stroke both treat it as a loop. */
  Z(): this {
    const first = this.run[0]
    if (first && this.run.length > 1) {
      const last = this.run[this.run.length - 1]
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-6) this.run.push(first)
    }
    this.flush()
    return this
  }
  private flush() {
    if (this.run.length > 1) this.runs.push(this.run)
    this.run = []
  }
  done(m: Mat = IDENTITY): Pt[][] {
    this.flush()
    return this.runs.map((r) => r.map((p) => apply(m, p)))
  }
}

export function ellipse(cx: number, cy: number, rx: number, ry: number, steps = 40): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i <= steps; i += 1) {
    const a = (2 * Math.PI * i) / steps
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)])
  }
  return out
}

/**
 * The drawing being made: `fill` and `stroke` append in paint order, under a
 * transform and a part that can be pushed and popped, the way `<g transform>`
 * nests in the SVG.
 */
export class Sheet {
  marks: Mark[] = []
  part: Part = 'head'
  private m: Mat = IDENTITY

  /** Draws `body` under the transform `m` (applied inside the current one). */
  within(m: Mat, body: () => void) {
    const was = this.m
    this.m = mul(this.m, m)
    body()
    this.m = was
  }
  as(part: Part, body: () => void) {
    const was = this.part
    this.part = part
    body()
    this.part = was
  }
  fill(paint: Paint, runs: Pt[][]) {
    if (runs.length) this.marks.push({ paint, runs: [runs[0].map((p) => apply(this.m, p))], part: this.part })
  }
  /** `width` is in drawing units and scales with the transform, as SVG's does. */
  stroke(paint: Paint, runs: Pt[][], width: number, outline = false) {
    if (!runs.length) return
    const k = Math.sqrt(Math.abs(this.m[0] * this.m[3] - this.m[1] * this.m[2]))
    this.marks.push({
      paint,
      runs: runs.map((r) => r.map((p) => apply(this.m, p))),
      width: width * k,
      outline,
      part: this.part,
    })
  }
  /** A filled shape with an outline, which is what most of `cast.py` draws. */
  shape(fill: Paint, runs: Pt[][], width: number, line: Paint = 'line') {
    this.fill(fill, runs)
    this.stroke(line, runs, width, true)
  }
}

/** The box round some marks, in drawing units. */
export function bounds(marks: Mark[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const m of marks) {
    const half = (m.width ?? 0) / 2
    for (const run of m.runs)
      for (const [x, y] of run) {
        x0 = Math.min(x0, x - half)
        y0 = Math.min(y0, y - half)
        x1 = Math.max(x1, x + half)
        y1 = Math.max(y1, y + half)
      }
  }
  return { x0, y0, x1, y1 }
}

/**
 * A stroke as triangles: one quad per segment, and a disc at every corner that
 * turns and at both ends of an open run. That is a round join and a round cap
 * exactly — the disc covers the wedge the two quads leave open on the outside
 * of a turn, and nothing else. Overlaps are harmless: it is one opaque colour.
 *
 * Returns flat x, y pairs, three per triangle.
 */
export function ribbon(run: Pt[], width: number, discSteps = 10): number[] {
  const out: number[] = []
  const h = width / 2
  const pts = run.filter((p, i) => i === 0 || Math.hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1]) > 1e-4)
  if (pts.length < 2) {
    if (pts.length === 1) disc(out, pts[0], h, discSteps)
    return out
  }
  const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-4
  for (let i = 0; i + 1 < pts.length; i += 1) {
    const [ax, ay] = pts[i]
    const [bx, by] = pts[i + 1]
    const len = Math.hypot(bx - ax, by - ay)
    const nx = (-(by - ay) / len) * h
    const ny = ((bx - ax) / len) * h
    out.push(ax + nx, ay + ny, ax - nx, ay - ny, bx + nx, by + ny)
    out.push(bx + nx, by + ny, ax - nx, ay - ny, bx - nx, by - ny)
  }
  // What happens at a corner depends on how sharply it turns. Along a sampled
  // curve every corner turns a little, and two quads meeting at a small angle
  // leave a sliver open on the outside — on an outlined stem, a row of dark
  // ticks where the ink under it shows through. A wedge fills that exactly.
  // A real corner gets the round join SVG asks for.
  const join = (i: number, prev: Pt, next: Pt) => {
    const p = pts[i]
    const ux = p[0] - prev[0]
    const uy = p[1] - prev[1]
    const vx = next[0] - p[0]
    const vy = next[1] - p[1]
    const lu = Math.hypot(ux, uy)
    const lv = Math.hypot(vx, vy)
    const cos = (ux * vx + uy * vy) / (lu * lv)
    if (cos > 0.999999) return
    if (cos < 0.9) {
      disc(out, p, h, discSteps)
      return
    }
    const n1x = (-uy / lu) * h
    const n1y = (ux / lu) * h
    const n2x = (-vy / lv) * h
    const n2y = (vx / lv) * h
    out.push(p[0], p[1], p[0] + n1x, p[1] + n1y, p[0] + n2x, p[1] + n2y)
    out.push(p[0], p[1], p[0] - n1x, p[1] - n1y, p[0] - n2x, p[1] - n2y)
  }
  const last = pts.length - 1
  for (let i = 1; i < last; i += 1) join(i, pts[i - 1], pts[i + 1])
  if (closed) join(0, pts[last - 1], pts[1])
  else {
    // Round caps.
    disc(out, pts[0], h, discSteps)
    disc(out, pts[last], h, discSteps)
  }
  return out
}

function disc(out: number[], [x, y]: Pt, r: number, steps: number) {
  for (let i = 0; i < steps; i += 1) {
    const a = (2 * Math.PI * i) / steps
    const b = (2 * Math.PI * (i + 1)) / steps
    out.push(x, y, x + r * Math.cos(a), y + r * Math.sin(a), x + r * Math.cos(b), y + r * Math.sin(b))
  }
}

/**
 * `subject` clipped to a **convex** `clip` (Sutherland–Hodgman), which is all
 * SVG's clip-path ever did in Appendix A: a lit band inside a body, a lit face
 * inside a rock. Both may be closed or not, and wound either way.
 */
export function clipConvex(subject: Pt[], clip: Pt[]): Pt[] {
  const open = (r: Pt[]) =>
    r.length > 1 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 1e-9 ? r.slice(0, -1) : r
  let out = open(subject)
  const c = open(clip)
  let area = 0
  for (let i = 0; i < c.length; i += 1) {
    const [x1, y1] = c[i]
    const [x2, y2] = c[(i + 1) % c.length]
    area += x1 * y2 - x2 * y1
  }
  const sign = area >= 0 ? 1 : -1
  for (let i = 0; i < c.length && out.length; i += 1) {
    const [ax, ay] = c[i]
    const [bx, by] = c[(i + 1) % c.length]
    const side = ([x, y]: Pt) => sign * ((bx - ax) * (y - ay) - (by - ay) * (x - ax))
    const next: Pt[] = []
    for (let j = 0; j < out.length; j += 1) {
      const p = out[j]
      const q = out[(j + 1) % out.length]
      const sp = side(p)
      const sq = side(q)
      if (sp >= 0) next.push(p)
      if (sp >= 0 !== sq >= 0) {
        const t = sp / (sp - sq)
        next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
      }
    }
    out = next
  }
  if (out.length) out.push(out[0])
  return out
}
