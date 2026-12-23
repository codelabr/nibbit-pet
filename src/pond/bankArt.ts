/**
 * The pond's bank, one thing a month (`SHORE` in `docs/tools/cast.py`): reeds
 * in January, a rock in February, and on round the year to the bamboo in
 * December. Each grows a stage when its turn comes round again, three at most,
 * so the bank thickens rather than crowds.
 *
 * Drawn standing on y = 0, the water line, without the strip of water the
 * cards in Appendix A draw under them: the pond draws its own. Pure.
 */

import { ellipse, mul, Pen, type Pt, rotate, Sheet, translate } from '../pet/ink.ts'
import type { Drawing } from '../pet/lotus.ts'
import { bush, mound, moundTop, tuft } from './groundArt.ts'
import { dice } from './weather.ts'
import { drawStrands, drawWillowTree, WILLOW_PERCH } from './willowArt.ts'

export type BankKind =
  | 'reeds'
  | 'stone'
  | 'willow'
  | 'cattail'
  | 'bridge'
  | 'pebbles'
  | 'duckweed'
  | 'waterLily'
  | 'fern'
  | 'driftwood'
  | 'steppingStones'
  | 'bamboo'

export const BANK_KINDS: BankKind[] = [
  'reeds',
  'stone',
  'willow',
  'cattail',
  'bridge',
  'pebbles',
  'duckweed',
  'waterLily',
  'fern',
  'driftwood',
  'steppingStones',
  'bamboo',
]

/** Which part sways: `stem` is what the wind takes, each stalk bending from its own foot; `base` stays put. */
type S = Sheet

const SW = 2.2

function ell(s: S, x: number, y: number, rx: number, ry: number, fill: 'pad' | 'padVein' | 'spot' | 'belly' | 'puff' | 'skin' | 'eye' | null, sw = 1.8, rot = 0) {
  const run = ellipse(0, 0, rx, ry, Math.max(14, Math.round(Math.max(rx, ry) * 1.6)))
  s.within(mul(translate(x, y), rotate(rot)), () => {
    if (fill) s.fill(fill, [run])
    if (sw > 0) s.stroke('line', [run], sw, !!fill)
  })
}

/** A thick limb: ink, then its own colour inside. */
function limb(s: S, runs: Pt[][], w: number, fill: 'skin' | 'pad' | 'spot' = 'skin') {
  s.stroke('line', runs, w + 2 * SW)
  s.stroke(fill, runs, w)
}

function reedBed(s: S, level: number) {
  const stalks: [number, number, number][] = [
    [-30, 70, -6],
    [-16, 84, 4],
    [-4, 64, -2],
    [8, 78, 8],
    [22, 58, 2],
    [34, 72, -4],
  ]
  if (level >= 1) stalks.push([-24, 60, -8], [2, 90, 0], [28, 80, 6])
  if (level >= 2) stalks.push([-38, 52, -10], [-10, 74, 3], [16, 66, -3], [40, 60, 8])
  for (const [x, h, lean] of stalks.sort((a, b) => b[1] - a[1])) {
    s.as('stem', () => {
      s.stroke('line', new Pen().M(x, 4).Q(x + lean * 0.3, 4 - h / 2, x + lean, 4 - h).done(), 2)
      ell(s, x + lean, 4 - h - 8, 4, 12, 'puff', 1.6, lean * 2)
    })
  }
}

function stone(s: S) {
  const dome = new Pen().M(-23, 8).C(-24, -18, -10, -32, 2, -32).C(16, -32, 26, -14, 23, 8).Z().done()
  s.fill('spot', dome)
  s.fill('belly', [ellipse(-6, -18, 9, 6, 14)])
  s.stroke('line', dome, 2.4, true)
  s.stroke('line', new Pen().M(-8, -26).l(6, 10).l(-4, 8).done(), 1.4)
  s.fill('pad', [ellipse(-12, -4, 9, 3, 12)])
}

