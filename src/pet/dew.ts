/**
 * Water on a leaf: the morning's dew, and rain (architecture §"Sương và mưa
 * trên lá"). A small simulation in the leaf's own coordinates — (u, v) in
 * pixels across the leaf's surface, the frog's seat at the origin — with no
 * clock and no three.js, so it runs in a Node test like the frog's physics.
 *
 * What makes it water and not beads on a tray:
 * - **Still is the normal state.** Real dew clings until the leaf tips far
 *   enough. Each drop has a slope it holds against, lower for a bigger drop;
 *   below it the drop is `stuck` and costs nothing. A leaf bobbing gently does
 *   not set the dew wandering.
 * - **It runs downhill to the frog.** Landing presses a cup into the leaf with
 *   its bottom under the frog's feet, so every drop that moves runs *towards*
 *   the frog — and stops at its feet (`blocked`) rather than through them.
 * - **Drops merge**, keeping their volume and their momentum, so a drop that
 *   rolls through others grows on the way, as it does outside.
 * - **A kick flings** the small ones at the rim first — they hold on least —
 *   and a drop that leaves the leaf lands in the water as a ring.
 */

import { stream } from './wind.ts'

export interface Bead {
  u: number
  v: number
  vu: number
  vv: number
  /** Volume, in cubic pixels of a sort: the radius is its cube root. */
  vol: number
  stuck: boolean
  /** Thrown clear of the leaf: height above the surface and its speed. */
  z?: number
  vz?: number
}

export interface Surface {
  /** On the leaf: inside its disc and not in the notch. */
  inside(u: number, v: number): boolean
  /** The surface's height here, in pixels, + up. */
  height(u: number, v: number): number
  /** Where the frog's feet are: water does not run through a frog. */
  blocked(u: number, v: number): boolean
}

export type DewEvent =
  | { kind: 'merge'; u: number; v: number }
  | { kind: 'fling'; u: number; v: number }
  | { kind: 'splash'; u: number; v: number; size: number }

export const radius = (b: Bead) => Math.cbrt(b.vol)

/** Downhill pull, px/s² per unit of slope. */
const G = 2200
/** Rolling friction, 1/s: a drop on a leaf slides, it does not skate. */
const DRAG = 2.4
/** A drop of radius 2 holds against this slope; a bigger one less, a smaller one more. */
const HOLD = 0.05
/** Faster than this off the rim and it flies rather than dribbles, px/s. */
const FLING = 55
/** How hard the surface tilts it back into the air when it does, as a share of its speed. */
const LOFT = 0.35
const FALL = 900

/** The cap on drops a leaf carries, so beads.ts can draw them in one instanced mesh. */
export const MAX_BEADS = 48

// ── The home leaf ───────────────────────────────────────────────────────────

/** The lily pad's notch, as `leafShape()` in pad.ts cuts it. */
const OPEN = -Math.PI / 2 + 0.38
const NOTCH = 0.24
/** The frog's feet, around the leaf's centre, px. */
export const FEET = 13

export interface PadState {
  /** The leaf's radius, px (`PAD_R`). */
  r: number
  /** How deep the cup under the frog is, px: 0 when nothing presses on it. */
  cup: number
  /** The leaf's roll, radians, which tips the whole sheet along u. */
  roll: number
  /** Is the frog standing on it? */
  frog: boolean
}

/** The home leaf as a surface: a disc with its notch, pressed into a cup under the frog. */
export function padSurface(p: PadState): Surface {
  const sigma = p.r * 0.42
  const tilt = Math.tan(p.roll)
  return {
    inside(u, v) {
      const r = Math.hypot(u, v)
      if (r >= p.r) return false
      if (r < 2) return true
      let a = Math.atan2(v, u) - OPEN
      a = Math.atan2(Math.sin(a), Math.cos(a))
      return Math.abs(a) > NOTCH / 2
    },
    height(u, v) {
      return -p.cup * Math.exp(-(u * u + v * v) / (2 * sigma * sigma)) + tilt * u
    },
    blocked(u, v) {
      return p.frog && Math.hypot(u, v) < FEET
    },
  }
}

// ── Laying the morning's dew ────────────────────────────────────────────────

/**
 * The morning's drops: scattered at random but never touching (a Poisson-disk
 * draw), mostly small with a few big ones, and none where the frog sits.
 * `seed` is the pond's seed mixed with the day, as for the weather: opening
 * the pond twice in one morning shows the same leaf, and each morning another.
 */
export function lay(seed: number, s: Surface, r: number, count = 18): Bead[] {
  const rand = stream(seed)
  const out: Bead[] = []
  for (let tries = 0; tries < 600 && out.length < Math.min(count, MAX_BEADS); tries += 1) {
    const size = 1.1 + 2.6 * Math.pow(rand(), 2.2)
    const a = rand() * Math.PI * 2
    const d = r * Math.sqrt(rand())
    const u = d * Math.cos(a)
    const v = d * Math.sin(a)
    if (!s.inside(u, v) || Math.hypot(u, v) < FEET + 8 || Math.hypot(u, v) > r - size - 2) continue
    if (out.some((b) => Math.hypot(b.u - u, b.v - v) < radius(b) + size + 3)) continue
    out.push({ u, v, vu: 0, vv: 0, vol: size * size * size, stuck: true })
  }
  return out
}

