/**
 * People on the far bank, in metres, seen from the side: twelve pixels of one
 * over there, so it is the way they walk that tells who it is, and what they
 * carry: a hoe on the shoulder, two baskets on a pole, a school bag, a long
 * white dress on a bicycle. Feet stay where they are put down. Pure.
 */

import { bar, fill, type P, type Put, type Tris } from './far.ts'
import { type Body, type Fisher, type Flier, handOf, strideOf } from './folk.ts'

const [HIP, THIGH, SHIN] = [0.8, 0.42, 0.41]
const TAU = Math.PI * 2

/** Where a foot is in the stride, from under the hip: along, and up. */
export function footAt(u: number, stride: number): P {
  const p = ((u % 1) + 1) % 1
  if (p < 0.6) return [stride * (0.3 - p), 0]
  const w = (p - 0.6) / 0.4
  return [stride * (-0.3 + 0.6 * w * w * (3 - 2 * w)), 0.13 * Math.sin(Math.PI * w)]
}

function knee(hip: P, foot: P): P {
  const [dx, dy] = [foot[0] - hip[0], foot[1] - hip[1]]
  const d = Math.min(THIGH + SHIN - 1e-3, Math.hypot(dx, dy) || 1e-3)
  const along = (THIGH ** 2 - SHIN ** 2 + d * d) / (2 * d)
  const off = Math.sqrt(Math.max(0, THIGH ** 2 - along ** 2))
  const [ux, uy] = [dx / d, dy / d]
  return [hip[0] + ux * along - uy * off, hip[1] + uy * along + ux * off]
}