function cattails(s: S, level: number) {
  for (const [x, c, y] of [
    [-34, -6, -40],
    [30, 8, -50],
    [0, 10, -34],
  ]) {
    s.as('stem', () => s.shape('pad', new Pen().M(x, 4).Q(x + c, -30, x + c * 2, y).Q(x + c, -20, x + 4, 4).Z().done(), 1.4))
  }
  const stalks: [number, number, number][] = [
    [-22, 74, -4],
    [-4, 88, 2],
    [16, 68, 6],
  ]
  if (level >= 1) stalks.push([30, 60, 8])
  if (level >= 2) stalks.push([-36, 56, -8])
  for (const [x, h, lean] of stalks) {
    s.as('stem', () => {
      s.stroke('line', new Pen().M(x, 4).L(x + lean, 4 - h).done(), 2)
      const cx = x + lean * 0.8
      const cap = new Pen().M(cx - 4.5, 4 - h + 14).Q(cx - 4.5, 4 - h + 10, cx, 4 - h + 10).Q(cx + 4.5, 4 - h + 10, cx + 4.5, 4 - h + 14)
        .L(cx + 4.5, 4 - h + 30).Q(cx + 4.5, 4 - h + 34, cx, 4 - h + 34).Q(cx - 4.5, 4 - h + 34, cx - 4.5, 4 - h + 30).Z().done()
      s.shape('spot', cap, 2)
    })
  }
}

function bridge(s: S) {
  const posts = new Pen().M(-48, -12).L(-48, 4).M(48, -12).L(48, 4).M(-20, -30).L(-20, -2).M(20, -30).L(20, -2).done()
  limb(s, posts, 4)
  const deck = new Pen().M(-58, -6).Q(0, -46, 58, -6).done()
  limb(s, deck, 9)
  s.stroke('line', new Pen().M(-50, -30).Q(0, -64, 50, -30).done(), 2.2)
  s.stroke('line', new Pen().M(-40, -24).l(0, -12).M(0, -42).l(0, -14).M(40, -24).l(0, -12).done(), 2)
}

function pebbles(s: S, level: number) {
  const all: [number, number, number, number, 'spot' | 'belly' | 'puff'][] = [
    [-30, 2, 12, 7, 'spot'],
    [-12, 6, 9, 5, 'belly'],
    [6, 0, 14, 8, 'puff'],
    [26, 6, 8, 5, 'spot'],
    [40, 0, 10, 6, 'belly'],
    [-44, 8, 7, 4, 'puff'],
    [52, 6, 7, 4, 'spot'],
    [-56, 2, 8, 5, 'belly'],
  ]
  for (const [x, y, rx, ry, c] of all.slice(0, 6 + level)) ell(s, x, y, rx, ry, c, 1.8)
}

/** How many specks at each stage. Each is `DUCKWEED_MARKS` marks. */
export const DUCKWEED_SPECKS = [48, 66, 84] as const
export const DUCKWEED_MARKS = 2

function duckweed(s: S, level: number) {
  const pts: Pt[] = [[-40, -8], [-34, -4], [-28, -10], [-20, -2], [-12, -8], [-30, 6], [-22, 8], [10, 2], [16, -4], [22, 4], [30, -2], [36, 6], [24, 12], [-4, 14], [4, 10], [40, -12], [46, -6]]
  // The drawing's own specks, and smaller ones filled in between: a hand has to
  // leave a lane of clear water behind it, and between seventeen specks there
  // is nothing but clear water already.
  const r = dice(7)
  const want = DUCKWEED_SPECKS[level]
  for (let tries = 0; pts.length < want && tries < 4000; tries += 1) {
    const a = r() * Math.PI * 2
    const d = Math.sqrt(r())
    const x = 54 * d * Math.cos(a)
    const y = 1 + 15 * d * Math.sin(a)
    if (pts.every(([px, py]) => Math.hypot(px - x, (py - y) * 2.4) > 5.2)) pts.push([x, y])
  }
  pts.forEach(([x, y], i) => ell(s, x, y, i < 17 ? 3.4 : 2.6, i < 17 ? 1.6 : 1.3, 'pad', 0.8))
}

