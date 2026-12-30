/**
 * The corner pond: the home leaf's three plants and its row of dry pods
 * (architecture §10, "Ao góc"). What it holds, and where each thing stands.
 *
 * Pure: no three. `garden.ts` draws it; this says what there is to draw, and
 * keeps up with the steps a break brings, one at a time, so the frog can act
 * each one out before the next.
 */
import { PET_PX } from './geometry.ts'
import type { GuestKind } from './guestArt.ts'

/**
 * Pixels to a drawing unit for a plant in the corner, at the normal pet size.
 *
 * Appendix A puts a bloom at three quarters of the frog and the frog is 100
 * drawing units, so a 90-unit bloom wants 0.75 × 72 / 90 = 0.6px a unit — 54px,
 * beside a 72px frog. It scales with the pet (`PET_PX`).
 */
export const LOTUS_PX = (0.75 * PET_PX) / 90

/** Rust `garden::CornerPlant`. Times are naive local wall time, "2027-03-01T09:43:00". */
export interface CornerPlant {
  id: number
  slot: number
  /** 1 young bud, 2 full bud, 3 opening, 4 in bloom (Rust `pond::BLOOM`). */
  stage: number
  born: string
  bloomed?: string
  minutes?: number
}

export interface CornerPod {
  id: number
  at: string
  seeds: number
}

export interface CornerGuest {
  kind: GuestKind
  week: string
  why: { count?: number; minutes?: number; days?: number }
}

export interface Corner {
  plants: CornerPlant[]
  pods: CornerPod[]
  guest?: CornerGuest
}

/** Rust `pond::PondStep`: one thing a break does to the corner. */
export type PondStep =
  | { step: 'sprout'; plant: number; slot: number; stage: number }
  | { step: 'grow'; plant: number; to: number }
  | { step: 'harvest'; plant: number; pod: number; seeds: number }

export const BLOOM = 4
/** The corner keeps this many pods; the fourth goes to the pouch (UX §9). */
export const CORNER_PODS = 3

export const EMPTY: Corner = { plants: [], pods: [] }

/**
 * The corner after one step, at wall time `at`. What Rust already did to
 * `pond.json`, done again here so the drawing can follow it a step at a time;
 * the next `care_corner` replaces it with the real thing.
 */
export function applyStep(c: Corner, s: PondStep, at: string): Corner {
  switch (s.step) {
    case 'sprout':
      return {
        ...c,
        plants: [
          ...c.plants.filter((p) => p.slot !== s.slot),
          { id: s.plant, slot: s.slot, stage: s.stage, born: at },
        ],
      }
    case 'grow':
      return {
        ...c,
        plants: c.plants.map((p) =>
          p.id === s.plant ? { ...p, stage: s.to, bloomed: s.to >= BLOOM && !p.bloomed ? at : p.bloomed } : p,
        ),
      }
    case 'harvest':
      return {
        ...c,
        plants: c.plants.filter((p) => p.id !== s.plant),
        pods: [{ id: s.pod, at, seeds: s.seeds }, ...c.pods].slice(0, CORNER_PODS),
      }
  }
}

/**
 * Where things stand, in pixels on the water the leaf floats on: `u` across,
 * `v` back from the leaf's middle (positive is further away). The leaf is
 * `PAD_R` (86) across its radius, so these all stand just off its rim.
 *
 * UX §9: "ba chỗ cố định (trái, sau, phải) để không cây nào che ếch". Behind
 * is off to the left of the middle, because the frog sits in the middle and a
 * flower straight behind it is a flower growing out of its head. The right
 * place is tucked further back than the left: the leaf floats 112px from the
 * right wall, and a plant level with the rim there would be cut off by it.
 */
export const SLOT_AT: readonly { u: number; v: number }[] = [
  { u: -96, v: 14 },
  { u: -40, v: 96 },
  { u: 86, v: 20 },
]

/**
 * The dry pods, in a row behind the leaf on the right: newest nearest the
 * middle. Clear of the frog's head, which is about 36px either side of the
 * middle — a dry pod standing right behind it is a pod growing out of its ear.
 */
export const POD_AT: readonly { u: number; v: number }[] = [
  { u: 46, v: 104 },
  { u: 59, v: 101 },
  { u: 72, v: 97 },
]

/** Where pod `i` of the row stands, newest first; with `gap`, the place nearest the middle is kept free for one more. */
export const podAt = (i: number, gap: boolean) => POD_AT[Math.min(i + (gap ? 1 : 0), POD_AT.length - 1)]

/**
 * The oldest pod going to the pouch to make room for a new one, `t` seconds
 * after the frog takes hold: it gives a little, comes up out of the mud, and
 * goes by way of the hand into the pouch at the belly.
 */
export const PULL = { loose: 0.4, hand: 0.75, hold: 0.95, end: 1.45 }
/** The rest of the row starts moving up as soon as it is out. */
export const SLIDE_AT = 0.7

const ease = (a: number, b: number, t: number) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

export function pullAt(t: number): { rise: number; hand: number; pouch: number; size: number } {
  const pouch = ease(PULL.hold, PULL.end, t)
  return {
    // Px it is up while the mud still has it: a tug, a little back, and out.
    rise: 7 * ease(0, PULL.loose, t) + 3 * Math.sin(Math.min(1, t / PULL.loose) * Math.PI * 2),
    hand: ease(PULL.loose, PULL.hand, t),
    pouch,
    size: 1 - 0.85 * pouch,
  }
}

/** Which lotus drawing a plant is: its stage, which `drawLotus` numbers the same way. */
export const drawingStage = (p: CornerPlant): 1 | 2 | 3 | 4 =>
  Math.min(4, Math.max(1, Math.round(p.stage))) as 1 | 2 | 3 | 4

/** Stable per plant, so its sway is its own and stays so across a reload. */
export function jitterOf(id: number): number {
  const x = Math.sin(id * 12.9898) * 43758.5453
  return x - Math.floor(x)
}
