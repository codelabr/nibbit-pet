/**
 * Where a ball goes through the water, for `pool.ts`: a hole in it as wide as
 * the ball is there. The water lies as we see it, `slant` px down the screen
 * for every px towards us, and we look straight at the ball, so the hole is a
 * circle on the water and an oval on the screen, a little nearer to us the
 * higher the ball stands.
 *
 * Pure. Px; the ball is at (x, up, z) from a place on the water, z towards us.
 */

/** As many as are worth drawing. */
export const HOLES = 14

export interface Hole {
  /** The middle of it on the water, across and towards us, and half its width; 0: the ball is over the water or under it. */
  x: number
  z: number
  wide: number
  /** The ball's twin in the water: how far down the screen from the place it is asked from, and how big it is. */
  under: number
  r: number
  eye: boolean
}

export function holeOf(x: number, up: number, z: number, r: number, slant: number, eye = false): Hole {
  const all = 1 + slant * slant
  // Of all the places on the water, the one nearest to its middle...
  const at = (z - slant * up) / all
  // ...and how far off that still is.
  const off = up * up + z * z - all * at * at
  const wide = Math.sqrt(Math.max(0, r * r - off))
  // As far under the water that it stands on as it is over it.
  const over = up + slant * z
  return { x, z: at, wide, under: slant * z + over, r, eye }
}
