/**
 * The far bank as a place with a size, in metres. A willow on the pond is some
 * seven metres tall, and by that same measure a cow over there is as big as a
 * cow is: nothing across the water is drawn to a size of its own.
 *
 * The bank goes on behind the water's edge the way the water goes on in front
 * of it (`depth.ts`): the eye is `BEYOND` of the water's height above the far
 * bank, so ground further back stands higher on the screen and what is on it
 * is smaller, by the same rule. Pure.
 */

import { BEYOND, drawnUp, sizeAt } from './depth.ts'
import { SLANT } from './hand.ts'

/** Pixels to a metre at the front of the pond. */
export const METRE = 36

/** How far away the far bank is, metres: how quickly the meadow behind it closes up. */
export const AWAY = 150

/** Where a place `back` metres behind the water's edge is: px above the edge, and px to a metre there. */
export function ashore(back: number, water: number): { up: number; metre: number } {
  const k = AWAY / (AWAY + back)
  return { up: BEYOND * water * (1 - k), metre: METRE * sizeAt(0) * k }
}

/** Pixels to a metre out on the water, `d` down it. */
export const metreAt = (d: number) => METRE * sizeAt(d)
/** ...and to one of a boat's: it is drawn as big as the lotus it lies beside is, and so twice over near by. */
export const boatAt = (d: number) => metreAt(d) * drawnUp(d)

/**
 * The water as a place, in metres: how far out from whoever is looking a thing
 * lies that is drawn `d` down it, and back. A metre away from you there is as
 * much of one across as the water is slanted there, as for everything on it.
 */
export const outAt = (d: number, water: number) => (((1 + BEYOND) * water) / (METRE * SLANT)) / sizeAt(d)
export const downAt = (out: number, water: number) => (((1 + BEYOND) ** 2 * water) / (METRE * SLANT)) / out - BEYOND

/** Where the cattle keep to, as shares of the width, and how deep the meadow is, metres. */
export const PASTURE = { from: 0.29, to: 0.66, deep: 14 }

/** Triangles in screen pixels, y up, as three numbers a corner: x, y, and how light it is. */
export class Tris {
  data: Float32Array
  n = 0
  constructor(corners: number) {
    this.data = new Float32Array(corners * 4)
  }
  clear() {
    this.n = 0
  }
  /** `light`: 0 its darkest, 1 its lightest, 2 a lamp. `alpha`: how solid. */
  corner(x: number, y: number, light: number, alpha: number) {
    const i = this.n * 4
    if (i + 4 > this.data.length) return
    this.data[i] = x
    this.data[i + 1] = y
    this.data[i + 2] = light
    this.data[i + 3] = alpha
    this.n += 1
  }
}

export type P = readonly [number, number]
/** Puts a point of a drawing, metres with y up, on the screen. */
export type Put = (x: number, y: number) => P

/** A rounded outline through a few points, to be filled from its middle. */
export function smooth(points: P[], steps = 4): P[] {
  const out: P[] = []
  const n = points.length
  for (let i = 0; i < n; i += 1) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => points[(i + k + n) % n])
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps
      const f = (k: 0 | 1) =>
        0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)
      out.push([f(0), f(1)])
    }
  }
  return out
}

/** Fills an outline that can be seen whole from its middle. */
export function fill(out: Tris, shape: readonly P[], put: Put, light: number, alpha = 1) {
  let mx = 0
  let my = 0
  for (const [x, y] of shape) {
    mx += x / shape.length
    my += y / shape.length
  }
  const m = put(mx, my)
  let last = put(...shape[shape.length - 1])
  for (const p of shape) {
    const at = put(p[0], p[1])
    out.corner(m[0], m[1], light, alpha)
    out.corner(last[0], last[1], light, alpha)
    out.corner(at[0], at[1], light, alpha)
    last = at
  }
}

/** A bar from a to b on the screen, `wa` px wide at one end and `wb` at the other. */
export function bar(out: Tris, a: P, b: P, wa: number, wb: number, light: number, alpha = 1) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const n = Math.hypot(dx, dy) || 1
  const [nx, ny] = [-dy / n / 2, dx / n / 2]
  const c = [
    [a[0] + nx * wa, a[1] + ny * wa],
    [a[0] - nx * wa, a[1] - ny * wa],
    [b[0] + nx * wb, b[1] + ny * wb],
    [b[0] - nx * wb, b[1] - ny * wb],
  ]
  for (const i of [0, 1, 2, 2, 1, 3]) out.corner(c[i][0], c[i][1], light, alpha)
}
