/**
 * The pond's bank: twelve things that are there from the first day and grow
 * with the pond (`age.ts`), three stages each, so that it thickens rather than
 * crowds. The order is the order they grow in, one a month.
 *
 * How each looks is painted (`pet/paint/land.ts`, `things.ts`); this is what is
 * there, where it stands, how it sways and where a bird can sit on it. Units
 * are Appendix A's, y down, 0 the water line. Pure.
 */

import { BAMBOO_MOUND, moundTop } from '../pet/paint/land.ts'
import type { Pt } from '../pet/paint/brush.ts'
import type { SpriteName } from '../pet/paint/catalog.ts'
import { SLAB_SHAPES } from '../pet/paint/things.ts'
import type { Standing } from './bankMesh.ts'
import { dice } from './weather.ts'
import { WILLOW_PERCH } from './willowArt.ts'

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

const PICTURE: Record<Exclude<BankKind, 'duckweed' | 'steppingStones'>, SpriteName> = {
  reeds: 'reeds',
  stone: 'stone',
  willow: 'willow',
  cattail: 'cattail',
  bridge: 'bridge',
  pebbles: 'pebbles',
  waterLily: 'lily',
  fern: 'fern',
  driftwood: 'log',
  bamboo: 'bamboo',
}

/** How tall what sways is, and the ground it grows from: earth does not sway. Nor does the willow: that is for its strands (`curtain.ts`). */
const SWAY: Partial<Record<BankKind, Standing['sway']>> = {
  reeds: { ground: -4, tall: 80 },
  cattail: { ground: -4, tall: 80 },
  fern: { ground: -moundTop(0, 34, 9), tall: 76 },
  bamboo: { ground: -moundTop(0, BAMBOO_MOUND.w, BAMBOO_MOUND.h), tall: 96 },
}

/** Where the water meets what stands in it. What is not here lies flat on it. */
const FOOT: Partial<Record<BankKind, number>> = { reeds: 4, cattail: 4, fern: 6, bamboo: 7, willow: 7, stone: 8, bridge: 3, driftwood: 0 }

/** Duckweed at a stage: where each plant of it floats, and how big. */
export function duckweedAt(level: number): { x: number; y: number; size: number }[] {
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
  return pts.map(([x, y], i) => ({ x, y, size: i < 17 ? 1 : 0.8 }))
}
/** How many plants of it at each stage. */
export const DUCKWEED_SPECKS = [48, 66, 84] as const

/** One stone of the path at a stage: which of them, and how much moss is on it. */
export const drawStep = (i: number, stage = 0): Standing => ({
  pictures: [{ name: 'slab', variant: (i % SLAB_SHAPES) * 3 + Math.max(0, Math.min(2, stage)), x: 0, y: 0 }],
  sway: null,
  foot: null,
})

/** One thing on the bank at a stage, 0 to 2, and for the willow on to 6. */
export function drawBank(kind: BankKind, stage = 0): Standing {
  const level = Math.max(0, Math.min(kind === 'willow' ? 6 : 2, stage))
  if (kind === 'steppingStones') return drawStep(0, stage)
  if (kind === 'duckweed')
    return { pictures: duckweedAt(level).map(({ x, y, size }, i) => ({ name: 'weed', variant: i * 5, x, y, scale: size })), sway: null, foot: null }
  return { pictures: [{ name: PICTURE[kind], variant: level, x: 0, y: 0 }], sway: SWAY[kind] ?? null, foot: FOOT[kind] ?? null, afloat: kind === 'driftwood' }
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
  stone: { x: 0.045, y: 0.76 },
  willow: { x: 0.08, y: 0.5 },
  cattail: { x: 0.955, y: 0.52 },
  bridge: { x: 0.76, y: 0.2 },
  pebbles: { x: 0.3, y: 0.95 },
  duckweed: { x: 0.42, y: 0.62, flat: true },
  waterLily: { x: 0.6, y: 0.7, flat: true },
  fern: { x: 0.9, y: 0.36 },
  driftwood: { x: 0.24, y: 0.46, flat: true },
  // The first of them; the path is `stepping.ts`.
  steppingStones: { x: 0.18, y: 0.98, flat: true },
  bamboo: { x: 0.96, y: 0.22 },
}
