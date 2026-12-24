import * as THREE from 'three'
import { INK_GLSL, type Inks } from '../pet/paint/light'
import { dice } from './weather'

/**
 * Somebody, in the round: a body of one skin over fourteen bones, small and
 * big-headed at five, as people are at twenty, and anything in between by how
 * tall they are. Greys like the rest of the pond, in the pond's own inks and
 * its light, so they darken with the evening as the stones they stand on do.
 *
 * The skin is made in rings, a ring at a time up an arm or a leg, each ring
 * held by a bone or shared by two: a knee bends, it does not break. One mesh
 * is one draw, and one more is what the water shows of it.
 *
 * Everything is in heights of the person: y up from the soles, z ahead, x to
 * their left. A `Pose` is a handful of angles; the body comes down by itself
 * until the lower foot is on the ground.
 */

export interface Limb {
  /** Ahead, out to the side, and bent, radians. */
  x: number
  z: number
  bend: number
}
export interface Pose {
  /** Off the ground, heights. */
  up: number
  lean: number
  roll: number
  twist: number
  bend: number
  nod: number
  look: number
  tilt: number
  legs: [Limb, Limb]
  arms: [Limb, Limb]
}
export const limb = (x = 0, z = 0, bend = 0): Limb => ({ x, z, bend })
export const stand = (): Pose => ({ up: 0, lean: 0, roll: 0, twist: 0, bend: 0, nod: 0, look: 0, tilt: 0, legs: [limb(0, 0.03), limb(0, 0.03)], arms: [limb(0.03, 0.1, 0.15), limb(0.03, 0.1, 0.15)] })

const eachOf = (to: Pose, from: Pose, f: (a: number, b: number) => number) => {
  for (const k of ['up', 'lean', 'roll', 'twist', 'bend', 'nod', 'look', 'tilt'] as const) to[k] = f(to[k], from[k])
  for (const set of ['legs', 'arms'] as const) for (const i of [0, 1]) for (const k of ['x', 'z', 'bend'] as const) to[set][i][k] = f(to[set][i][k], from[set][i][k])
}
/** `to` goes `k` of the way to `want`. */
export const towards = (to: Pose, want: Pose, k: number) => eachOf(to, want, (a, b) => a + (b - a) * k)

const [HIPS, SPINE, HEAD, ARM, HAND, LEG, SHIN, FOOT, TAIL] = [0, 1, 2, 3, 5, 7, 9, 11, 13]
type Held = [number, number][]
interface Ring {
  y: number
  x?: number
  z?: number
  /** Half its width and half its depth; or how far out it is at an angle, 0 ahead, going to their left. */
  r: [number, number]
  out?: (a: number) => number
  tone: number | ((a: number) => number)
  by: Held | ((a: number) => Held)
}

class Skin {
  at: number[] = []
  tone: number[] = []
  bones: number[] = []
  weights: number[] = []
  index: number[] = []

