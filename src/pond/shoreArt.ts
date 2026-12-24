/**
 * The far bank, painted: hills a long way off, a line of trees, a meadow with
 * grass in it, and a few trees standing nearer. Soft, with no outlines: what
 * is that far away has no edges, only shapes that are lighter or darker, and
 * paler the further they are.
 *
 * It is painted once for a size of screen and a season of the pond's life
 * (`grove.ts` says what stands there), and not in colours: red is how
 * light a thing is and green how far off, and `shore.ts` makes colours of the
 * two by the hour. (The numbers in here are those two, and no colour.)
 *
 * Trees are as tall as trees are, by the pond's own metre (`far.ts`).
 */

import { ashore, PASTURE } from './far.ts'
import { places, treesAt } from './grove.ts'
import { dice } from './weather.ts'

/** How much is painted above the water's edge, px. */
export const STRIP = 104

const ink = (light: number, far: number, alpha = 1) =>
  `rgba(${Math.round(255 * Math.min(1, Math.max(0, light)))},${Math.round(255 * Math.min(1, Math.max(0, far)))},0,${alpha})`

type Ctx = CanvasRenderingContext2D

/** The bank when the pond is `years` old. */
export function paintShore(width: number, water: number, seed: number, ratio: number, years: number): HTMLCanvasElement {
  const r = dice(seed ^ 0x3b1d77c5)
  const phase = Array.from({ length: 8 }, () => r() * Math.PI * 2)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * ratio)
  canvas.height = Math.ceil(STRIP * ratio)
  const main = canvas.getContext('2d')!

  /** One layer, y up from the water. Drawn small and spread back out, it is out of focus. */
  function layer(sharp: number, draw: (c: Ctx) => void) {
    const k = ratio * sharp
    const part = document.createElement('canvas')
    part.width = Math.ceil(width * k)
    part.height = Math.ceil(STRIP * k)
    const c = part.getContext('2d')!
    c.setTransform(k, 0, 0, -k, 0, STRIP * k)
    c.lineCap = 'round'
    draw(c)
    main.imageSmoothingEnabled = true
    main.imageSmoothingQuality = 'high'
    main.drawImage(part, 0, 0, canvas.width, canvas.height)
  }
  const blob = (c: Ctx, x: number, y: number, rx: number, ry: number) => {
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    c.fill()
  }
  function under(c: Ctx, top: (x: number) => number) {
    c.beginPath()
    c.moveTo(0, -4)
    for (let x = 0; x <= width + 4; x += 4) c.lineTo(x, top(x))
    c.lineTo(width + 4, -4)
    c.closePath()
    c.fill()
  }
  const wave = (x: number, n: number, i: number) => Math.sin((x / width) * n + phase[i])

  // ── Hills: two rows, the further one nearly sky ──
  layer(0.3, (c) => {
    c.fillStyle = ink(0.55, 0.93)
    under(c, (x) => 50 + 13 * wave(x, 5.3, 0) + 7 * wave(x, 11.7, 1) + 3 * wave(x, 29, 2))
    c.fillStyle = ink(0.45, 0.8)
    under(c, (x) => 34 + 9 * wave(x, 7.9, 3) + 6 * wave(x, 17.3, 4) + 2 * wave(x, 47, 5))
  })

  // ── A row of trees behind the meadow, run together ──
  const meadow = ashore(PASTURE.deep + 2, water).up
  const top = (x: number) => meadow + 1.6 * wave(x, 9, 6) + 1.1 * wave(x, 23, 7)
  // The wood back there gets taller too.
  const wood = 1.2 - 0.42 * Math.exp(-years / 5)
  layer(0.6, (c) => {
    for (const pass of [0, 1]) {
      const s = dice(seed ^ 0x51a3)
      for (let x = -6; x < width + 6; x += 2.6 + 2.6 * s()) {
        // Tall in places, and nearly gone in others.
        const tall = (7 + 9 * Math.max(0, 0.5 + 0.5 * wave(x, 14, 1) + 0.35 * wave(x, 37, 2)) + 5 * s()) * wood
        const y = top(x) - 2
        const w = 3 + 3.4 * s()
        if (pass) {
          c.fillStyle = ink(0.42 + 0.16 * s(), 0.6)
          blob(c, x - 0.8, y + tall * 0.72, w * 0.62, tall * 0.2)
        } else {
          c.fillStyle = ink(0.24 + 0.1 * s(), 0.62)
          blob(c, x, y + tall * 0.5, w, tall * 0.52)
        }
      }
    }
  })

  // ── The meadow ──
  layer(1, (c) => {
    const g = c.createLinearGradient(0, meadow + 3, 0, 0)
    g.addColorStop(0, ink(0.66, 0.52))
    g.addColorStop(1, ink(0.52, 0.24))
    c.fillStyle = g
    under(c, top)
    // Grass: short strokes, longer and plainer the nearer they are, some dry.
    const many = Math.round(width * 3.2)
    for (let i = 0; i < many; i += 1) {
      const back = (PASTURE.deep + 1) * (1 - r() ** 0.7)
      const { up, metre } = ashore(back, water)
      const near = 1 - back / PASTURE.deep
      const x = r() * width
      const patch = 0.5 + 0.5 * Math.sin(x * 0.043 + phase[2]) * Math.sin(x * 0.017 + up * 0.5 + phase[3])
      c.strokeStyle = ink((r() < 0.5 ? 0.36 : 0.74) + 0.14 * (r() - 0.5) - 0.08 * patch, 0.5 - 0.28 * near, 0.35 + 0.4 * near)
      c.lineWidth = 0.6 + 0.3 * near
      const h = metre * (0.12 + 0.32 * r() * (0.4 + patch))
      c.beginPath()
      c.moveTo(x, up)
      c.lineTo(x + (r() - 0.4) * h * 0.7, up + h)
      c.stroke()
    }
  })

  // ── Trees with a shape of their own ──
  // Each by its own dice, so that it is the same tree next year; `lush` is how thick with leaves.
  let own = r
  function broad(c: Ctx, x: number, y: number, h: number, far: number, lush: number) {
    const w = h * (0.36 + 0.12 * own())
    c.strokeStyle = ink(0.12, far)
    c.lineWidth = Math.max(0.9, h * (0.035 + 0.03 * lush))
    c.beginPath()
    c.moveTo(x, y - 0.5)
    c.quadraticCurveTo(x + h * 0.03, y + h * 0.25, x - h * 0.02, y + h * 0.5)
    c.stroke()
    for (const s of [-1, 1]) {
      c.lineWidth = Math.max(0.6, h * 0.03)
      c.beginPath()
      c.moveTo(x, y + h * (0.24 + 0.08 * own()))
      c.lineTo(x + s * w * (0.4 + 0.2 * own()), y + h * 0.52)
      c.stroke()
    }
    // A few boughs of leaves, no two the same size, and ragged at the edge:
    // the shade, the green of it, and where the light falls.
    const many = 5 + Math.floor(3 * own())
    // A young one is slim, with sky in it; an old one is wide and full.
    const spread = 0.62 + 0.5 * lush
    const boughs = Array.from({ length: many }, (_, i) => {
      const u = i / (many - 1) - 0.5
      return [u * 1.3 + 0.2 * (own() - 0.5), 0.62 * Math.cos(u * 2.6) - 0.42 + 0.3 * (own() - 0.5), 0.36 + 0.24 * own()]
    })
    for (const [light, dx, dy, k, leaves] of [[0.16, 0, 0, 1, 34], [0.3, -0.05, 0.1, 0.86, 22], [0.48, -0.12, 0.22, 0.6, 14]])
      for (const [u, v, s] of boughs)
        for (let i = 0; i < leaves * (0.35 + 0.95 * lush); i += 1) {
          const a = own() * Math.PI * 2
          const d = Math.sqrt(own()) * s * k * (0.8 + 0.3 * lush)
          const size = h * (0.028 + 0.034 * own())
          c.fillStyle = ink(light + 0.12 * (own() - 0.5), far, 0.88)
          blob(c, x + (u + dx + Math.cos(a) * d) * w * spread, y + h * (0.67 + (v * 0.8 + dy * 0.7 + Math.sin(a) * d) * 0.46), size * 1.25, size)
        }
  }
  function bamboo(c: Ctx, x: number, y: number, h: number, far: number, lush: number) {
    const canes = Math.round(6 + 15 * lush)
    for (let i = 0; i < canes; i += 1) {
      const lean = (i / (canes - 1) - 0.5) * 1.1 + 0.16 * (own() - 0.5)
      const tall = h * (0.72 + 0.28 * own()) * (1 - 0.3 * Math.abs(lean))
      const foot = x + (own() - 0.5) * h * 0.16
      const tip = [foot + lean * h * 0.72, y + tall * (1 - 0.22 * Math.abs(lean))]
      const mid = [foot + lean * h * 0.16, y + tall * 0.75]
      c.strokeStyle = ink(0.34, far, 0.85)
      c.lineWidth = 0.7
      c.beginPath()
      c.moveTo(foot, y - 0.5)
      c.quadraticCurveTo(mid[0], mid[1], tip[0], tip[1])
      c.stroke()
      for (let k = 0; k < 9; k += 1) {
        const t = 0.4 + 0.6 * own()
        const q = 1 - t
        const px = q * q * foot + 2 * q * t * mid[0] + t * t * tip[0]
        const py = q * q * y + 2 * q * t * mid[1] + t * t * tip[1]
        c.strokeStyle = ink(0.2 + 0.36 * own(), far, 0.8)
        c.lineWidth = 0.9
        c.beginPath()
        c.moveTo(px, py)
        c.lineTo(px + (own() - 0.5) * h * 0.12, py - h * (0.03 + 0.06 * own()))
        c.stroke()
      }
    }
  }
  function palm(c: Ctx, x: number, y: number, h: number, far: number) {
    const lean = (own() - 0.5) * 0.26 * h
    c.strokeStyle = ink(0.24, far)
    c.lineWidth = Math.max(0.8, h * 0.03)
    c.beginPath()
    c.moveTo(x, y - 0.5)
    c.quadraticCurveTo(x + lean * 0.2, y + h * 0.5, x + lean, y + h * 0.84)
    c.stroke()
    for (let i = 0; i < 10; i += 1) {
      const a = -0.35 + (i / 9) * (Math.PI + 0.7)
      const [ex, ey] = [x + lean + Math.cos(a) * h * 0.27, y + h * 0.82 + Math.sin(a) * h * 0.15 - h * 0.05]
      c.strokeStyle = ink(0.16 + 0.3 * own(), far, 0.95)
      c.lineWidth = Math.max(0.9, h * 0.035)
      c.beginPath()
      c.moveTo(x + lean, y + h * 0.84)
      c.quadraticCurveTo(x + lean + Math.cos(a) * h * 0.16, y + h * (0.9 + 0.1 * Math.max(0, Math.sin(a))), ex, ey)
      c.stroke()
    }
  }
  function shrub(c: Ctx, x: number, y: number, h: number, far: number, lush: number) {
    // A heap of leaves, higher in the middle, with a few stalks out of the top.
    const w = h * (0.8 + 0.7 * own())
    const top = 0.25 * (own() - 0.5)
    for (const [light, k, many] of [[0.18, 1, 34], [0.36, 0.74, 20]])
      for (let i = 0; i < many * (0.5 + 0.7 * lush); i += 1) {
        const u = (own() + own()) - 1
        const roof = h * k * (1 - Math.abs(u - top) ** 1.6 * 0.8)
        c.fillStyle = ink(light + 0.14 * (own() - 0.5), far, 0.9)
        blob(c, x + u * w - (1 - k) * h * 0.3, y + roof * own(), h * (0.1 + 0.08 * own()), h * (0.08 + 0.06 * own()))
      }
    for (let i = 0; i < 6; i += 1) {
      const u = (own() - 0.5) * 1.3
      c.strokeStyle = ink(0.24 + 0.2 * own(), far, 0.8)
      c.lineWidth = 0.6
      c.beginPath()
      c.moveTo(x + u * w * 0.6, y + h * 0.4)
      c.lineTo(x + u * w, y + h * (0.95 + 0.3 * own()))
      c.stroke()
    }
  }
  /** What is left of one: the foot of it, cut level, the wood of it pale. */
  function stump(c: Ctx, x: number, y: number, h: number, far: number) {
    c.fillStyle = ink(0.14, far)
    c.fillRect(x - h * 0.55, y - 0.4, h * 1.1, h + 0.4)
    c.fillStyle = ink(0.8, far)
    blob(c, x, y + h, h * 0.55, h * 0.2)
  }
  const draws = { broad, bamboo, palm, shrub, stump }
  layer(1, (c) => {
    for (const t of treesAt(places(seed, width), years)) {
      const { up, metre } = ashore(t.back, water)
      const far = 0.2 + 0.28 * (t.back / 16)
      const x = t.u * width
      // Its shade on the grass.
      c.fillStyle = ink(0.24, far, 0.45)
      blob(c, x + metre * t.tall * 0.12, up - 0.2, metre * t.tall * 0.3, 1.1)
      own = dice(t.seed)
      draws[t.kind](c, x, up, t.tall * metre, far, t.lush)
    }
    // The water's edge: earth, and long grass over it.
    c.fillStyle = ink(0.16, 0.16)
    under(c, (x) => 0.9 + 0.5 * wave(x, 61, 4) + 0.4 * wave(x, 149, 5))
    for (let x = 0; x < width; x += 0.9 + 1.5 * r()) {
      const thick = Math.max(0, 0.35 + 0.65 * Math.sin(x * 0.021 + phase[6]) * Math.sin(x * 0.0067 + phase[7]))
      const h = 1.2 + 4.6 * r() * thick
      c.strokeStyle = ink(0.16 + 0.4 * r(), 0.14, 0.85)
      c.lineWidth = 0.75
      c.beginPath()
      c.moveTo(x, 0)
      c.lineTo(x + (r() - 0.45) * h * 0.5, h)
      c.stroke()
    }
  })
  return canvas
}
