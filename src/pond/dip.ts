/**
 * What the frog does in the big pond when it is clicked (24/12/2026): it
 * starts, leaps off its leaf into the water, is gone for a moment, comes up
 * beside the leaf to see who that was, and hops back up. Only a click: nobody
 * picks it up in here.
 *
 * The whole of it as a line in time, for `home.ts` to put a frog on. Pure.
 */

export type DipPhase = 'start' | 'leap' | 'under' | 'peep' | 'climb' | 'shake' | 'done'

/** Seconds each takes. */
export const DIP: Record<Exclude<DipPhase, 'done'>, number> = { start: 0.5, leap: 0.62, under: 1.15, peep: 1.5, climb: 0.58, shake: 0.7 }
const ORDER = Object.keys(DIP) as (keyof typeof DIP)[]
export const DIP_S = ORDER.reduce((n, k) => n + DIP[k], 0)

/** How far down it is when only its eyes and mouth are out, and when nothing is, in frogs. */
const FLOATS = 0.42
const GONE = 1.35

export interface Dip {
  phase: DipPhase
  /** 0 to 1 through the phase. */
  u: number
  /** From the leaf (0) to its place in the water beside it (1). */
  over: number
  /** How far off the ground it is, in frogs: below nought, it is under the water by so much. */
  up: number
  /** How far it is tipped over, head first the way it goes, radians. */
  tip: number
  /** Which way it is turned, 1 to the water, -1 back to its leaf. */
  face: number
}

const smooth = (u: number) => u * u * (3 - 2 * u)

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
  const all = { phase, u, over: 0, up: 0, tip: 0, face: 0 }
  switch (phase) {
    // Down on its haunches, already turning.
    case 'start':
      return { ...all, face: 0.8 * smooth(Math.max(0, (u - 0.5) * 2)) }
    // Up and over, and in with its head first.
    case 'leap':
      return { ...all, over: u, up: 2.9 * u * (1 - u), tip: 1.15 * smooth(Math.max(0, (u - 0.25) / 0.75)), face: 0.8 + 0.2 * u }
    // Gone on down with the speed it had, and slowly up.
    case 'under': {
      const down = Math.min(1, u / 0.3)
      const back = smooth(Math.max(0, (u - 0.62) / 0.38))
      return { ...all, over: 1, up: -GONE * down * (2 - down) + (GONE - FLOATS) * back, tip: 1.15 * (1 - smooth(Math.min(1, u / 0.5))), face: 1 - smooth(Math.min(1, u / 0.6)) }
    }
    case 'peep':
      return { ...all, over: 1, up: -FLOATS, face: -0.8 * smooth(Math.max(0, (u - 0.8) / 0.2)) }
    case 'climb':
      return { ...all, over: 1 - smooth(u), up: -FLOATS * (1 - u) + 2.4 * u * (1 - u), face: -0.8 * (1 - smooth(Math.max(0, (u - 0.5) * 2))) }
    default:
      return all
  }
}
