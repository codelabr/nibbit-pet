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
 * drawn across it drags it a little way, and the tether brings it back over a
 * few seconds. It is a spring on an offset, with the water's drag, nothing
 * more. Offsets are on the water's own plane, seen from above; whoever draws
 * it flattens y. `dip` is how far it is pressed under, by a tap.
 */
export interface Tether {
  dx: number
  dy: number
  vx: number
  vy: number
  dip: number
  dipV: number
}

export const tether = (): Tether => ({ dx: 0, dy: 0, vx: 0, vy: 0, dip: 0, dipV: 0 })

/** How much of a hand's speed the water passes on to a leaf it goes straight over. */
const CARRY = 0.13

/** A hand going over: `reach` is 1 through the middle, 0 out of reach. */
export function push(leaf: Tether, vx: number, vy: number, reach: number) {
  if (reach <= 0) return
  const speed = Math.hypot(vx, vy)
  const k = (Math.min(speed, MAX_SPEED) / Math.max(speed, 1)) * CARRY
  // Towards the water's speed, never past it: ten samples of one stroke must
  // not push ten times as hard as one.
  const f = Math.min(1, reach) * 0.5
  leaf.vx += (vx * k - leaf.vx) * f
  leaf.vy += (vy * k - leaf.vy) * f
}

/** One step. `slack` is how far the stalk lets it go, px: half the leaf. */
export function drift(leaf: Tether, dt: number, slack: number) {
  const h = Math.min(Math.max(dt, 0), 0.033)
  // Slower than any stem, and with the water's drag it does not swing back
  // past its place: it is brought home, not bounced.
  const k = 2.6
  const c = 2.9
  leaf.vx += (-k * leaf.dx - c * leaf.vx) * h
  leaf.vy += (-k * leaf.dy - c * leaf.vy) * h
  leaf.dx += leaf.vx * h
  leaf.dy += leaf.vy * h
  const r = Math.hypot(leaf.dx, leaf.dy)
  if (r > slack) {
    leaf.dx *= slack / r
    leaf.dy *= slack / r
    // The tether is taut: whatever was pulling it further is gone.
    const out = (leaf.vx * leaf.dx + leaf.vy * leaf.dy) / slack
    if (out > 0) {
      leaf.vx -= (out * leaf.dx) / slack
      leaf.vy -= (out * leaf.dy) / slack
    }
  }
  // Bobbing up again is the water's own spring, quicker.
  leaf.dipV += (-60 * leaf.dip - 5 * leaf.dipV) * h
  leaf.dip += leaf.dipV * h
}

/** Whether it is back in its place, near enough that nobody could tell. */
export const settled = (t: Tether) =>
  Math.abs(t.dx) + Math.abs(t.dy) + Math.abs(t.dip) < 0.1 && Math.abs(t.vx) + Math.abs(t.vy) + Math.abs(t.dipV) < 0.5