/** `at` puts metres from their feet on the screen; `metre` is px; `alpha` thins all of it; `dark` 0..1, whether they need a light. */
export function drawPerson(out: Tris, b: Body, at: Put, metre: number, o: { alpha?: number; dark?: number } = {}) {
  const alpha = o.alpha ?? 1
  const dark = o.dark ?? 0
  // What is white is white in the sun, and grey after it.
  const white = 1 + 0.5 * (1 - dark)
  const s = b.size
  const m = metre * s
  const face = b.face
  const put: Put = (x, y) => at(x * s * face, y * s + b.hop)
  const line = (p: P, q: P, wa: number, wb: number, light: number, k = 1, least = 0.75) =>
    bar(out, put(...p), put(...q), Math.max(least, wa * m), Math.max(least, wb * m), light, alpha * k)
  const shape = (points: P[], light: number, k = 1) => fill(out, points, put, light, alpha * k)

  if (b.bike) wheels()
  const seat: P = [-0.16, 0.93]
  const bob = 0.022 * Math.cos(b.gait * TAU * 2) * Math.min(1, b.v)
  const hip: P = b.bike ? seat : [-0.12 * b.low, HIP - bob - 0.34 * b.low]
  const lean = b.lean + 0.5 * b.low
  const up = (h: number, f = 0): P => [hip[0] + Math.sin(lean) * h + Math.cos(lean) * f, hip[1] + Math.cos(lean) * h - Math.sin(lean) * f]
  const legs = b.dress ? white : 0
  const top = b.top > 0.75 ? white * b.top : b.top

  // ── Legs, the far one first ──
  const long = strideOf(b) / (0.45 + 0.55 * s)
  const go = Math.min(1, b.v / 0.25)
  for (const k of [1, 0]) {
    let foot: P
    if (b.bike) {
      const a = (b.gait + k / 2) * TAU
      foot = [0.02 + 0.16 * Math.sin(a), 0.32 - 0.16 * Math.cos(a)]
    } else {
      const f = footAt(b.gait + k / 2, long)
      foot = [f[0] * go + (k ? -0.07 : 0.07) * (1 - go), f[1] * go]
    }
    const j = knee(hip, foot)
    line(hip, j, 0.16, 0.12, legs + 0.05 * k, 1)
    line(j, foot, 0.11, 0.08, legs + 0.05 * k, 1)
    if (!b.bike) line(foot, [foot[0] + 0.12, foot[1] + 0.02], 0.07, 0.05, 0.08, 1, 0.6)
  }
  if (b.dress) {
    // The skirt of it flies out behind.
    const f = 0.06 * Math.sin(b.clock * 7)
    shape([up(0.12, 0.08), up(0.1, -0.12), [hip[0] - 0.62, hip[1] - 0.18 + f], [hip[0] - 0.5, hip[1] - 0.4 - f], [hip[0] - 0.02, hip[1] - 0.42]], white, 0.95)
  }
  if (b.child) small()

  // ── Back, neck and head ──
  line(up(-0.04), up(0.5), 0.23, 0.29, top)
  if (b.load === 'pack') shape([up(0.14, -0.1), up(0.5, -0.1), up(0.48, -0.29), up(0.16, -0.31)], 0.16)
  if (b.load === 'bag') shape([[hip[0] - 0.02, 0.98], [hip[0] - 0.24, 0.94], [hip[0] - 0.26, 0.66], [hip[0] + 0.02, 0.68]], 0.62)
  line(up(0.5), up(0.6), 0.1, 0.1, 0.45)
  line(up(0.58, 0.02), up(0.8, 0.03), 0.19, 0.2, 0.42)
  line(up(0.68, -0.05), up(0.82, 0.02), 0.2, 0.2, 0.06)
  if (b.hat === 'cone') {
    shape([up(0.7, -0.32), up(0.97, 0.01), up(0.7, 0.32)], white)
    shape([up(0.7, 0.04), up(0.97, 0.01), up(0.7, 0.32)], 0.74)
  } else if (b.hat === 'cap') {
    line(up(0.79, -0.08), up(0.8, 0.1), 0.1, 0.1, 0.72)
    line(up(0.77, 0.08), up(0.76, 0.22), 0.045, 0.04, 0.72)
  }

  // ── Arms and what is in them ──
  const shoulder = up(0.46)
  const arm = (hand: P, k = 0) => {
    const [mx, my] = [(shoulder[0] + hand[0]) / 2, (shoulder[1] + hand[1]) / 2]
    const e: P = [mx - 0.05, my - 0.07]
    line(shoulder, e, 0.09, 0.08, Math.max(0, top + 0.06 - 0.12 * k))
    line(e, hand, 0.075, 0.065, b.dress ? white : 0.3 - 0.1 * k)
  }
  const swing = (k: number): P => {
    const a = 0.5 * Math.sin((b.gait + k / 2) * TAU + Math.PI / 2 + Math.PI) * Math.min(1, b.v / 1.1)
    return [shoulder[0] + 0.52 * Math.sin(a) + 0.04, shoulder[1] - 0.52 * Math.cos(a)]
  }
  if (b.bike) arm([0.4, 1.0])
  else if (b.reach > 0.03 || b.load === 'kite') {
    const [hx, hy] = handOf({ ...b, face: 1 })
    const held: P = [hx / s, (hy - b.hop) / s]
    const w = Math.min(1, b.reach * 2)
    const free = swing(0)
    arm([free[0] + (held[0] - free[0]) * w, free[1] + (held[1] - free[1]) * w])
    arm(w > 0.5 && b.load === 'kite' ? [held[0] - 0.04, held[1] - 0.22] : swing(1), 1)
  } else if (b.load === 'hoe') {
    line([-0.72, 1.5 - bob], [0.42, 1.18 - bob], 0.05, 0.05, 0.3, 1, 0.7)
    line([-0.72, 1.52 - bob], [-0.78, 1.28 - bob], 0.09, 0.13, 0.12)
    arm([0.36, 1.19 - bob])
    arm(swing(1), 1)
  } else if (b.load === 'pole') {
    // It gives at every step, and the baskets come up a moment later.
    const give = 0.05 * Math.cos(b.gait * TAU * 2 - 1.1) * Math.min(1, b.v)
    const y = 1.34 - bob
    for (const k of [-1, 1]) {
      const end: P = [0.8 * k, y - 0.13 + give]
      line([0, y], [0.42 * k, y - 0.02], 0.05, 0.05, 0.3, 1, 0.7)
      line([0.42 * k, y - 0.02], end, 0.05, 0.04, 0.3, 1, 0.7)
      const low = 0.44 + give * 1.5
      for (const q of [-0.2, 0.2]) line(end, [0.8 * k + q, low], 0.02, 0.02, 0.35, 0.7, 0.45)
      shape([[0.8 * k - 0.24, low], [0.8 * k + 0.24, low], [0.8 * k + 0.16, low - 0.2], [0.8 * k - 0.16, low - 0.2]], 0.55)
      shape([[0.8 * k - 0.22, low - 0.01], [0.8 * k - 0.08, low + 0.1], [0.8 * k + 0.1, low + 0.09], [0.8 * k + 0.22, low - 0.01]], 0.2)
    }
    arm([0.3, y - 0.02])
    arm(swing(1), 1)
  } else {
    arm(swing(1), 1)
    arm(swing(0))
  }
  if (b.brolly > 0.03 && b.load !== 'pole') {
    const w = 0.56 * (0.3 + 0.7 * b.brolly)
    const y = 1.82
    line([0.16, 1.1], [0.1, y + 0.1], 0.03, 0.03, 0.2, b.brolly, 0.5)
    shape([[0.1 - w, y], [0.1 - w * 0.6, y + 0.17], [0.1, y + 0.24], [0.1 + w * 0.6, y + 0.17], [0.1 + w, y], [0.1, y + 0.05]], 0.3, b.brolly)
  }
  if (dark > 0.3 && (b.bike || b.load === 'hoe' || b.load === 'bag')) glow(out, put(b.bike ? 0.55 : 0.4, b.bike ? 0.85 : 0.8), 0.95 * metre, 0.55 * alpha * dark)

  function wheels() {
    // Twice round for once of the pedals.
    const spin = b.gait * 2
    for (const x of [-0.53, 0.53]) {
      let last: P = [x + 0.33, 0.33]
      for (let i = 1; i <= 12; i += 1) {
        const a = (i / 12) * TAU
        const q: P = [x + 0.33 * Math.cos(a), 0.33 + 0.33 * Math.sin(a)]
        line(last, q, 0.035, 0.035, 0.08, 1, 0.55)
        last = q
      }
      const a = -spin * TAU
      for (const k of [0, 0.5]) line([x + 0.3 * Math.cos(a + k * Math.PI), 0.33 + 0.3 * Math.sin(a + k * Math.PI)], [x - 0.3 * Math.cos(a + k * Math.PI), 0.33 - 0.3 * Math.sin(a + k * Math.PI)], 0.01, 0.01, 0.4, 0.35, 0.4)
    }
    for (const [p, q] of [[[-0.53, 0.33], [0.02, 0.32]], [[-0.53, 0.33], [-0.14, 0.76]], [[0.02, 0.32], [-0.17, 0.88]], [[0.02, 0.32], [0.38, 0.78]], [[-0.14, 0.76], [0.38, 0.8]], [[0.36, 0.98], [0.53, 0.33]]] as [P, P][])
      line(p, q, 0.035, 0.035, 0.1, 1, 0.6)
    line([-0.8, 0.72], [-0.2, 0.72], 0.04, 0.04, 0.12, 1, 0.6)
  }
  /** On the back, holding on. */
  function small() {
    line([-0.55, 0.78], [-0.3, 0.62], 0.12, 0.09, 0.1)
    line([-0.3, 0.62], [-0.32, 0.4], 0.09, 0.06, 0.1)
    line([-0.57, 0.76], [-0.52, 1.12], 0.2, 0.22, white)
    shape([[-0.66, 0.82], [-0.62, 1.12], [-0.78, 1.1], [-0.82, 0.84]], 0.18)
    line([-0.52, 1.06], [-0.24, 1.02], 0.07, 0.06, 0.5)
    line([-0.51, 1.16], [-0.49, 1.35], 0.16, 0.17, 0.35)
    line([-0.54, 1.29], [-0.44, 1.35], 0.12, 0.12, 0.66)
  }
}

