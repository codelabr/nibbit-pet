/**
 * How somebody holds themselves (`figure.ts`), for whatever they are at: the
 * children at play, and two of them years later. Pure but for the joints: a
 * pose is a handful of angles, and where a hand has to be somewhere — on a
 * knee, on the grass, in another hand — the arm is bent until it is there.
 */

import { limb, type Measures, type Pose, reach, sits, stand, towards } from './figure'

const smooth = (u: number) => u * u * (3 - 2 * u)
const mix = (a: number, b: number, u: number) => a + (b - a) * u
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))

/** One stride, from one foot down to the other: `lead` is the leg that goes ahead, `k` how much of a run it is. */
export function stride(p: Pose, u: number, lead: 0 | 1, k: number) {
  const other = lead ? 0 : 1
  const sine = Math.sin(Math.PI * u)
  p.legs[lead] = limb(mix(-0.55, 0.14, smooth(u)) * k + 0.95 * k * sine, 0.02, (0.15 + 1.25 * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (1 - 0.35 * u)) * k)
  p.legs[other] = limb(mix(0.14, -0.55, smooth(u)) * k - 0.12 * k * sine, 0.02, (0.12 + 0.75 * u * u) * k)
  const swing = Math.cos(Math.PI * u)
  p.arms[lead] = limb(0.75 * k * swing, 0.12, 0.3 + 1.05 * k)
  p.arms[other] = limb(-0.75 * k * swing, 0.12, 0.3 + 1.05 * k)
  p.lean = 0.17 * k
  p.twist = (lead ? -1 : 1) * 0.2 * k * -swing
}

/** One step at a walk: a foot is always down, and passes under them as fast as they go. `k`: how much of a step it is, setting off and coming to a stand. */
export function amble(p: Pose, u: number, lead: 0 | 1, k = 1) {
  const other = lead ? 0 : 1
  const wide = 0.36 * k
  p.legs[lead] = limb(mix(-wide, wide, smooth(u)), 0.03, 0.06 + (0.06 + 0.72 * Math.sin(Math.PI * Math.min(1, u * 1.2)) * (1 - 0.3 * u)) * k)
  p.legs[other] = limb(mix(wide, -wide, u), 0.03, 0.06 + (0.04 + 0.16 * u * u) * k)
  const swing = Math.cos(Math.PI * u) * k
  p.arms[lead] = limb(0.36 * swing, 0.08, 0.24)
  p.arms[other] = limb(-0.36 * swing, 0.08, 0.24)
  p.lean = 0.03 * k
  p.twist = (lead ? -1 : 1) * 0.07 * -swing
  p.up = 0.008 * Math.sin(Math.PI * u) * k
}

/** Standing as people do: on one leg more than on the other, and not for ever on the same one. */
function atEase(p: Pose, t: number, id: number) {
  towards(p, stand(), 1)
  const s = (hz: number, by = 0) => Math.sin(t * Math.PI * 2 * hz + by)
  const on = clamp(1.6 * s(0.055, id * 2.1), -1, 1)
  p.roll = 0.035 * on
  p.legs[on > 0 ? 0 : 1] = limb(0.02, 0.03, 0.02)
  p.legs[on > 0 ? 1 : 0] = limb(0.02 + 0.13 * Math.abs(on), 0.05, 0.05 + 0.22 * Math.abs(on))
  p.arms = [limb(0.04 + 0.03 * s(0.21, id), 0.07, 0.2), limb(0.02 - 0.03 * s(0.21, id), 0.07, 0.24)]
  p.bend = 0.02 * s(0.27, id)
  p.look = 0.3 * s(0.09, id * 2)
  p.tilt = 0.04 * s(0.11, id)
}

/** Down on the grass; three ways of it. */
export function sitting(p: Pose, m: Measures, how: number, t: number, id: number) {
  const s = (hz: number, by = 0) => Math.sin(t * Math.PI * 2 * hz + by)
  towards(p, stand(), 1)
  p.look = 0.32 * s(0.07, id)
  p.nod = 0.05 * s(0.11, id)
  if (how === 0) {
    // Knees up, and the arms round them.
    p.legs = [limb(sits(m, 1.95), 0.05, 1.95), limb(sits(m, 1.8), 0.05, 1.8)]
    p.bend = 0.36 + 0.02 * s(0.2)
    p.nod -= 0.24
    reach(p, m, 0, -0.012, 0.135, 0.215)
    reach(p, m, 1, 0.012, 0.115, 0.225)
  } else if (how === 1) {
    // Legs out, leaning back on their hands, a foot going to and fro.
    p.legs = [limb(1.52, 0.09 + 0.05 * s(0.4), 0.04), limb(sits(m, 1.05), 0.1, 1.05)]
    p.bend = -0.24
    p.nod += 0.16
    reach(p, m, 0, 0.13, 0.02, -0.17)
    reach(p, m, 1, 0.13, 0.02, -0.16)
  } else {
    // On their heels, hands in their lap.
    p.legs = [limb(1.42, 0.13, 2.86), limb(1.42, 0.13, 2.86)]
    p.bend = 0.07 + 0.02 * s(0.2)
    reach(p, m, 0, 0.045, 0.125, 0.13)
    reach(p, m, 1, 0.045, 0.125, 0.13)
  }
}

