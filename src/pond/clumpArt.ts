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
 * Pure: drawings out, meshes are `clumps.ts`'s job.
 */

import type { Body } from '../pet/sway.ts'
import { FLAT, NOTCHES } from '../pet/paint/plants.ts'
import type { Placed } from '../pet/paint/sprites.ts'
import { type Drawing, drawLotus, drawOldPod, drawStandingLeaf, type LotusStage, type OldStage } from '../pet/lotus.ts'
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
  stage: LotusStage | OldStage
  place: number
}

/**
 * What becomes of a dry pod as newer ones come, the newest of the old first:
 * two hang their heads, one breaks, three are stalks, and after that it is
 * mud. All seventeen of a good month round one clump was a thicket.
 */
export const OLD_STAGES: readonly OldStage[] = [7, 7, 8, 9, 9, 9]
/** Drawing size of an old pod: smaller than a dry one, and its picture has the stalk in it. */
const OLD_SCALE = 0.53

/** Places a clump keeps for them: three growing, three dry pods, as by the leaf in the corner. */
export const OWN_PLACES = 6
/** Drawing size of one of those: about what it is by the leaf in the corner. */
const OWN_SCALE = 0.62
/** How far a dry pod's head hangs to the side of its foot, drawing units: the place is the head's. */
const POD_LEAN = 28
/** Of which its bowed stalk is this much, and the pod itself the rest: that part is as big as the pod is. */
const leanOf = (head: number) => 15.5 + (POD_LEAN - 15.5) * head

const isOld = (stage: LotusStage | OldStage): stage is OldStage => stage > 6

const gauss = (r: () => number, mean: number, sd: number) => {
  const u = Math.max(1e-9, r())
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r())
}
const between = (r: () => number, a: number, b: number) => a + (b - a) * r()
const pick = <T>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)]

/** A leaf lying on the water, notched. */
export function drawFloatingLeaf(rx: number, notch = 70): Drawing {
  return { anchor: [0, 0], art: { base: [paintedFloat(rx, notch, 0, 0)] } }
}

/** The painted leaf whose notch opens nearest the same way. */
function paintedFloat(rx: number, notch: number, x: number, y: number): Placed {
  let variant = 0
  NOTCHES.forEach((n, i) => {
    if (Math.abs(n - notch) < Math.abs(NOTCHES[variant] - notch)) variant = i
  })
  return { name: 'flat', variant, x, y, scale: rx / FLAT }
}

/**
 * A clump's floating leaves as one drawing: they lie on the water and bob as
 * one, so they are one mesh rather than nine. (A hand still moves them one by
 * one: `piecesIn`.) Back to front, so the nearer
 * leaf lies over the farther one and not the other way round. The
 * water is seen at a slant, so a leaf in front is lower by a third of its
 * distance.
 */
export function drawFloats(parts: ClumpPart[]): Drawing {
  return { anchor: [0, 0], art: { base: parts.flatMap((p) => (p.leaf ? [paintedFloat(p.leaf.rx, p.leaf.notch, p.x, p.dy * FORE)] : [])) } }
}

/**
 * The heads here, against the corner's, where one flower beside a frog is the
 * whole picture. Here there are leaves about it and children on the stones, and
 * a flower half as wide as a child is tall made the pond a pond for dolls.
 */
const HEAD = 0.68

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

/**
 * Where the old pods stand: round the outside of the clump and bowed away from
 * it, so that nothing dead is in front of a flower. A pod keeps its side from
 * its first day old to its last, and so the places take sides in turn. The ones
 * hanging their heads need the room and stand furthest out; what is left of a
 * stalk is close in.
 */
function oldSpots(shape: number, own: { x: number }[]): { x: (stage: OldStage) => number; dy: number; tilt: number; side: 1 | -1 }[] {
  const r = dice(shape ^ 0x7a31c5)
  return OLD_STAGES.map((_, i) => {
    const side = i % 2 ? -1 : 1
    const edge = Math.max(...own.map((s) => s.x * side))
    const from = Math.min(47, Math.max(39, edge + 3))
    const loose = between(r, -2, 2)
    const out = (stage: OldStage) => (stage === 7 ? 17 : stage === 8 ? 5 : (i >> 1) * 6 - 4)
    return { x: (stage) => side * (from + out(stage) + loose), dy: between(r, 3, 12), tilt: between(r, -4, 4), side }
  })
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
    const leaf = drawStandingLeaf(between(r, 26, 60) * size, between(r, 12, 19), bend, between(r, -14, 14), shape + i)
    const dy = between(r, -2, 6)
    const up = partUp(i, stands, 0.35, grown)
    if (up === null) continue
    parts.push({ kind: 'stand', x, dy, drawing: leaf, scale: sized(up), tilt: 0, body: 'leaf' })
  }
  if (o.own?.length) {
    const spots = ownSpots(shape, tops)
    const old = oldSpots(shape, spots)
    o.own.forEach((f, i) => {
      if (isOld(f.stage)) {
        const at = old[f.place % old.length]
        parts.push({ kind: 'pod', x: at.x(f.stage), dy: at.dy, drawing: drawOldPod(f.stage, at.side, shape + f.place), scale: OLD_SCALE * size, tilt: at.tilt, body: 'dry', own: i })
        return
      }
      const spot = spots[f.place % OWN_PLACES]
      const body: Body = f.stage === 6 ? 'dry' : f.stage === 5 ? 'pod' : f.stage === 4 ? 'bloom' : 'bud'
      parts.push({ kind: f.stage >= 5 ? 'pod' : 'flower', x: spot.x - (f.stage === 6 ? leanOf(HEAD) * OWN_SCALE * size : 0), dy: spot.dy, drawing: drawLotus(f.stage, { variant: shape + i, head: HEAD }), scale: OWN_SCALE * size, tilt: spot.tilt, body, own: i })
    })
  }
  // Still coming up, it has the flowers they grew and no others; whole, and
  // with none of theirs left in it but old pods, the seasons have it.
  if (o.own?.some((f) => !isOld(f.stage)) || o.grown !== undefined) return parts.sort((a, b) => a.dy - b.dy)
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
    const drawing = double ? drawLotus(4, { double: true, variant: shape, head: HEAD }) : drawLotus(n, { variant: shape + k, head: HEAD })
    const pod = n >= 5 && !double
    const body: Body = n === 6 && !double ? 'dry' : pod ? 'pod' : n === 4 || double ? 'bloom' : 'bud'
    parts.push({ kind: pod ? 'pod' : 'flower', x, dy: between(r, 0, 8), drawing, scale: between(r, 0.48, 0.7) * size, tilt: between(r, -9, 9), body })
  }
  // Back to front by where each meets the water.
  return parts.sort((a, b) => a.dy - b.dy)
}
