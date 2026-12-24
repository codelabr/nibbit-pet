import { STOPS } from '../pet/paint/light'
import { blade, rand, rim, tone } from '../pet/paint/brush'
import type { PondColors } from './palette'
import { mix } from './weather'

/**
 * The face of the pond's own buttons: a lotus leaf seen from straight above,
 * with the brush that paints the leaves on the water. On the page rather than
 * in the scene, because a button has to be one: reached by Tab, named to a
 * screen reader, there before the pictures are.
 *
 * The sign is pressed into the leaf, not laid on it: a groove as dark as the
 * shade between two ribs, with the light catching its lower lip. It is painted
 * with the leaf, so it is coloured with it too, by day and by night.
 *
 * What the brush leaves is how light each spot is (`brush.ts`); the colours are
 * laid on here as the shader lays them on there, and again whenever the hour
 * changes them.
 */

/** The leaf's half width against the button's. */
const R = 0.9
/** The sign's strokes, one over the other: how far down, how wide, how light, how much. */
const GROOVE: [number, number, number, number][] = [
  [0.75, 2.7, 0.97, 0.6],
  [0, 3.4, 0.2, 0.2],
  [0, 2.5, 0.12, 0.62],
  [0.25, 1.5, 0.2, 0.5],
]

export function leafFace(button: HTMLElement, seed: number): (c: PondColors) => void {
  const canvas = document.createElement('canvas')
  const side = Math.round(button.offsetWidth || 46) * Math.max(2, Math.ceil(window.devicePixelRatio))
  canvas.width = canvas.height = side
  canvas.className = 'pond-leaf-face'
  button.prepend(canvas)
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) return () => {}
  // Painted as big as the leaves on the water are, so that a rib is as wide.
  const r = rand(seed)
  c.scale(side / 100, side / 100)
  c.translate(50, 50)
  const edge = rim(r, 50 * R, 50 * R, 0.02, -Math.PI / 2 + (seed % 2 ? 0.35 : -0.3), 0.15, 140)
  blade(c, r, edge, 0, 0, 50 * R, 50 * R, { light: 0.56, ribs: 15, relief: 0.8 })
  // The page's own sign, in its 48 square, over the middle of the leaf.
  const svg = button.querySelector('svg')
  const sign = new Path2D(svg?.querySelector('path')?.getAttribute('d') ?? '')
  svg?.remove()
  c.scale(100 / 48, 100 / 48)
  c.translate(-24, -24)
  c.lineCap = c.lineJoin = 'round'
  for (const [dy, wide, light, alpha] of GROOVE) {
    c.save()
    c.translate(dy * 0.5, dy)
    c.lineWidth = wide
    c.strokeStyle = tone(light, alpha)
    c.stroke(sign)
    c.restore()
  }
  const painted = c.getImageData(0, 0, side, side)
  const out = c.createImageData(side, side)
  return (colors) => {
    const inks = [colors.line, colors.pad, colors.belly, colors.eye]
    const table = Array.from({ length: 256 }, (_, i) => {
      const l = i / 255
      const k = l <= STOPS[1] ? 0 : l <= STOPS[2] ? 1 : 2
      const hex = mix(inks[k], inks[k + 1], (l - STOPS[k]) / (STOPS[k + 1] - STOPS[k]))
      return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
    })
    for (let i = 0; i < painted.data.length; i += 4) {
      const [a, b, g] = table[painted.data[i]]
      out.data[i] = a
      out.data[i + 1] = b
      out.data[i + 2] = g
      out.data[i + 3] = painted.data[i + 3]
    }
    c.putImageData(out, 0, 0)
  }
}
