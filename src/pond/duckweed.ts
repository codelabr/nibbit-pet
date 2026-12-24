/**
 * Duckweed (UX: "Bị vạch ra một đường nước trong theo tay, rồi khép lại từ
 * từ"). The specks a hand goes through are pushed off its path to either side,
 * which leaves a lane of clear water, and over about eight seconds they come
 * back and the lane closes. Tapped, they open into a small ring.
 *
 * Architecture §10 had a coverage mask for this. The specks are drawn one by
 * one, so they can simply move: a lane they were pushed out of has more specks
 * along its edges, which a mask cannot show.
 *
 * Pure. Positions are on the water's plane, seen from above, y up.
 */

import { toSegment } from '../pet/touch.ts'

/** Half the lane a hand leaves, px. */
export const LANE = 17
/** The ring a tap opens, px. */
export const RING = 32
/** Never further than this from home: it is a patch, not a spill. */
export const FAR = 38
/** The lane is all but closed after this long, seconds. */
export const CLOSE_S = 8

export interface Speck {
  /** Home. */
  readonly x: number
  readonly y: number
  /** Off home now, and where it is being pushed to. */
  dx: number
  dy: number
  gx: number
  gy: number
}

export const speck = (x: number, y: number): Speck => ({ x, y, dx: 0, dy: 0, gx: 0, gy: 0 })

function shove(s: Speck, ux: number, uy: number, by: number) {
  s.gx = s.dx + ux * by
  s.gy = s.dy + uy * by
  const r = Math.hypot(s.gx, s.gy)
  if (r > FAR) {
    s.gx *= FAR / r
    s.gy *= FAR / r
  }
}

/** A hand drawn from a to b: whatever is in its way goes to the side it is on. Whether anything was. */
export function part(specks: Speck[], ax: number, ay: number, bx: number, by: number): boolean {
  const len = Math.hypot(bx - ax, by - ay)
  if (len < 1e-6) return false
  const nx = -(by - ay) / len
  const ny = (bx - ax) / len
  let any = false
  for (const s of specks) {
    const x = s.x + s.dx
    const y = s.y + s.dy
    const d = toSegment(x, y, ax, ay, bx, by)
    if (d >= LANE) continue
    any = true
    const side = (x - ax) * nx + (y - ay) * ny >= 0 ? 1 : -1
    shove(s, nx * side, ny * side, LANE - d + 1)
  }
  return any
}

/**
 * Something lies in it from a to b, `wide` to either side: whatever lives there
 * lies along the side it is nearest to, and comes back when that has gone by.
 * Half way over it slips under, to the other side. Whether anything was in the way.
 */
export function keepOff(specks: Speck[], ax: number, ay: number, bx: number, by: number, wide: number): boolean {
  const len = Math.hypot(bx - ax, by - ay)
  if (len < 1e-6) return false
  const [ux, uy] = [(bx - ax) / len, (by - ay) / len]
  let any = false
  for (const s of specks) {
    if (toSegment(s.x, s.y, ax, ay, bx, by) >= wide) continue
    any = true
    const along = Math.max(0, Math.min(len, (s.x - ax) * ux + (s.y - ay) * uy))
    const [px, py] = [ax + ux * along, ay + uy * along]
    const n = Math.hypot(s.x - px, s.y - py)
    const [nx, ny] = n < 0.01 ? [-uy, ux] : [(s.x - px) / n, (s.y - py) / n]
    s.gx = px + nx * (wide + 1) - s.x
    s.gy = py + ny * (wide + 1) - s.y
  }
  return any
}

/** A tap at (x, y): they scatter into a ring. */
export function scatter(specks: Speck[], x: number, y: number): boolean {
  let any = false
  specks.forEach((s, i) => {
    let ux = s.x + s.dx - x
    let uy = s.y + s.dy - y
    const d = Math.hypot(ux, uy)
    if (d >= RING) return
    any = true
    // One exactly under the finger has no way to go but its own.
    if (d < 0.01) {
      ux = Math.cos(i)
      uy = Math.sin(i)
    }
    const l = Math.hypot(ux, uy)
    // The nearest go furthest, but all of them stay behind the ring's edge in order.
    shove(s, ux / l, uy / l, (RING - d) * 0.8)
  })
  return any
}

/** One step; false once every speck is home. */
export function step(specks: Speck[], dt: number): boolean {
  const h = Math.min(Math.max(dt, 0), 0.033)
  const follow = 1 - Math.exp(-10 * h)
  // Down to a twentieth in `CLOSE_S`.
  const close = Math.exp((-3 * h) / CLOSE_S)
  let moving = false
  for (const s of specks) {
    if (!s.dx && !s.dy && !s.gx && !s.gy) continue
    s.gx *= close
    s.gy *= close
    s.dx += (s.gx - s.dx) * follow
    s.dy += (s.gy - s.dy) * follow
    if (Math.abs(s.dx) + Math.abs(s.dy) + Math.abs(s.gx) + Math.abs(s.gy) < 0.15) s.dx = s.dy = s.gx = s.gy = 0
    else moving = true
  }
  return moving
}
