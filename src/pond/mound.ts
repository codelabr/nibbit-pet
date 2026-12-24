/**
 * The willow's hump as ground to walk on: where on its picture somebody stands
 * who is so many metres from its middle. Its back edge is its skyline and its
 * front edge the water, and both close in towards its ends; so whoever keeps to
 * the ground here is never seen standing on the water beside it. Pure.
 */

import { moundTop, WILLOW_MOUND } from '../pet/paint/land.ts'
import { APART, type Land } from './walk.ts'

/** Units of the picture, y up: this far in from its ends, its skyline and its foot there is room for two feet. */
const WIDE = 47
const back = (x: number) => -moundTop(x, WILLOW_MOUND.w, WILLOW_MOUND.h) - 2.2
const front = (x: number) => -2.2 - 0.5 * (x / WIDE) ** 2
/** The foot of the trunk, and half as thick as it is there. */
const TREE = { x: -8, y: 7.6, r: 4.6 }
/** A step away from us shows as this much of one across, as low as we look over the grass. */
const FLAT = 0.24

/** `unit` is px to a unit of the picture, and `metre` to a metre; `door` where the last stone lies, units right of the middle. */
export function landOf(unit: number, metre: number, door: number): Land {
  const m = unit / metre
  const rx = WIDE * m
  const rz = Math.max(APART * 1.3, (((back(0) - front(0)) / 2) * m) / FLAT)
  const zOf = (x: number, y: number) => (rz * (y - (back(x) + front(x)) / 2)) / ((back(x) - front(x)) / 2)
  const x = Math.max(-0.62, Math.min(0.62, door / WIDE))
  return { rx, rz, tree: { x: TREE.x * m, z: zOf(TREE.x, TREE.y), r: TREE.r * m }, door: { x: x * rx, z: -0.86 * rz * Math.sqrt(1 - x * x) } }
}

/** Where that is on the picture, units from its foot, y up. */
export function onMound(land: Land, x: number, z: number): { x: number; y: number } {
  const u = (x / land.rx) * WIDE
  return { x: u, y: (back(u) + front(u)) / 2 + ((z / land.rz) * (back(u) - front(u))) / 2 }
}
