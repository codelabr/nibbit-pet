/**
 * One hanging strand of a willow: a rope of a few points, fixed at the top and
 * heavy all the way down. Nothing here is a swing about an angle. Each point
 * falls, is slowed by the air it moves through and carried by the air that
 * moves past it, and is held to the one above; so a hand that goes through the
 * middle bends it in the middle, the tip comes along a moment later, and the
 * whole of it settles like something hanging.
 *
 * Drawing units, y **down**, like the drawing it belongs to. Pure.
 */

import { toSegment } from '../pet/touch.ts'

/** Points to a strand, its fixed top included. */
export const NODES = 8

/** One step of the rope, seconds. Fixed: what a rope does must not depend on the frame rate. */
export const STEP = 1 / 120

/** Weight, units/s²: a strand of 60 swings over and back in a little over two seconds. */
const G = 400
/** The air's hold on it, per second: it swings back once, a little again, and hangs. */
const AIR = 1.7
/** How far it leans, against an open lotus in the same wind: it is all sail and no stem. */
const CATCH = 1.7
/** Passes over the lengths a step. */
const TIGHTEN = 8
/** How near a hand has to pass, and the fastest it can throw a strand. */
const REACH = 13
const THROW = 130

export interface Strand {
  /** Between two points. */
  readonly seg: number
  x: Float64Array
  y: Float64Array
  /** Where each was a step ago, which is its speed. */
  px: Float64Array
  py: Float64Array
}

/** A strand hanging still from (x, y). */
export function hang(x: number, y: number, len: number): Strand {
  const seg = len / (NODES - 1)
  const xs = new Float64Array(NODES).fill(x)
  const ys = Float64Array.from({ length: NODES }, (_, i) => y + i * seg)
  return { seg, x: xs, y: ys, px: xs.slice(), py: ys.slice() }
}

/** One `STEP`, with the wind (`wind.ts`, radians) at its top and at its tip. */
export function fall(s: Strand, top: number, tip: number) {
  const { x, y, px, py, seg } = s
  for (let i = 1; i < NODES; i += 1) {
    const wind = top + ((tip - top) * i) / (NODES - 1)
    // The air's own speed: what would hold it at the lean this wind asks for.
    const air = (G * CATCH * wind) / AIR
    let vx = (x[i] - px[i]) / STEP
    let vy = (y[i] - py[i]) / STEP
    vx += AIR * (air - vx) * STEP
    vy += (G - AIR * vy) * STEP
    px[i] = x[i]
    py[i] = y[i]
    x[i] += vx * STEP
    y[i] += vy * STEP
  }
  for (let k = 0; k < TIGHTEN; k += 1) {
    for (let i = 1; i < NODES; i += 1) {
      const dx = x[i] - x[i - 1]
      const dy = y[i] - y[i - 1]
      const d = Math.hypot(dx, dy) || 1e-6
      const off = (d - seg) / d
      // The top one is tied to the bough and does not give.
      const up = i === 1 ? 0 : 0.5
      x[i - 1] += dx * off * up
      y[i - 1] += dy * off * up
      x[i] -= dx * off * (1 - up)
      y[i] -= dy * off * (1 - up)
    }
  }
}

/** A hand going from a to b at (vx, vy) units/s: what it goes through takes some of its speed. */
export function brushStrand(s: Strand, a: { x: number; y: number }, b: { x: number; y: number }, vx: number, vy: number): boolean {
  const speed = Math.hypot(vx, vy)
  if (speed < 1) return false
  const k = Math.min(speed * 0.5, THROW) / speed
  let hit = false
  for (let i = 1; i < NODES; i += 1) {
    const near = 1 - toSegment(s.x[i], s.y[i], a.x, a.y, b.x, b.y) / REACH
    if (near <= 0) continue
    hit = true
    // Towards the hand's speed, never past it: many samples of one stroke are one stroke.
    const f = 0.45 * near
    s.px[i] -= (vx * k * STEP - (s.x[i] - s.px[i])) * f
    s.py[i] -= (vy * k * 0.4 * STEP - (s.y[i] - s.py[i])) * f
  }
  return hit
}