  loft(rings: Ring[], n = 12, closed: [boolean, boolean] = [true, true]) {
    const start = this.at.length / 3
    const put = (x: number, y: number, z: number, tone: number, by: Held) => {
      this.at.push(x, y, z)
      this.tone.push(tone)
      for (let i = 0; i < 4; i += 1) {
        this.bones.push(by[i]?.[0] ?? 0)
        this.weights.push(by[i]?.[1] ?? 0)
      }
    }
    const of = <T,>(v: T | ((a: number) => T), a: number): T => (typeof v === 'function' ? (v as (a: number) => T)(a) : v)
    for (const g of rings)
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * Math.PI * 2
        const k = g.out?.(a) ?? 1
        put((g.x ?? 0) + Math.sin(a) * g.r[0] * k, g.y, (g.z ?? 0) + Math.cos(a) * g.r[1] * k, of(g.tone, a), of(g.by, a))
      }
    for (let r = 1; r < rings.length; r += 1)
      for (let i = 0; i < n; i += 1) {
        const [a, b] = [start + (r - 1) * n + i, start + (r - 1) * n + ((i + 1) % n)]
        const up = rings[r].y >= rings[r - 1].y
        if (up) this.index.push(a, b, a + n, b, b + n, a + n)
        else this.index.push(a, a + n, b, b, a + n, b + n)
      }
    ;[0, rings.length - 1].forEach((r, end) => {
      if (!closed[end]) return
      const g = rings[r]
      const c = this.at.length / 3
      put(g.x ?? 0, g.y, g.z ?? 0, of(g.tone, 0), of(g.by, 0))
      const up = rings[rings.length - 1].y >= rings[0].y
      for (let i = 0; i < n; i += 1) {
        const [a, b] = [start + r * n + i, start + r * n + ((i + 1) % n)]
        if ((end === 0) === up) this.index.push(c, b, a)
        else this.index.push(c, a, b)
      }
    })
  }

  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, tone: number, bone: number, n = 8) {
    const rings: Ring[] = []
    for (let i = 0; i <= 6; i += 1) {
      const a = -Math.PI / 2 + (Math.PI * (i + 0.15)) / 6.3
      rings.push({ y: y + ry * Math.sin(a), x, z, r: [rx * Math.cos(a), rz * Math.cos(a)], tone, by: [[bone, 1]] })
    }
    this.loft(rings, n)
  }
}

export interface Build {
  /** Metres. */
  tall: number
  girl: boolean
  grown: boolean
  look: number
}

const mix = (a: number, b: number, u: number) => a + (b - a) * u
const half = (a: number) => 0.5 + 0.5 * Math.sin(a)

/** How somebody is made: where the joints are, heights. */
export function measures(b: Pick<Build, 'tall' | 'girl'>) {
  const p = Math.min(1, Math.max(0, (b.tall - 1.05) / 0.6))
  const head = mix(0.186, 0.134, p)
  const hip = mix(0.445, 0.49, p)
  return {
    girl: b.girl,
    p,
    head,
    hip,
    knee: hip * 0.54,
    ankle: 0.045,
    neck: 1 - head - 0.012,
    shoulder: 1 - head - mix(0.045, 0.052, p),
    wide: mix(0.102, b.girl ? 0.1 : 0.122, p),
    elbow: 1 - head - 0.05 - mix(0.15, 0.17, p),
    wrist: 1 - head - 0.05 - mix(0.28, 0.315, p),
    waist: hip + 0.1,
  }
}
export type Measures = ReturnType<typeof measures>

/** How far ahead the thighs are of somebody who sits on the ground with their knees bent so much, their feet on it. */
export function sits(m: Measures, bend: number): number {
  const [thigh, shin] = [m.hip - m.knee, m.knee - m.ankle]
  // Hips a hand's breadth up: `thigh cos x + shin cos(bend - x)` is what there is of leg under them.
  const [a, b] = [thigh + shin * Math.cos(bend), shin * Math.sin(bend)]
  return Math.atan2(b, a) + Math.acos(Math.max(-1, Math.min(1, (SEAT - m.ankle) / Math.hypot(a, b))))
}
const SEAT = 0.072

/**
 * Bends an arm until its hand is there: `x` out from the middle of the body to
 * that arm's side, `y` up from the ground, `z` ahead; heights. All of the rest
 * of the pose has to be there first. `k`: so much of the way to it.
 */
