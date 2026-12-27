/**
 * The landing: planks on posts, out from the near bank a little way left of
 * the frog's leaf (27/12/2026), for a boat to be tied up at and somebody to
 * step ashore. Always there, always the same: nothing about it grows.
 *
 * It stands as far from the right edge as the leaf does, on px, and is as long
 * on every screen. Painted in `pet/paint/things.ts`. Pixels, y up. Pure.
 */

import { alongPier, PIER } from '../pet/paint/things.ts'
import type { Round } from './log.ts'

/** Px to a unit of its drawing, as for all the bank. */
const PX = 1.25
/** Its middle where it leaves the bank, px from the right edge: room beside the leaf for the frog to dive. */
const IN = 372

export const landingX = (width: number) => width - IN
/** How far out from the bank it goes, px up the screen. */
export const LANDING_OUT = PIER.long * PX

/** Its middle, and half its width, `y` px out. */
function at(width: number, y: number) {
  const t = Math.min(1, Math.max(0, alongPier(y / PX)))
  return { x: landingX(width) + PIER.lean * t * PX, half: (PIER.near + (PIER.far - PIER.near) * t) * PX }
}

/** Its left side, `y` px out: what a boat lies against. */
export function landingSide(width: number, y: number): number {
  const { x, half } = at(width, y)
  return x - half
}

/** Where a rope is made fast on it: the post at its far left corner, px. */
export const landingPost = (width: number) => ({ x: landingSide(width, LANDING_OUT) - PX, y: LANDING_OUT + (PIER.up + 7) * PX })

/** What it takes up of the water, for whoever goes about on it. */
export const landingRound = (width: number): Round[] =>
  [0.3, 0.8].map((t) => {
    const y = t * LANDING_OUT
    const { x, half } = at(width, y)
    return { x, y, r: half + 4 }
  })

/** Whether grass by the near bank would come up through its planks. */
export const underLanding = (x: number, width: number) => Math.abs(x - landingX(width)) < PIER.near * PX + 44

/** Half a clump right of it, and left of it that and a boat, px. */
const RIGHT = 130
const LEFT = 340
/** How far out the water is kept open there: the boat, and what is behind it a little off. */
const OPEN = LANDING_OUT + 42
/**
 * How far from the bank a clump the frog sowed `up` px out stands: beside the
 * landing they are all further out, still in their order, between the water
 * kept open for a boat and `most`, the furthest out this year's stand.
 */
export function clearOfLanding(x: number, up: number, width: number, most: number): number {
  const right = x - landingX(width)
  if (right > RIGHT || right < -LEFT || up >= most || most <= OPEN) return up
  return OPEN + (most - OPEN) * (Math.max(0, up) / most)
}
