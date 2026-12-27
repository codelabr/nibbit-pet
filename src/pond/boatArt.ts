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

/** How light the side of each is near by, where there are planks to be seen. */
const TONE: Record<Craft, number> = { sampan: 0.4, basket: 0.6, hooded: 0.52, skiff: 0.86, raft: 0.8 }
/** The grain of the wood: how far along, how long, how far up a plank, and how much lighter or darker, all 0..1. */
const GRAIN = (() => {
  const r = dice(8101)
  return Array.from({ length: 150 }, () => [r(), r(), r(), r()] as const)
})()

/** Corners there is room for: a boat near by with somebody in it, the same in the water, its wake and its rope. */
export const CORNERS = 16000

/** From the middle to the further end, metres. */
export const HALF: Record<Craft, number> = { sampan: 2.3, basket: 1.22, hooded: 3.15, skiff: 1.95, raft: 2.9 }
/** From the middle to either end, metres. */
export const ENDS: Record<Craft, readonly [bow: number, stern: number]> = { sampan: [2.3, 2.2], basket: [1.22, 1.22], hooded: [3.15, 2.75], skiff: [1.95, 1.95], raft: [2.95, 2.5] }
/** Where the end that is tied is, and how high: ahead of the middle, bow or stern. */
export const TIED: Record<Craft, readonly [bow: V, stern: V]> = {
  sampan: [[2.2, 0.58, 0], [-2.1, 0.54, 0]],
  basket: [[1.2, 0.46, 0], [-1.2, 0.46, 0]],
  hooded: [[3, 0.7, 0], [-2.6, 0.7, 0]],
  skiff: [[1.9, 0.5, 0], [-1.9, 0.5, 0]],
  raft: [[2.5, 0.22, 0], [-2.4, 0.12, 0]],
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
  // Near by there is more of it to be seen.
  const fine = Math.min(1, Math.max(0, (metre - 12) / 8))
  const line = (p: V, q: V, wa: number, wb: number, light: number, k = 1) => bar(out, put(p), put(q), Math.max(0.8, wa * metre), Math.max(0.8, wb * metre), light, alpha * k)
  const quad = (p: V, q: V, r: V, t: V, light: number, low = light, k = 1) => {
    const [a1, b1, c1, d1] = [put(p), put(q), put(r), put(t)]
    for (const [v, l] of [[a1, light], [b1, light], [c1, low], [c1, low], [b1, light], [d1, low]] as const) out.corner(v[0], v[1], l, alpha * k)
  }

  /** Four corners, each as light and as solid as it is. */
  const patch = (p: V, q: V, r: V, t: V, l: readonly [number, number, number, number], k: readonly [number, number, number, number] = [1, 1, 1, 1]) => {
    const at = [put(p), put(q), put(r), put(t)]
    for (const i of [0, 1, 2, 2, 1, 3]) out.corner(at[i][0], at[i][1], l[i], alpha * fine * k[i])
  }
  /** Near by, and not in the water: there it is broken up anyway. */
  const close = fine > 0 && m === undefined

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
        quad([e.top, e.high, k * e.wide], [f.top, f.high, k * f.wide], [e.foot, -0.05, k * e.low], [f.foot, -0.05, k * f.low], light, light * (1 - 0.42 * fine))
      }
    }
    /** A line along that side, `u` of the way up it. */
    const plank = (k: number, u: number, wide: number, light: number, alpha = 1) => {
      const at = (e: Station): V => [e.foot + (e.top - e.foot) * u, -0.05 + (e.high + 0.05) * u, k * (e.low + (e.wide - e.low) * u)]
      for (let i = 0; i + 1 < stations.length; i += 1) line(at(stations[i]), at(stations[i + 1]), wide, wide, light, alpha)
    }
    if (close) shade(stations.map((e) => [e.foot, near * e.low] as const))
    side(-near, hull.far)
    for (let i = 0; i + 1 < stations.length; i += 1) {
      const [e, f] = [stations[i], stations[i + 1]]
      quad([e.top, e.high, e.wide], [f.top, f.high, f.wide], [e.top, e.high, -e.wide], [f.top, f.high, -f.wide], hull.inside)
    }
    if (style.craft === 'basket') plank(-near, 1, 0.09, 0.7)
    if (close) {
      inside(hull)
      plank(-near, 1, 0.06, Math.max(0.6, hull.rim * 0.8), fine)
    }
    // The square end that is turned away, before whoever is in it; the other after.
    const end = (e: Station) => quad([e.top, e.high, e.wide], [e.top, e.high, -e.wide], [e.foot, -0.05, e.low], [e.foot, -0.05, -e.low], 0.46)
    const plate = (e: Station) => {
      if (!close) return
      patch([e.top, e.high, e.wide], [e.top, e.high, -e.wide], [e.foot, -0.05, e.low], [e.foot, -0.05, -e.low], [0.74, 0.62, 0.3, 0.22])
      line([e.top, e.high, e.wide], [e.top, e.high, -e.wide], 0.07, 0.07, 0.86, fine)
    }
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
      plate(s > 0 ? stern : bow)
      if (!close) plank(near, 0.5, 0.045, 0.34)
    }
    if (close) finish(hull)
    if (style.craft === 'basket' && !close) {
      // Woven: over one and under the next.
      for (const u of [0.25, 0.5, 0.75]) plank(near, u, 0.05, 0.26, 0.7)
      for (let i = 1; i + 1 < stations.length; i += 1) {
        const e = stations[i]
        line([e.top, e.high, near * e.wide], [e.foot, -0.02, near * e.low], 0.05, 0.05, i % 2 ? 0.3 : 0.78, 0.6)
      }
    }
    if (style.craft === 'hooded' && !close) plank(near, 0.6, 0.06, 0.5)
    plank(near, 1, 0.07, close ? Math.max(0.72, hull.rim) : hull.rim)
    if (close) {
      // The gunwale stands out over the side: lit along the top, and dark under it.
      const at = (e: Station, up: number): V => [e.top, e.high + up, near * e.wide * 1.02]
      for (let i = 0; i + 1 < stations.length; i += 1) line(at(stations[i], -0.055), at(stations[i + 1], -0.055), 0.035, 0.035, 0.06, 0.85 * fine)
    }
  }
  if (lamp > 0) {
    const [f, u] = LAMP
    line([f, u - 0.35, 0], [f, u + 0.07, 0], 0.14, 0.14, 2, 1 - fine)
    if (close) {
      // An oil lamp: its foot, the flame in the glass, and a cap with a ring to carry it by.
      line([f, u - 0.3, 0], [f, u - 0.18, 0], 0.2, 0.14, 0.16, fine)
      line([f, u - 0.18, 0], [f, u - 0.06, 0], 0.12, 0.18, 1.55, 0.8 * fine)
      line([f, u - 0.06, 0], [f, u + 0.08, 0], 0.18, 0.09, 1.55, 0.8 * fine)
      line([f, u - 0.15, 0], [f, u + 0.02, 0], 0.07, 0.03, 2, fine)
      line([f, u + 0.08, 0], [f, u + 0.13, 0], 0.13, 0.07, 0.14, fine)
      const ring = Array.from({ length: 9 }, (_, i): V => [f + 0.085 * Math.cos((Math.PI * i) / 8), u + 0.1 + 0.13 * Math.sin((Math.PI * i) / 8), 0])
      for (let i = 0; i < 8; i += 1) line(ring[i], ring[i + 1], 0.016, 0.016, 0.3, fine)
    }
  }
  if (!beyond) paddle()
  if (o.who > 0) tackle()

  /** The dark of it in the water along its foot: `foot` is ahead and to the left. */
  function shade(foot: readonly (readonly [number, number])[]) {
    for (let i = 0; i + 1 < foot.length; i += 1) {
      const [[f, l], [g, n]] = [foot[i], foot[i + 1]]
      // Less and less of it towards the ends.
      const [a1, b1] = [i, i + 1].map((k) => 0.55 * Math.min(1, 1.6 - 1.6 * Math.abs((2 * k) / (foot.length - 1) - 1)))
      patch([f, 0, l], [g, 0, n], [f, -0.26, l], [g, -0.26, n], [0, 0, 0, 0], [a1, b1, 0, 0])
    }
  }

  /** The side of it, near enough to see what it is made of. */
  function finish({ stations }: (typeof HULLS)[Exclude<Craft, 'raft'>]) {
    const tone = TONE[style.craft]
    const at = (i: number, u: number): V => {
      const k = Math.min(stations.length - 1.001, Math.max(0, i))
      const [e, g] = [stations[Math.floor(k)], stations[Math.floor(k) + 1]]
      const w = k - Math.floor(k)
      const mix = (a1: number, b1: number) => a1 + (b1 - a1) * w
      const [foot, top, high] = [mix(e.foot, g.foot), mix(e.top, g.top), mix(e.high, g.high)]
      return [foot + (top - foot) * u, -0.05 + (high + 0.05) * u, near * (mix(e.low, g.low) + (mix(e.wide, g.wide) - mix(e.low, g.low)) * u)]
    }
    const last = stations.length - 1
    // It turns away from the light towards its ends, and under.
    const lit = (i: number, u: number) => tone * (0.42 + 0.58 * u) * (1 - 0.34 * Math.abs((2 * i) / last - 1) ** 2.2)
    if (style.craft === 'basket') {
      const [across, up] = [44, 9]
      for (let i = 0; i < across; i += 1)
        for (let j = 0; j < up; j += 1) {
          const [a1, b1] = [(i * last) / across, ((i + 1) * last) / across]
          const over = (i + j) % 2 ? 1.22 : 0.74
          const [lo, hi] = [lit(a1, j / up) * over, lit(a1, (j + 1) / up) * over]
          patch(at(a1, (j + 1) / up), at(b1, (j + 1) / up), at(a1, j / up), at(b1, j / up), [hi * 1.1, hi * 0.8, lo * 0.9, lo * 0.65])
        }
      return
    }
    const rows = style.craft === 'skiff' ? 4 : 5
    for (let j = 0; j < rows; j += 1) {
      const own = 0.93 + 0.14 * GRAIN[j][0]
      for (let i = 0; i < last; i += 1) {
        const top = [lit(i, (j + 1) / rows), lit(i + 1, (j + 1) / rows)]
        const low = [lit(i, j / rows), lit(i + 1, j / rows)]
        patch(at(i, (j + 1) / rows), at(i + 1, (j + 1) / rows), at(i, j / rows), at(i + 1, j / rows), [top[0] * own * 1.06, top[1] * own * 1.06, low[0] * own * 0.94, low[1] * own * 0.94])
      }
    }
    for (const [a1, long, u, l] of GRAIN) {
      const from = a1 * last
      const to = Math.min(last, from + 0.25 + 1.3 * long)
      const up = 0.05 + 0.88 * u
      line(at(from, up), at(to, up), 0.012 + 0.012 * long, 0.008, Math.max(0, lit(from, up) + (l - 0.58) * 0.34), 0.5 * fine)
    }
    for (let j = 1; j < rows; j += 1) for (let i = 0; i < last; i += 1) line(at(i, j / rows), at(i + 1, j / rows), 0.022, 0.022, tone * 0.16, 0.9 * fine)
    // Where the water has been.
    for (let i = 0; i < last; i += 1) patch(at(i, 0.2), at(i + 1, 0.2), at(i, 0), at(i + 1, 0), [0.03, 0.03, 0.02, 0.02], [0, 0, 0.8, 0.8])
  }

  /** What there is in it, near enough to see: the ribs, the seats across it, and a paddle left lying. */
  function inside({ stations }: (typeof HULLS)[Exclude<Craft, 'raft'>]) {
    const across = (f: number, of: 'wide' | 'high') => {
      const i = Math.max(1, stations.findIndex((e) => e.top >= f))
      const [e, g] = [stations[i - 1], stations[i]]
      const u = Math.min(1, Math.max(0, (f - e.top) / (g.top - e.top || 1)))
      return e[of] + (g[of] - e[of]) * u
    }
    const [from, to] = [stations[0].top, stations[stations.length - 1].top]
    const wood = 0.34 + 0.3 * TONE[style.craft]
    // The side beyond, lit at the top, down to the boards in the shade of this one.
    for (let i = 0; i + 1 < stations.length; i += 1) {
      const [e, g] = [stations[i], stations[i + 1]]
      const wall = (n: Station, u: number, l: number): V => [n.foot * 0.96 + (n.top - n.foot * 0.96) * u, 0.1 + (n.high - 0.1) * u, -near * n.wide * l]
      patch(wall(e, 1, 1), wall(g, 1, 1), wall(e, 0, 0.6), wall(g, 0, 0.6), [wood, wood, wood * 0.42, wood * 0.42])
      patch(wall(e, 0, 0.6), wall(g, 0, 0.6), wall(e, 0.4, -0.95), wall(g, 0.4, -0.95), [wood * 0.4, wood * 0.4, 0.05, 0.05])
      line(wall(e, 0.55, 0.85), wall(g, 0.55, 0.85), 0.02, 0.02, wood * 0.3, 0.8 * fine)
    }
    for (let f = from + 0.4; f < to - 0.3; f += 0.36) {
      const w = across(f, 'wide')
      const rim = across(f, 'high') * 0.96
      line([f, rim, -near * w * 0.98], [f * 0.96, 0.14, -near * w * 0.55], 0.045, 0.035, wood * 1.15, 0.8 * fine)
      line([f + 0.035, rim, -near * w * 0.98], [f * 0.96 + 0.035, 0.14, -near * w * 0.55], 0.02, 0.02, 0.06, 0.7 * fine)
    }
    const seats = style.craft === 'basket' ? [0] : style.craft === 'hooded' ? [-1.35, 2.2] : [-1.05, 0.15, 1.2]
    for (const f of seats) {
      const high = Math.min(0.4, across(f, 'high') * 0.94)
      // It is narrower down there than at the rim.
      const w = across(f, 'wide') * (0.68 + 0.28 * (high / across(f, 'high')))
      const face = f + 0.14 * (s > 0 ? -1 : 1)
      // Its shadow, its edge, and the top of it with the light on.
      patch([f - 0.2, 0.2, -w * 0.7], [f + 0.2, 0.2, -w * 0.7], [f - 0.2, 0.2, w * 0.7], [f + 0.2, 0.2, w * 0.7], [0, 0, 0, 0], [0.6, 0.6, 0.6, 0.6])
      patch([face, high, -w], [face, high, w], [face, high - 0.09, -w], [face, high - 0.09, w], [0.2, 0.2, 0.1, 0.1])
      patch([f - 0.14, high, -near * w], [f + 0.14, high, -near * w], [f - 0.14, high, near * w], [f + 0.14, high, near * w], [0.92, 0.86, 0.74, 0.68])
      for (const k of [-0.06, 0.03, 0.09]) line([f + k, high, -w * 0.95], [f + k, high, w * 0.95], 0.012, 0.012, 0.42, 0.6 * fine)
    }
    if (o.who > 0.5 || style.craft === 'basket') return
    // Across the seats.
    const lie = style.craft === 'sampan' ? 0.35 : 0.46
    const [a1, b1, c1]: V[] = style.craft === 'hooded' ? [[-2.1, 0.46, 0.12], [-0.6, 0.46, 0.02], [0.1, 0.46, -0.03]] : [[-1.35, lie, 0.16], [0.35, lie, 0.02], [1.05, lie, -0.04]]
    const down = ([f, u, l]: V): V => [f, u - 0.05, l]
    line(down(a1), down(b1), 0.05, 0.05, 0.05, 0.7 * fine)
    line(down(b1), down(c1), 0.12, 0.2, 0.05, 0.7 * fine)
    line(a1, b1, 0.06, 0.06, 0.82, fine)
    line(b1, c1, 0.1, 0.19, 0.74, fine)
    line(b1, c1, 0.02, 0.02, 0.9, 0.8 * fine)
  }

  /** Bamboo side by side, tied across, the thin ends bent up ahead; a box to sit on and a basket for the catch. */
  function raft() {
    const n = 7
    if (close) shade([-2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.4].map((f) => [f, 0.66 * near] as const))
    for (let j = 0; j < n; j += 1) {
      const i = near < 0 ? n - 1 - j : j
      const l = -0.6 + (1.2 * i) / (n - 1)
      const light = 0.58 + 0.16 * (i % 2) - 0.05 * (i % 3)
      line([-2.4 - 0.08 * (i % 3), 0.06, l], [1.7, 0.06, l], 0.17, 0.15, light)
      line([1.7, 0.06, l], [2.45, 0.2, l * 0.96], 0.15, 0.12, light)
      line([2.45, 0.2, l * 0.96], [2.95, 0.48, l * 0.9], 0.12, 0.09, light + 0.06)
      if (close) culm(i, l)
    }
    for (const f of [-1.9, -0.2, 1.5]) {
      if (!close) line([f, 0.13, -0.66], [f, 0.13, 0.66], 0.09, 0.09, 0.14)
      else {
        // A pole across, and what it is lashed with.
        line([f, 0.17, -0.7], [f, 0.17, 0.7], 0.12, 0.12, 0.12, fine)
        line([f - 0.015, 0.2, -0.7], [f - 0.015, 0.2, 0.7], 0.07, 0.07, 0.62, fine)
        for (let i = 0; i < n; i += 1) line([f - 0.09, 0.19, -0.6 + 0.2 * i], [f + 0.09, 0.19, -0.56 + 0.2 * i], 0.03, 0.03, 0.9, 0.9 * fine)
      }
    }
    if (!close) {
      line([-0.8, 0.1, 0], [-0.8, 0.34, 0], 0.42, 0.42, 0.22)
      line([0.95, 0.1, 0], [0.95, 0.4, 0], 0.4, 0.3, 0.4)
      line([0.95, 0.4, 0], [0.95, 0.46, 0], 0.34, 0.34, 0.8)
      return
    }
    // The further of the two first.
    for (const what of s > 0 ? [pot, box] : [box, pot]) what()
  }

  /** One bamboo of it: round, lit from above, with its joints. */
  function culm(i: number, l: number) {
    const own = TONE.raft * (0.9 + 0.2 * GRAIN[i][0])
    const path = [[-2.4 - 0.08 * (i % 3), 0.06, l, 0.098], [-0.4, 0.06, l, 0.095], [1.7, 0.06, l, 0.088], [2.45, 0.2, l * 0.96, 0.07], [2.95, 0.48, l * 0.9, 0.05]] as const
    // Round it from the side beyond, over the top and under on this side.
    const ring = [[0.3, 0.5], [1.15, 0.95], [1.9, 1.16], [2.6, 0.7], [3.7, 0.1]] as const
    const on = ([f, u, at2, r]: readonly [number, number, number, number], a2: number): V => [f, u + r * Math.sin(a2), at2 - near * r * Math.cos(a2)]
    for (let k = 0; k + 1 < path.length; k += 1)
      for (let j = 0; j + 1 < ring.length; j += 1) {
        const [[a2, la], [b2, lb]] = [ring[j], ring[j + 1]]
        patch(on(path[k], a2), on(path[k + 1], a2), on(path[k], b2), on(path[k + 1], b2), [own * la, own * la, own * lb, own * lb])
      }
    for (let f = -2.2 + 0.3 * GRAIN[i + 9][1]; f < 2.6; f += 0.4 + 0.12 * GRAIN[i + 20][2]) {
      const k = Math.max(0, path.findIndex((p2) => p2[0] > f) - 1)
      const [p2, q2] = [path[k], path[k + 1]]
      const u = (f - p2[0]) / (q2[0] - p2[0])
      const at2 = [0, 1, 2, 3].map((n2) => p2[n2] + (q2[n2] - p2[n2]) * u) as unknown as [number, number, number, number]
      const next = [at2[0] + 0.035, at2[1], at2[2], at2[3]] as const
      for (let j = 0; j + 1 < ring.length; j += 1) {
        line(on(at2, ring[j][0]), on(at2, ring[j + 1][0]), 0.022, 0.022, 0.2, (j ? 0.75 : 0.3) * fine)
        if (j && j < 3) line(on(next, ring[j][0]), on(next, ring[j + 1][0]), 0.02, 0.02, 0.98, 0.7 * fine)
      }
    }
  }

  /** A wooden box to sit on. */
  function box() {
    const [f0, f1, u0, u1, w] = [-1.05, -0.58, 0.18, 0.5, 0.24]
    const end = s > 0 ? f0 : f1
    patch([f0, u1, near * w], [f1, u1, near * w], [f0, u0, near * w], [f1, u0, near * w], [0.42, 0.38, 0.2, 0.18])
    patch([end, u1, -w], [end, u1, w], [end, u0, -w], [end, u0, w], [0.3, 0.3, 0.14, 0.14])
    patch([f0, u1, -w], [f1, u1, -w], [f0, u1, w], [f1, u1, w], [0.86, 0.8, 0.78, 0.72])
    for (const u of [0.29, 0.4]) line([f0, u, near * w], [f1, u, near * w], 0.018, 0.018, 0.05, 0.9 * fine)
    line([f0, u1, near * w], [f1, u1, near * w], 0.025, 0.025, 0.96, 0.9 * fine)
  }

  /** The basket for the catch: narrow at the neck, woven. */
  function pot() {
    const mid = 0.95
    const rings = [[0.16, 0.17], [0.3, 0.22], [0.42, 0.2], [0.52, 0.13], [0.6, 0.15]] as const
    const on = ([u, r]: readonly [number, number], a2: number): V => {
      // Round whoever looks at it, whichever way the raft lies.
      const [x, z] = [r * Math.cos(a2), r * Math.sin(a2)]
      return [mid + x * c + z * s, u, z * c - x * s]
    }
    const n = 14
    for (let j = 0; j + 1 < rings.length; j += 1)
      for (let i = 0; i < n; i += 1) {
        const [a2, b2] = [Math.PI + (Math.PI * i) / n, Math.PI + (Math.PI * (i + 1)) / n]
        const lit = (0.36 + 0.5 * Math.max(0, Math.cos(a2 + 0.9 + Math.PI))) * ((i + j) % 2 ? 1.2 : 0.78)
        patch(on(rings[j + 1], a2), on(rings[j + 1], b2), on(rings[j], a2), on(rings[j], b2), [lit * 1.1, lit * 1.1, lit * 0.8, lit * 0.8])
      }
    const lip = rings[rings.length - 1]
    for (let i = 0; i < 2 * n; i += 1) patch(on(lip, (Math.PI * i) / n), on(lip, (Math.PI * (i + 1)) / n), [mid, lip[0], 0], [mid, lip[0], 0], [0.06, 0.06, 0.04, 0.04])
    for (let i = 0; i < 2 * n; i += 1) line(on(lip, (Math.PI * i) / n), on(lip, (Math.PI * (i + 1)) / n), 0.03, 0.03, 0.9, fine)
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
    if (close) thatch(from, to)
    for (const f of [from, (from + to) / 2, to]) for (let j = 0; j < n; j += 1) line(on(f, j), on(f, j + 1), 0.06, 0.06, 0.2, 0.85)
    if (Math.abs(s) > 0.2) arch(s > 0 ? from : to, 0.05)
  }

  /** Straw over the hoops, laid in courses from the one end to the other. */
  function thatch(from: number, to: number) {
    const [straws, courses] = [54, 5]
    const on = (f: number, a2: number, out2: number): V => [f, 0.36 + (0.86 + out2) * Math.sin(a2), (0.64 + out2) * Math.cos(a2)]
    for (let j = 0; j < straws; j += 1) {
      const a2 = (Math.PI * ((c > 0 ? j : straws - 1 - j) + 0.5)) / straws
      const high = Math.sin(a2)
      const facing = Math.cos(a2) * -Math.sign(c || 1)
      for (let k = 0; k < courses; k += 1) {
        const [r1, r2, r3] = GRAIN[(j * 7 + k * 31) % GRAIN.length]
        const long = (to - from) / courses
        const f = from + long * k
        const lit = 0.34 + 0.42 * high + 0.12 * facing + (r1 - 0.5) * 0.34
        line(on(f - 0.03 * r2, a2, 0.015), on(f + long * (0.45 + 0.3 * r2), a2, 0.03), 0.07, 0.06, Math.min(0.98, lit * 0.93), fine)
        line(on(f + long * (0.4 + 0.3 * r2), a2, 0.03), on(f + long * (1.02 + 0.1 * r3), a2, 0.045), 0.06, 0.03, Math.min(0.98, lit * 1.05), fine)
      }
    }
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

  /** An arm, a leg or a back: near by it is round, with the light on the upper side of it. */
  function limb(p: V, q: V, wa: number, wb: number, light: number, k = 1) {
    line(p, q, wa, wb, close ? Math.max(light, 0.24 * fine) * (1 - 0.35 * fine) : light, k)
    if (!close) return
    const [a1, b1] = [put(p), put(q)]
    const n = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]) || 1
    // To the side of it that is up, and a little to the left where neither is.
    let [nx, ny] = [-(b1[1] - a1[1]) / n, (b1[0] - a1[0]) / n]
    if (ny - 0.4 * nx < 0) [nx, ny] = [-nx, -ny]
    for (const [off, w, l] of [[0.1, 0.72, 0.92], [0.2, 0.4, 1.12]]) {
      const by = off * wa * metre
      const bw = off * wb * metre
      bar(out, [a1[0] + nx * by, a1[1] + ny * by], [b1[0] + nx * bw, b1[1] + ny * bw], w * wa * metre, w * wb * metre, Math.min(0.98, Math.max(light, 0.3) * l), k * fine)
    }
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
      limb([hip[0], hip[1] + 0.04, 0.1 * k], knee, 0.2, 0.15, style.legs, w)
      limb(knee, [-0.24, 0.24, 0.13 * k], 0.14, 0.1, Math.max(0, style.legs - 0.02), w)
    }
    limb(up(-0.06), up(0.34), 0.34 + 0.06 * Math.abs(s), 0.36 + 0.08 * Math.abs(s), style.shirt, w)
    limb(up(0.34), up(0.56), 0.36 + 0.08 * Math.abs(s), 0.2, style.shirt + 0.02, w)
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
      limb(shoulder, elbow, 0.13, 0.11, Math.max(0, style.shirt - 0.06), w)
      limb(elbow, hand, 0.1, 0.08, 0.3, w)
    }
    limb(up(0.54), up(0.74), 0.17, 0.17, 0.45, w)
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

