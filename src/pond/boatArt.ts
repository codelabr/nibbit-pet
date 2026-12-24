/**
 * The boat and whoever is in it, drawn in the round: every point of it has a
 * place along the boat, across it and up from the water, so it can come about
 * and be seen from the bow, the side and everywhere between, and nothing in it
 * has to be turned over half way. Flat shapes in light and dark, as the
 * cattle are (`cattleArt.ts`). Pure.
 */

import type { Angler } from './angler.ts'
import { ROD } from './angler.ts'
import { BACK, type Boat, paddleAt, SWING } from './boat.ts'
import { bar, fill, type P, type Tris } from './far.ts'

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

/** Along the hull: how wide it is and how high its side, and where its foot is. */
const STATIONS = Array.from({ length: 11 }, (_, i) => {
  const s = -1 + i / 5
  const full = Math.sqrt(Math.max(0, 1 - Math.abs(s) ** 2.6))
  return {
    top: 2.25 * s + 0.05,
    foot: 1.9 * s,
    wide: 0.56 * full,
    low: 0.4 * full,
    high: 0.27 + 0.33 * Math.abs(s) ** 2.4 + (s > 0 ? 0.06 * s * s : 0),
  }
})

const lerp = (a: V, b: V, u: number): V => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]

/**
 * `who`: 0..1, how much of anybody is there. `mirror` draws it upside down in
 * the water: paler and broken.
 */
