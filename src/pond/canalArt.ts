/**
 * What grows along the canal, painted: grass and flowers at the water's edge,
 * taro and reeds, banana, bamboo and willows behind them. As on the far bank
 * (`shoreArt.ts`) nothing here is a colour: red is how light a thing is, and
 * `canal.ts` makes colours of that by the hour. (The numbers in here are that
 * one, and no colour.) Every picture is a square, and what is in it stands on
 * the middle of its lower edge.
 *
 * The light is the same for all of them: from above, and a little from the
 * left. What is behind is painted first, and darker.
 */

import { dice } from './weather.ts'

type Rand = () => number
type Ctx = CanvasRenderingContext2D

export type Plant =
  | 'broad' | 'oak' | 'bamboo' | 'willow'
  | 'banana' | 'palm' | 'shrub' | 'hibiscus'
  | 'taro' | 'plume' | 'cattail' | 'fern'
  | 'grass0' | 'grass1' | 'grass2' | 'grass3' | 'daisy' | 'spike' | 'iris' | 'clover'
  | 'hyacinth0' | 'hyacinth1' | 'long0' | 'long1' | 'stone0' | 'stone1' | 'tuft0' | 'tuft1'

const S = 2048
const BIG: Plant[] = ['broad', 'oak', 'bamboo', 'willow', 'banana', 'palm', 'shrub', 'hibiscus', 'taro', 'plume', 'cattail', 'fern']
const SMALL: Plant[] = [
  'grass0', 'grass1', 'grass2', 'grass3', 'daisy', 'spike', 'iris', 'clover',
  'hyacinth0', 'hyacinth1', 'long0', 'long1', 'stone0', 'stone1', 'tuft0', 'tuft1',
]

/** Where each is on the sheet: left, top and side, as shares of it. */
export const CELL: Record<Plant, readonly [number, number, number]> = Object.fromEntries([
  ...BIG.map((p, i) => [p, [(i % 4) / 4, Math.floor(i / 4) / 4, 1 / 4]]),
  ...SMALL.map((p, i) => [p, [(i % 8) / 8, 0.75 + Math.floor(i / 8) / 8, 1 / 8]]),
]) as Record<Plant, [number, number, number]>

const ink = (light: number, alpha = 1) => `rgba(${Math.round(255 * Math.min(1, Math.max(0, light)))},0,0,${alpha})`

export function paintCanal(seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const c = canvas.getContext('2d')!
  c.lineCap = 'round'
  c.lineJoin = 'round'
  for (const [i, p] of [...BIG, ...SMALL].entries()) {
    const [x, y, side] = CELL[p]
    const n = side * S
    c.save()
    c.beginPath()
    c.rect(x * S + 2, y * S + 2, n - 4, n - 4)
    c.clip()
    // Units: the side is 1, y up, the foot at the middle of the lower edge.
    c.setTransform(n, 0, 0, -n, (x + side / 2) * S, (y + side) * S - 4)
    PAINT[p](c, dice(seed ^ (0x9e37 * (i + 1))))
    // It goes into the ground, and is not cut off at it.
    c.setTransform(1, 0, 0, 1, x * S, (y + side) * S - 4)
    const g = c.createLinearGradient(0, -0.055 * n, 0, 0)
    g.addColorStop(0, ink(0, 0))
    g.addColorStop(1, ink(0, 1))
    c.globalCompositeOperation = 'destination-out'
    c.fillStyle = g
    c.fillRect(0, -0.055 * n, n, 0.055 * n + 4)
    c.globalCompositeOperation = 'source-over'
    c.restore()
  }
  return canvas
}

type P = readonly [number, number]
const curve = (a: P, b: P, d: P, t: number): P => {
  const q = 1 - t
  return [q * q * a[0] + 2 * q * t * b[0] + t * t * d[0], q * q * a[1] + 2 * q * t * b[1] + t * t * d[1]]
}
function path(c: Ctx, points: readonly P[]) {
  c.beginPath()
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
}
const blob = (c: Ctx, x: number, y: number, rx: number, ry: number, turn = 0) => {
  c.beginPath()
  c.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2)
  c.fill()
}
/** From dark at one end to light at the other. */
function shade(c: Ctx, a: P, b: P, from: number, to: number, alpha = 1) {
  const g = c.createLinearGradient(a[0], a[1], b[0], b[1])
  g.addColorStop(0, ink(from, alpha))
  g.addColorStop(1, ink(to, alpha))
  return g
}

/**
 * A blade: from its foot, up at `angle` from upright, and over by `droop`; `w`
 * at its widest. One half of it lies in the light.
 */