/** What they do where they stand, `t` seconds into it. */
export function doing(p: Pose, m: Measures, act: string, t: number, lasts: number, id: number) {
  atEase(p, t, id)
  const s = (hz: number, by = 0) => Math.sin(t * Math.PI * 2 * hz + by)
  /** Into it and out of it again. */
  const e = smooth(clamp(Math.min(t / 0.5, (lasts - t) / 0.45)))
  switch (act) {
    case 'splash':
    case 'poke': {
      // Down on their heels, an arm across the knees and the other hand in the water, or in the grass.
      const wet = act === 'splash'
      p.legs = [limb(2.02 * e, 0.16, 2.5 * e), limb(1.86 * e, 0.16, 2.44 * e)]
      p.lean = 0.12 * e
      p.roll = 0
      p.bend = 0.42 * e
      p.nod = 0.16 * e
      p.look = 0.12 * s(0.25)
      p.tilt = 0
      const go = wet ? s(1 / 0.62) : s(0.45)
      const [down, out] = wet ? [0.02 + 0.035 * Math.max(0, go), 0.27 + 0.05 * go] : [0.03 + 0.012 * go, 0.23 + 0.035 * s(0.31)]
      if (e > 0.02) {
        reach(p, m, 0, 0.03, 0.24, 0.17, e)
        reach(p, m, 1, 0.05, down, out, e)
      }
      break
    }
    case 'wave':
      if (e > 0.02) reach(p, m, 1, m.wide + 0.1 + 0.05 * s(1.7), 1.03, 0.08, e)
      p.tilt = 0.07
      p.look = 0
      break
    case 'balance': {
      const w = s(0.62, id)
      p.roll = 0.12 * w
      p.arms = [limb(0.1, 1.25 + 0.35 * w, 0.18), limb(0.1, 1.25 - 0.35 * w, 0.18)]
      p.legs = [limb(0.02, 0.03, 0.05), limb(0.02, 0.03, 0.05)]
      p.legs[id % 2] = limb(0.5, 0.1, 0.95)
      p.tilt = -0.1 * w
      p.look = 0
      break
    }
    case 'jump': {
      const one = 0.6
      const u = (t % one) / one
      const done = t > Math.max(1, Math.floor(lasts / one)) * one
      const air = done ? 0 : Math.max(0, Math.sin(Math.PI * clamp((u - 0.22) / 0.62)))
      const fold = done ? 0.05 : 0.5 * (1 - air) * (u < 0.22 || u > 0.8 ? 1 : 0.3)
      p.up = 0.12 * air
      p.roll = 0
      p.legs = [limb(fold, 0.05, fold * 1.9), limb(fold, 0.05, fold * 1.9)]
      p.arms = [limb(-0.35 + 1.5 * air, 0.25, 0.7), limb(-0.35 + 1.5 * air, 0.25, 0.7)]
      p.look = 0
      break
    }
    case 'laugh':
      // Bent over it, and a hand up to the mouth.
      p.bend = (0.2 + 0.05 * s(1.1)) * e
      p.nod = (0.05 + 0.05 * s(2.3)) * e
      p.look = 0.1 * s(0.4)
      if (e > 0.02) reach(p, m, id % 2 ? 1 : 0, 0.035, 1 - m.head * 0.95, 0.15, e)
      break
    case 'talk': {
      // A hand says some of it; and then the other one's turn.
      const mine = s(0.17, id * Math.PI) > -0.15
      const say = mine ? Math.max(0, s(0.42, id)) : 0
      p.arms[id % 2] = limb(0.35 * say + 0.05, 0.1 + 0.12 * say, 0.3 + (1.05 + 0.25 * s(1.3)) * say)
      p.nod = mine ? 0.04 * s(0.8) : 0.07 * Math.max(0, s(0.6))
      p.look = 0.08 * s(0.23, id)
      break
    }
    case 'point':
      p.arms[1] = limb(mix(0.1, 1.42, e), 0.12, mix(0.3, 0.1, e))
      p.look = -0.1
      p.twist = -0.12 * e
      break
    case 'look':
      if (id % 2) p.arms = [limb(-0.42, 0.1, 0.55), limb(-0.42, 0.1, 0.62)]
      p.look = 0.55 * s(0.11, id)
      break
    case 'rest':
      // A skirt is not for sitting on one's heels in.
      sitting(p, m, id % (m.girl ? 2 : 3), t, id)
      break
  }
}
