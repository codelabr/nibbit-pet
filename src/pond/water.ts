/**
 * The pond's surface: a sheet of heights that a hand pushes down as it goes
 * and that anything falling in dents, and that springs back on its own.
 *
 * The wake used to be drawn: two lines worked out from the last few points of
 * the path. Lines are what it looked like. They were as thin and as stiff as
 * wire, and wherever the path bent they broke, because a V made of straight
 * pieces has a gap at every corner. Water has no pieces. Here the V is not
 * drawn at all, it is what happens when something goes through the sheet
 * faster than its waves can: it bends with the hand, crosses itself, and
 * softens as it dies, and none of that is a special case.
 *
 * The sheet is laid on the screen and not on the pond, so a cell far out is a
 * larger piece of water than one close by, and a wave crosses fewer of them a
 * second. That is all perspective is here (`depth.ts`): a ring at the far bank
 * is a small flat one that opens slowly, because it is the same ring as here,
 * a long way off. Its rows close up towards that bank, as the waves do: with
 * rows all alike the finest line the sheet could hold was five px thick, which
 * is a wave at your feet and a wall of water over there.
 *
 * Pure: no three, no page. Heights are about -1..1, 0 is flat water. Lengths
 * and speeds are those at the front of the pond.
 */

import { sizeAt, slantAt } from './depth.ts'

/** The width of a cell on the screen, px. Four of them are the narrowest wave there is... */
const CELL = 4
/** ...and its height, px, at the front and under the far bank. */
const ROWS = [1.7, 0.6] as const
/** How many rows there are to a px of water, between them. */
const PER_PX = Math.log(ROWS[0] / ROWS[1]) / (ROWS[0] - ROWS[1])
/** A pond on a very large screen gets larger cells rather than more of them. */
export const MAX_CELLS = 200_000
/** How fast a wave travels, px a second. */
export const SPEED = 95
/** A wave is down to a third of itself after this long, seconds; a far one is lost to the eye in half of that. */
const FADE = 1.2
/** How much of a wave's sharpness goes each second: old waves are broad ones. */
const SOFTEN = 150
/** How wide a hand is in the water, px. */
const HAND = 13
/** How hard it pushes, at full speed. */
const PUSH = 10.5
/** How much of a push is lost to being spread over more water than it should be. */
const SPREAD = 0.4
/** How broad a ring is when it sets out, px, from the lightest thing falling in to a heavy one... */
const RING = [7, 11] as const
/** ...how tall, at strength 1... */
const TALL = 0.8
/** ...how deep the hollow behind its crest is, against the crest, and how far behind, in breadths... */
const HOLLOW = 1.35
const LAG = 1.5
/** ...and over how many ticks it is laid down. */
const BIRTH = 6
/** The sheet moves in steps of its own, whatever the screen's rate. */
const TICK = 1 / 60
/** Lower than this everywhere, and it is flat. */
const FLAT = 0.004
/** This many cells in from any edge, a wave is let out instead of turned back. */
const SHORE = 10

/** Slower than this a hand slips through without a mark, px a second... */
export const PUSH_FROM = 60
/** ...and from here on it pushes no harder. */
const PUSH_FULL = 900

/** 0..1, how hard a hand going this fast pushes. No step in it: a wake begins, it does not switch on. */
export function force(speed: number): number {
  const u = Math.min(1, Math.max(0, (speed - PUSH_FROM) / (PUSH_FULL - PUSH_FROM)))
  return Math.sqrt(u) * u ** 0.25
}

/** Something that has just fallen in, in cells. */
interface Ring {
  x: number
  y: number
  strength: number
  /** Ticks since. */
  age: number
}

export class Water {
  cols = 0
  rows = 0
  /** Heights, row by row from the bottom of the pond. */
  h = new Float32Array(0)
  /** Whether anything is moving. Flat water costs nothing. */
  moving = false
  private v = new Float32Array(0)
  private keep = new Float32Array(0)
  /** How far each cell lies below its neighbours: worked out whole before any of them moves. */
  private sag = new Float32Array(0)
  /** One over a cell's width on the water, squared, row by row; and the same up to the next row and down to the last. */
  private wx = new Float32Array(0)
  private wu = new Float32Array(0)
  private wd = new Float32Array(0)
  /** A cell across the screen, px. */
  cell = CELL
  /** How a height on the screen becomes a row: `-log(1 - y * bend[1]) / bend[0]`. */
  bend: [number, number] = [1, 1]
  private far = 1
  private owed = 0
  private rings: Ring[] = []