/**
 * What an empty boat is tied to: a bamboo stake in the water by the bank, and
 * the rope to it, hanging. `foot` is where the stake stands, px, and `metre`
 * one there; `end` is where the rope is made fast in the boat. `tied`: 0..1.
 */
export function drawMooring(out: Tris, foot: P, end: P, metre: number, o: { stake: number; tied: number; seed: number; mirror: number; post?: { x: number; y: number } }) {
  if (o.post) return makeFast(out, [o.post.x, o.post.y], end, metre, 0.09 * metre, o.tied)
  const [x, y] = foot
  const lean = 0.05 + 0.1 * ((o.seed % 7) / 7)
  const wide = Math.max(1.2, 0.1 * metre)
  const on = (up: number): P => [x + lean * up * metre, y + up * metre]
  // Upside down in the water, broken by it.
  for (let i = 0; i < 6; i += 1) {
    const at = (k: number): P => [x + (lean * k * 0.2 + 0.05 * Math.sin(k * 1.7 + o.mirror)) * metre, y - k * 0.17 * metre]
    bar(out, at(i), at(i + 1), wide, wide, 0.3, 0.3 * o.stake * (1 - i / 8))
  }
  bar(out, on(-0.04), on(1.25), wide * 1.1, wide * 0.9, 0.5, o.stake)
  // Lit down one side, darker at the joints and where it is wet.
  bar(out, [on(0.1)[0] - wide * 0.22, on(0.1)[1]], [on(1.23)[0] - wide * 0.2, on(1.23)[1]], wide * 0.3, wide * 0.3, 0.84, 0.8 * o.stake)
  for (const up of [0.36, 0.78, 1.12]) bar(out, on(up - 0.018), on(up + 0.018), wide * 1.3, wide * 1.3, 0.16, 0.8 * o.stake)
  bar(out, on(-0.04), on(0.12), wide * 1.1, wide * 1.1, 0.08, 0.6 * o.stake)
  makeFast(out, on(0.65), end, metre, wide, o.tied)
}