export function reach(p: Pose, m: Measures, side: 0 | 1, x: number, y: number, z: number, k = 1) {
  const [upper, fore] = [m.shoulder - m.elbow, m.elbow - m.wrist + 0.03]
  const hips = hipsAt(p, m)
  // Into the body as it leans: back round the hips, and round the waist.
  const turn = (py: number, pz: number, a: number): [number, number] => [py * Math.cos(a) + pz * Math.sin(a), pz * Math.cos(a) - py * Math.sin(a)]
  let [ty, tz] = turn(y - hips, z, p.lean)
  ;[ty, tz] = turn(ty - (m.waist - m.hip), tz, p.bend)
  ty -= m.shoulder - m.waist
  const tx = x - (m.wide - 0.002)
  const far = Math.min((upper + fore) * 0.995, Math.max(0.05, Math.hypot(tx, ty, tz)))
  const bend = Math.PI - Math.acos(Math.max(-1, Math.min(1, (upper * upper + fore * fore - far * far) / (2 * upper * fore))))
  // Along the upper arm, and off it to the front, is so much of the way there; the rest is which way that points.
  const [down, off] = [upper + fore * Math.cos(bend), fore * Math.sin(bend)]
  const out = Math.asin(Math.max(-0.9, Math.min(0.9, tx / Math.max(0.03, down))))
  const arm = p.arms[side]
  const to = { x: Math.atan2(tz, -ty) - Math.atan2(off, down * Math.cos(out)), z: out, bend }
  arm.x += (to.x - arm.x) * k
  arm.z += (to.z - arm.z) * k
  arm.bend += (to.bend - arm.bend) * k
}

/** How high the hips are: down until the lower foot is on the ground. */
export function hipsAt(p: Pose, m: Measures): number {
  const [thigh, shin] = [m.hip - m.knee, m.knee - m.ankle]
  return m.ankle + Math.max(...p.legs.map((l) => thigh * Math.cos(l.x) * Math.cos(l.z) + shin * Math.cos(l.bend - l.x) * Math.cos(l.z)))
}