  /** A pond `width` wide whose far edge is drawn `height` px up the screen. */
  resize(width: number, height: number) {
    this.cell = Math.max(CELL, Math.sqrt((width * height * PER_PX * CELL) / MAX_CELLS))
    this.far = Math.max(1, height)
    const k = this.cell / CELL
    const g = ((ROWS[0] - ROWS[1]) * k) / this.far
    this.bend = [g, g / (ROWS[0] * k)]
    this.cols = Math.max(4, Math.ceil(width / this.cell) + 1)
    this.rows = Math.max(4, Math.ceil(this.rowAt(height)) + 1)
    const n = this.cols * this.rows
    this.h = new Float32Array(n)
    this.v = new Float32Array(n)
    this.keep = new Float32Array(n)
    this.sag = new Float32Array(n)
    this.wx = new Float32Array(this.rows)
    this.wu = new Float32Array(this.rows)
    this.wd = new Float32Array(this.rows)
    const { cols, rows } = this
    for (let r = 0; r < rows; r += 1) {
      const y = this.yAt(r)
      const { s, k } = this.at(y)
      const up = this.yAt(r + 1) - y
      const down = y - this.yAt(r - 1)
      this.wx[r] = (s / this.cell) ** 2
      this.wu[r] = (2 * (s * k) ** 2) / (up * (up + down))
      this.wd[r] = (2 * (s * k) ** 2) / (down * (up + down))
    }
    for (let r = 0; r < rows; r += 1) {
      const fade = Math.exp(-TICK / (FADE * (0.4 + 0.6 * this.at(this.yAt(r)).s)))
      for (let c = 0; c < cols; c += 1) {
        const edge = Math.min(c, r, cols - 1 - c, rows - 1 - r)
        const near = Math.max(0, 1 - edge / SHORE)
        this.keep[r * cols + c] = fade * (1 - 0.3 * near * near)
      }
    }
    this.moving = false
    this.owed = 0
    this.rings = []
  }

  /** How big things are `y` px up the screen, and how flat the water lies there. */
  private at(y: number) {
    const d = 1 - y / this.far
    return { s: sizeAt(d), k: slantAt(d) }
  }

  /** Which row, and part of one, lies `y` px up the screen; and how far up a row lies. */
  rowAt(y: number): number {
    return -Math.log(1 - Math.min(y * this.bend[1], 0.95)) / this.bend[0]
  }
  yAt(row: number): number {
    return (1 - Math.exp(-row * this.bend[0])) / this.bend[1]
  }
  /** The height of a row there, px. */
  private rowPx(row: number): number {
    return (this.bend[0] / this.bend[1]) * Math.exp(-row * this.bend[0])
  }

  /** The size of the sheet as drawn, px. */
  get span(): [number, number] {
    return [(this.cols - 1) * this.cell, this.yAt(this.rows - 1)]
  }

