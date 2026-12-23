/**
 * A month's clump, grown rather than stamped (`wild_clump` in
 * `docs/tools/cast.py`): how many leaves, how tall, which way they tip, how
 * many flowers and at what stage all come from the clump's `shape`, and the
 * parts are drawn back to front by where they meet the water. The seeds of
 * the month change its size — three leaves for a thin month, nine for a full
 * one — never whether it is a whole clump.
 *
 * The month still going on has a clump still coming up (`grown`): the same
 * clump, with the parts that have not come up yet left out and the youngest
 * ones small, so the plant they see on the 3rd is in the one they have on the
 * 30th.
 *
 * And the far one (`far_clump`): at a few pixels an outline is all there
 * would be of a clump, so far off it is a few flat shapes and no line.
 *
 * Pure: drawings out, meshes are `clumps.ts`'s job.
 */

import type { Body } from '../pet/sway.ts'
import { ellipse, Pen, type Pt, Sheet, translate } from '../pet/ink.ts'
import { type Drawing, drawLotus, drawStandingLeaf, type LotusStage } from '../pet/lotus.ts'
import { dice, type Season } from './weather.ts'

export interface ClumpPart {
  kind: 'float' | 'stand' | 'flower' | 'pod'
  /** Across the clump, in drawing units; the water line is y = 0. */
  x: number
  /** How far in front of the clump's line it meets the water (down the screen). */
  dy: number
  drawing: Drawing
  /** Its own size and tilt (degrees) on top of the clump's. */
  scale: number
  tilt: number
  /** What it is to the wind. */
  body: Body
  /** A floating leaf's own numbers, so a clump's leaves can be drawn as one. */
  leaf?: { rx: number; notch: number }
  /** Which of `own` it is, for a flower their breaks grew. */
  own?: number
}

/** A flower or pod that is really theirs, and which of the clump's places it stands in. */
export interface OwnFlower {
  stage: LotusStage
  place: number
}

/** Places a clump keeps for them: three growing, three dry pods, as by the leaf in the corner. */
export const OWN_PLACES = 6
/** Drawing size of one of those: about what it is by the leaf in the corner. */
const OWN_SCALE = 0.62
/** How far a dry pod's head hangs to the side of its foot, drawing units: the place is the head's. */
const POD_LEAN = 28

const gauss = (r: () => number, mean: number, sd: number) => {
  const u = Math.max(1e-9, r())
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r())
}
const between = (r: () => number, a: number, b: number) => a + (b - a) * r()
const pick = <T>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)]

/** A leaf lying on the water (`floating_leaf`): notched, no veins at this size. */
export function drawFloatingLeaf(rx: number, notch = 70): Drawing {
  const s = new Sheet()
  floatingLeafInto(s, rx, notch)
  return { marks: s.marks, anchor: [0, 0] }
}

function floatingLeafInto(s: Sheet, rx: number, notch: number) {
  const ry = rx * 0.24
  const gap = 12
  const leaf: Pt[] = [[0, 0]]
  const a0 = notch + gap
  const a1 = notch - gap + 360
  for (let i = 0; i <= 36; i += 1) {
    const a = ((a0 + ((a1 - a0) * i) / 36) * Math.PI) / 180
    leaf.push([rx * Math.cos(a), ry * Math.sin(a)])
  }
  leaf.push([0, 0])
  s.as('base', () => {
    s.fill('padVein', [leaf])
    // The lit leaf over its own shade, pinned at the lit corner: what is left
    // of the shade is a crescent on the far side, which is what says "flat on
    // water" rather than "cut out of card".
    const ax = -rx * 0.35
    const ay = -ry * 0.5
    s.fill('pad', [leaf.map(([x, y]) => [ax + (x - ax) * 0.94, ay + (y - ay) * 0.94] as Pt)])
    s.stroke('line', [leaf], 2, true)
  })
}

/**
 * A clump's floating leaves as one drawing: they lie on the water and bob as
 * one, so they are one mesh rather than nine. (A hand still moves them one by
 * one: `piecesOf`.) Back to front, so the nearer
 * leaf's outline crosses the farther one and not the other way round. The
 * water is seen at a slant, so a leaf in front is lower by a third of its
 * distance.
 */
/** Marks one floating leaf is drawn with (`floatingLeafInto`): its shade, itself, its line. */
export const FLOAT_MARKS = 3

export function drawFloats(parts: ClumpPart[]): Drawing {
  const s = new Sheet()
  for (const p of parts) {
    if (!p.leaf) continue
    const { rx, notch } = p.leaf
    s.within(translate(p.x, p.dy * FORE), () => floatingLeafInto(s, rx, notch))
  }
  return { marks: s.marks, anchor: [0, 0] }
}

/** How much of a step towards you shows as a step down the screen. */
export const FORE = 0.35

