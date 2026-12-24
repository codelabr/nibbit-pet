/**
 * The stepping stones: a path from the near bank, beside the basket of stones,
 * out over the water to the willow's hump (24/12/2026; they used to lie in the
 * middle of the pond, leading from nothing to nothing).
 *
 * One stone at a time, each as big as it is far away, a stride apart. Pure.
 */

import { BANK_AT } from './bankArt.ts'
import { sizeAt } from './depth.ts'

/** Where the path leaves the near bank: px from the left, clear of the basket, which stands on px too. */
const FROM = { x: 272, d: 0.985 }
/** The hump's near edge: a share of the water down, and px right of the tree at full size. */
const TO = { d: 0.565, x: 66 }
/** A stride at the front of the water, px down the screen: a taller screen has more stones, not wider gaps. */
const STRIDE = 42
/** How big a stone is there, against its drawing: room for two feet. */
export const STONE = 1.5

const endX = (width: number) => BANK_AT.willow.x * width + TO.x * sizeAt(TO.d)

/** How far from the left the path is, `d` down the water: a bend in it, as somebody would lay it. */
export function pathX(d: number, width: number): number {
  const t = Math.min(1, Math.max(0, (FROM.d - d) / (FROM.d - TO.d)))
  const to = endX(width)
  return FROM.x + (to - FROM.x) * (t * t * (3 - 2 * t) * 0.55 + t * 0.45)
}

/** Every stone on water that size, the nearest first: px from the left, and how far down the water. */
export function steppingStones(width: number, water: number): { x: number; d: number }[] {
  const ds: number[] = []
  const stride = STRIDE / Math.max(200, water)
  for (let d = FROM.d; d > TO.d - 0.01; d -= stride * sizeAt(d)) ds.push(d)
  // Spread to end at the hump, whatever the strides came to.
  const last = ds[ds.length - 1]
  return ds.map((d, i) => {
    const at = FROM.d - ((FROM.d - d) * (FROM.d - TO.d)) / (FROM.d - last)
    return { x: pathX(at, width) + (i % 2 ? 4 : -4) * sizeAt(at), d: at }
  })
}

/** Half a clump and a little water between it and the path. */
const CLEAR = 92
/**
 * A clump the frog sowed, put in the water right of the path: the same share
 * of what is left there as it had of the whole.
 */
export function rightOfPath(x: number, d: number, width: number, margin: number): number {
  const from = pathX(d, width) + CLEAR * sizeAt(d)
  return Math.max(from, from + ((x - margin) * (width - margin - from)) / (width - 2 * margin))
}