function blade(c: Ctx, foot: P, angle: number, long: number, droop: number, w: number, from: number, to: number) {
  const [s, k] = [Math.sin(angle), Math.cos(angle)]
  const mid: P = [foot[0] + s * long * 0.45, foot[1] + k * long * 0.62]
  const tip: P = [foot[0] + s * long * 0.75 + Math.sign(s || 1) * droop * long * 0.55, foot[1] + k * long * (1 - droop * 0.55)]
  const left: P[] = []
  const rib: P[] = []
  const right: P[] = []
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10
    const [x, y] = curve(foot, mid, tip, t)
    const [x2, y2] = curve(foot, mid, tip, Math.min(1, t + 0.02))
    const [x1, y1] = curve(foot, mid, tip, Math.max(0, t - 0.02))
    const n = Math.hypot(x2 - x1, y2 - y1) || 1
    const wide = (w / 2) * Math.min(1, 0.55 + t * 2) * (1 - t ** 2.2)
    const [nx, ny] = [(-(y2 - y1) / n) * wide, ((x2 - x1) / n) * wide]
    left.push([x + nx, y + ny])
    rib.push([x, y])
    right.push([x - nx, y - ny])
  }
  const lit = angle >= 0 ? left : right
  const dim = angle >= 0 ? right : left
  path(c, [...dim, ...[...rib].reverse()])
  c.fillStyle = shade(c, foot, tip, from * 0.75, to * 0.78)
  c.fill()
  path(c, [...lit, ...[...rib].reverse()])
  c.fillStyle = shade(c, foot, tip, from, to)
  c.fill()
}

function stalk(c: Ctx, a: P, b: P, d: P, wa: number, wb: number, from: number, to: number) {
  for (let i = 0; i < 8; i += 1) {
    const [p, q] = [curve(a, b, d, i / 8), curve(a, b, d, (i + 1) / 8)]
    c.strokeStyle = ink(from + ((to - from) * i) / 8)
    c.lineWidth = wa + ((wb - wa) * i) / 8
    path(c, [p, q])
    c.stroke()
  }
}

/** Grass: many blades, the back ones dark. */
function grass(c: Ctx, r: Rand, o: { many: number; tall: number; wide: number; droop: number; w: number; spread?: number }) {
  // None of it past the edge of its picture.
  c.save()
  c.scale(0.84, 0.97)
  for (let i = 0; i < o.many; i += 1) {
    const u = i / o.many
    const x = (r() - 0.5) * o.wide
    const lean = x * (o.spread ?? 1.5) + (r() - 0.5) * 0.6
    const long = o.tall * (0.5 + 0.5 * r()) * (1 - 0.5 * Math.abs(x / o.wide))
    const light = 0.18 + 0.32 * u
    blade(c, [x, 0.05 * r() * r()], lean, long, o.droop * (0.4 + 0.9 * r()), o.w * (0.7 + 0.6 * r()), light * 0.55, light + 0.18 + 0.3 * r() * u)
  }
  c.restore()
}

/** The leaf of a tree, turned any way. */
function leaf(c: Ctx, x: number, y: number, long: number, turn: number, light: number, w = 0.32) {
  c.fillStyle = ink(light)
  c.beginPath()
  const [s, k] = [Math.sin(turn) * long, Math.cos(turn) * long]
  c.moveTo(x, y)
  c.quadraticCurveTo(x + s * 0.4 - k * w, y + k * 0.4 + s * w, x + s, y + k)
  c.quadraticCurveTo(x + s * 0.4 + k * w, y + k * 0.4 - s * w, x, y)
  c.fill()
}

/** A crown of leaves about a few boughs: dark inside and underneath, light on top and to the left. */
function crown(c: Ctx, r: Rand, boughs: readonly (readonly [number, number, number])[], leaves: number, size: number, drop = 0) {
  for (const pass of [0, 1, 2]) {
    for (const [bx, by, br] of boughs) {
      const n = Math.round(leaves * (br / 0.16) ** 1.4 * [1, 0.9, 0.6][pass])
      for (let i = 0; i < n; i += 1) {
        const a = r() * Math.PI * 2
        const d = Math.sqrt(r()) * br * [1.04, 0.9, 0.7][pass]
        const [dx, dy] = [Math.cos(a) * d - pass * br * 0.1, Math.sin(a) * d * 0.82 + pass * br * 0.17]
        // How much this bit of it faces the light.
        const up = (dy / br) * 0.6 - (dx / br) * 0.34
        const light = [0.1, 0.24, 0.42][pass] + 0.16 * up + 0.14 * (r() - 0.35)
        leaf(c, bx + dx, by + dy, size * (0.7 + 0.7 * r()), drop ? Math.PI + (r() - 0.5) * 1.6 : r() * Math.PI * 2, light)
      }
    }
  }
}