/**
 * What flowers today: the pond is drawn as it is now, so a past year's clumps
 * flower with this year's season. Buds in spring, open flowers in summer,
 * pods in autumn, dry pods in winter — with a few of the neighbouring stage,
 * because a pond never turns over all on one day.
 */
function seasonStage(season: Season, r: () => number): LotusStage {
  const sets: Record<Season, LotusStage[]> = {
    spring: [1, 2, 2, 3, 3, 4],
    summer: [3, 4, 4, 4, 4, 5],
    autumn: [4, 5, 5, 5, 6],
    winter: [5, 5, 6, 6],
  }
  return pick(r, sets[season])
}

export interface ClumpOptions {
  /** The month's seeds: 3 leaves for one, up to 9. */
  seeds?: number
  /** A lunar new year's clump: a double lotus first, a fuller head of leaves. */
  tet?: boolean
  size?: number
  /** Today's season, which decides what is flowering. */
  season?: Season
  /** 0..1 of the way up, for the month still going on; a whole clump without it. */
  grown?: number
  /**
   * The flowers and pods their breaks grew. Where there are any, they are the
   * clump's flowers: one drawn beside them would be a flower nobody grew.
   */
  own?: OwnFlower[]
}

/** The last part to come up starts here on the way; the rest of it is for filling out. */
const LAST_UP = 0.7
/** How big a part is the moment it comes up. */
const SPROUT = 0.45

/**
 * How far part `i` of `of` is on its own way up, 0..1, or null before it has
 * come up. `lead` staggers the kinds: the first leaf at the first break, then
 * a leaf held up. More seeds make more leaves, which only ever
 * brings a leaf forward, so nothing in a growing clump goes back down.
 */
function partUp(i: number, of: number, lead: number, grown: number): number | null {
  const start = ((i + lead) / of) * LAST_UP
  return grown < start ? null : Math.min(1, (grown - start) / (1 - LAST_UP))
}

/**
 * Where their own flowers stand in a clump: the same six places all its life,
 * near the middle, where the leaves are, but clear of the leaves held up and
 * of each other, because these are the ones somebody comes to look at.
 */
function ownSpots(shape: number, tops: number[]): { x: number; dy: number; tilt: number }[] {
  const r = dice(shape ^ 0x3c6ef372)
  const spots: { x: number; dy: number; tilt: number }[] = []
  for (let i = 0; i < OWN_PLACES; i += 1) {
    let x = 0
    let room = -1
    for (let k = 0; k < 90; k += 1) {
      const at = Math.max(-50, Math.min(50, gauss(r, 0, 26)))
      // In shares of what it wants: an open flower is wide, a pod is not.
      const clear = Math.min(
        ...tops.map((t) => Math.abs(at - t) / 13),
        ...spots.map((s, n) => Math.abs(at - s.x) / (i < 3 ? 30 : n < 3 ? 22 : 13)),
      )
      if (clear > room) [x, room] = [at, clear]
      if (room >= 1) break
    }
    // In front of the leaves held up, whose feet are at 6 at the most.
    spots.push({ x, dy: between(r, 6.5, 11), tilt: between(r, -6, 6) })
  }
  return spots
}

