import { SLANT } from './hand.ts'
import type { Round } from './log.ts'

/**
 * Going somewhere over the water without going through what stands in it: the
 * way on is bent round whatever is near and ahead, to the side it was already
 * passing on, and whoever is too near is let out of it. Pure. Px on the screen;
 * across the water counts more than up it, by as flat as it is seen.
 */
export function steer(x: number, y: number, wx: number, wy: number, r: number, round: readonly Round[], shy = 40): [number, number] {
  let [vx, vy] = [wx, wy / SLANT]
  const pace = Math.hypot(vx, vy)
  for (const o of round) {
    const dx = x - o.x
    const dy = (y - o.y) / SLANT
    const far = Math.hypot(dx, dy) || 1e-3
    const touch = o.r + r
    if (far > touch + shy) continue
    const [nx, ny] = [dx / far, dy / far]
    const k = Math.min(1, (touch + shy - far) / shy)
    const into = -(vx * nx + vy * ny)
    if (into > 0) {
      // What it had of speed that way it has along the edge of it instead.
      const along = -vx * ny + vy * nx
      const side = along < 0 ? -1 : 1
      vx += k * into * (nx - side * ny)
      vy += k * into * (ny + side * nx)
    }
    if (far < touch) {
      const out = Math.max(pace, 6) * Math.min(1.5, (4 * (touch - far)) / touch + 0.2)
      vx += nx * out
      vy += ny * out
    }
  }
  const now = Math.hypot(vx, vy)
  const most = Math.max(pace, 6) * 1.5
  const k = now > most ? most / now : 1
  return [vx * k, vy * k * SLANT]
}

/** How far from the nearest of them that is, on the water; less than nothing: in it. */
export const clearOf = (x: number, y: number, round: readonly Round[]) => Math.min(Infinity, ...round.map((o) => Math.hypot(x - o.x, (y - o.y) / SLANT) - o.r))