/** The rope: three turns of it round something `wide` across, and from there to the boat's end. */
function makeFast(out: Tris, from: P, end: P, metre: number, wide: number, tied: number) {
  if (tied <= 0) return
  const thick = Math.max(0.9, 0.045 * metre)
  for (const up of [-0.05, 0, 0.05]) bar(out, [from[0], from[1] + (up - 0.02) * metre], [from[0], from[1] + (up + 0.02) * metre], wide * 1.5, wide * 1.5, up ? 0.92 : 0.4, tied)
  const sag = 0.16 * metre
  const hang = (u: number): P => [from[0] + (end[0] - from[0]) * u, from[1] + (end[1] - from[1]) * u - sag * 4 * u * (1 - u)]
  for (let i = 0; i < 8; i += 1) bar(out, hang(i / 8), hang((i + 1) / 8), thick, thick, 0.9, tied)
}

/** Where a point of the boat is on the screen, for a boat lying so. */
export function onBoat([f, u, l]: V, at: Lie): P {
  const [c, s] = [Math.cos(at.way), Math.sin(at.way)]
  const across = f * c - l * s
  return [at.x + (across - u * at.heel) * at.metre, at.y + (u + across * at.heel + (f * s + l * c) * at.slant) * at.metre]
}

/** Where a point in the boat is on the water: along `x`, and `out` from whoever looks. */
export const onWater = (boat: Boat, f: number, l: number) => ({
  x: boat.x + f * Math.cos(boat.way) - l * Math.sin(boat.way),
  out: boat.out + f * Math.sin(boat.way) + l * Math.cos(boat.way),
})
