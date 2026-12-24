/**
 * A cow and a water buffalo from the side, in metres, on legs that walk. So
 * far off they have no outline: a shape, a lighter back and a darker belly.
 * Drawn looking right. Pure.
 *
 * Each foot stands where it was put while the body goes over it, and is only
 * carried when it is off the ground: four beats, hind foot and then the fore
 * one of the same side, which is how cattle walk.
 */

import { bar, fill, type P, type Put, smooth, type Tris } from './far.ts'
import { type Beast, type BeastKind, stride } from './herd.ts'

interface Build {
  body: P[]
  back: P[]
  belly: P[]
  neckAt: P
  neck: { long: number; base: number; end: number }
  head: { long: number; brow: number; nose: number }
  /** The neck's angle with its head up and at the grass, and the head's, radians from level. */
  up: [number, number]
  grass: [number, number]
  hip: { fore: number; hind: number; high: number }
  leg: number
  tail: P
  light: (coat: number) => number
}

const BUILD: Record<BeastKind, Build> = {
  cow: {
    body: smooth([[-0.84, 1.2], [-0.5, 1.27], [0, 1.24], [0.38, 1.33], [0.62, 1.36], [0.82, 1.12], [0.78, 0.82], [0.5, 0.62], [0, 0.57], [-0.46, 0.6], [-0.74, 0.74], [-0.88, 0.98]]),
    back: smooth([[-0.8, 1.2], [-0.4, 1.26], [0.1, 1.24], [0.6, 1.33], [0.6, 1.16], [0, 1.06], [-0.6, 1.06]]),
    belly: smooth([[-0.62, 0.72], [0, 0.72], [0.6, 0.76], [0.48, 0.63], [0, 0.58], [-0.44, 0.61]]),
    neckAt: [0.66, 1.12],
    neck: { long: 0.52, base: 0.58, end: 0.36 },
    head: { long: 0.5, brow: 0.31, nose: 0.2 },
    up: [0.4, -0.5],
    grass: [-0.95, -1.3],
    hip: { fore: 0.55, hind: -0.62, high: 0.8 },
    leg: 0.17,
    tail: [-0.85, 1.18],
    light: (c) => 0.24 + 0.24 * c,
  },
  buffalo: {
    body: smooth([[-0.98, 1.1], [-0.72, 1.28], [-0.2, 1.24], [0.35, 1.31], [0.72, 1.24], [0.94, 0.98], [0.86, 0.7], [0.5, 0.5], [0, 0.45], [-0.5, 0.48], [-0.84, 0.66], [-1.0, 0.9]]),
    back: smooth([[-0.84, 1.16], [-0.6, 1.26], [0, 1.24], [0.5, 1.28], [0.5, 1.15], [0, 1.1], [-0.6, 1.1]]),
    belly: smooth([[-0.7, 0.62], [0, 0.6], [0.66, 0.66], [0.48, 0.52], [0, 0.46], [-0.48, 0.49]]),
    neckAt: [0.76, 1.02],
    neck: { long: 0.58, base: 0.6, end: 0.32 },
    head: { long: 0.56, brow: 0.3, nose: 0.22 },
    up: [0.16, -0.42],
    grass: [-0.86, -1.2],
    hip: { fore: 0.62, hind: -0.7, high: 0.76 },
    leg: 0.21,
    tail: [-0.98, 1.08],
    light: (c) => 0.02 + 0.09 * c,
  },
}

/** How much of a stride a foot is on the ground. */
export const ON = 0.64

/** Hind left, fore left, hind right, fore right: near side, near, far, far. */
const BEAT = [0, 0.25, 0.5, 0.75]

/** Where a foot is from under its own hip: along, and off the ground. */
export function foot(b: Beast, leg: number): P {
  const u = (((b.gait + BEAT[leg]) % 1) + 1) % 1
  const reach = stride(b) * ON
  if (u < ON) return [reach * (0.5 - u / ON), 0]
  const v = (u - ON) / (1 - ON)
  const e = v * v * (3 - 2 * v)
  const lift = Math.min(1, Math.abs(b.speed) / 0.2 + Math.abs(b.wayTo - b.way) * 3)
  return [reach * (e - 0.5), 0.13 * Math.sin(Math.PI * v) * lift]
}

/** Down it goes until its belly is on the grass: how far, metres before its size. */
const sunk = (b: Beast) => b.down * b.down * (3 - 2 * b.down) * (BUILD[b.kind].hip.high - 0.28)

/** Its back, `along` it from -1 at the rump to 1 at the shoulders: where that is from its feet, metres. */
export const perchOf = (b: Beast, along: number) => ({
  x: along * 0.7 * Math.cos(b.way) * b.size,
  up: (1.25 - sunk(b)) * b.size,
})