function makeSkin(b: Build, m: Measures): Skin {
  const s = new Skin()
  const r = dice(b.look)
  const { p } = m
  const skin = 0.7 + 0.1 * r()
  const hairTone = 0.07 + 0.05 * r()
  const top = b.grown ? 0.8 + 0.14 * r() : [0.93, 0.84, 0.5, 0.36, 0.97][Math.floor(r() * 5)]
  const low = b.grown && !b.girl ? 0.17 + 0.1 * r() : [0.2, 0.3, 0.44][Math.floor(r() * 3)]
  const dress = b.girl && (b.grown || r() < 0.55)
  const stripes = !b.grown && !dress && r() < 0.4
  const thin = mix(1.08, 0.9, p) * (b.girl ? 0.93 : 1)
  // ── Legs: the foot, the shin, the thigh, and what is worn over them.
  const long = b.grown && !b.girl
  for (const side of [0, 1]) {
    const k = side ? -1 : 1
    const x = k * m.wide * 0.5
    const [leg, shin, foot] = [LEG + side, SHIN + side, FOOT + side]
    const shoe = 0.16 + 0.3 * (b.look % 7) * 0.12
    s.loft(
      [
        { y: 0, x, z: 0.028, r: [0.024, 0.062], tone: shoe, by: [[foot, 1]] },
        { y: 0.016, x, z: 0.028, r: [0.027, 0.065], tone: shoe, by: [[foot, 1]] },
        { y: 0.032, x, z: 0.018, r: [0.022, 0.046], tone: long ? shoe : skin * 0.96, by: [[foot, 1]] },
        { y: 0.05, x, z: 0, r: [0.017, 0.022], tone: long ? shoe : skin * 0.96, by: [[foot, 0.6], [shin, 0.4]] },
      ],
      10,
    )
    const w = (y: number): Held => {
      const u = Math.min(1, Math.max(0, (y - m.knee) / 0.05 + 0.5))
      return u <= 0 ? [[shin, 1]] : u >= 1 ? [[leg, 1]] : [[shin, 1 - u], [leg, u]]
    }
    const calf = (y: number, thick: number, tone: number, z = 0): Ring => ({ y, x, z, r: [thick * thin, thick * thin * 1.08], tone, by: w(y) })
    const cloth = (y: number, thick: number): Ring => ({ ...calf(y, thick, low) })
    const up = m.hip - m.knee
    if (long) s.loft([cloth(0.035, 0.03), cloth(0.1, 0.031), cloth(m.knee * 0.7, 0.035), cloth(m.knee, 0.036), cloth(m.knee + 0.03, 0.038), cloth(m.knee + up * 0.6, 0.045), cloth(m.hip + 0.015, 0.05)], 12)
    else {
      s.loft(
        [
          calf(0.045, 0.0175, skin), calf(0.085, 0.02, skin), calf(m.knee * 0.68, 0.031, skin, -0.006), calf(m.knee - 0.022, 0.0255, skin), calf(m.knee, 0.0275, skin * 0.95, 0.003), calf(m.knee + 0.024, 0.029, skin),
          calf(m.knee + up * 0.55, 0.038, skin), calf(m.hip, 0.043, skin),
        ],
        12,
      )
      if (!dress) {
        const hem = m.knee + up * (0.12 + 0.25 * ((b.look % 5) / 5))
        s.loft([{ ...cloth(hem, 0.047) }, cloth(hem + 0.004, 0.0475), cloth(m.knee + up * 0.65, 0.05), cloth(m.hip + 0.02, 0.052)], 12, [false, true])
      }
    }
    // ── Arms.
    const ax = k * (m.wide - 0.002)
    const [arm, hand] = [ARM + side, HAND + side]
    const v = (y: number): Held => {
      const u = Math.min(1, Math.max(0, (y - m.elbow) / 0.04 + 0.5))
      return u <= 0 ? [[hand, 1]] : u >= 1 ? [[arm, 1]] : [[hand, 1 - u], [arm, u]]
    }
    const flesh = (y: number, thick: number, z = 0): Ring => ({ y, x: ax, z, r: [thick * thin, thick * thin], tone: skin, by: v(y) })
    s.loft(
      [flesh(m.wrist - 0.052, 0.009, 0.006), flesh(m.wrist - 0.036, 0.0165, 0.006), flesh(m.wrist - 0.014, 0.0165, 0.003), flesh(m.wrist, 0.012), flesh(m.elbow - 0.045, 0.0185), flesh(m.elbow, 0.0175), flesh(m.elbow + 0.03, 0.0195), flesh(m.shoulder - 0.03, 0.023), flesh(m.shoulder, 0.022)],
      10,
    )
    const sleeve = long ? m.wrist + 0.006 : mix(m.shoulder, m.elbow, b.grown ? 0.8 : 0.62)
    const cuff = (y: number, thick: number): Ring => ({ ...flesh(y, thick), tone: top })
    s.loft(
      [cuff(sleeve, long ? 0.0165 : 0.0275), ...(long ? [cuff(m.elbow, 0.0215), cuff(m.elbow + 0.03, 0.024)] : [cuff(sleeve + 0.004, 0.028)]), cuff(m.shoulder - 0.024, 0.029), { ...cuff(m.shoulder - 0.004, 0.028), x: ax - k * 0.004 }, { ...cuff(m.shoulder + 0.012, 0.018), x: ax - k * 0.012 }],
      10,
      [false, true],
    )
  }
  // ── Body, in a shirt.
  const trunk = (y: number): Held => {
    const u = Math.min(1, Math.max(0, (y - m.waist + 0.05) / 0.1))
    return u <= 0 ? [[HIPS, 1]] : u >= 1 ? [[SPINE, 1]] : [[HIPS, 1 - u], [SPINE, u]]
  }
  const rise = m.shoulder - m.waist
  const wide = m.wide
  const deep = mix(0.068, 0.066, p)
  const shirt = (y: number, x: number, z: number, ahead = 0): Ring => ({ y, z: ahead, r: [x, z], tone: stripes && Math.round(y * 60) % 2 ? top * 0.45 : top, by: trunk(y) })
  const bust = b.grown && b.girl ? 0.012 : 0
  const rows: Ring[] = [shirt(m.hip - 0.012, wide * 1.04, deep * 1.16), shirt(m.hip + 0.03, wide * 1.02, deep * 1.12), shirt(m.waist - 0.02, wide * (b.grown && b.girl ? 0.74 : 0.91), deep * 1.0, 0.003), shirt(m.waist + rise * 0.3, wide * 0.93, deep * 1.05 + bust * 0.6, 0.004 + bust * 0.5), shirt(m.waist + rise * 0.62, wide * 1.0, deep * 1.05 + bust, 0.003 + bust * 0.6), shirt(m.shoulder - 0.03, wide * 0.98, deep * 0.94), shirt(m.shoulder + 0.004, wide * 0.84, deep * 0.76), shirt(m.shoulder + 0.02, wide * 0.6, deep * 0.6), shirt(m.shoulder + 0.034, wide * 0.36, deep * 0.5)]
  if (stripes) {
    // More rings, so that a stripe has two edges.
    const all: Ring[] = []
    for (let i = 1; i < rows.length; i += 1)
      for (let q = 0; q < 3; q += 1) {
        const [a, c] = [rows[i - 1], rows[i]]
        const u = q / 3
        const y = mix(a.y, c.y, u)
        all.push({ y, z: mix(a.z!, c.z!, u), r: [mix(a.r[0], c.r[0], u), mix(a.r[1], c.r[1], u)], tone: (i * 3 + q) % 4 < 2 ? top : 0.34, by: trunk(y) })
      }
    all.push(rows[rows.length - 1])
    s.loft(all, 16)
  } else s.loft(rows, 16)
  if (dress) {
    // The skirt goes with the legs, each side with its own, and hangs from the hips.
    const hem = b.grown ? m.knee * 0.62 : m.knee + 0.02
    const flare = b.grown ? 1.25 : 1.5
    const ring = (u: number): Ring => {
      const y = mix(m.waist - 0.015, hem, u)
      const w = mix(0.95, flare, u)
      return {
        y,
        r: [wide * w * (b.grown ? 0.9 : 0.96), deep * w * 1.18],
        out: (a) => 1 + 0.07 * u * Math.sin(a * 7 + (b.look % 6)),
        tone: (a) => top * (0.93 + 0.07 * Math.sin(a * 7 + (b.look % 6)) * u),
        by: (a) => {
          const legs = 0.78 * Math.min(1, u * 1.5)
          const left = Math.min(1, Math.max(0, 1.6 * (half(a) - 0.5) + 0.5))
          return [[HIPS, 1 - legs], [LEG, legs * left], [LEG + 1, legs * (1 - left)]]
        },
      }
    }
    s.loft([0, 0.15, 0.32, 0.5, 0.7, 0.88, 1].map(ring), 20, [true, true])
  }
  // ── Neck and head. The face is ahead; the hair is a cap over the rest.
  const on: Held = [[HEAD, 1]]
  const H = m.head
  const y0 = 1 - H
  s.loft([{ y: m.shoulder + 0.012, r: [0.026, 0.026], tone: skin * 0.86, by: [[SPINE, 1]] }, { y: y0 + 0.02, z: 0.002, r: [0.0235, 0.025], tone: skin * 0.86, by: on }], 10)
  const HR = H * mix(0.42, 0.385, p)
  // How wide and how deep it is on the way up, chin to crown, and how far ahead.
  const skull: [number, number, number, number][] = [[0.0, 0.3, 0.3, 0.34], [0.06, 0.52, 0.52, 0.24], [0.17, 0.76, 0.78, 0.13], [0.3, 0.9, 0.95, 0.05], [0.45, 0.98, 1.08, 0], [0.62, 1, 1.14, -0.03], [0.76, 0.93, 1.06, -0.03], [0.88, 0.72, 0.82, -0.03], [0.96, 0.42, 0.48, -0.03], [1.0, 0.08, 0.1, -0.03]]
  const brow = (u: number, a: number) => {
    const ahead = Math.cos(a)
    // Under the brow it is darker, and the cheeks are light.
    return skin * (u > 0.36 && u < 0.54 && ahead > 0.6 ? 0.88 : u > 0.2 && u < 0.36 && ahead > 0.5 && ahead < 0.93 ? 1.06 : 1)
  }
  s.loft(skull.map(([u, x, z, f]) => ({ y: y0 + H * u, z: HR * f, r: [HR * x, HR * z], tone: (a: number) => brow(u, a), by: on })), 18)
  const face = (u: number) => HR * 1.03 + 0.001 * u
  for (const k of [-1, 1]) {
    s.ball(k * HR * 0.38, y0 + H * 0.44, face(0) * 0.965, HR * 0.13, HR * 0.13, HR * 0.09, 0.06, HEAD)
    s.ball(k * HR * 0.4, y0 + H * 0.545, face(0) * 0.985, HR * 0.2, HR * 0.035, HR * 0.06, 0.16, HEAD, 6)
    s.ball(k * HR * 0.99, y0 + H * 0.42, -HR * 0.02, HR * 0.09, HR * 0.24, HR * 0.17, skin * 0.92, HEAD, 6)
  }
  s.ball(0, y0 + H * 0.335, HR * 1.05, HR * 0.13, HR * 0.13, HR * 0.13, skin * 1.05, HEAD, 6)
  s.ball(0, y0 + H * 0.2, HR * 0.87, HR * 0.24, HR * 0.05, HR * 0.07, 0.24, HEAD, 6)
  const bob = b.girl && (b.grown || r() < 0.5)
  const fringe = 0.6 + 0.1 * r()
  const nape = b.girl ? (bob ? -0.05 : 0.22) : 0.26
  const cap: Ring[] = []
  for (const u of [nape, nape + 0.1, 0.3, 0.42, 0.54, 0.64, 0.76, 0.88, 0.97, 1.03]) {
    if (u < nape) continue
    const q = Math.max(0, Math.min(1, u))
    let i = skull.findIndex((k) => k[0] >= q)
    if (i < 1) i = 1
    const [a, c] = [skull[i - 1], skull[i]]
    const w = (q - a[0]) / (c[0] - a[0])
    const full = Math.max(b.girl ? 0.86 : 0.6, 0)
    const [x, z] = [mix(a[1], c[1], w), mix(a[2], c[2], w)]
    cap.push({
      y: y0 + H * (u > 0.9 ? 0.9 + (u - 0.9) * 1.1 : u),
      z: HR * mix(a[3], c[3], w) - HR * 0.05,
      r: [HR * (u < 0.62 ? Math.max(x, full) : x) + HR * 0.07, HR * (u < 0.62 ? Math.max(z, full) : z) + HR * 0.09],
      // Off the face: there it goes in under the skin.
      out: (t) => {
        const ahead = Math.cos(t)
        const edge = u > fringe ? 2 : bob && u > 0.28 ? 0.42 : bob ? -0.15 : 0.12
        return ahead > edge ? (u < 0.28 ? 0.25 : 0.8) : 1 + 0.025 * Math.sin(t * 9 + u * 5)
      },
      tone: (t) => hairTone * (1 + 0.5 * Math.max(0, Math.sin(t * 5 + 1))) + (u > 0.7 && u < 0.9 ? 0.1 : 0),
      by: on,
    })
  }
  s.loft(cap.sort((a, c) => a.y - c.y), 20)
  if (b.girl) {
    // Down the back: long on a woman, tied up behind on a girl.
    const from = y0 + H * (b.grown ? 0.62 : 0.72)
    const down = b.grown ? 0.27 : 0.12
    const n = 6
    s.loft(
      Array.from({ length: n + 1 }, (_, i) => {
        const u = i / n
        const w = b.grown ? 0.95 - 0.35 * u : 0.36 * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.84)) + 0.05
        return { y: from - down * u, z: -HR * (b.grown ? 1.0 : 1.12 + 0.35 * Math.sin(u * 2.4)), r: [HR * w, HR * w * (b.grown ? 0.34 : 0.8)] as [number, number], tone: hairTone * (1.1 + 0.3 * u), by: [[TAIL, 1]] as Held }
      }),
      10,
    )
  }
  return s
}

