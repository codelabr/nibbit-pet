/**
 * The ground the pond's land plants stand on: a hump of earth out of the
 * water, with grass and bushes on it. A willow, a fern and a bamboo do not
 * grow out of open water; reeds and cattails do.
 *
 * Earth is `base` and stays put; what grows on it is `stem`, which bends from
 * its foot (`lotus.ts`). Drawn standing on the water at y = 4, like the rest of
 * `bankArt.ts`. Pure.
 */

import { ellipse, mul, Pen, type Pt, rotate, type Sheet, translate } from '../pet/ink.ts'
import { dice } from './weather.ts'

/** The top of a mound `w` to each side and `h` high, at x. */
export const moundTop = (x: number, w: number, h: number) => 4 - h * Math.max(0, 1 - (x / w) ** 2) ** 0.62

export function mound(s: Sheet, w: number, h: number) {
  const top: Pt[] = []
  for (let i = 0; i <= 28; i += 1) {
    const x = -w + (2 * w * i) / 28
    top.push([x, moundTop(x, w, h) + 0.5 * Math.sin(x * 0.35)])
  }
  const foot: Pt[] = []
  for (let i = 1; i < 16; i += 1) {
    const u = i / 16
    foot.push([w - 2 * w * u, 4 + 5 * Math.sin(Math.PI * u) ** 0.6])
  }
  const earth = [[...top, ...foot, top[0]]]
  s.as('base', () => {
    // Wet at the water, dry on top where the light falls.
    s.fill('padVein', earth)
    s.fill('spot', [[...top.map(([x, y]): Pt => [x * 0.94 - w * 0.02, y + 1]), [w * 0.7, 2 - h * 0.12], [0, 3 - h * 0.08], [-w * 0.8, 2 - h * 0.12]]])
    s.stroke('line', earth, 2, true)
    const r = dice(Math.round(w * 31 + h))
    for (let i = 0; i < 6; i += 1) {
      const x = (r() * 1.5 - 0.75) * w
      const y = moundTop(x, w, h) + (0.3 + 0.5 * r()) * (4 - moundTop(x, w, h))
      s.stroke({ tone: 'line', over: 'spot', alpha: 0.4 }, new Pen().M(x, y).l(3 + 4 * r(), 0.6).done(), 1)
    }
  })
}

/** A tuft of grass with its foot at (x, y). */
export function tuft(s: Sheet, x: number, y: number, h: number, seed: number) {
  const r = dice(seed * 101 + 17)
  const blades = 6
  s.as('stem', () => {
    for (let i = 0; i < blades; i += 1) {
      const u = (i + 0.5) / blades - 0.5
      const tall = h * (0.65 + 0.35 * r()) * (1 - Math.abs(u) * 0.5)
      const lean = u * h * 0.9 + (r() - 0.5) * 3
      const at = x + u * 5
      const blade = new Pen().M(at - 1.2, y).Q(at + lean * 0.2 - 1, y - tall * 0.6, at + lean, y - tall).Q(at + lean * 0.35 + 1, y - tall * 0.55, at + 1.2, y).Z().done()
      s.shape(i % 3 === 1 ? 'padVein' : 'pad', blade, 0.9)
    }
  })
}

/** A low round bush with its foot at (x, y): one outline round several lobes, darker underneath. */
export function bush(s: Sheet, x: number, y: number, r0: number, seed: number) {
  const r = dice(seed * 211 + 5)
  const lobes: [number, number, number][] = [
    [-0.75, -0.35, 0.55],
    [0.75, -0.35, 0.52],
    [-0.35, -0.8, 0.62],
    [0.4, -0.75, 0.58],
    [0, -0.4, 0.75],
  ].map(([a, b, c]) => [x + a * r0, y + b * r0, c * r0 * (0.92 + 0.16 * r())])
  s.as('stem', () => {
    for (const [cx, cy, c] of lobes) s.stroke('line', [ellipse(cx, cy, c, c * 0.86, 18)], 2.8)
    for (const [cx, cy, c] of lobes) s.fill('padVein', [ellipse(cx, cy, c, c * 0.86, 18)])
    for (const [cx, cy, c] of lobes) s.fill('pad', [ellipse(cx - c * 0.1, cy - c * 0.16, c * 0.8, c * 0.62, 18)])
    // A few leaves picked out, so that it is a bush and not a cloud.
    for (let i = 0; i < 7; i += 1) {
      const a = r() * Math.PI * 2
      const d = 0.75 * Math.sqrt(r())
      s.within(mul(translate(x + d * r0 * Math.cos(a), y - 0.55 * r0 + d * r0 * 0.6 * Math.sin(a)), rotate(-40 + 80 * r())), () =>
        s.stroke({ tone: 'line', over: 'pad', alpha: 0.55 }, new Pen().M(-1.8, 0).Q(0, -1.6, 1.8, 0).done(), 0.9),
      )
    }
  })
}