function trunk(c: Ctx, points: P[], wa: number, wb: number) {
  for (let i = 0; i + 1 < points.length; i += 1) {
    const w = wa + ((wb - wa) * i) / (points.length - 1)
    const [a, b] = [points[i], points[i + 1]]
    c.lineWidth = w
    c.strokeStyle = ink(0.16)
    path(c, [a, b])
    c.stroke()
    c.lineWidth = w * 0.4
    c.strokeStyle = ink(0.36, 0.7)
    path(c, [[a[0] - w * 0.2, a[1]], [b[0] - w * 0.2, b[1]]])
    c.stroke()
  }
}

/** A few petals about a middle. */
function flower(c: Ctx, x: number, y: number, size: number, petals: number, light = 1, eye = 0.45, flat = 0.75) {
  for (let i = 0; i < petals; i += 1) {
    const a = (i / petals) * Math.PI * 2 + x * 40
    c.fillStyle = ink(light - 0.16 * Math.max(0, -Math.sin(a)))
    blob(c, x + Math.cos(a) * size * 0.55, y + Math.sin(a) * size * 0.55 * flat, size * 0.5, size * 0.27, Math.atan2(Math.sin(a) * flat, Math.cos(a)))
  }
  c.fillStyle = ink(eye)
  blob(c, x, y, size * 0.26, size * 0.22)
}

const stone = (c: Ctx, r: Rand) => {
  for (const [x, w, h] of [[-0.2, 0.2, 0.17], [0.19, 0.17, 0.12], [0.02, 0.25, 0.24]]) {
    const g = c.createRadialGradient(x - w * 0.35, h * 0.85, w * 0.05, x, h * 0.35, w * 1.15)
    g.addColorStop(0, ink(0.86))
    g.addColorStop(0.45, ink(0.52))
    g.addColorStop(1, ink(0.14))
    c.fillStyle = g
    const bumps = Array.from({ length: 14 }, (_, i): P => {
      const a = (i / 14) * Math.PI * 2
      const k = 0.9 + 0.16 * r()
      return [x + Math.cos(a) * w * k, Math.max(-0.02, h * 0.42 + Math.sin(a) * h * 0.6 * k)]
    })
    c.beginPath()
    bumps.forEach((p, i) => {
      const q = bumps[(i + 1) % bumps.length]
      const m: P = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      if (i) c.quadraticCurveTo(p[0], p[1], m[0], m[1])
      else c.moveTo(m[0], m[1])
    })
    c.closePath()
    c.fill()
  }
  grass(c, r, { many: 22, tall: 0.22, wide: 0.8, droop: 0.7, w: 0.014 })
}

/** Water hyacinth: round glossy leaves in a rosette on the water, and a pale spike of flowers. */
const hyacinth = (flowers: number) => (c: Ctx, r: Rand) => {
  for (const [ox, back] of [[-0.24, 0], [0.24, 0], [0, 1]])
    for (let i = 0; i < 11; i += 1) {
      const a = (i / 10 - 0.5) * 2.5 + (r() - 0.5) * 0.3
      const long = 0.15 + 0.1 * r() + 0.05 * back
      const foot: P = [ox, 0.03]
      const at: P = [ox + Math.sin(a) * long * 1.05, 0.05 + Math.cos(a) * long]
      stalk(c, foot, [ox + Math.sin(a) * long * 0.4, 0.05 + Math.cos(a) * long * 0.7], at, 0.022, 0.012, 0.2, 0.42)
      const g = c.createRadialGradient(at[0] - 0.02, at[1] + 0.03, 0.005, at[0], at[1], 0.075)
      const light = 0.42 + 0.2 * r()
      g.addColorStop(0, ink(light + 0.16))
      g.addColorStop(0.5, ink(light))
      g.addColorStop(1, ink(light * 0.45))
      c.fillStyle = g
      blob(c, at[0], at[1], 0.07, 0.036 + 0.018 * r(), -a * 0.8)
    }
  // The youngest lie on the water, all along it.
  for (let i = 0; i < 15; i += 1) {
    c.fillStyle = shade(c, [0, 0.02], [0, 0.09], 0.2, 0.5 + 0.2 * r())
    blob(c, (i / 14 - 0.5) * 0.8, 0.045 + 0.02 * r(), 0.05, 0.022 + 0.01 * r())
  }
  for (let k = 0; k < flowers; k += 1) {
    const x = flowers > 1 ? (k - 0.5) * 0.3 : 0.05
    stalk(c, [x, 0.05], [x, 0.25], [x + 0.02, 0.36], 0.016, 0.012, 0.3, 0.5)
    for (let i = 0; i < 13; i += 1) flower(c, x + 0.02 + (r() - 0.5) * 0.12 * (1 - i / 18), 0.3 + i * 0.021, 0.042, 5, 0.86 + 0.14 * r(), 0.55)
  }
}