const VERT = `
attribute float aTone;
varying float vTone;
varying vec3 vN;
varying float vUp;
#include <common>
#include <fog_pars_vertex>
#include <skinning_pars_vertex>
#ifdef MIRROR
uniform float uTime;
uniform float uWater;
uniform float uDeep;
#endif
void main() {
  vTone = aTone;
  #include <skinbase_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 w = modelMatrix * vec4(transformed, 1.0);
  vN = mat3(modelMatrix) * objectNormal;
  vUp = 0.0;
#ifdef MIRROR
  vUp = uWater - w.y;
  // It lies on the water, however tall they are: all of it as deep as where they stand.
  w.z = uDeep;
  w.x += (sin(w.y * 0.62 + uTime * 2.1) + 0.7 * sin(w.y * 0.27 - uTime * 1.3)) * min(0.4 + 0.04 * vUp, 2.6);
#endif
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`
const FRAG = `
varying float vTone;
varying vec3 vN;
varying float vUp;
#include <fog_pars_fragment>
${INK_GLSL}
void main() {
  vec3 n = normalize(vN);
#ifdef MIRROR
  n.y = -n.y;
#endif
  // The light the whole pond is painted in: from above, the left and in front.
  float d = 0.5 + 0.5 * dot(n, normalize(vec3(-0.55, 0.8, 0.5)));
  // And what comes back up off the water.
  float l = vTone * (0.3 + 0.78 * d * d) + 0.05 * max(0.0, -n.y);
  // The edge of them against it, a little lighter: they are round.
  l += 0.08 * pow(1.0 - abs(n.z), 3.0) * step(0.0, n.y);
  vec3 c = inked(l);
#ifdef USE_FOG
  c = mix(c, fogColor, smoothstep(fogNear, fogFar, vFogDepth));
#endif
#ifdef MIRROR
  if (vUp < 0.0) discard;
  float a = 0.4 * (1.0 - smoothstep(8.0, 80.0, vUp));
  gl_FragColor = vec4(c * a, a);
#else
  gl_FragColor = vec4(c, 1.0);
#endif
}`

