import type { Pt } from '../pet/paint/brush.ts'
import { POLE } from '../pet/paint/things.ts'
import type { Standing } from './bankMesh.ts'

/**
 * The record pole: bamboo, stood in the water by the leaf the record reached, and carried
 * over the frog's shoulder once it is passed. Painted upright from its foot;
 * whoever holds it leans it.
 */

/** Its height, units: about a frog and a half. */
export { POLE }
/** Over the shoulder, the frog seen from behind (`carrying`): its foot, and how far it leans, radians. */
export const CARRIED: { foot: Pt; lean: number } = { foot: [-22, -34], lean: Math.atan2(58, 126) }

export const drawPole = (): Standing => ({ pictures: [{ name: 'pole', variant: 0, x: 0, y: 0 }], sway: null, foot: null })