function feather(c: Ctx, a: P, b: P, d: P, long: number, many: number, from: number, to: number, w = 0.0075) {
  stalk(c, a, b, d, 0.009, 0.003, from, to)
  for (let i = 2; i < many; i += 1) {
    const t = i / many
    const p = curve(a, b, d, t)
    const q = curve(a, b, d, Math.min(1, t + 0.04))
    const way = Math.atan2(q[0] - p[0], q[1] - p[1])
    const l = long * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.86)) ** 0.7
    for (const side of [-1, 1]) {
      const turn = way + side * (1.15 - 0.45 * t)
      // They hang from the rib, the more so the longer they are.
      const e: P = [p[0] + Math.sin(turn) * l, p[1] + Math.cos(turn) * l - l * 0.32]
      c.strokeStyle = ink((side < 0 ? from + (to - from) * t + 0.1 : from + (to - from) * t * 0.7) - 0.02)
      c.lineWidth = w * (1 - 0.4 * t)
      c.beginPath()
      c.moveTo(p[0], p[1])
      c.quadraticCurveTo(p[0] + Math.sin(turn) * l * 0.6, p[1] + Math.cos(turn) * l * 0.6, e[0], e[1])
      c.stroke()
    }
  }
}

const tree = (boughs: readonly (readonly [number, number, number])[], stem: P[], wide: number) => (c: Ctx, r: Rand) => {
  for (const [bx, by] of boughs) {
    const from = stem[stem.length - 1]
    stalk(c, [from[0], from[1] - 0.06], [(from[0] + bx) / 2, from[1] + 0.02], [bx, by - 0.02], wide * 0.55, wide * 0.15, 0.14, 0.2)
  }
  trunk(c, stem, wide, wide * 0.7)
  crown(c, r, boughs, 420, 0.026)
}