/** Draws one, its feet at the origin of `to`, which is given metres. */
export function drawBeast(out: Tris, b: Beast, to: Put, metre: number) {
  const k = BUILD[b.kind]
  const light = k.light(b.coat)
  // From the end it is as wide as its barrel, not as nothing.
  const c = Math.cos(b.way)
  const across = (c < 0 ? -1 : 1) * Math.max(0.36, Math.abs(c)) * b.size
  const e = b.down * b.down * (3 - 2 * b.down)
  // What would be under the grass is flat on it.
  const drop = sunk(b)
  const put: Put = (x, y) => to(x * across, Math.max(0, y) * b.size)
  const body: Put = (x, y) => put(x, y - drop)
  const wide = metre * b.size

  const legs = (far: boolean) => {
    for (const i of far ? [2, 3] : [0, 1]) {
      const hind = i % 2 === 0
      const hip: P = [(hind ? k.hip.hind : k.hip.fore) + (far ? 0.09 : 0), k.hip.high - drop]
      const [fx, fy] = foot(b, i)
      // The gait is in its own size of metres already.
      const at: P = [hip[0] + (fx / b.size) * (1 - e) + (hind ? -0.02 : 0.24 * e), fy / b.size]
      const half = (k.hip.high + 0.03) / 2
      const dx = at[0] - hip[0]
      const dy = at[1] - hip[1]
      const d = Math.min(2 * half - 1e-3, Math.hypot(dx, dy))
      const out1 = Math.sqrt(half * half - (d * d) / 4)
      // A hock points back and a knee points forward.
      const s = hind ? -1 : 1
      const knee: P = [hip[0] + dx / 2 + (s * out1 * -dy) / (d || 1), hip[1] + dy / 2 + (s * out1 * dx) / (d || 1)]
      const tone = light - (far ? 0.16 : 0.05)
      const [h, n, f] = [put(...hip), put(...knee), put(...at)]
      bar(out, h, n, k.leg * 1.5 * wide, k.leg * 0.72 * wide, tone)
      bar(out, n, f, k.leg * 0.68 * wide, k.leg * 0.5 * wide, tone - 0.03)
    }
  }
  legs(true)
  // The tail hangs from the top of the rump, and its tuft comes after it.
  const [tx, ty] = k.tail
  const a1 = b.tail * 0.6
  const a2 = b.tail * 1.25
  const mid: P = [tx - 0.05 + Math.sin(a1) * 0.4 * -1, ty - Math.cos(a1) * 0.4]
  const end: P = [mid[0] - Math.sin(a2) * 0.38, mid[1] - Math.cos(a2) * 0.38]
  bar(out, body(tx, ty), body(...mid), 0.09 * wide, 0.07 * wide, light - 0.1)
  bar(out, body(...mid), body(...end), 0.07 * wide, 0.17 * wide, light - 0.16)

  fill(out, k.body, body, light)
  fill(out, k.belly, body, light - 0.09)
  fill(out, k.back, body, light + 0.1)
  legs(false)

  // Down at the grass or up, by way of between.
  const h = b.head * (1 - e)
  const na = k.up[0] + (k.grass[0] - k.up[0]) * h + b.bite * 0.12
  const ha = k.up[1] + (k.grass[1] - k.up[1]) * h + b.bite * 0.24
  const [nx, ny] = k.neckAt
  const poll: P = [nx + Math.cos(na) * k.neck.long, ny + Math.sin(na) * k.neck.long]
  const nose: P = [poll[0] + Math.cos(ha) * k.head.long, poll[1] + Math.sin(ha) * k.head.long]
  bar(out, body(nx - 0.1 * Math.cos(na), ny - 0.1 * Math.sin(na)), body(...poll), k.neck.base * wide, k.neck.end * wide, light)
  // Along the head and square to it.
  const on = (u: number, v: number): P => [poll[0] + Math.cos(ha) * u - Math.sin(ha) * v, poll[1] + Math.sin(ha) * u + Math.cos(ha) * v]
  const flick = b.ear * 0.1
  if (b.kind === 'buffalo') {
    // Its horns lie back along its neck in a long curve.
    const horn: P[] = [on(0.06, 0.12), on(-0.12, 0.27), on(-0.36, 0.33), on(-0.56, 0.24)]
    for (let i = 0; i < 3; i += 1) bar(out, body(...horn[i]), body(...horn[i + 1]), (0.12 - 0.03 * i) * wide, (0.09 - 0.03 * i) * wide, 0.5)
  } else if (b.size > 0.7) bar(out, body(...on(0.04, 0.1)), body(...on(0.12, 0.34)), 0.07 * wide, 0.03 * wide, 0.95)
  bar(out, body(...on(-0.06, 0)), body(...nose), k.head.brow * wide, k.head.nose * wide, light + 0.02)
  bar(out, body(...on(0.0, 0.04)), body(...on(-0.18, 0.02 + flick)), 0.1 * wide, 0.05 * wide, light - 0.12)
  bar(out, body(...on(k.head.long - 0.1, 0)), body(...on(k.head.long + 0.02, 0)), k.head.nose * 1.05 * wide, k.head.nose * 0.8 * wide, light - (b.kind === 'cow' ? 0.25 : -0.12))
}