/** The parts of one clump, back to front. */
export function growClump(shape: number, o: ClumpOptions = {}): ClumpPart[] {
  // Three dice, one a kind: a seed more is a leaf more, and must not roll the
  // stalks and flowers again.
  let r = dice(shape)
  const grown = o.grown ?? 1
  const sized = (up: number) => SPROUT + (1 - SPROUT) * up
  const size = o.size ?? 1
  const spread = 22 * size
  const parts: ClumpPart[] = []
  const tops: number[] = []
  const leaves = o.tet ? 5 + Math.floor(r() * 3) : Math.min(9, Math.max(3, 2 + (o.seeds ?? 3) + Math.floor(r() * 2)))
  for (let i = 0; i < leaves; i += 1) {
    const cx = Math.max(-54, Math.min(54, gauss(r, 0, spread)))
    const full = between(r, 12, 22) * (1.2 - Math.abs(cx) / 110)
    const notch = between(r, 20, 160)
    const dy = between(r, -5, 12)
    const up = partUp(i, leaves, 0, grown)
    if (up === null) continue
    const rx = full * sized(up)
    parts.push({ kind: 'float', x: cx, dy, drawing: drawFloatingLeaf(rx, notch), scale: 1, tilt: 0, body: 'leaf', leaf: { rx, notch } })
  }
  r = dice(shape ^ 0x2f6e2b1)
  const stands = o.tet ? 2 : pick(r, [2, 3, 3, 4])
  for (let i = 0; i < stands; i += 1) {
    const x = gauss(r, 0, spread * 0.7)
    const bend = between(r, -9, 9)
    tops.push(x + bend)
    const leaf = drawStandingLeaf(between(r, 26, 60) * size, between(r, 12, 19), bend, between(r, -14, 14))
    const dy = between(r, -2, 6)
    const up = partUp(i, stands, 0.35, grown)
    if (up === null) continue
    parts.push({ kind: 'stand', x, dy, drawing: leaf, scale: sized(up), tilt: 0, body: 'leaf' })
  }
  if (o.own?.length) {
    const spots = ownSpots(shape, tops)
    o.own.forEach((f, i) => {
      const spot = spots[f.place % OWN_PLACES]
      const body: Body = f.stage === 6 ? 'dry' : f.stage === 5 ? 'pod' : f.stage === 4 ? 'bloom' : 'bud'
      parts.push({ kind: f.stage >= 5 ? 'pod' : 'flower', x: spot.x - (f.stage === 6 ? POD_LEAN * OWN_SCALE * size : 0), dy: spot.dy, drawing: drawLotus(f.stage), scale: OWN_SCALE * size, tilt: spot.tilt, body, own: i })
    })
  }
  // Still coming up, it has the flowers they grew and no others; whole, and
  // with none of theirs left in it, the seasons have it.
  if (o.own?.length || o.grown !== undefined) return parts.sort((a, b) => a.dy - b.dy)
  r = dice(shape ^ 0x51ed270b)
  const flowers = o.tet ? 2 : pick(r, [1, 2, 2, 3])
  for (let k = 0; k < flowers; k += 1) {
    // A flower stands clear of the leaves held up beside it: the stalks are
    // stiff, and a bloom behind a leaf is a bloom nobody sees.
    let x = 0
    for (let i = 0; i < 16; i += 1) {
      x = gauss(r, 0, spread * 0.7)
      if (tops.every((t) => Math.abs(x - t) > 20)) break
    }
    const drawn = pick(r, [1, 2, 3, 4, 4, 4, 4, 5]) as LotusStage
    const n = o.season ? seasonStage(o.season, r) : drawn
    // The Tết lotus is a double flower whatever the month: it was given open.
    const double = o.tet && k === 0
    const drawing = double ? drawLotus(4, { double: true }) : drawLotus(n)
    const pod = n >= 5 && !double
    const body: Body = n === 6 && !double ? 'dry' : pod ? 'pod' : n === 4 || double ? 'bloom' : 'bud'
    parts.push({ kind: pod ? 'pod' : 'flower', x, dy: between(r, 0, 8), drawing, scale: between(r, 0.48, 0.7) * size, tilt: between(r, -9, 9), body })
  }
  // Back to front by where each meets the water.
  return parts.sort((a, b) => a.dy - b.dy)
}

/**
 * Far clumps, flat: every clump of a far year in one drawing, in screen
 * pixels from the band's left edge and its front line (y down). `at` is one
 * entry per clump: where, and how big.
 */
export function drawFarYear(at: { x: number; y: number; s: number; shape: number }[]): Drawing {
  const sheet = new Sheet()
  sheet.as('base', () => {
    for (const c of at) {
      const r = dice(c.shape ^ 0x5bd1e995)
      const { x, y, s } = c
      const n = 3 + Math.floor(r() * 4)
      for (let i = 0; i < n; i += 1) {
        const cx = x + gauss(r, 0, 5 * s)
        const rx = between(r, 3, 6) * s
        const yy = y + between(r, -0.6, 0.6) * s
        sheet.fill('padVein', [ellipse(cx, yy, rx, rx * 0.26, 12)])
        sheet.fill('pad', [ellipse(cx - rx * 0.1, yy - rx * 0.06, rx * 0.9, rx * 0.2, 12)])
      }
      for (let i = pick(r, [0, 1, 1, 2]); i > 0; i -= 1) {
        const sx = x + gauss(r, 0, 3 * s)
        const h = between(r, 3, 6) * s
        sheet.stroke({ tone: 'line', over: 'water', alpha: 0.45 }, new Pen().M(sx, y).l(between(r, -1, 1) * s, -h).done(), Math.max(0.6, 0.4 * s))
        sheet.fill('padVein', [ellipse(sx, y - h, between(r, 2.4, 3.4) * s, 1.1 * s, 10)])
      }
      if (r() < 0.6) {
        const fx = x + gauss(r, 0, 3 * s)
        const h = between(r, 4, 7) * s
        sheet.stroke({ tone: 'line', over: 'water', alpha: 0.6 }, new Pen().M(fx, y).l(0, -h).done(), Math.max(0.6, 0.4 * s))
        sheet.fill('belly', [ellipse(fx, y - h - 1.2 * s, 1.6 * s, 1.9 * s, 10)])
      }
    }
  })
  return { marks: sheet.marks, anchor: [0, 0] }
}