const PAINT: Record<Plant, (c: Ctx, r: Rand) => void> = {
  broad: tree([[-0.3, 0.5, 0.09], [0.28, 0.47, 0.09], [-0.16, 0.54, 0.11], [0.13, 0.52, 0.1], [0.32, 0.6, 0.1], [-0.31, 0.62, 0.1], [0, 0.62, 0.13], [-0.18, 0.7, 0.12], [0.19, 0.69, 0.12], [-0.04, 0.8, 0.12], [0.1, 0.84, 0.09]], [[0.01, -0.01], [-0.015, 0.12], [0.01, 0.25], [0, 0.36]], 0.05),
  oak: tree([[-0.37, 0.47, 0.08], [0.36, 0.45, 0.08], [-0.25, 0.53, 0.1], [0.24, 0.51, 0.11], [-0.09, 0.55, 0.11], [0.09, 0.57, 0.11], [-0.31, 0.63, 0.08], [0.33, 0.6, 0.08], [-0.15, 0.67, 0.11], [0.18, 0.67, 0.11], [0.02, 0.74, 0.11]], [[-0.03, -0.01], [0, 0.1], [0.03, 0.2], [0.01, 0.32]], 0.06),
  bamboo(c, r) {
    c.scale(0.92, 0.94)
    const canes = Array.from({ length: 22 }, (_, i) => ({ u: (i / 21 - 0.5) * 2 + 0.12 * (r() - 0.5), back: r() })).sort((a, b) => b.back - a.back)
    for (const { u, back } of canes) {
      const foot: P = [u * 0.12, -0.01]
      const tall = 0.72 + 0.24 * r() - 0.16 * Math.abs(u)
      const mid: P = [foot[0] + u * 0.05, tall * 0.72]
      const tip: P = [foot[0] + u * 0.3 + 0.05 * (r() - 0.5), tall]
      const light = 0.5 - 0.3 * back
      const w = 0.017 * (1 - 0.35 * back)
      for (let i = 0; i < 13; i += 1) {
        const [a, b] = [curve(foot, mid, tip, i / 13), curve(foot, mid, tip, (i + 0.94) / 13)]
        const k = w * (1 - 0.55 * (i / 13))
        c.lineCap = 'butt'
        for (const [dx, wide, l] of [[0, 1, light * 0.45], [-0.12, 0.6, light], [-0.22, 0.2, light + 0.28]]) {
          c.strokeStyle = ink(l)
          c.lineWidth = k * wide
          path(c, [[a[0] + dx * k, a[1]], [b[0] + dx * k, b[1]]])
          c.stroke()
        }
        c.lineCap = 'round'
        c.strokeStyle = ink(light + 0.2)
        c.lineWidth = k * 0.3
        path(c, [[b[0] - k * 0.5, b[1]], [b[0] + k * 0.5, b[1]]])
        c.stroke()
      }
      for (let i = 0; i < 15; i += 1) {
        const t = 0.36 + 0.64 * r()
        const p = curve(foot, mid, tip, t)
        const side = r() < 0.5 ? -1 : 1
        const e: P = [p[0] + side * (0.03 + 0.07 * r()), p[1] + 0.03 * r()]
        stalk(c, p, [(p[0] + e[0]) / 2, e[1] + 0.012], e, 0.003, 0.002, 0.25, 0.3)
        for (let k = 0; k < 8; k += 1) leaf(c, e[0], e[1], 0.055 + 0.05 * r(), Math.PI - side * (0.1 + 1.4 * r()), 0.18 + 0.45 * r() * (1 - back * 0.5) + 0.12 * (1 - back), 0.13)
      }
    }
  },
  willow(c, r) {
    const top: P[] = [[-0.26, 0.76], [-0.13, 0.86], [0.03, 0.9], [0.17, 0.84], [0.28, 0.74]]
    for (const p of top) stalk(c, [0.01, 0.34], [p[0] * 0.5, 0.7], p, 0.03, 0.007, 0.15, 0.24)
    trunk(c, [[-0.03, -0.01], [0.01, 0.12], [-0.01, 0.24], [0.02, 0.4]], 0.06, 0.04)
    for (let i = 0; i < 150; i += 1) {
      const u = r() * 2 - 1
      const x0 = u * 0.27
      const y0 = 0.9 - 0.2 * u * u - 0.06 * r()
      const back = i / 150
      const x1 = u * (0.34 + 0.1 * r())
      const y1 = 0.1 + 0.4 * r() * (0.4 + Math.abs(u) * 0.5)
      const light = 0.16 + 0.3 * back
      const [a, b, d]: P[] = [[x0, y0], [x1, y0 + 0.02], [x1 + 0.02 * (r() - 0.5), y1]]
      stalk(c, a, b, d, 0.003, 0.0015, light, light + 0.14)
      for (let k = 2; k < 25; k += 1) {
        const p = curve(a, b, d, k / 25)
        leaf(c, p[0], p[1], 0.026 + 0.012 * r(), Math.PI + (k % 2 ? 0.55 : -0.55) + 0.3 * (r() - 0.5), light + 0.1 + 0.26 * r() * back - u * 0.05)
      }
    }
  },
  banana(c, r) {
    c.scale(0.9, 0.98)
    for (const [x, tall, dim] of [[-0.13, 0.62, 0.6], [0.15, 0.7, 0.75], [0, 0.9, 1]]) {
      const head: P = [x + 0.01, tall * 0.42]
      c.fillStyle = shade(c, [x - 0.03, 0], [x + 0.035, 0], 0.56 * dim, 0.16 * dim)
      path(c, [[x - 0.036, -0.01], [x + 0.036, -0.01], [x + 0.028, head[1]], [x - 0.012, head[1]]])
      c.fill()
      for (let i = 0; i < 8; i += 1) {
        const u = [-0.95, 0.95, -0.62, 0.7, -0.3, 0.38, -0.08, 0.12][i] + 0.1 * (r() - 0.5)
        const long = tall * (0.52 + 0.1 * r())
        const mid: P = [head[0] + u * long * 0.42, head[1] + long * (0.86 - 0.24 * Math.abs(u))]
        const tip: P = [head[0] + u * long * 0.95, head[1] + long * (0.88 - 0.88 * Math.abs(u))]
        const light = (0.24 + 0.07 * i * 0.6) * dim
        // Broad, and torn by the wind into strips that hang.
        for (const side of [-1, 1])
          for (let k = 2; k < 40; k += 1) {
            const t = k / 40
            const [p, q] = [curve(head, mid, tip, t), curve(head, mid, tip, Math.min(1, t + 0.03))]
            const n = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
            const w = 0.072 * tall * Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.92)) ** 0.55 * (r() < 0.1 ? 0.55 : 1)
            const [nx, ny] = [(-(q[1] - p[1]) / n) * side, ((q[0] - p[0]) / n) * side]
            const upper = ny > 0
            c.fillStyle = ink(light + (upper ? 0.24 : 0.02) + 0.06 * (r() - 0.5))
            path(c, [p, q, [q[0] + nx * w + (q[0] - p[0]) * 0.6, q[1] + ny * w - w * 0.35 * (upper ? 0.4 : 1)], [p[0] + nx * w + (q[0] - p[0]) * 0.5, p[1] + ny * w - w * 0.35 * (upper ? 0.4 : 1)]])
            c.fill()
          }
        stalk(c, head, mid, tip, 0.014 * tall, 0.004, 0.5 * dim, 0.78 * dim)
      }
    }
  },
  palm(c, r) {
    c.scale(0.96, 0.92)
    const [foot, mid, top]: P[] = [[-0.03, -0.01], [0.03, 0.35], [0, 0.7]]
    for (let i = 0; i < 34; i += 1) {
      const [a, b] = [curve(foot, mid, top, i / 34), curve(foot, mid, top, (i + 1) / 34)]
      const w = 0.032 - 0.011 * (i / 34)
      c.lineCap = 'butt'
      for (const [dx, wide, l] of [[0, 1, 0.2], [-0.18, 0.55, 0.44], [-0.26, 0.2, 0.62]]) {
        c.strokeStyle = ink(l - (i % 2) * 0.06)
        c.lineWidth = w * wide
        path(c, [[a[0] + dx * w, a[1]], [b[0] + dx * w, b[1] + 0.002]])
        c.stroke()
      }
    }
    c.lineCap = 'round'
    for (let i = 0; i < 13; i += 1) {
      const u = [-1, 1, -0.8, 0.82, -0.6, 0.58, -0.38, 0.4, -0.2, 0.22, -0.05, 0.08, 0.5][i] + 0.08 * (r() - 0.5)
      const long = 0.34 + 0.05 * r()
      feather(c, [0, 0.68], [u * long * 0.45, 0.72 + long * (0.72 - 0.2 * Math.abs(u))], [u * long * 1.18, 0.74 + long * (0.6 - 0.95 * u * u)], 0.1, 30, 0.12 + 0.012 * i, 0.4 + 0.022 * i, 0.0055)
    }
  },
  shrub(c, r) {
    for (let i = 0; i < 9; i += 1) stalk(c, [(r() - 0.5) * 0.1, 0], [(r() - 0.5) * 0.4, 0.2], [(r() - 0.5) * 0.7, 0.3 + 0.25 * r()], 0.012, 0.005, 0.12, 0.2)
    crown(c, r, [[-0.27, 0.16, 0.15], [0.27, 0.15, 0.15], [0, 0.2, 0.2], [-0.14, 0.34, 0.16], [0.16, 0.33, 0.16], [0.02, 0.44, 0.13]], 300, 0.042)
  },
  hibiscus(c, r) {
    for (let i = 0; i < 9; i += 1) stalk(c, [(r() - 0.5) * 0.1, 0], [(r() - 0.5) * 0.3, 0.2], [(r() - 0.5) * 0.6, 0.34 + 0.3 * r()], 0.012, 0.005, 0.12, 0.2)
    const heart: [number, number, number][] = [[-0.22, 0.17, 0.15], [0.23, 0.17, 0.15], [0, 0.22, 0.19], [-0.13, 0.4, 0.15], [0.14, 0.38, 0.15], [0.01, 0.53, 0.13]]
    crown(c, r, heart, 280, 0.05)
    for (let i = 0; i < 15; i += 1) {
      const [bx, by, br] = heart[i % 6]
      const a = r() * Math.PI * 2
      flower(c, bx + Math.cos(a) * br * 0.75, by + Math.sin(a) * br * 0.75 + 0.02, 0.05 + 0.018 * r(), 5, 0.96, 0.5, 0.85)
    }
  },
  taro(c, r) {
    // Leaves as big as a tray on stalks that bow under them.
    const all = [[-0.34, 0.3], [0.35, 0.33], [-0.2, 0.5], [0.2, 0.54], [-0.02, 0.66], [-0.1, 0.33], [0.12, 0.3], [0.02, 0.46]]
    all.forEach(([x, y], i) => {
      const size = 0.17 + 0.05 * r()
      const light = 0.3 + 0.035 * i
      stalk(c, [x * 0.16, -0.01], [x * 0.3, y * 0.75], [x, y], 0.022, 0.011, 0.18, light + 0.1)
      const turn = x * 1.5 + 0.3 * (r() - 0.5)
      const at = (u: number, v: number): P => [x + (u * Math.cos(turn) - v * Math.sin(turn)) * size, y + (u * Math.sin(turn) * 0.7 + v * Math.cos(turn)) * size * 0.86]
      const rim: P[] = [[0, 0.1], [0.24, 0.42], [0.5, 0.28], [0.58, -0.1], [0.42, -0.55], [0.18, -0.9], [0, -1.12]]
      for (const s of [-1, 1]) {
        c.beginPath()
        c.moveTo(...at(0, 0.02))
        c.bezierCurveTo(...at(s * 0.16, 0.6), ...at(s * 0.72, 0.42), ...at(s * 0.6, -0.12))
        c.bezierCurveTo(...at(s * 0.52, -0.52), ...at(s * 0.2, -0.82), ...at(0, -1.12))
        c.closePath()
        c.fillStyle = shade(c, at(-0.5, 0.3), at(0.45, -0.7), light + (s < 0 ? 0.38 : 0.2), light * (s < 0 ? 0.9 : 0.6))
        c.fill()
        c.strokeStyle = ink(light + 0.36, 0.6)
        c.lineWidth = 0.004
        for (const [u, v] of rim.slice(1, 6)) {
          c.beginPath()
          c.moveTo(...at(0, v * 0.55))
          c.quadraticCurveTo(...at(s * u * 0.5, v * 0.8), ...at(s * u * 0.94, v * 0.96))
          c.stroke()
        }
      }
      c.strokeStyle = ink(light + 0.45, 0.8)
      c.lineWidth = 0.007
      path(c, [at(0, 0.02), at(0, -1.02)])
      c.stroke()
    })
  },
  plume(c, r) {
    grass(c, r, { many: 60, tall: 0.68, wide: 0.34, droop: 0.75, w: 0.016, spread: 2 })
    for (let i = 0; i < 9; i += 1) {
      const u = (i / 8 - 0.5) * 2 + 0.1 * (r() - 0.5)
      const tall = 0.78 + 0.17 * r() - 0.12 * Math.abs(u)
      const tip: P = [u * 0.27 + 0.05, tall]
      const mid: P = [u * 0.12, tall * 0.7]
      stalk(c, [u * 0.07, 0], mid, tip, 0.008, 0.004, 0.24, 0.6)
      // The plume, silver in the light.
      for (let k = 0; k < 90; k += 1) {
        const t = 0.7 + 0.3 * r()
        const p = curve([u * 0.07, 0], mid, tip, t)
        const l = 0.035 + 0.04 * (1 - t) * 3 * r()
        c.strokeStyle = ink(0.6 + 0.4 * r(), 0.75)
        c.lineWidth = 0.0035
        c.beginPath()
        c.moveTo(p[0], p[1])
        c.quadraticCurveTo(p[0] + 0.02, p[1] + l * 0.5, p[0] + 0.02 + l * (0.5 + 0.5 * r()), p[1] + l * (0.1 + 0.3 * r()))
        c.stroke()
      }
    }
  },
  cattail(c, r) {
    grass(c, r, { many: 40, tall: 0.86, wide: 0.3, droop: 0.28, w: 0.022, spread: 1.1 })
    for (let i = 0; i < 6; i += 1) {
      const u = (i / 5 - 0.5) * 2 + 0.12 * (r() - 0.5)
      const y = 0.6 + 0.2 * r()
      const x = u * 0.2
      stalk(c, [u * 0.08, 0], [u * 0.12, y * 0.6], [x, y + 0.2], 0.009, 0.004, 0.24, 0.5)
      c.fillStyle = shade(c, [x - 0.02, 0], [x + 0.02, 0], 0.42, 0.06)
      c.beginPath()
      c.roundRect(x - 0.019, y, 0.036, 0.13, 0.018)
      c.fill()
    }
  },
  fern(c, r) {
    for (let i = 0; i < 17; i += 1) {
      const u = ((i * 7) % 17) / 8 - 1 + 0.1 * (r() - 0.5)
      const long = 0.5 + 0.14 * r()
      feather(c, [u * 0.03, 0], [u * long * 0.4, long * (0.95 - 0.2 * Math.abs(u))], [u * long * 0.85, long * (1.1 - 0.95 * Math.abs(u))], 0.085, 26, 0.12 + 0.012 * i, 0.42 + 0.02 * i)
    }
  },
  grass0: (c, r) => grass(c, r, { many: 70, tall: 0.8, wide: 0.6, droop: 0.6, w: 0.03 }),
  grass1: (c, r) => grass(c, r, { many: 80, tall: 0.62, wide: 0.8, droop: 0.9, w: 0.026 }),
  grass2: (c, r) => grass(c, r, { many: 56, tall: 0.92, wide: 0.42, droop: 0.4, w: 0.034 }),
  grass3(c, r) {
    grass(c, r, { many: 60, tall: 0.66, wide: 0.7, droop: 0.7, w: 0.028 })
    // Gone to seed.
    for (let i = 0; i < 12; i += 1) {
      const u = (r() - 0.5) * 2
      const tip: P = [u * 0.4, 0.7 + 0.22 * r()]
      stalk(c, [u * 0.2, 0], [u * 0.24, 0.5], tip, 0.008, 0.005, 0.3, 0.62)
      for (let k = 0; k < 8; k += 1) leaf(c, tip[0] - u * 0.02 * k * 0.5, tip[1] - k * 0.022, 0.05, u * 0.6 + (k % 2 ? 0.5 : -0.5), 0.6 + 0.25 * r())
    }
  },
  daisy(c, r) {
    grass(c, r, { many: 50, tall: 0.5, wide: 0.74, droop: 0.7, w: 0.026 })
    for (let i = 0; i < 17; i += 1) {
      const u = (r() - 0.5) * 2
      const at: P = [u * 0.38, 0.34 + 0.5 * r() * (1 - 0.4 * Math.abs(u))]
      stalk(c, [u * 0.24, 0], [u * 0.26, at[1] * 0.6], at, 0.01, 0.007, 0.22, 0.5)
      flower(c, at[0], at[1], 0.062 + 0.02 * r(), 9, 1, 0.42, 0.55 + 0.3 * r())
    }
  },
  spike(c, r) {
    grass(c, r, { many: 46, tall: 0.5, wide: 0.6, droop: 0.6, w: 0.03 })
    for (let i = 0; i < 9; i += 1) {
      const u = (i / 8 - 0.5) * 2 + 0.15 * (r() - 0.5)
      const tall = 0.68 + 0.26 * r() - 0.1 * Math.abs(u)
      stalk(c, [u * 0.2, 0], [u * 0.26, tall * 0.5], [u * 0.32, tall], 0.01, 0.006, 0.22, 0.5)
      for (let k = 0; k < 26; k += 1) {
        const t = k / 26
        c.fillStyle = ink(0.62 + 0.36 * r() - 0.1 * t)
        blob(c, u * (0.29 + 0.03 * t) + (r() - 0.5) * 0.06 * (1.1 - t), tall * (0.52 + 0.48 * t), 0.017 * (1.25 - 0.7 * t), 0.014 * (1.2 - 0.5 * t))
      }
    }
  },
  iris(c, r) {
    for (let i = 0; i < 24; i += 1) blade(c, [(r() - 0.5) * 0.3, 0], (r() - 0.5) * 0.9, 0.55 + 0.3 * r(), 0.12 * r(), 0.05, 0.12 + 0.008 * i, 0.4 + 0.012 * i)
    for (const [x, y] of [[-0.2, 0.72], [0.17, 0.78], [0, 0.88], [0.3, 0.62], [-0.32, 0.58]]) {
      stalk(c, [x * 0.3, 0], [x * 0.5, y * 0.7], [x, y], 0.013, 0.009, 0.22, 0.45)
      for (const [dx, dy, a, l] of [[-0.05, -0.02, -1.1, 0.8], [0.05, -0.02, 1.1, 0.74], [0, -0.045, Math.PI, 0.9], [-0.025, 0.045, -0.3, 1], [0.028, 0.045, 0.35, 0.92]]) {
        c.fillStyle = ink(l)
        blob(c, x + dx, y + dy, 0.03, 0.055, -a)
      }
      c.fillStyle = ink(0.5)
      blob(c, x, y, 0.014, 0.014)
    }
  },
  clover(c, r) {
    for (let i = 0; i < 95; i += 1) {
      const u = (r() - 0.5) * 2
      const at: P = [u * 0.44, 0.04 + 0.3 * r() * (1 - 0.6 * u * u)]
      for (const a of [0, 2.1, 4.2]) {
        c.fillStyle = ink(0.2 + 0.4 * (at[1] / 0.34) + 0.16 * r())
        blob(c, at[0] + Math.cos(a) * 0.022, at[1] + Math.sin(a) * 0.016, 0.024, 0.018, a)
      }
    }
    for (let i = 0; i < 11; i += 1) {
      const u = (r() - 0.5) * 2
      flower(c, u * 0.4, 0.2 + 0.24 * r() * (1 - 0.5 * u * u), 0.04, 6, 0.95, 0.8, 0.8)
    }
  },
  hyacinth0: hyacinth(1),
  hyacinth1: hyacinth(2),
  long0: (c, r) => grass(c, r, { many: 90, tall: 0.66, wide: 0.5, droop: 1.35, w: 0.022, spread: 2.2 }),
  long1: (c, r) => grass(c, r, { many: 100, tall: 0.5, wide: 0.86, droop: 1.25, w: 0.022, spread: 1.6 }),
  stone0: stone,
  stone1: stone,
  tuft0: (c, r) => grass(c, r, { many: 60, tall: 0.42, wide: 0.86, droop: 0.8, w: 0.022 }),
  tuft1: (c, r) => grass(c, r, { many: 66, tall: 0.36, wide: 0.9, droop: 0.5, w: 0.02 }),
}