/** A light with nothing at its edge. */
export function glow(out: Tris, at: P, r: number, alpha: number, flat = 1) {
  for (let i = 0; i < 14; i += 1) {
    out.corner(at[0], at[1], 2, alpha)
    for (const j of [i, i + 1]) out.corner(at[0] + r * Math.cos((j / 14) * TAU), at[1] + r * flat * Math.sin((j / 14) * TAU), 2, 0)
  }
}

/** The kite and its line. `at` puts metres on the screen from under whoever flies it; `light` is how it stands out from the sky. */
export function drawKite(out: Tris, f: Flier, at: Put, metre: number, light: number) {
  const k = f.kite
  const [hx, hy] = handOf(f)
  const hand: P = [f.x + hx, hy]
  const [c, s] = [Math.cos(k.roll), Math.sin(k.roll)]
  const put: Put = (x, y) => at(k.x + x * c - y * s, k.y + x * s + y * c)
  if (k.line > 0.9) {
    // The line hangs in the wind, a little under straight.
    const sag = 0.05 * k.line
    let last = at(...hand)
    for (let i = 1; i <= 10; i += 1) {
      const u = i / 10
      const q = at(hand[0] + (k.x - hand[0]) * u, hand[1] + (k.y - hand[1]) * u - sag * 4 * u * (1 - u) * 0.5)
      bar(out, last, q, 0.5, 0.45, light, 0.45)
      last = q
    }
  }
  if (k.shape === 'crescent') {
    // The kite of the river villages: two horns, a body between, and a flute across it that hums.
    const span = 1.25
    const bend: P[] = Array.from({ length: 9 }, (_, i) => {
      const u = i / 4 - 1
      return [span * u, 0.36 * (1 - u * u) - 0.16]
    })
    const under: P[] = Array.from({ length: 9 }, (_, i) => {
      const u = 1 - i / 4
      return [span * u, -0.16 - 0.2 * (1 - u * u)]
    })
    fill(out, [...bend, ...under.slice(1, 8)], put, light)
    fill(out, [[-0.09, -0.3], [0.09, -0.3], [0.2, -0.86], [0, -0.74], [-0.2, -0.86]], put, light)
    bar(out, put(-0.42, 0.3), put(0.42, 0.3), Math.max(0.8, 0.09 * metre), Math.max(0.8, 0.09 * metre), light, 1)
  } else fill(out, [[0, 0.62], [0.46, 0.12], [0, -0.62], [-0.46, 0.12]], put, light)
  let last = put(0, k.shape === 'diamond' ? -0.6 : -0.78)
  k.tail.forEach((p, i) => {
    const q = at(p.x, p.y - (k.shape === 'diamond' ? 0.6 : 0.78))
    bar(out, last, q, 1.05 - 0.07 * i, 1 - 0.07 * i, light, 0.8)
    last = q
  })
}