/** Rain: a drop lands on the leaf and joins whatever is there. */
export function add(beads: Bead[], u: number, v: number, vol: number) {
  if (beads.length >= MAX_BEADS) {
    // A full leaf: the drop joins the nearest instead of being a 49th.
    let best = beads[0]
    for (const b of beads) if (Math.hypot(b.u - u, b.v - v) < Math.hypot(best.u - u, best.v - v)) best = b
    best.vol += vol
    best.stuck = false
    return
  }
  beads.push({ u, v, vu: 0, vv: 0, vol, stuck: false })
}

/** How much of the dew is left at this hour: all of it until nine, none by eleven. */
export function remaining(hour: number): number {
  return Math.min(1, Math.max(0, (11 - hour) / 2))
}

// ── A step ──────────────────────────────────────────────────────────────────

const slope = (s: Surface, u: number, v: number): [number, number] => {
  const e = 0.5
  return [(s.height(u + e, v) - s.height(u - e, v)) / (2 * e), (s.height(u, v + e) - s.height(u, v - e)) / (2 * e)]
}

/**
 * A kick: the frog pushing off. The leaf is shoved down at the frog and the
 * water on it is thrown outward — hardest at the rim, and hardest for the
 * small drops, which have the least to hold on with. `strength` 0..1.
 */
export function kick(beads: Bead[], strength: number) {
  for (const b of beads) {
    if (b.z !== undefined) continue
    const d = Math.hypot(b.u, b.v) || 1
    const push = (strength * 140 * Math.pow(Math.min(1, d / 80), 2)) / radius(b)
    b.vu += (b.u / d) * push
    b.vv += (b.v / d) * push
    if (push > 2) b.stuck = false
  }
}

/** Is anything moving? When not, the leaf is asleep and `step` need not be called. */
export const awake = (beads: Bead[]) => beads.some((b) => !b.stuck)

/**
 * Moves the water on by `dt` seconds. `shake` is how hard the leaf was just
 * jolted (a landing), 0 for nothing: a jolt has no direction, it only loosens
 * drops that were holding on, so the slope decides where they go — and under
 * a landing frog the slope is a cup. Returns what happened.
 */
export function step(beads: Bead[], s: Surface, dt: number, shake = 0): DewEvent[] {
  const h = Math.min(Math.max(dt, 0), 0.033)
  const events: DewEvent[] = []
  if (h === 0) return events
  for (let i = beads.length - 1; i >= 0; i -= 1) {
    const b = beads[i]
    // In the air: a short arc, and down into the water.
    if (b.z !== undefined) {
      b.vz = (b.vz ?? 0) - FALL * h
      b.z += b.vz * h
      b.u += b.vu * h
      b.v += b.vv * h
      if (b.z <= 0) {
        events.push({ kind: 'splash', u: b.u, v: b.v, size: radius(b) })
        beads.splice(i, 1)
      }
      continue
    }
    const r = radius(b)
    const [gu, gv] = slope(s, b.u, b.v)
    const steep = Math.hypot(gu, gv)
    // A drop holds against a slope; a jolt makes that hold weaker for a moment.
    const hold = ((HOLD * 2) / r) * (1 - Math.min(0.8, shake))
    if (b.stuck) {
      if (steep < hold) continue
      b.stuck = false
    }
    b.vu += -G * gu * h
    b.vv += -G * gv * h
    const keep = Math.exp(-DRAG * h)
    b.vu *= keep
    b.vv *= keep
    const nu = b.u + b.vu * h
    const nv = b.v + b.vv * h
    if (s.blocked(nu, nv)) {
      // It meets the frog's foot and stops against it.
      b.vu = b.vv = 0
      b.stuck = true
      continue
    }
    b.u = nu
    b.v = nv
    if (!s.inside(b.u, b.v)) {
      const speed = Math.hypot(b.vu, b.vv)
      if (speed > FLING) {
        b.z = 0.01
        b.vz = speed * LOFT
        events.push({ kind: 'fling', u: b.u, v: b.v })
      } else {
        events.push({ kind: 'splash', u: b.u, v: b.v, size: r })
        beads.splice(i, 1)
      }
      continue
    }
    // Settles where it stopped, if the slope there will hold it.
    if (Math.hypot(b.vu, b.vv) < 3 && steep < hold) {
      b.vu = b.vv = 0
      b.stuck = true
    }
  }
  // Merging: any two on the leaf that touch become one. Volume is kept, and so
  // is momentum, and the new drop sits at their centre of mass.
  for (let i = 0; i < beads.length; i += 1) {
    const a = beads[i]
    if (a.z !== undefined) continue
    for (let j = beads.length - 1; j > i; j -= 1) {
      const b = beads[j]
      if (b.z !== undefined || (a.stuck && b.stuck)) continue
      if (Math.hypot(a.u - b.u, a.v - b.v) >= radius(a) + radius(b)) continue
      const vol = a.vol + b.vol
      a.u = (a.u * a.vol + b.u * b.vol) / vol
      a.v = (a.v * a.vol + b.v * b.vol) / vol
      a.vu = (a.vu * a.vol + b.vu * b.vol) / vol
      a.vv = (a.vv * a.vol + b.vv * b.vol) / vol
      a.vol = vol
      a.stuck = false
      beads.splice(j, 1)
      events.push({ kind: 'merge', u: a.u, v: a.v })
    }
  }
  return events
}
