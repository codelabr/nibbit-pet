/**
 * The boat and whoever is in it, drawn in the round: every point of it has a
 * place along the boat, across it and up from the water, so it can come about
 * and be seen from the bow, the side and everywhere between, and nothing in it
 * has to be turned over half way. Flat shapes in light and dark, as the
 * cattle are (`cattleArt.ts`). Pure.
 */

import { type Angler, LINE } from './angler.ts'
import { type Boat, paddleAt } from './boat.ts'
import { bar, fill, type P, type Tris } from './far.ts'
import { dice } from './weather.ts'

/** Ahead of the boat's middle, up from the water, and to the left of whoever sits in it, metres. */
type V = readonly [number, number, number]

/** Where the boat lies on the screen, px: a metre there, how much of one shows of a metre away, and how it rocks. */
export interface Lie {
  x: number
  y: number
  metre: number
  slant: number
  way: number
  heel: number
}

/**
 * What they go fishing in, and no two the same out on one pond: the long dark
 * boat with its ends up; a round basket of woven bamboo; a boat with a hood of
 * thatch; a square plank skiff with a dog in the bow; a bamboo raft.
 */
export const CRAFTS = ['sampan', 'basket', 'hooded', 'skiff', 'raft'] as const
export type Craft = (typeof CRAFTS)[number]
export type Hat = 'cone' | 'straw' | 'cap' | 'scarf'

export interface Style {
  craft: Craft
  hat: Hat
  /** How light what they wear is, above and below. */
  shirt: number
  legs: number
}

interface Station {
  top: number
  foot: number
  wide: number
  low: number
  high: number
}
/** Along the hull, stern to bow: how wide it is and how high its side, and where its foot is. */
const along = (at: (s: number, full: number) => Station): Station[] =>
  Array.from({ length: 11 }, (_, i) => {
    const s = -1 + i / 5
    return at(s, Math.sqrt(Math.max(0, 1 - Math.abs(s) ** 2.6)))
  })
const HULLS: Record<Exclude<Craft, 'raft'>, { stations: Station[]; far: number; inside: number; near: number; rim: number }> = {
  sampan: {
    stations: along((s, full) => ({ top: 2.25 * s + 0.05, foot: 1.9 * s, wide: 0.56 * full, low: 0.4 * full, high: 0.27 + 0.33 * Math.abs(s) ** 2.4 + (s > 0 ? 0.06 * s * s : 0) })),
    far: 0.1, inside: 0.24, near: 0.05, rim: 0.36,
  },
  basket: {
    stations: along((s) => {
      const round = Math.sqrt(Math.max(0, 1 - s * s))
      return { top: 1.22 * s, foot: 0.86 * s, wide: 1.16 * round, low: 0.8 * round, high: 0.46 }
    }),
    far: 0.4, inside: 0.3, near: 0.52, rim: 0.86,
  },
  hooded: {
    stations: along((s, full) => ({ top: 2.95 * s + 0.2, foot: 2.4 * s + 0.1, wide: 0.68 * full, low: 0.5 * full, high: 0.3 + 0.46 * Math.abs(s) ** 2.2 })),
    far: 0.14, inside: 0.3, near: 0.16, rim: 0.62,
  },
  skiff: {
    stations: along((s) => {
      const wide = 0.66 * (s > 0 ? 1 - 0.42 * s ** 3 : 1 - 0.12 * s ** 4)
      return { top: 1.95 * s, foot: 1.75 * s, wide, low: wide * 0.82, high: 0.44 + 0.08 * s * s }
    }),
    far: 0.34, inside: 0.4, near: 0.62, rim: 0.9,
  },
}

/** Who goes in which: the same one every time for a seed. */
export function styleOf(craft: Craft, seed: number): Style {
  const r = dice(seed ^ 0x51ab)
  for (let i = 0; i < 3; i += 1) r()
  const hats: Record<Craft, Hat> = { sampan: 'cone', basket: 'scarf', hooded: 'straw', skiff: 'cap', raft: 'cone' }
  const shirts: Record<Craft, number> = { sampan: 0.3, basket: 0.82, hooded: 0.16, skiff: 0.94, raft: 0.5 }
  return { craft, hat: hats[craft], shirt: Math.min(0.96, shirts[craft] + 0.12 * (r() - 0.5)), legs: craft === 'skiff' ? 0.3 : 0.1 }
}

