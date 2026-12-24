/**
 * An egret, in metres, in the round: seven or eight pixels of it over there,
 * so what matters is what can be told at that size: long wings that bend as
 * they beat, the neck drawn in and the legs trailing as it flies, and on the
 * ground a white upright thing on two thin legs that stabs at the grass. Pure.
 */

import type { Egret } from './egrets.ts'
import { bar, type P, type Tris } from './far.ts'

type V = readonly [number, number, number]
const mix = (a: V, b: V, u: number): V => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]

/** Ahead, up and to its left, metres: flying, standing, and with its bill in the grass. */
const FLY = { tail: [-0.3, 0.02, 0], chest: [0.2, 0, 0], neck: [0.27, 0.07, 0], head: [0.33, 0.06, 0], bill: [0.5, 0.03, 0], hip: [-0.12, -0.03, 0], foot: [-0.62, -0.03, 0] } as const
const STAND = { tail: [-0.3, 0.36, 0], chest: [0.12, 0.55, 0], neck: [0.1, 0.74, 0], head: [0.17, 0.9, 0], bill: [0.35, 0.87, 0], hip: [-0.02, 0.42, 0], foot: [0, 0, 0] } as const
const PECK = { ...STAND, tail: [-0.3, 0.46, 0], chest: [0.15, 0.46, 0], neck: [0.34, 0.44, 0], head: [0.42, 0.22, 0], bill: [0.46, 0.03, 0] } as const

/**
 * `at` is its feet on the screen, or its middle in the air; `metre` px, `slant`
 * how much of a metre away shows. `light`: how it stands out from what is
 * behind it: white on the meadow, dark against the sky.
 */
export function drawEgret(out: Tris, b: Egret, at: P, metre: number, slant: number, light: number) {
  const m = metre * b.size
  const [c, s] = [Math.cos(b.way), Math.sin(b.way)]
  // Rearing up to brake it stands on its tail in the air.
  const [pc, ps] = [Math.cos(b.rear * 0.95), Math.sin(b.rear * 0.95)]
  const put = ([f, u, l]: V): P => {
    const x = f * pc - u * ps
    const y = f * ps + u * pc
    return [at[0] + (x * c - l * s) * m, at[1] + (y + (x * s + l * c) * slant) * m]
  }
  const line = (p: V, q: V, wa: number, wb: number, tone: number, alpha: number, least: number) => bar(out, put(p), put(q), Math.max(least, wa * m), Math.max(least, wb * m), tone, alpha)
  const g = b.fold * b.fold * (3 - 2 * b.fold)
  const part = (k: keyof typeof FLY): V => mix(FLY[k], mix(STAND[k], PECK[k], b.peck), g)
  const dark = Math.min(light, 1) * 0.4

  // Legs: trailing, let down to land, and walking under it.
  const down = Math.max(g, b.rear)
  const hip = part('hip')
  for (const k of [-1, 1]) {
    const stride = b.doing === 'walk' ? 0.13 * Math.sin(b.gait * Math.PI * 2 + (k > 0 ? Math.PI : 0)) : 0.05 * k
    const foot = mix(FLY.foot, [STAND.foot[0] + stride, g > 0.5 ? 0 : -0.4, 0.05 * k], down)
    line(hip, foot, 0.03, 0.03, dark, 0.75, 0.55)
  }
  const [tail, chest, neck, head] = [part('tail'), part('chest'), part('neck'), part('head')]
  const turned: V = [head[0], head[1], 0.08 * b.look * g]
  const bill = part('bill')
  // The far wing, the body over it, and the near one over that.
  const near = c >= 0 ? -1 : 1
  wing(-near, light - 0.22 * Math.min(1, light))
  line(tail, mix(tail, chest, 0.55), 0.07, 0.2, light - 0.08, 1, 0.9)
  line(mix(tail, chest, 0.5), chest, 0.2, 0.15, light, 1, 0.9)
  line(chest, neck, 0.11, 0.075, light, 1, 0.8)
  line(neck, turned, 0.075, 0.08, light, 1, 0.8)
  line(turned, [bill[0], bill[1], turned[2] * 2], 0.05, 0.02, dark, 0.9, 0.5)
  wing(near, light)

  /** Two bones: the hand comes after the arm, so the wing bends as it goes up and spreads as it comes down. */
  function wing(k: number, tone: number) {
    const open = 1 - g
    if (open < 0.05) return
    const a = 0.12 + b.deep * 0.95 * Math.sin(b.beat * Math.PI * 2)
    const h = 0.05 + b.deep * 1.15 * Math.sin(b.beat * Math.PI * 2 - 0.85)
    const arm = 0.36 * open
    const hand = 0.42 * open
    const root: V = [0, mix(FLY.chest, STAND.chest, g)[1] * g + 0.04, 0.05 * k]
    const wrist: V = [0.05, root[1] + Math.sin(a) * arm, root[2] + Math.cos(a) * arm * k]
    const tip: V = [-0.1, wrist[1] + Math.sin(h) * hand, wrist[2] + Math.cos(h) * hand * k]
    const quad = (p: V, q: V, r: V, t: V, l: number) => {
      const [w, x, y, z] = [put(p), put(q), put(r), put(t)]
      for (const v of [w, x, y, y, x, z]) out.corner(v[0], v[1], l, 1)
    }
    // Seen edge on, a wing is still something.
    line(root, wrist, 0.05, 0.05, tone, 1, 0.8)
    line(wrist, tip, 0.045, 0.02, tone - 0.06, 1, 0.6)
    quad([root[0] + 0.13, root[1], root[2]], [wrist[0] + 0.08, wrist[1], wrist[2]], [root[0] - 0.16, root[1] - 0.01, root[2]], [wrist[0] - 0.18, wrist[1], wrist[2]], tone)
    quad([wrist[0] + 0.08, wrist[1], wrist[2]], [tip[0] + 0.03, tip[1], tip[2]], [wrist[0] - 0.18, wrist[1], wrist[2]], [tip[0] - 0.05, tip[1], tip[2]], tone - 0.1 * Math.min(1, light))
  }
}
