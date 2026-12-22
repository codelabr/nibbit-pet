import type { Platform } from './platforms'

/**
 * The springs the frog is made of.
 *
 * Nothing here knows about three.js or about frogs. It is one integrator and a
 * set of numbers, and the numbers are the whole point: elasticity is not a
 * property you switch on, it is a stiffness and a damping that were argued
 * down until the wobble read as flesh rather than as jelly or as wood.
 */

export interface Spring {
  value: number
  velocity: number
}

export const spring = (value: number): Spring => ({ value, velocity: 0 })

/**
 * One step of a damped harmonic oscillator, integrated semi-implicitly.
 *
 * Semi-implicit and not explicit Euler because a stiff spring integrated
 * explicitly gains energy every step and eventually throws the frog off the
 * screen — a bug that only shows up after a minute of idling, which is the
 * worst kind.
 *
 * `dt` is clamped by the caller; a spring this stiff is unstable past about
 * 1/30s and a backgrounded tab hands you a delta measured in seconds.
 */
export function advance(s: Spring, target: number, stiffness: number, damping: number, dt: number) {
  s.velocity += (-stiffness * (s.value - target) - damping * s.velocity) * dt
  s.value += s.velocity * dt
}

/** How hard the world pulls, in CSS pixels per second squared. */
export const GRAVITY = 2900

/** The ground keeps a third of the impact; the walls are springier than dirt. */
export const GROUND_BOUNCE = 0.33
export const WALL_BOUNCE = 0.46

/**
 * Below this, a bounce is a twitch nobody asked for. Without a floor like this
 * the frog buzzes against the ground forever at sub-pixel amplitude, which
 * reads as a rendering fault rather than as physics.
 */
export const REST_SPEED = 90

export interface Body {
  /** CSS pixels from the left edge of the viewport. */
  x: number
  /** CSS pixels above the ground line. Zero means sitting. */
  y: number
  vx: number
  vy: number
  grounded: boolean
}

export interface Bounds {
  left: number
  right: number
  /**
   * The ceiling, which exists purely so the frog cannot be lost.
   *
   * A hard throw with no ceiling sends it a metre above the window: correct
   * physics, wrong product. It comes back a second later, and for that second
   * the pet has simply vanished — which reads as a crash, not as a throw. The
   * room has four walls.
   */
  top: number
}

export interface Landing {
  /** Impact speed, or 0 if it did not land on this step. */
  impact: number
  /** The card it came down on, or null for the floor. */
  on: Platform | null
}

const NO_LANDING: Landing = { impact: 0, on: null }

/**
 * Gravity, the floor, the two walls, the ceiling, and the cards in between.
 *
 * Cards are **one-way**: you land on the top of one only by falling through the
 * plane it occupies, so a frog hopping sideways past a card is not teleported
 * onto it. That is why the previous y matters and a simple `y <= p.y` test
 * would not do — at the top of a hop the frog is above every card on screen.
 *
 * A platform marked `solid` is the exception, and the lily pad is the only one:
 * nothing can be under it, because what is under it is water.
 *
 * Returns the impact speed, because the landing squash has to be proportional
 * to the landing or every drop looks the same weight.
 */
export function integrate(
  body: Body,
  bounds: Bounds,
  bounce: number,
  dt: number,
  platforms: Platform[] = [],
): Landing {
  if (body.grounded) return NO_LANDING
  const wasAt = body.y

  body.vy -= GRAVITY * dt
  body.x += body.vx * dt
  body.y += body.vy * dt

  if (body.y > bounds.top) {
    body.y = bounds.top
    body.vy = -Math.abs(body.vy) * WALL_BOUNCE
  }

  if (body.x < bounds.left) {
    body.x = bounds.left
    body.vx = Math.abs(body.vx) * WALL_BOUNCE
  } else if (body.x > bounds.right) {
    body.x = bounds.right
    body.vx = -Math.abs(body.vx) * WALL_BOUNCE
  }

  // The highest card whose top the frog passed through on the way down.
  let caught: Platform | null = null
  if (body.vy < 0) {
    for (const p of platforms) {
      if (body.x < p.left + PERCH_INSET || body.x > p.right - PERCH_INSET) continue
      // A one-way card has to have been crossed from above this step. A solid
      // floor only has to be above where the frog now is — which is what
      // catches the two cases a leaf kept missing: a hop whose whole arc stays
      // below the surface, and a frog let go of underneath it.
      if (body.y > p.y) continue
      if (!p.solid && wasAt < p.y) continue
      if (p.solid && p.depth !== undefined && wasAt < p.y - p.depth) continue
      if (caught && p.y <= caught.y) continue
      caught = p
    }
  }

  const floor = caught ? caught.y : 0
  if (body.y > floor) return NO_LANDING

  const impact = Math.abs(body.vy)
  body.y = floor
  if (impact * bounce < REST_SPEED) {
    body.vy = 0
    body.vx = 0
    body.grounded = true
  } else {
    body.vy = impact * bounce
    // Skidding: a frog does not keep all its speed through a bounce.
    body.vx *= 0.62
  }
  return { impact, on: caught }
}

/**
 * How far in from a card's edge the frog's centre has to be to land on it.
 *
 * Its haunches are about 45px wide, so this is deliberately less than half
 * that: a frog perched with one leg over the edge is the shot worth having,
 * and paper bends most at the corner.
 */
export const PERCH_INSET = 16
