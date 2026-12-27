/**
 * Near and far on the big pond: one rule for everything on it.
 *
 * The camera has no perspective (outlines would thicken and thin with it), so
 * distance is done by hand, and each thing used to do its own: a bridge at the
 * far bank was drawn at two thirds, a lotus beside it at one third, and a ring
 * on the water at full size, travelling as fast as one under your nose. Now
 * they all ask here.
 *
 * A flat pond seen from a little above it: a thing's size goes evenly down to
 * nothing at the line where the water would end if it went on for ever. It
 * does not: it ends at the far bank, short of that, so what stands there is a
 * fifth of its size and not nothing. The water is also seen flatter and
 * flatter towards the bank, by the same measure: a ring far off is not only a
 * smaller one, it is nearly a line.
 *
 * Pure. `d` is how far down the water, 0 at the far bank and 1 at the front.
 */

import { SLANT } from './hand.ts'

/** How far above the far bank the water would end, against its height on the screen. */
export const BEYOND = 0.25

/** How big a thing `d` down the water is drawn: 1 at the front, a fifth at the far bank. */
export const sizeAt = (d: number) => (Math.min(1.05, Math.max(0, d)) + BEYOND) / (1 + BEYOND)

/**
 * How big what lives in the pond is drawn there: the lotus, and whoever comes
 * to it. Under your nose they are drawn as in a picture book, twice as big as
 * they are, for a flower is there to be looked at and a fish to be touched.
 * Far out they lie beside things whose size everybody knows, a boat with
 * somebody in it and a bridge, and there a lotus is as tall as a lotus: up to
 * the chest of whoever sits in that boat, and not a tree over them.
 */
export const livesAt = (d: number) => {
  const u = Math.min(1, Math.max(0, (d - 0.15) / 0.75))
  return sizeAt(d) * (TRUE + (1 - TRUE) * u * u * (3 - 2 * u))
}
const TRUE = 0.5
/** How many times its own size that is there: 1 far out, twice under your nose. */
export const drawnUp = (d: number) => livesAt(d) / (sizeAt(d) * TRUE)

/** How much of a step towards you shows as one down the screen there, against a step across. */
export const slantAt = (d: number) => SLANT * sizeAt(d)

/**
 * The haze over the water, as the scene's fog. Everything on the pond already
 * stands at a depth worked out from where it is on the water (`-800 + 0.8 px
 * towards you`), and that is all fog asks for: nobody has to be told how far
 * away it is. None over the front of the water, and never so much at the back
 * that a thing there cannot be made out.
 */
export function hazeOver(water: number): { near: number; far: number } {
  const clear = 800 - 0.8 * water * HAZE_FROM
  // Smoothstep to `HAZE` at the far bank, and so past it to where it would be whole.
  return { near: clear, far: clear + (800 - clear) / inverse(HAZE) }
}
const HAZE_FROM = 0.7
const HAZE = 0.52

/** Where smoothstep reaches `y`. */
function inverse(y: number): number {
  return 0.5 - Math.sin(Math.asin(1 - 2 * y) / 3)
}