function waterLily(s: S) {
  // The pad flat on the water, and a flower lying on it: no standing stalk,
  // which is how it is told from a lotus.
  const leaf: Pt[] = [[0, 6]]
  for (let i = 0; i <= 36; i += 1) {
    const a = (((120 + 9) + ((360 - 18) * i) / 36) * Math.PI) / 180
    leaf.push([46 * Math.cos(a), 6 + 11 * Math.sin(a)])
  }
  leaf.push([0, 6])
  s.fill('pad', [leaf])
  s.stroke('line', [leaf], 2, true)
  s.within(mul(translate(-4, -2), [1, 0, 0, 0.62, 0, 0]), () => {
    for (let i = 0, a = -80; a <= 80; a += 20, i += 1) {
      const len = Math.abs(a) < 60 ? 22 : 18
      const run = new Pen().M(0, 0).C(-5.5, -len * 0.3, -4.7, -len * 0.82, 0, -len).C(4.7, -len * 0.82, 5.5, -len * 0.3, 0, 0).Z().done()
      s.within(mul(translate(0, -6), rotate(a)), () => s.shape(i % 2 ? 'eye' : 'belly', run, 1.6))
    }
  })
  ell(s, -4, -10, 4, 4, 'puff', 1.4)
}

function fern(s: S, level: number) {
  mound(s, 34, 9)
  const fronds: [number, number, number, number][] = [
    [-4, -40, -52, -40],
    [0, -14, -18, -76],
    [4, 20, 30, -78],
    [6, 44, 54, -36],
  ]
  if (level >= 1) fronds.push([-2, -30, -40, -62])
  if (level >= 2) fronds.push([2, 34, 46, -60])
  for (const [x0, cx, x1, y1] of fronds) {
    s.as('stem', () => {
      s.stroke('line', new Pen().M(x0, 4).Q(cx, y1 * 0.9, x1, y1).done(), 1.8)
      for (const t of [0.25, 0.4, 0.55, 0.7, 0.85]) {
        const px = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1
        const py = (1 - t) ** 2 * 4 + 2 * (1 - t) * t * (y1 * 0.9) + t * t * y1
        const sz = 9 * (1 - t * 0.6)
        ell(s, px - sz * 0.6, py, sz, 2.6, 'pad', 1, -30)
        ell(s, px + sz * 0.6, py, sz, 2.6, 'pad', 1, 30)
      }
    })
  }
  tuft(s, -22, moundTop(-22, 34, 9) + 2, 10, 11)
  tuft(s, 19, moundTop(19, 34, 9) + 3, 12, 12)
}

function driftwood(s: S) {
  const body = new Pen().M(-38, -26).L(30, -26).Q(38, -26, 38, -18).L(38, -8).Q(38, 0, 30, 0).L(-38, 0).Q(-46, 0, -46, -8).L(-46, -18).Q(-46, -26, -38, -26).Z().done()
  s.shape('skin', body, 2.4)
  s.stroke('line', new Pen().M(-30, -18).l(30, 0).M(-10, -8).l(34, 0).done(), 1.2)
  ell(s, 38, -13, 8, 13, 'belly', 2.4)
  ell(s, 38, -13, 4, 7, null, 1.2)
  limb(s, new Pen().M(-20, -26).l(-6, -12).done(), 3)
}

function steppingStones(s: S, level: number) {
  const stones: [number, number, number, number][] = [
    [-36, 12, 17, 6.5],
    [-10, -4, 14, 5.4],
    [12, -18, 12, 4.6],
    [30, -32, 10, 3.8],
  ]
  if (level >= 1) stones.push([44, -44, 8, 3.2])
  if (level >= 2) stones.push([56, -54, 7, 2.8])
  for (const [x, y, rx, ry] of stones) {
    ell(s, x, y + 3, rx, ry, 'padVein', 1.8)
    ell(s, x, y, rx, ry, 'spot', 1.8)
  }
}

