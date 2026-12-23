/**
 * Skipping stones in the big pond (UX "Ném thia lia"; architecture §9). A toy,
 * not a game: no ticket, no score but your own record. Pure, for `skip.test.ts`.
 *
 * Distances are px along the water in the direction of the throw. Each bounce
 * keeps 70% of the stone's speed across the water and a little over half its
 * speed up, so the hops get shorter and flatter until it is too slow to skip,
 * and sinks. A throw that hits the water too steeply sinks at once.
 */

export const GRAVITY = 900
/** Released this high above the water, px. */
export const RELEASE_H = 14
/** Speed kept across the water at each bounce. */
export const KEEP = 0.7
/** Share of the downward speed that comes back up. */
export const REBOUND = 0.55
/** Slower than this across the water, it sinks. */
export const SINK_SPEED = 140
/** Steeper than this at the water, it sinks. */
export const SINK_ANGLE = (22 * Math.PI) / 180
/** A throw is never faster than this, however hard the flick. */
export const MAX_SPEED = 1500

export interface Bounce {
  /** px along the water from where it was thrown. */
  s: number
  /** Seconds after the throw. */
  t: number
}

export interface Throw {
  /** Every touch of the water that bounced. */
  bounces: Bounce[]
  /** Where and when it went under. */
  sink: Bounce
}

/**
 * A stone thrown at `speed` px/s across the water, `down` radians below level
 * (a flick aimed into the water is steep; along it, flat).
 */
export function skip(speed: number, down: number): Throw {
  let v = Math.min(MAX_SPEED, Math.max(0, speed))
  let vz = v * Math.tan(Math.max(0, down))
  // Down to the water from the hand.
  let t = (vz + Math.sqrt(vz * vz + 2 * GRAVITY * RELEASE_H)) / GRAVITY
  let s = v * t
  vz += GRAVITY * t
  const bounces: Bounce[] = []
  for (let i = 0; i < 60; i++) {
    const steep = Math.atan2(vz, v) > SINK_ANGLE
    if (v < SINK_SPEED || steep) break
    bounces.push({ s, t })
    v *= KEEP
    vz *= REBOUND
    const air = (2 * vz) / GRAVITY
    t += air
    s += v * air
  }
  return { bounces, sink: { s, t } }
}

/** How fast and how steep a flick of the pointer throws: px/s on screen, and its upward share. */
export function fromFlick(vx: number, vy: number): { speed: number; down: number } {
  const speed = Math.hypot(vx, vy)
  // Up the screen is away across the water. Straight up is flat; the more it
  // runs sideways, the flatter still; a flick down the screen goes into it.
  const away = -vy / (speed || 1)
  const down = away >= 0 ? 0.02 + 0.06 * (1 - Math.abs(vx) / (speed || 1)) * away : 0.6
  return { speed, down }
}