/**
 * Somebody after fish with a lamp on their head: to the shins in the water,
 * a spear in one hand and a basket at the hip, and the light going over the
 * water in front of them. `at` puts metres from where they stand on the
 * screen; `slant` is how much of a metre towards us shows.
 */
export function drawFisher(out: Tris, f: Fisher, at: Put, metre: number, slant: number, t: number) {
  const deep = Math.max(0, Math.min(0.36, -f.back * 0.3))
  const put: Put = (x, y) => at(x, Math.max(0, y - deep))
  const s = f.size
  const lean = f.lean
  const head: P = [f.face * (Math.sin(lean) * 0.75 + 0.12) * s, (HIP + Math.cos(lean) * 0.75) * s - deep]
  if (deep > 0.1) {
    // On the water: a pool of it where the lamp points, and its long broken image towards us.
    const spot = f.face * f.beam
    const pool = at(spot, 0)
    glow(out, pool, 1.7 * metre, 0.5, slant * 1.3)
    glow(out, pool, 0.8 * metre, 0.6, slant * 1.3)
    const h = at(...head)
    const foot = at(0, 0)
    for (let i = 0; i < 9; i += 1) {
      const y = foot[1] - (i + 0.5) * 0.42 * metre
      const w = (0.5 + 0.09 * i + 0.22 * Math.sin(t * 3.1 + i * 2.3)) * metre
      const x = h[0] + 0.12 * metre * Math.sin(t * 2.2 + i * 1.7)
      bar(out, [x - w / 2, y], [x + w / 2, y], 1.1, 1.1, 2, 0.5 * (1 - i / 9) * (0.6 + 0.4 * Math.sin(t * 4.3 + i * 1.9)))
    }
    // The beam itself, just to be guessed at in the damp air.
    const [a, b, c] = [h, at(spot - 0.7, 0), at(spot + 0.7, 0)]
    out.corner(a[0], a[1], 2, 0.34)
    out.corner(b[0], b[1], 2, 0.05)
    out.corner(c[0], c[1], 2, 0.05)
  }
  // The basket, the spear, and what is on it.
  fill(out, [[-0.12, 0.95], [-0.34, 0.92], [-0.36, 0.62], [-0.14, 0.62]].map(([x, y]) => [x * f.face, y] as P), put, 0.5)
  drawPerson(out, { ...f, reach: 0 }, put, metre)
  const grip: P = [f.face * 0.42, 1.02 - 0.3 * f.stab]
  const tip: P = [f.face * (0.95 + (f.beam - 0.95) * f.stab), 0.62 - 0.62 * f.stab + 0.25 * (f.doing === 'lift' ? 1 : 0) + deep]
  const butt: P = [grip[0] - (tip[0] - grip[0]) * 1.1, grip[1] - (tip[1] - grip[1]) * 1.1]
  bar(out, put(...butt), put(...tip), 0.7, 0.7, 0.6, 0.95)
  if (f.fish > 0.5) {
    const w = 0.05 * Math.sin(t * 19)
    fill(out, [[tip[0] - 0.2, tip[1] + w], [tip[0], tip[1] + 0.08], [tip[0] + 0.22, tip[1] - w], [tip[0], tip[1] - 0.06]], put, 1)
  }
  const lamp = at(head[0] + f.face * 0.1, head[1])
  glow(out, lamp, 0.95 * metre, 0.6)
  glow(out, lamp, 0.24 * metre, 1)
}