function bamboo(s: S, level: number) {
  mound(s, 60, 11)
  const canes: [number, number, number][] = [
    [-34, -4, 7],
    [-16, 3, 8],
    [4, -2, 7],
    [22, 5, 8],
    [38, 1, 6],
  ]
  if (level >= 1) canes.push([-46, -6, 6])
  if (level >= 2) canes.push([50, 4, 6])
  for (const [x, lean, w] of canes) {
    s.as('stem', () => {
      limb(s, new Pen().M(x, 4).L(x + lean, -96).done(), w, 'pad')
      const joints = new Pen()
      for (const y of [-12, -36, -60, -84]) joints.M(x + (lean * (4 - y)) / 100 - w / 2 - 1, y).l(w + 2, 0)
      s.stroke('line', joints.done(), 1.6)
    })
  }
  for (const [x, y, r] of [
    [-36, -70, -40],
    [-12, -88, 30],
    [8, -60, -30],
    [26, -82, 40],
    [40, -56, 20],
    [-20, -46, 50],
  ]) {
    s.as('stem', () => {
      for (const k of [0, 25, -25]) {
        const leaf = new Pen().M(0, 0).Q(4, -3, 18, 0).Q(4, 3, 0, 0).Z().done()
        s.within(mul(translate(x, y), rotate(r + k)), () => s.shape('pad', leaf, 1))
      }
    })
  }
  const foot = (x: number) => moundTop(x, 60, 11) + 3
  bush(s, -44, foot(-44), 7.5, 21)
  tuft(s, -8, foot(-8) + 2, 12, 22)
  tuft(s, 31, foot(31) + 2, 13, 23)
}

/** How tall what sways is, drawing units: how far up a stalk its whole lean is. */
const TALL: Partial<Record<BankKind, number>> = { reeds: 80, cattail: 80, fern: 76, bamboo: 96, willow: 60 }

/** One thing on the bank at a stage, 0 to 2. `hung`: with the willow's strands on it, hanging still. */
export function drawBank(kind: BankKind, stage = 0, hung = true): Drawing {
  const s = new Sheet()
  const level = Math.max(0, Math.min(2, stage))
  s.as('base', () => {
    switch (kind) {
      case 'reeds':
        return reedBed(s, level)
      case 'stone':
        return stone(s)
      case 'willow':
        if (hung) drawStrands(s, level, true)
        drawWillowTree(s, level)
        if (hung) drawStrands(s, level, false)
        return
      case 'cattail':
        return cattails(s, level)
      case 'bridge':
        return bridge(s)
      case 'pebbles':
        return pebbles(s, level)
      case 'duckweed':
        return duckweed(s, level)
      case 'waterLily':
        return waterLily(s)
      case 'fern':
        return fern(s, level)
      case 'driftwood':
        return driftwood(s)
      case 'steppingStones':
        return steppingStones(s, level)
      case 'bamboo':
        return bamboo(s, level)
    }
  })
  return { marks: s.marks, anchor: [0, -(TALL[kind] ?? 0)] }
}

/** Where the `i`th of three birds sits on it, drawing units from its foot, y down. */
export function perchOn(kind: 'bridge' | 'bamboo' | 'willow', i: number): Pt {
  if (kind === 'willow') return WILLOW_PERCH[i]
  const x = (i - 1) * 27
  if (kind === 'bamboo') return [x, -48]
  const t = (x + 50) / 100
  return [x, -30 - 68 * t * (1 - t)]
}

/**
 * Where each stands, as a share of the screen across and of the water down
 * from the horizon. Fixed, so the bank of one year is recognisably the bank of
 * the next; clear of the bottom-right corner, which is the frog's leaf.
 */
export const BANK_AT: Record<BankKind, { x: number; y: number; flat?: boolean }> = {
  reeds: { x: 0.035, y: 0.97 },
  stone: { x: 0.13, y: 0.74 },
  willow: { x: 0.08, y: 0.5 },
  cattail: { x: 0.955, y: 0.52 },
  bridge: { x: 0.76, y: 0.2 },
  pebbles: { x: 0.3, y: 0.95 },
  duckweed: { x: 0.42, y: 0.62, flat: true },
  waterLily: { x: 0.6, y: 0.7, flat: true },
  fern: { x: 0.9, y: 0.36 },
  driftwood: { x: 0.24, y: 0.46, flat: true },
  steppingStones: { x: 0.52, y: 0.9, flat: true },
  bamboo: { x: 0.96, y: 0.22 },
}
