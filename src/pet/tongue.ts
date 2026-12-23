/**
 * The tongue, as a shape and a timetable. No three.js here: `model.ts` lays a
 * skin over what this returns, and the tests can ask it questions.
 *
 * It was a cylinder on a hinge, and it looked like one: a drumstick pushed out
 * of the frog's forehead. A tongue is a wet strap thrown by its tip. It leaves
 * along the floor of the mouth, bends towards what it was thrown at, and comes
 * home slack — sagging and rippling, because the pull is all at the root.
 */

export interface P2 {
  x: number
  y: number
}

/** Seconds: turning to the fly with its mouth opening, out, stuck to it, and home. */
export const AIM = 0.17
export const OUT = 0.085
export const STICK = 0.05
export const BACK = 0.27

export interface TongueState {
  /** How much of the way to the target is out, 0..1. */
  out: number
  /** How slack: 0 thrown taut, 1 hanging. */
  slack: number
  /** The mouth, 0 shut to 1 wide. */
  gape: number
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (v: number) => v * v * (3 - 2 * v)

/** Where a strike has got to, `t` seconds after it began to aim. */
export function tongueAt(t: number): TongueState {
  if (t < AIM) return { out: 0, slack: 0, gape: 0.75 * smooth(clamp01(t / AIM)) }
  const flying = t - AIM
  if (flying < OUT) {
    // Off like a shot and slowing as it runs out of tongue.
    const u = flying / OUT
    return { out: 1 - (1 - u) ** 2, slack: 0, gape: 0.75 + 0.25 * u }
  }
  if (flying < OUT + STICK) return { out: 1, slack: 0, gape: 1 }
  // Home: pulled gently, then snatched. The mouth waits for the last of it.
  const u = clamp01((flying - OUT - STICK) / BACK)
  return {
    out: 1 - u ** 1.7,
    slack: smooth(clamp01(u / 0.45)),
    gape: 1 - 0.7 * smooth(clamp01((u - 0.72) / 0.28)),
  }
}

/** The whole of it, aiming included. */
export const STRIKE = AIM + OUT + STICK + BACK

/**
 * A point on the tongue, `u` of the way from the back of the mouth to the
 * target. All in the frog's own units, y up.
 *
 * `forward` is +1 or -1, the way the frog faces: whatever the target, the first
 * stretch runs straight out over the lip, or the tongue leaves through a cheek.
 */
export function tonguePoint(
  from: P2,
  to: P2,
  forward: number,
  slack: number,
  ripple: number,
  u: number,
): P2 {
  const reach = Math.hypot(to.x - from.x, to.y - from.y)
  const lip = Math.max(0.24, reach * 0.4)
  const v = 1 - u
  const c1 = { x: from.x + forward * lip, y: from.y - 0.02 - 0.16 * slack * reach }
  const c2 = {
    x: from.x + (to.x - from.x) * 0.78 + forward * 0.12 * reach * (1 - 0.6 * slack),
    y: from.y + (to.y - from.y) * 0.62 - 0.34 * slack * reach,
  }
  const x = v ** 3 * from.x + 3 * v * v * u * c1.x + 3 * v * u * u * c2.x + u ** 3 * to.x
  const y = v ** 3 * from.y + 3 * v * v * u * c1.y + 3 * v * u * u * c2.y + u ** 3 * to.y
  // The ripple runs from root to tip and is nothing at the mouth, which holds it.
  const wave = 0.055 * slack * Math.min(1, reach) * Math.sin(Math.PI * clamp01(u * 1.15)) * Math.sin(u * 8.5 - ripple)
  const nx = -(to.y - from.y) / (reach || 1)
  const ny = (to.x - from.x) / (reach || 1)
  return { x: x + nx * wave, y: y + ny * wave }
}

/** Half the width of the strap, and of the pad on the end of it. */
const STRAP = 0.046
export const PAD = 0.082
const ROOT = 0.066

/** One ring of the skin: where it is, how wide, and how far its normals lean to the tip. */
export interface Ring extends P2 {
  r: number
  lean: number
}

export const RINGS = 28
/** Of which, this many go round the pad: it is the only part with a tight curve. */
const PAD_RINGS = 11
/** The ring round the middle of the pad. */
export const TIP_RING = RINGS - PAD_RINGS + (PAD_RINGS - 1) / 2

/** The visible tongue, root to tip, as `RINGS` rings written into `into`. */
export function tongueRings(
  into: Ring[],
  from: P2,
  to: P2,
  forward: number,
  state: TongueState,
  ripple: number,
) {
  // By arc length, or the rings bunch up where the curve is slow.
  const STEPS = 48
  const xs: number[] = []
  const ys: number[] = []
  const at: number[] = []
  for (let i = 0; i <= STEPS; i += 1) {
    const p = tonguePoint(from, to, forward, state.slack, ripple, (state.out * i) / STEPS)
    xs.push(p.x)
    ys.push(p.y)
    at.push(i === 0 ? 0 : at[i - 1] + Math.hypot(p.x - xs[i - 1], p.y - ys[i - 1]))
  }
  const length = at[STEPS]
  const pad = Math.min(PAD, length * 0.5)
  let k = 1
  for (let i = 0; i < RINGS; i += 1) {
    const straps = RINGS - PAD_RINGS
    // Even steps along the strap, then even angles round the pad.
    const angle = i < straps ? 0 : (Math.PI * (i - straps)) / (PAD_RINGS - 1)
    const s =
      i < straps ? ((length - 2 * pad) * i) / straps : length - pad - pad * Math.cos(angle)
    while (k < STEPS && at[k] < s) k += 1
    const span = at[k] - at[k - 1]
    const f = span > 0 ? clamp01((s - at[k - 1]) / span) : 0
    const ring = into[i]
    ring.x = xs[k - 1] + (xs[k] - xs[k - 1]) * f
    ring.y = ys[k - 1] + (ys[k] - ys[k - 1]) * f
    // Thick where it is held, thin when it is stretched.
    const strap = (STRAP + (ROOT - STRAP) * Math.max(0, 1 - s / 0.45)) * (1 - 0.12 * Math.min(1, length / 2))
    const round = pad * Math.sin(angle)
    const behind = angle < Math.PI / 2
    // Rounded off at the back too: a cut end, sitting in an open mouth, is a hose.
    const held = Math.min(strap, pad) * Math.sqrt(clamp01(s / 0.07))
    ring.r = i < straps ? held : behind ? Math.max(round, Math.min(strap, pad)) : round
    // Only the front half leans. Leaning back as well put a ring of ink round
    // the neck of the pad, and a ball on a stick is what this stopped being.
    ring.lean = behind ? 0 : -Math.cos(angle)
  }
}