  /**
   * A hand went from a to b, on the screen, in `seconds`. It presses all along
   * the way and not at b alone: a quick one covers thirty pixels between two
   * reports, and pressing at the reports leaves a row of dimples.
   */
  push(ax: number, ay: number, bx: number, by: number, seconds: number) {
    const f = force(Math.hypot(bx - ax, by - ay) / Math.max(seconds, 1e-4))
    if (f <= 0 || !this.cols) return
    const x0 = ax / this.cell
    const y0 = this.rowAt(ay)
    const dx = bx / this.cell - x0
    const dy = this.rowAt(by) - y0
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)))
    const hard = (PUSH * f * seconds * 60) / steps
    for (let s = 0; s < steps; s += 1) {
      const u = (s + 0.5) / steps
      this.press(x0 + dx * u, y0 + dy * u, HAND, hard)
    }
  }

  /** How high the water stands at (x, y) on the screen. */
  level(x: number, y: number): number {
    const { cols, rows, h } = this
    const c = x / this.cell
    const r = this.rowAt(Math.max(0, y))
    if (!(c >= 0 && r >= 0 && c < cols - 1 && r < rows - 1)) return 0
    const [c0, r0] = [Math.floor(c), Math.floor(r)]
    const [u, w] = [c - c0, r - r0]
    const i = r0 * cols + c0
    return (h[i] * (1 - u) + h[i + 1] * u) * (1 - w) + (h[i + cols] * (1 - u) + h[i + cols + 1] * u) * w
  }

  /** Something `width` px wide, were it at the front, leans on the water at (x, y): a paddle, a hull going by. */
  stir(x: number, y: number, width: number, hard: number) {
    if (this.cols) this.press(x / this.cell, this.rowAt(y), width, hard)
  }

  /** Something fell in at (x, y) on the screen: a raindrop at 0.35, a frog at 1.3. */
  drop(x: number, y: number, strength: number) {
    if (strength <= 0 || !this.cols) return
    this.rings.push({ x: x / this.cell, y: this.rowAt(y), strength, age: 0 })
    this.moving = true
  }

  /**
   * One tick of a ring being born. It is laid down already on its way out and
   * not dug as a hole that springs back: a point spreads its push so thin that
   * a hole deep enough to send a ring anyone can see is a well. Laid down over
   * a few ticks, each a little further out, or it is there from one frame to
   * the next.
   */
  private bear(ring: Ring) {
    const { cell, cols, rows, h, v } = this
    const row = this.rowPx(ring.y)
    const { s, k } = this.at(this.yAt(ring.y))
    const hard = Math.min(1.3, ring.strength)
    const wide = RING[0] + (RING[1] - RING[0]) * hard
    // In cells, each way: how broad it is, and how far it has gone. Far off it
    // would be finer than the sheet can hold, and is as fine as that allows.
    const wx = Math.max((wide * s) / cell, 1.6)
    const wy = Math.max((wide * s * k) / row, 1.7)
    const gx = (ring.age * TICK * SPEED * s) / cell
    const gy = (ring.age * TICK * SPEED * s * k) / row
    const tall = (TALL * (0.15 + 0.85 * hard)) / BIRTH
    const nx = Math.ceil(wx * 4 + gx)
    const ny = Math.ceil(wy * 4 + gy)
    const r1 = Math.min(rows - 2, Math.ceil(ring.y + ny))
    const c1 = Math.min(cols - 2, Math.ceil(ring.x + nx))
    for (let r = Math.max(1, Math.floor(ring.y - ny)); r <= r1; r += 1) {
      for (let c = Math.max(1, Math.floor(ring.x - nx)); c <= c1; c += 1) {
        // The crest, and the hollow that follows it and gives back what the
        // crest took: with no hollow the pond is fuller by a disc of water,
        // and that is what shows, a patch of fog where a ring should be.
        const ex = (c - ring.x) / wx
        const ey = (r - ring.y) / wy
        const out = Math.hypot(ex, ey)
        // How far it has gone this way, and how fast it goes, in its own breadths.
        const gone = out > 1e-6 ? Math.hypot((ex * gx) / wx, (ey * gy) / wy) / out : 0
        const pace = out > 1e-6 ? (SPEED * s * Math.hypot(ex / wx / cell, (ey * k) / wy / row)) / out : 0
        const u = out - 1.5 - gone
        const crest = tall * Math.exp(-u * u)
        const hollow = tall * HOLLOW * Math.exp(-((u + LAG) ** 2))
        h[r * cols + c] += crest - hollow
        v[r * cols + c] += 2 * pace * (u * crest - (u + LAG) * hollow)
      }
    }
    ring.age += 1
  }

  /** Presses the water at a cell, over a piece of it `width` px wide were it at the front. */
  private press(x: number, y: number, width: number, hard: number) {
    const { cell, cols, rows, v } = this
    const row = this.rowPx(y)
    const { s, k } = this.at(this.yAt(y))
    const wx = Math.max((width * s) / cell, 1.6)
    const wy = Math.max((width * s * k) / row, 1.9)
    // Where that is broader than the thing itself, the same push is spread over more water.
    hard *= ((width * s) / cell / wx) ** SPREAD * ((width * s * k) / row / wy) ** SPREAD
    const r1 = Math.min(rows - 1, Math.ceil(y + wy * 3))
    const c1 = Math.min(cols - 1, Math.ceil(x + wx * 3))
    for (let r = Math.max(0, Math.floor(y - wy * 3)); r <= r1; r += 1) {
      for (let c = Math.max(0, Math.floor(x - wx * 3)); c <= c1; c += 1) {
        const q = (((c - x) / wx) ** 2 + ((r - y) / wy) ** 2) / 2
        // Down in the middle and up around it by as much: the water pressed
        // out of the way goes somewhere, and the pond stays level.
        v[r * cols + c] -= hard * (1 - q) * Math.exp(-q)
      }
    }
    this.moving = true
  }

  /** Lets `dt` seconds go by. True when the heights have changed. */
  step(dt: number): boolean {
    if (!this.moving) return false
    this.owed = Math.min(this.owed + dt, TICK * 4)
    let stepped = false
    while (this.owed >= TICK - 1e-9) {
      this.owed -= TICK
      this.tick()
      stepped = true
    }
    return stepped
  }

  private tick() {
    const { cols, rows, h, v, keep, sag, wx, wu, wd } = this
    const pull = SPEED ** 2 * TICK
    const soft = SOFTEN * TICK
    for (let r = 1; r < rows - 1; r += 1) {
      const x = wx[r]
      const u = wu[r]
      const d = wd[r]
      const all = 2 * x + u + d
      for (let i = r * cols + 1, end = i + cols - 2; i < end; i += 1) {
        sag[i] = x * (h[i - 1] + h[i + 1]) + d * h[i - cols] + u * h[i + cols] - all * h[i]
      }
    }
    for (const ring of this.rings) this.bear(ring)
    this.rings = this.rings.filter((ring) => ring.age < BIRTH)
    let most = 0
    for (let r = 1; r < rows - 1; r += 1) {
      for (let i = r * cols + 1, end = i + cols - 2; i < end; i += 1) {
        // Height and speed both fade. Speed alone, and a broad hollow is left
        // behind with nothing to fill it.
        v[i] = (v[i] + pull * sag[i]) * keep[i]
        h[i] = (h[i] + v[i] * TICK + soft * sag[i]) * keep[i]
        const a = h[i] < 0 ? -h[i] : h[i]
        if (a > most) most = a
      }
    }
    if (most < FLAT && !this.rings.length) {
      h.fill(0)
      v.fill(0)
      this.moving = false
    }
  }

  /** The heights as bytes for a texture, 128 being flat. */
  bytes(out: Uint8Array) {
    const { h } = this
    for (let i = 0; i < h.length; i += 1) {
      const b = 128 + h[i] * 127
      out[i] = b < 0 ? 0 : b > 255 ? 255 : b + 0.5
    }
  }
}