/** What so many boats of a pond are that day: the first always the same, the rest whoever has come, and all different. */
export function fleet(seed: number, day: number, many: number): Style[] {
  const own = CRAFTS[Math.floor(dice(seed ^ 0x77d1)() * 1e6) % CRAFTS.length]
  const rest = CRAFTS.filter((c) => c !== own)
  const r = dice(seed ^ Math.imul(day + 11, 0x9e3779b1))
  for (let i = 0; i < 3; i += 1) r()
  const out = [own]
  while (out.length < Math.min(many, CRAFTS.length)) out.push(...rest.splice(Math.floor(r() * rest.length), 1))
  return out.map((c, i) => styleOf(c, seed + i))
}

const lerp = (a: V, b: V, u: number): V => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]

/**
 * `who`: 0..1, how much of anybody is there. `mirror` draws it upside down in
 * the water: paler and broken.
 */
export function drawBoat(out: Tris, boat: Boat, a: Angler, at: Lie, o: { who: number; lamp: number; mirror?: number; style?: Style }) {
  const style = o.style ?? styleOf('sampan', 0)
  const m = o.mirror
  const alpha = m !== undefined ? 0.26 : 1
  const { metre, slant } = at
  const [c, s] = [Math.cos(at.way), Math.sin(at.way)]
  const put = ([f, u, l]: V): P => {
    const across = f * c - l * s
    const away = f * s + l * c
    const x = across - u * at.heel
    const y = u + across * at.heel
    if (m === undefined) return [at.x + x * metre, at.y + (y + away * slant) * metre]
    return [at.x + (x + 0.07 * Math.sin(u * 7 + m)) * metre, at.y + (away * slant - y * 0.85) * metre]
  }
  const line = (p: V, q: V, wa: number, wb: number, light: number, k = 1) => bar(out, put(p), put(q), Math.max(0.8, wa * metre), Math.max(0.8, wb * metre), light, alpha * k)
  const quad = (p: V, q: V, r: V, t: V, light: number) => {
    const [a1, b1, c1, d1] = [put(p), put(q), put(r), put(t)]
    for (const v of [a1, b1, c1, c1, b1, d1]) out.corner(v[0], v[1], light, alpha)
  }

  const LAMP: V = style.craft === 'hooded' ? [2.05, 0.82, 0] : style.craft === 'basket' ? [0.85, 0.8, 0] : [0.55, 0.75, 0]
  const lamp = o.lamp * o.who
  if (lamp > 0) {
    const mid = put(LAMP)
    const flip = m === undefined ? 1 : 0.85
    // Brightest at the wick, and nothing at the edge.
    for (const [r, k] of [[2.1, 0.22], [0.8, 0.4]])
      for (let i = 0; i < 20; i += 1) {
        out.corner(mid[0], mid[1], 2, k * lamp * (m === undefined ? 1 : 0.6))
        for (const j of [i, i + 1]) out.corner(mid[0] + r * metre * Math.cos((j / 10) * Math.PI), mid[1] + r * metre * flip * Math.sin((j / 10) * Math.PI), 2, 0)
      }
  }

  // ── The paddle, on whichever side it is: behind everything or before it ──
  const p = paddleAt(boat.pose)
  const laidTop: V = [-0.5, 0.36, 0.2]
  const laidBlade: V = [1.15, 0.4, 0.2]
  const top = lerp(laidTop, p.top, a.oar)
  const blade = lerp(laidBlade, p.blade, a.oar)
  const paddle = () => {
    if (o.who <= 0) return
    const neck = lerp(top, blade, 0.72)
    line(top, neck, 0.07, 0.07, 0.66, o.who)
    // What of the blade is under the water is only guessed at.
    const under = blade[1] < 0 && neck[1] > 0 ? neck[1] / (neck[1] - blade[1]) : 1
    line(neck, lerp(neck, blade, under), 0.12, 0.22, 0.72, o.who)
    if (under < 1) line(lerp(neck, blade, under), blade, 0.22, 0.2, 0.5, 0.35 * o.who)
  }
  const beyond = blade[0] * s + blade[2] * c > 0
  if (beyond) paddle()

  // ── The hull: its far side, what shows of the inside, and its near side ──
  const near = c >= 0 ? -1 : 1
  if (style.craft === 'raft') {
    raft()
    if (o.who > 0) rower()
  } else {
    const hull = HULLS[style.craft]
    const { stations } = hull
    const side = (k: number, light: number) => {
      for (let i = 0; i + 1 < stations.length; i += 1) {
        const [e, f] = [stations[i], stations[i + 1]]
        quad([e.top, e.high, k * e.wide], [f.top, f.high, k * f.wide], [e.foot, -0.05, k * e.low], [f.foot, -0.05, k * f.low], light)
      }
    }
    /** A line along that side, `u` of the way up it. */
    const plank = (k: number, u: number, wide: number, light: number, alpha = 1) => {
      const at = (e: Station): V => [e.foot + (e.top - e.foot) * u, -0.05 + (e.high + 0.05) * u, k * (e.low + (e.wide - e.low) * u)]
      for (let i = 0; i + 1 < stations.length; i += 1) line(at(stations[i]), at(stations[i + 1]), wide, wide, light, alpha)
    }
    side(-near, hull.far)
    for (let i = 0; i + 1 < stations.length; i += 1) {
      const [e, f] = [stations[i], stations[i + 1]]
      quad([e.top, e.high, e.wide], [f.top, f.high, f.wide], [e.top, e.high, -e.wide], [f.top, f.high, -f.wide], hull.inside)
    }
    if (style.craft === 'basket') plank(-near, 1, 0.09, 0.7)
    // The square end that is turned away, before whoever is in it; the other after.
    const end = (e: Station) => quad([e.top, e.high, e.wide], [e.top, e.high, -e.wide], [e.foot, -0.05, e.low], [e.foot, -0.05, -e.low], 0.46)
    const [stern, bow] = [stations[0], stations[stations.length - 1]]
    if (style.craft === 'skiff') end(s > 0 ? bow : stern)
    if (style.craft === 'skiff' && s >= 0) dog()
    if (style.craft === 'hooded' && s >= 0) hood()
    if (o.who > 0) rower()
    if (style.craft === 'hooded' && s < 0) hood()
    if (style.craft === 'skiff' && s < 0) dog()
    side(near, hull.near)
    if (style.craft === 'skiff') {
      end(s > 0 ? stern : bow)
      plank(near, 0.5, 0.045, 0.34)
    }
    if (style.craft === 'basket') {
      // Woven: over one and under the next.
      for (const u of [0.25, 0.5, 0.75]) plank(near, u, 0.05, 0.26, 0.7)
      for (let i = 1; i + 1 < stations.length; i += 1) {
        const e = stations[i]
        line([e.top, e.high, near * e.wide], [e.foot, -0.02, near * e.low], 0.05, 0.05, i % 2 ? 0.3 : 0.78, 0.6)
      }
    }
    if (style.craft === 'hooded') plank(near, 0.6, 0.06, 0.5)
    plank(near, 1, 0.07, hull.rim)
  }
  if (lamp > 0) line([LAMP[0], LAMP[1] - 0.35, 0], [LAMP[0], LAMP[1] + 0.07, 0], 0.14, 0.14, 2)
  if (!beyond) paddle()
  if (o.who > 0) tackle()

  /** Bamboo side by side, tied across, the thin ends bent up ahead; a box to sit on and a basket for the catch. */
  function raft() {
    const n = 7
    for (let j = 0; j < n; j += 1) {
      const i = near < 0 ? n - 1 - j : j
      const l = -0.6 + (1.2 * i) / (n - 1)
      const light = 0.58 + 0.16 * (i % 2) - 0.05 * (i % 3)
      line([-2.4 - 0.08 * (i % 3), 0.06, l], [1.7, 0.06, l], 0.17, 0.15, light)
      line([1.7, 0.06, l], [2.45, 0.2, l * 0.96], 0.15, 0.12, light)
      line([2.45, 0.2, l * 0.96], [2.95, 0.48, l * 0.9], 0.12, 0.09, light + 0.06)
    }
    for (const f of [-1.9, -0.2, 1.5]) line([f, 0.13, -0.66], [f, 0.13, 0.66], 0.09, 0.09, 0.14)
    line([-0.8, 0.1, 0], [-0.8, 0.34, 0], 0.42, 0.42, 0.22)
    line([0.95, 0.1, 0], [0.95, 0.4, 0], 0.4, 0.3, 0.4)
    line([0.95, 0.4, 0], [0.95, 0.46, 0], 0.34, 0.34, 0.8)
  }

  /** Thatch over hoops, open at both ends. */
  function hood() {
    const [from, to] = [0.3, 1.95]
    const n = 8
    const on = (f: number, j: number): V => {
      const a2 = (Math.PI * j) / n
      return [f, 0.36 + 0.86 * Math.sin(a2), 0.64 * Math.cos(a2)]
    }
    const arch = (f: number, light: number) => {
      for (let j = 0; j < n; j += 1) {
        const [p1, q1, m1] = [put(on(f, j)), put(on(f, j + 1)), put([f, 0.36, 0])]
        for (const v of [p1, q1, m1]) out.corner(v[0], v[1], light, alpha)
      }
    }
    // Into the dark of it at the end turned away; then its back, far side first.
    arch(s > 0 ? to : from, 0.03)
    const order = Array.from({ length: n }, (_, j) => (c > 0 ? j : n - 1 - j))
    for (const j of order) {
      const high = Math.sin((Math.PI * (j + 0.5)) / n)
      const facing = Math.cos((Math.PI * (j + 0.5)) / n) * -Math.sign(c || 1)
      quad(on(from, j), on(to, j), on(from, j + 1), on(to, j + 1), 0.4 + 0.34 * high ** 2 + 0.1 * facing)
    }
    for (const f of [from, (from + to) / 2, to]) for (let j = 0; j < n; j += 1) line(on(f, j), on(f, j + 1), 0.06, 0.06, 0.2, 0.85)
    if (Math.abs(s) > 0.2) arch(s > 0 ? from : to, 0.05)
  }

  /** Sitting up in the bow, looking where they are going. */
  function dog() {
    const w = o.who
    if (w <= 0) return
    const nod = 0.03 * a.look
    line([0.98, 0.4, 0], [1.22, 0.82, 0], 0.3, 0.2, 0.2, w)
    line([1.24, 0.4, 0.05], [1.24, 0.72, 0.03], 0.09, 0.11, 0.24, w)
    line([1.2, 0.94 + nod, 0], [1.42, 0.92 + nod * 2, 0], 0.21, 0.12, 0.26, w)
    line([1.16, 1.03 + nod, 0], [1.1, 0.88 + nod, 0], 0.08, 0.1, 0.05, w)
    line([0.94, 0.42, 0], [0.72, 0.58 + 0.04 * Math.sin(a.clock * 9), 0], 0.08, 0.05, 0.2, w)
  }

  /** Sitting in the stern, knees up. From the hips they lean, with the rod or with the stroke. */
  function rower() {
    const w = o.who
    const lean = a.lean + (boat.pose.reach - a.lean) * a.oar
    const hip: V = [-0.8, 0.34, 0]
    const up = (h: number, l = 0): V => [hip[0] - Math.sin(lean) * h, hip[1] + Math.cos(lean) * h, l]
    const twist = 0.1 * a.oar * boat.pose.across
    for (const k of [-1, 1]) {
      const knee: V = [-0.36, 0.6, 0.13 * k]
      line([hip[0], hip[1] + 0.04, 0.1 * k], knee, 0.2, 0.15, style.legs, w)
      line(knee, [-0.24, 0.24, 0.13 * k], 0.14, 0.1, Math.max(0, style.legs - 0.02), w)
    }
    line(up(-0.06), up(0.34), 0.34 + 0.06 * Math.abs(s), 0.36 + 0.08 * Math.abs(s), style.shirt, w)
    line(up(0.34), up(0.56), 0.36 + 0.08 * Math.abs(s), 0.2, style.shirt + 0.02, w)
    // Both hands on the rod, or one of them at the line; or one at the paddle's top and one down its shaft.
    const g = a.grip()
    const hold: V = [g[0], g[1], 0]
    const line2: V = [a.float[0], a.float[1], 0.05]
    const low = lerp(top, blade, 0.42)
    for (const k of [-1, 1]) {
      const shoulder = up(0.47, 0.17 * k)
      const over = lerp(top, low, 0.5 + 0.5 * k * boat.pose.across)
      // As far as an arm goes, and no further.
      const far = Math.hypot(line2[0] - shoulder[0], line2[1] - shoulder[1])
      const at = k > 0 ? lerp(hold, lerp(shoulder, line2, Math.min(1, 0.66 / Math.max(0.01, far))), a.reach) : hold
      const hand = lerp(lerp(at, [-0.42, 0.56, 0.1 * k], a.laid), over, a.oar)
      const mid = lerp(shoulder, hand, 0.5)
      const elbow: V = [mid[0], mid[1] - 0.08, mid[2] + 0.06 * k]
      line(shoulder, elbow, 0.13, 0.11, Math.max(0, style.shirt - 0.06), w)
      line(elbow, hand, 0.1, 0.08, 0.3, w)
    }
    line(up(0.54), up(0.74), 0.17, 0.17, 0.45, w)
    const nod = 0.09 * a.look + twist * 0.3
    const flip = m === undefined ? 1 : -1
    const brim = put(up(0.73))
    const tip = 0.05 * a.look * metre
    const flat = (at: P[], light: number) => fill(out, at, (x, y) => [x, y], light, alpha * w)
    if (style.hat === 'cone') {
      // It is as round from any side; it tips with the head.
      const peak = put(up(1.0))
      const r = 0.31 * metre
      const hat: P[] = [[brim[0] - r, brim[1] - tip * flip], [peak[0] + nod * metre * 0.4, peak[1]], [brim[0] + r, brim[1] + tip * flip], [brim[0], brim[1] - 0.04 * metre * flip]]
      flat(hat, 0.98)
      flat([hat[1], hat[2], hat[3]], 0.72)
      return
    }
    // A head, and what is on it.
    line(up(0.6), up(0.82), 0.2, 0.2, 0.5, w)
    const crown = (r: number, from: number, to: number, light: number) => {
      const [lo, hi] = [put(up(from)), put(up(to))]
      const ring: P[] = Array.from({ length: 7 }, (_, i) => {
        const a2 = (Math.PI * i) / 6
        return [lo[0] + Math.cos(a2) * r * metre + nod * metre * 0.3, lo[1] + (hi[1] - lo[1]) * Math.sin(a2)]
      })
      flat(ring, light)
    }
    if (style.hat === 'straw') {
      const r = 0.34 * metre
      const h = 0.05 * metre * flip
      const at = put(up(0.79))
      flat([[at[0] - r, at[1] - tip * flip], [at[0], at[1] + h], [at[0] + r, at[1] + tip * flip], [at[0], at[1] - h]], 0.86)
      crown(0.15, 0.79, 0.95, 0.98)
      line(up(0.81), up(0.835), 0.29, 0.29, 0.16, w)
    } else if (style.hat === 'cap') {
      crown(0.14, 0.77, 0.93, 0.08)
      const [x, y] = put(up(0.79))
      const ahead = Math.sign(c || 1) * Math.max(0.35, Math.abs(c))
      bar(out, [x, y], [x + 0.26 * ahead * metre, y - 0.02 * metre * flip], Math.max(0.8, 0.06 * metre), 0.8, 0.08, alpha * w)
    } else {
      crown(0.15, 0.72, 0.95, 0.2)
      line(up(0.72), up(0.58), 0.22, 0.16, 0.2, w)
    }
  }

  /** The rod bends at the end, more with something on it. */
  function tackle() {
    const w = o.who
    const on = (u: number): V => {
      const [x, y] = a.along(u)
      const butt = 0.28 * (1 - u) * (1 - u)
      return [x - butt * Math.cos(a.rod), y - butt * Math.sin(a.rod), -0.12 * a.laid]
    }
    for (let i = 0; i < 5; i += 1) bar(out, put(on(i / 5)), put(on((i + 1) / 5)), 1.15 - 0.12 * i, 1.05 - 0.12 * i, 0, alpha * 0.9 * w)
    const tip = on(1)
    const [fx, fy] = a.float
    // Slack while it waits, straight with something hanging on it.
    const sag = 0.02 + 0.5 * Math.max(0, 1 - Math.hypot(fx - tip[0], fy - tip[1]) / LINE) * (1 - a.laid)
    const thread = (u: number): V => [tip[0] + (fx - tip[0]) * u, tip[1] + (fy - tip[1]) * u - sag * 2 * u * (1 - u), 0]
    if (m === undefined && a.laid < 0.98) for (let i = 0; i < 5; i += 1) bar(out, put(thread(i / 5)), put(thread((i + 1) / 5)), 0.5, 0.5, 0.1, 0.5 * w * (1 - a.laid))
    if (a.fish) {
      const f = Math.sin(a.clock * 17) * 0.05
      fill(out, [[fx - 0.08, fy], [fx - 0.09 + f, fy - 0.24], [fx - 0.09 + f, fy - 0.42], [fx + 0.1 + f, fy - 0.42], [fx + 0.09, fy - 0.24], [fx + 0.05, fy]], (x, y) => put([x, y, 0]), 1, alpha * w)
    } else if (a.laid < 0.98) bar(out, put([fx, fy - 0.05, 0]), put([fx, fy + 0.14, 0]), 1.3, 1.1, 1, alpha * w * (1 - a.laid))
  }
}

/** Where a point in the boat is on the water: along `x`, and `out` from whoever looks. */
export const onWater = (boat: Boat, f: number, l: number) => ({
  x: boat.x + f * Math.cos(boat.way) - l * Math.sin(boat.way),
  out: boat.out + f * Math.sin(boat.way) + l * Math.cos(boat.way),
})
