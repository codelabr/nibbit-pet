/**
 * The pointer as a hand passing through the pond (architecture §"Chạm"). A
 * plant answers a hand with the same body it answers the wind with, so this
 * is not a second animation system: it is one more force into `sway.ts`'s
 * springs. Nothing can be moved, lifted or rearranged — where a clump stands
 * is where it was sown, and a pond that cannot be spoiled needs no undo.
 *
 * Pure. The overlay hears the pointer about 30 times a second (`cursor`, from
 * `desktop.rs`, the stream the frog's head already follows); each pair of
 * samples is a short stroke, and everything here is a function of strokes.
 */

export interface Sample {
  x: number
  y: number
  /** Seconds. */
  t: number
}

/** How close a stroke must pass to a plant's tip or head to brush it, px. */
export const REACH = 24

/** A hand faster than this pushes no harder: a flick is not a hurricane. */
export const MAX_SPEED = 1500

/** The kick a full-speed stroke straight through a head gives its stem, rad/s. */
const KICK = 1.4

/** How near the pointer must come to the corner pond for it to count as looking at it, px. */
export const NEAR = 150

/** Distance from p to the segment ab. */
export function toSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const f = len2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
  return Math.hypot(px - (ax + f * dx), py - (ay + f * dy))
}

/**
 * The push a stroke from `a` to `b` gives a plant whose head is at (x, y), in
 * rad/s on its stem, + to the right. In the direction the hand went, scaled by
 * how fast it went and fading to nothing at `REACH`. A hand resting on a
 * plant does nothing: it is the passing that brushes.
 */
export function brush(a: Sample, b: Sample, x: number, y: number): number {
  const dt = b.t - a.t
  // A gap this long is not a stroke, it is the pointer coming back.
  if (dt <= 0 || dt > 0.25) return 0
  const d = toSegment(x, y, a.x, a.y, b.x, b.y)
  if (d >= REACH) return 0
  const vx = (b.x - a.x) / dt
  const vy = (b.y - a.y) / dt
  const speed = Math.hypot(vx, vy)
  if (speed < 20) return 0
  const pace = Math.min(speed, MAX_SPEED) / MAX_SPEED
  // Only the sideways part of the stroke bends a stem; a hand coming straight
  // down onto a flower still moves it a little, the way a tap would.
  const side = Math.abs(vx) / speed
  const fall = 1 - d / REACH
  return Math.sign(vx || 1) * KICK * pace * (0.35 + 0.65 * side) * fall * fall
}

/** Is the pointer within `NEAR` of a box (the corner pond's)? */
export function near(x: number, y: number, box: { left: number; top: number; right: number; bottom: number }): boolean {
  const dx = Math.max(box.left - x, 0, x - box.right)
  const dy = Math.max(box.top - y, 0, y - box.bottom)
  return Math.hypot(dx, dy) <= NEAR
}

/**
 * A floating leaf on its stalk, which is a tether under the water: a hand
 * drawn across it drags it a little way, and the tether brings it back. It
 * is a spring on an offset, with the water's drag, nothing more.
 */
export interface Tether {
  dx: number
  dy: number
  vx: number
  vy: number
}

export const tether = (): Tether => ({ dx: 0, dy: 0, vx: 0, vy: 0 })

/** How far a leaf can be dragged from where it grows, px. */
export const SLACK = 10

export function drift(leaf: Tether, dt: number, hand?: { vx: number; vy: number; reach: number }) {
  const h = Math.min(Math.max(dt, 0), 0.033)
  if (hand && hand.reach > 0) {
    // The water takes some of the hand's speed along with it.
    leaf.vx += (hand.vx * 0.04 - leaf.vx) * hand.reach * 0.5
    leaf.vy += (hand.vy * 0.04 - leaf.vy) * hand.reach * 0.5
  }
  const k = 9
  const c = 3.2
  leaf.vx += (-k * leaf.dx - c * leaf.vx) * h
  leaf.vy += (-k * leaf.dy - c * leaf.vy) * h
  leaf.dx += leaf.vx * h
  leaf.dy += leaf.vy * h
  const r = Math.hypot(leaf.dx, leaf.dy)
  if (r > SLACK) {
    leaf.dx *= SLACK / r
    leaf.dy *= SLACK / r
    // The tether is taut: whatever was pulling it further is gone.
    const out = (leaf.vx * leaf.dx + leaf.vy * leaf.dy) / SLACK
    if (out > 0) {
      leaf.vx -= (out * leaf.dx) / SLACK
      leaf.vy -= (out * leaf.dy) / SLACK
    }
  }
}

/**
 * Whether a stroke leaves a wake on the water: fast enough, and low enough to
 * be on the water (`waterY` and below, in screen pixels with y down). One ring
 * at most every `WAKE_EVERY` seconds, or a slow circling hand would boil the pond.
 */
export const WAKE_EVERY = 0.35

export function wake(a: Sample, b: Sample, waterY: number, lastWake: number): { x: number; y: number } | null {
  const dt = b.t - a.t
  if (dt <= 0 || dt > 0.25 || b.t - lastWake < WAKE_EVERY) return null
  if (b.y < waterY) return null
  const speed = Math.hypot(b.x - a.x, b.y - a.y) / dt
  return speed > 400 ? { x: b.x, y: b.y } : null
}