/** What all of them are made of, in the pond's inks. */
export function flesh(inks: Inks) {
  const make = (mirror: boolean) =>
    new THREE.ShaderMaterial({
      uniforms: { ...inks, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uWater: { value: 0 }, uDeep: { value: 0 } },
      defines: mirror ? { MIRROR: '' } : {},
      vertexShader: VERT,
      fragmentShader: FRAG,
      fog: true,
      side: THREE.DoubleSide,
      ...(mirror ? { transparent: true, premultipliedAlpha: true, depthWrite: false } : {}),
    })
  return { solid: make(false), mirror: make }
}
export type Flesh = ReturnType<typeof flesh>

export class Figure {
  readonly root = new THREE.Group()
  /** What the water shows of them; it is put in the scene by itself. */
  readonly below: THREE.SkinnedMesh
  readonly build: Build
  private readonly turn = new THREE.Group()
  private readonly bones: THREE.Bone[]
  readonly m: Measures
  private readonly geometry: THREE.BufferGeometry
  private readonly water: THREE.ShaderMaterial

  constructor(build: Build, made: Flesh) {
    this.build = build
    const m = (this.m = measures(build))
    const s = makeSkin(build, m)
    const g = (this.geometry = new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.Float32BufferAttribute(s.at, 3))
    g.setAttribute('aTone', new THREE.Float32BufferAttribute(s.tone, 1))
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(s.bones, 4))
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(s.weights, 4))
    g.setIndex(s.index)
    g.computeVertexNormals()
    const x = m.wide * 0.5
    const ax = m.wide - 0.002
    const joints: [number, number, number, number][] = [
      [0, m.hip, 0, -1], [0, m.waist, 0, HIPS], [0, m.neck, 0, SPINE],
      [ax, m.shoulder, 0, SPINE], [-ax, m.shoulder, 0, SPINE], [ax, m.elbow, 0, ARM], [-ax, m.elbow, 0, ARM + 1],
      [x, m.hip, 0, HIPS], [-x, m.hip, 0, HIPS], [x, m.knee, 0, LEG], [-x, m.knee, 0, LEG + 1], [x, m.ankle, 0, SHIN], [-x, m.ankle, 0, SHIN + 1],
      [0, 1 - m.head * 0.3, -m.head * 0.4, HEAD],
    ]
    this.bones = joints.map(() => new THREE.Bone())
    joints.forEach(([jx, jy, jz, of], i) => {
      const b = this.bones[i]
      if (of < 0) {
        b.position.set(jx, jy, jz)
        this.turn.add(b)
        return
      }
      const p = joints[of]
      b.position.set(jx - p[0], jy - p[1], jz - p[2])
      this.bones[of].add(b)
    })
    const skeleton = new THREE.Skeleton(this.bones, joints.map(([jx, jy, jz]) => new THREE.Matrix4().makeTranslation(-jx, -jy, -jz)))
    const mesh = new THREE.SkinnedMesh(g, made.solid)
    mesh.bind(skeleton, new THREE.Matrix4())
    mesh.frustumCulled = false
    this.turn.add(mesh)
    this.root.add(this.turn)
    this.water = made.mirror(true)
    this.below = new THREE.SkinnedMesh(g, this.water)
    this.below.bindMode = THREE.DetachedBindMode
    this.below.bind(skeleton, new THREE.Matrix4())
    this.below.frustumCulled = false
    // Where it is comes from the bones; all it does itself is turn it over.
    this.below.matrixWorldAutoUpdate = false
  }

  /** Looked down on by this much, radians, as the pond is. */
  tip(pitch: number) {
    this.root.rotation.x = pitch
  }

  /** `y` is the water they stand in or over, px; `z` how deep in the scene that is: behind the stone they are on, and every nearer one. */
  setWater(y: number, z: number) {
    this.water.uniforms.uWater.value = y
    this.water.uniforms.uDeep.value = z
    this.below.matrixWorld.set(1, 0, 0, 0, 0, -1, 0, 2 * y, 0, 0, 1, z, 0, 0, 0, 1)
  }

  /** `way` is which way they face: 0 towards us, and to our right the more it is. */
  pose(p: Pose, way: number, swing = 0) {
    const { m } = this
    const b = this.bones
    b[HIPS].position.y = hipsAt(p, m) + p.up
    b[HIPS].rotation.set(p.lean, 0, p.roll)
    b[SPINE].rotation.set(p.bend, p.twist, 0)
    b[HEAD].rotation.set(p.nod, p.look, p.tilt)
    b[TAIL].rotation.set(-swing, 0, 0)
    for (const i of [0, 1]) {
      const k = i ? -1 : 1
      const [leg, arm] = [p.legs[i], p.arms[i]]
      b[LEG + i].rotation.set(-leg.x - p.lean, 0, k * leg.z - p.roll)
      b[SHIN + i].rotation.x = leg.bend
      b[FOOT + i].rotation.x = leg.x - leg.bend
      b[ARM + i].rotation.set(-arm.x, 0, k * arm.z)
      b[HAND + i].rotation.x = -arm.bend
    }
    this.turn.rotation.y = way
  }

  dispose() {
    this.geometry.dispose()
    this.water.dispose()
  }
}