export function drawBoat(out: Tris, boat: Boat, a: Angler, at: Lie, o: { who: number; lamp: number; mirror?: number }) {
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

  const lamp = o.lamp * o.who
  if (lamp > 0) {
    const mid = put([0.55, 0.75, 0])
    const flip = m === undefined ? 1 : 0.85
    // Brightest at the wick, and nothing at the edge.
    for (const [r, k] of [[2.1, 0.22], [0.8, 0.4]])
      for (let i = 0; i < 20; i += 1) {
        out.corner(mid[0], mid[1], 2, k * lamp * (m === undefined ? 1 : 0.6))
        for (const j of [i, i + 1]) out.corner(mid[0] + r * metre * Math.cos((j / 10) * Math.PI), mid[1] + r * metre * flip * Math.sin((j / 10) * Math.PI), 2, 0)
      }
  }

  // ── The paddle, on whichever side it is: behind everything or before it ──
  const p = paddleAt(boat.doing, boat.phase)
  const laidTop: V = [-0.5, 0.36, 0.2]
  const laidBlade: V = [1.15, 0.4, 0.2]
  const top = lerp(laidTop, [p.top[0], p.top[1], p.top[2] * boat.side], a.oar)
  const blade = lerp(laidBlade, [p.blade[0], p.blade[1], p.blade[2] * boat.side], a.oar)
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
  const side = (k: number, light: number) => {
    for (let i = 0; i + 1 < STATIONS.length; i += 1) {
      const [e, f] = [STATIONS[i], STATIONS[i + 1]]
      quad([e.top, e.high, k * e.wide], [f.top, f.high, k * f.wide], [e.foot, -0.05, k * e.low], [f.foot, -0.05, k * f.low], light)
    }
  }
  side(-near, 0.1)
  for (let i = 0; i + 1 < STATIONS.length; i += 1) {
    const [e, f] = [STATIONS[i], STATIONS[i + 1]]
    quad([e.top, e.high, e.wide], [f.top, f.high, f.wide], [e.top, e.high, -e.wide], [f.top, f.high, -f.wide], 0.24)
  }

  if (o.who > 0) rower()
  side(near, 0.05)
  for (let i = 0; i + 1 < STATIONS.length; i += 1) {
    const [e, f] = [STATIONS[i], STATIONS[i + 1]]
    line([e.top, e.high, near * e.wide], [f.top, f.high, near * f.wide], 0.07, 0.07, 0.36)
  }
  if (lamp > 0) line([0.55, 0.4, 0], [0.55, 0.82, 0], 0.14, 0.14, 2)
  if (!beyond) paddle()
  if (o.who > 0) tackle()

  /** Sitting in the stern, knees up. From the hips they lean, with the rod or with the stroke. */
  function rower() {
    const w = o.who
    // Forward to where the blade goes in, and back with the pull.
    const reach = boat.doing === 'stroke' ? -0.5 * ((p.blade[0] - BACK) / SWING) + 0.14 : -0.05
    const lean = a.lean + (reach - a.lean) * a.oar
    const hip: V = [-0.8, 0.34, 0]
    const up = (h: number, l = 0): V => [hip[0] - Math.sin(lean) * h, hip[1] + Math.cos(lean) * h, l]
    const twist = 0.1 * a.oar * boat.side
    for (const k of [-1, 1]) {
      const knee: V = [-0.36, 0.6, 0.13 * k]
      line([hip[0], hip[1] + 0.04, 0.1 * k], knee, 0.2, 0.15, 0.1, w)
      line(knee, [-0.24, 0.24, 0.13 * k], 0.14, 0.1, 0.08, w)
    }
    line(up(-0.06), up(0.34), 0.34 + 0.06 * Math.abs(s), 0.36 + 0.08 * Math.abs(s), 0.3, w)
    line(up(0.34), up(0.56), 0.36 + 0.08 * Math.abs(s), 0.2, 0.32, w)
    // Both hands on the rod, or one at the paddle's top and one down its shaft.
    const g = a.grip()
    const hold: V = [g[0], g[1], 0]
    const low = lerp(top, blade, 0.42)
    for (const k of [-1, 1]) {
      const shoulder = up(0.47, 0.17 * k)
      const over = k === boat.side ? low : top
      const hand = lerp(lerp(hold, [-0.42, 0.56, 0.1 * k], a.laid), over, a.oar)
      const mid = lerp(shoulder, hand, 0.5)
      const elbow: V = [mid[0], mid[1] - 0.08, mid[2] + 0.06 * k]
      line(shoulder, elbow, 0.13, 0.11, 0.26, w)
      line(elbow, hand, 0.1, 0.08, 0.3, w)
    }
    line(up(0.54), up(0.74), 0.17, 0.17, 0.45, w)
    // The hat is as round from any side; it tips with the head.
    const nod = 0.09 * a.look + twist * 0.3
    const brim = put(up(0.73))
    const peak = put(up(1.0))
    const tip = 0.05 * a.look * metre
    const r = 0.31 * metre
    const flip = m === undefined ? 1 : -1
    const hat: P[] = [[brim[0] - r, brim[1] - tip * flip], [peak[0] + nod * metre * 0.4, peak[1]], [brim[0] + r, brim[1] + tip * flip], [brim[0], brim[1] - 0.04 * metre * flip]]
    fill(out, hat, (x, y) => [x, y], 0.98, alpha * w)
    fill(out, [hat[1], hat[2], hat[3]], (x, y) => [x, y], 0.72, alpha * w)
  }

  /** The rod bends at the end, more with something on it. */
  function tackle() {
    const w = o.who
    const bend = (a.fish ? 0.5 : a.act === 'cast' || a.act === 'back' ? 0.24 : 0.12) * (1 - a.laid)
    const [gx, gy] = a.grip()
    const on = (u: number): V => {
      const k = a.rod - bend * u * u
      return [gx + Math.cos(k) * ROD * u - 0.25 * (1 - u), gy + Math.sin(k) * ROD * u - 0.12 * (1 - u) * (1 - a.laid), -0.12 * a.laid]
    }
    for (let i = 0; i < 5; i += 1) bar(out, put(on(i / 5)), put(on((i + 1) / 5)), 1.15 - 0.12 * i, 1.05 - 0.12 * i, 0, alpha * 0.9 * w)
    const tip = on(1)
    const [fx, fy] = a.float
    // Slack while it waits, straight with something hanging on it.
    const sag = a.act === 'wait' ? 0.35 : 0.04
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
