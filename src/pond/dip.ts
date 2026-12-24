/**
 * What the frog does in the big pond when it is clicked (24/12/2026): it
 * starts, leaps off its leaf into the water, is gone for a moment, comes up
 * well clear of the leaf to see who that was, and leaps back onto it. Only a
 * click: nobody picks it up in here.
 *
 * Both leaps are thrown: across at one speed, up and down with one gravity,
 * and the frog pitched the way it is going, about its middle. In the water it
 * goes on with the speed it had, so it comes up further out than it went in.
 *
 * The whole of it as a line in time, for `home.ts` to put a frog on. Pure.
 */

export type DipPhase = 'start' | 'leap' | 'under' | 'peep' | 'gather' | 'climb' | 'shake' | 'done'

/** Seconds each takes. */
export const DIP: Record<Exclude<DipPhase, 'done'>, number> = {
  start: 0.42,
  leap: 0.58,
  under: 1.05,
  peep: 1.6,
  gather: 0.3,
  climb: 0.62,
  shake: 0.85,
}
const ORDER = Object.keys(DIP) as (keyof typeof DIP)[]
export const DIP_S = ORDER.reduce((n, k) => n + DIP[k], 0)

/** How far down it is, in frogs: head out, only the eyes out, drawn down to jump, and nothing out at all. */
const FLOATS = 0.42
const EYES = 0.76
const LOW = 0.7
const GONE = 1.85
/** Where it comes up, against where it went in. */
export const OUT = 1.28
/** How far it is pitched when it goes in, and when it comes out, radians. */
const IN = 1.15
const RISE = 0.85

export interface Dip {
  phase: DipPhase
  /** 0 to 1 through the phase. */
  u: number
  /** From the leaf (0) to where it goes into the water (1) and on to where it comes up (`OUT`). */
  over: number
  /** How far off the ground it is, in frogs: below nought, it is under the water by so much. */
  up: number
  /** How far it is tipped over, head first the way it goes off its leaf, radians. */
  tip: number
  /** Which way it is turned, 1 to the water, -1 back to its leaf. */
  face: number
  /** How far it is squashed: more than nought low and wide, less long and thin. */
  squash: number
}

const smooth = (u: number) => {
  const v = Math.min(1, Math.max(0, u))
  return v * v * (3 - 2 * v)
}
const between = (u: number, a: number, b: number) => smooth((u - a) / (b - a))

export function dipAt(t: number): Dip {
  let at = Math.max(0, t)
  let phase: DipPhase = 'done'
  for (const k of ORDER) {
    if (at < DIP[k]) {
      phase = k
      break
    }
    at -= DIP[k]
  }
  const u = phase === 'done' ? 1 : at / DIP[phase]
  const all = { phase, u, over: 0, up: 0, tip: 0, face: 0, squash: 0 }
  switch (phase) {
    // Round to the water, and down on its haunches.
    case 'start':
      return { ...all, face: between(u, 0.1, 0.8), squash: 0.24 * between(u, 0.25, 0.95) }
    // Up and over, nose up and then nose down, and in with its head first.
    case 'leap':
      return {
        ...all,
        over: u,
        up: 3 * u * (1 - u),
        tip: -0.42 * between(u, 0, 0.16) + (0.42 + IN) * between(u, 0.16, 1),
        face: 1,
        squash: 0.24 - 0.32 * between(u, 0, 0.2) + 0.08 * between(u, 0.5, 1),
      }
    // On down with the speed it had. Nobody sees it turn round and come up.
    case 'under': {
      const down = Math.min(1, u / 0.42)
      return {
        ...all,
        over: 1 + (OUT - 1) * (1 - (1 - Math.min(1, u / 0.6)) ** 2),
        up: -GONE * down * (2 - down) + (GONE - 1.2) * between(u, 0.6, 1),
        tip: IN * (1 - between(u, 0.42, 0.62)),
        face: 1 - between(u, 0.42, 0.66),
      }
    }
    // Its eyes first, to see whether it is safe; then its head, laughing.
    case 'peep':
      return { ...all, over: OUT, up: -1.2 + (1.2 - EYES) * between(u, 0, 0.16) + (EYES - FLOATS) * between(u, 0.36, 0.52) }
    // Round to its leaf, and down in the water to push off.
    case 'gather':
      return { ...all, over: OUT, up: -FLOATS - (LOW - FLOATS) * between(u, 0.2, 1), face: -between(u, 0, 0.8), tip: 0.3 * between(u, 0.5, 1) }
    // Out of it nose up, over the edge, and down onto its feet.
    case 'climb':
      return {
        ...all,
        over: OUT * (1 - u),
        up: -LOW * (1 - u) + 3.7 * u * (1 - u),
        tip: 0.3 + (RISE - 0.3) * between(u, 0, 0.18) - (RISE + 0.12) * between(u, 0.18, 0.72) + 0.12 * between(u, 0.72, 1),
        face: -1,
        squash: -0.08 * between(u, 0, 0.2) + 0.08 * between(u, 0.55, 1),
      }
    // The landing goes down into its legs and up again; then it turns to you, and shakes.
    case 'shake':
      return { ...all, face: -1 + between(u, 0.22, 0.55), squash: 0.27 * Math.exp(-7 * u) * Math.sin(17 * u) }
    default:
      return all
  }
}
