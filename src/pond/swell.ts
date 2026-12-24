/**
 * The swell: three long low trains of waves that go over the pond all the time,
 * wind or no wind. The water is drawn with them (`backdrop.ts`), and whatever
 * lies on it or stands in it is asked for them here, so that a log goes up when
 * the back of a wave is under it, and the edge of the water climbs a stone when
 * that wave gets there. The same numbers for both.
 *
 * Pure. Px on the screen, y up from the ground; heights px at the front.
 */

import { BEYOND, slantAt } from './depth.ts'

/** Each train: which way it goes (across, and towards us), px at the front from wave to wave, px a second, and how much of it there is. */
export const TRAINS = [
  [0.2, 0.98, 150, 25, 1],
  [-0.34, 0.94, 83, 18, 0.7],
  [0.52, 0.85, 47, 13, 0.5],
] as const

/** How high the water stands for one of what they add up to, px at the front. */
const HIGH = 1.9

/** On the pond itself, as the water is laid out there: across and out. */
function place(x: number, y: number, width: number, horizon: number): [number, number] {
  const depth = Math.min(1.2, Math.max(0, horizon - y) / horizon)
  const size = (depth + BEYOND) / (1 + BEYOND)
  return [(x - width / 2) / size, (horizon * (1 + BEYOND)) / (slantAt(1) * size)]
}

/** How high the water stands there at `t` seconds, px at the front: some four up, and as many down. */
export function heave(x: number, y: number, t: number, width: number, horizon: number): number {
  const [u, v] = place(x, y, width, horizon)
  let sum = 0
  for (const [wx, wy, len, pace, much] of TRAINS) sum += much * Math.sin(((u * wx + v * wy - t * pace) * 2 * Math.PI) / len)
  return sum * HIGH
}
