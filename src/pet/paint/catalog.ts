import { BEASTS } from './beasts.ts'
import { type Ctx, rand } from './brush.ts'
import { FESTIVE } from './festive.ts'
import { LAND } from './land.ts'
import { PLANTS, type Subject } from './plants.ts'
import { THINGS } from './things.ts'

/**
 * Everything there is a painting of, by name. A picture is asked for as a
 * name, a variant and how many pixels a unit is; the same three always give
 * the same picture.
 */
export const CATALOG = { ...PLANTS, ...LAND, ...THINGS, ...BEASTS, ...FESTIVE } satisfies Record<string, Subject>

export type SpriteName = keyof typeof CATALOG

export const subject = (name: SpriteName): Subject => CATALOG[name]

/** Room left round a picture, units: the halo is drawn in it. */
export const ROOM = 6

/** What a picture covers with its room, units. A strip has room at its sides only. */
export function frame(name: SpriteName): [number, number, number, number] {
  const s = subject(name)
  const [x0, y0, x1, y1] = s.box
  return s.strip ? [x0 - ROOM, y0, x1 + ROOM, y1] : [x0 - ROOM, y0 - ROOM, x1 + ROOM, y1 + ROOM]
}

/** Its size in texels at `scale` texels a unit. */
export function texels(name: SpriteName, scale: number): { w: number; h: number } {
  const [x0, y0, x1, y1] = frame(name)
  return { w: Math.ceil((x1 - x0) * scale), h: Math.ceil((y1 - y0) * scale) }
}

/**
 * How finely to paint what is seen at `px` device pixels a unit: the next step
 * up, half an octave apart, so that a clump of plants a little different in
 * size shares its pictures. Never coarser than one: below that a painting is
 * too small to have a stroke in it, and is better made larger and let shrink.
 */
export function fineness(px: number): number {
  return Math.max(1, 2 ** (Math.ceil(Math.log2(px) * 2 - 1e-6) / 2))
}

/** The same for one picture, which has to go on a page `size` texels a side: a step or two coarser if it must. */
export function fitting(name: SpriteName, px: number, size: number): number {
  let scale = fineness(px)
  for (;;) {
    const { w, h } = texels(name, scale)
    if (Math.max(w, h) <= size || scale < 0.1) return scale
    scale /= Math.SQRT2
  }
}

const hash = (name: string) => {
  let h = 2166136261
  for (let i = 0; i < name.length; i += 1) h = Math.imul(h ^ name.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Paints it with its top left corner at (0, 0) of `c`, `scale` texels a unit. */
export function paint(c: Ctx, name: SpriteName, variant: number, scale: number) {
  const s = subject(name)
  const [x0, y0] = frame(name)
  c.save()
  c.scale(scale, scale)
  c.translate(-x0, -y0)
  c.lineJoin = 'round'
  c.lineCap = 'round'
  s.paint(c, rand(hash(name) + variant * 7919), variant)
  c.restore()
}
