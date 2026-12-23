import { Pen, type Pt, Sheet } from '../pet/ink.ts'
import type { Drawing } from '../pet/lotus.ts'

/**
 * The record pole (cast.py, `bamboo_pole`): bamboo, stood on the leaf the
 * record reached, and carried over the frog's shoulder once it is passed.
 * Drawn upright from its foot; whoever holds it leans it.
 */

/** Its height, in the drawing's units: about a frog and a half. */
export const POLE = 139
/** Over the shoulder, the frog seen from behind (`carrying`): its foot, and how far it leans, radians. */
export const CARRIED: { foot: Pt; lean: number } = { foot: [-22, -34], lean: Math.atan2(58, 126) }

const WIDTH = 9

export function drawPole(): Drawing {
  const s = new Sheet()
  s.as('base', () => {
    const cane = new Pen().M(0, 0).L(0, -POLE).done()
    s.stroke('line', cane, WIDTH + 2 * 2.2)
    s.stroke('pad', cane, WIDTH)
    for (const k of [0.3, 0.62, 0.9]) s.stroke('line', new Pen().M(-WIDTH / 2 - 1, -POLE * k).l(WIDTH + 2, 0).done(), 1.8)
  })
  return { marks: s.marks, anchor: [0, 0] }
}
