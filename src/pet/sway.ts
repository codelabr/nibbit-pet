/**
 * How each part of a plant answers the wind (architecture §"Gió", "Từng phần
 * đáp lại"). What makes it look like a plant and not a metronome is that the
 * parts answer **differently**:
 *
 * - the **stem** bends from the root up, its tip going furthest. It is an
 *   angular spring whose frequency falls with height, so a tall stem sways
 *   slow and wide, a short one quick and narrow, and no two are in step;
 * - the **head** — bud, bloom, pod, a standing leaf's bowl — is a second
 *   spring hung on the tip, pushed by the tip's acceleration. That is inertia:
 *   it arrives half a beat late, overshoots when the stem stops, and rocks a
 *   few times as it settles. A wide bloom is slower than a bud;
 * - a **standing leaf** catches the wind like a sail, most in the clump, and
 *   past a threshold it **flips** a little, showing its darker underside;
 * - a **pod** is heaviest and moves least; a dry one already bows, and only nods.
 *
 * Floating leaves have no spring: they ride the water (`floating`).
 *
 * Integrated semi-implicitly with `dt` clamped to 33ms, like the frog's own
 * physics, so a backgrounded tab cannot hand back a second-long step and
 * throw a lotus into orbit.
 */

export type Body = 'leaf' | 'bloom' | 'bud' | 'pod' | 'dry'

/** How much of the wind each head catches. */
export const CATCH: Record<Body, number> = { leaf: 1.5, bloom: 1, bud: 0.7, pod: 0.45, dry: 0.3 }

/** The head's own spring against the stem's, by how heavy and wide it is. */
const HEAD: Record<Body, { rate: number; inertia: number }> = {
  leaf: { rate: 1.05, inertia: 0.55 },
  bloom: { rate: 0.85, inertia: 0.6 },
  bud: { rate: 1.25, inertia: 0.4 },
  pod: { rate: 0.7, inertia: 0.35 },
  // A dry pod is already bowed over: its stem hardly moves and the head nods.
  dry: { rate: 0.75, inertia: 0.9 },
}

/** Past this lean a standing leaf starts to show its underside. */
export const FLIP_FROM = 0.07

export const MAX_DT = 0.033

export interface Sway {
  body: Body
  /** The stem's lean at its tip, radians, + leaning right. */
  bend: number
  bendV: number
  /** The head's angle relative to the stem's tip. */
  head: number
  headV: number
  /** A standing leaf turned over, 0..1. */
  flip: number
  /** Natural angular frequencies, rad/s. */
  readonly w: number
  readonly wh: number
}

const ZETA = 0.16
const ZETA_HEAD = 0.2

/**
 * A plant's springs. `height` is the stem's height on screen in pixels,
 * which is what decides how fast it sways: frequency goes as 1/√height, the
 * way a pendulum's does, kept between half a cycle and 1.6 cycles a second.
 * `jitter` (0..1, from the clump's seed) moves it a little more, so two
 * plants of one height still drift out of step.
 */
export function swayOf(body: Body, height: number, jitter = 0.5): Sway {
  const hz = Math.min(1.6, Math.max(0.5, 1.05 * Math.sqrt(40 / Math.max(height, 4)))) * (0.9 + 0.2 * jitter)
  const w = 2 * Math.PI * hz * (body === 'pod' ? 0.8 : 1)
  return { body, bend: 0, bendV: 0, head: 0, headV: 0, flip: 0, w, wh: w * HEAD[body].rate * 1.6 }
}

/**
 * One step. `wind` is the field's value at the plant (see `wind.ts`); `push`
 * is a kick to the stem's angular speed from a hand passing (`touch.ts`), in
 * rad/s, added to the wind rather than replacing it, so brushing a plant on a
 * windy day is still a plant in the wind. `water` is how far the water it
 * stands in leans the stem (`swell.ts`): every body alike, since it takes hold
 * of the stem and not of what is on top.
 */
export function step(s: Sway, wind: number, dt: number, push = 0, water = 0) {
  const h = Math.min(Math.max(dt, 0), MAX_DT)
  if (h === 0) return
  const target = CATCH[s.body] * wind
  const stemCatch = s.body === 'dry' ? 0.35 : 1
  const accel = s.w * s.w * (stemCatch * target + water - s.bend) - 2 * ZETA * s.w * s.bendV
  s.bendV += accel * h + push
  s.bend += s.bendV * h
  // The head is dragged by the tip: when the tip accelerates one way, the
  // head lags the other. It also catches some wind of its own, which is what
  // lets a dry pod nod while its stem stays put.
  const own = s.body === 'dry' ? target * 0.6 : 0
  const ha = s.wh * s.wh * (own - s.head) - 2 * ZETA_HEAD * s.wh * s.headV - HEAD[s.body].inertia * accel
  s.headV += ha * h
  s.head += s.headV * h
  if (s.body === 'leaf') {
    const lean = Math.abs(s.bend + s.head)
    const f = Math.min(1, Math.max(0, (lean - FLIP_FROM) / (FLIP_FROM * 0.8)))
    const goal = f * f * (3 - 2 * f)
    // Turns over quickly and settles back slower, the way a leaf is caught
    // by a gust and then lets go.
    s.flip += (goal - s.flip) * Math.min(1, h * (goal > s.flip ? 9 : 3))
  }
}

/** How far the head is from upright, all told. */
export const lean = (s: Sway) => s.bend + s.head

/** Stops it dead: a plant that has just grown is not already swinging. */
export function still(s: Sway) {
  s.bend = s.bendV = s.head = s.headV = s.flip = 0
}

/**
 * A floating leaf: no spring, it lies on the water. It rides the ripple at the
 * place it lies (`water`, the surface's height there) and in a strong wind its
 * windward rim lifts, by up to about 6°.
 */
export function floating(wind: number, water: number): { bob: number; lift: number } {
  const over = Math.max(0, Math.abs(wind) - 0.03)
  return { bob: water, lift: Math.sign(wind) * Math.min(0.1, over * 1.2) }
}
