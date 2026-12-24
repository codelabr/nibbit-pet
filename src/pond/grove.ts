/**
 * The trees of the far bank through the years (24/12/2026). Every place on it
 * has a tree of its own with a life of its own: some were old when the pond
 * was dug and some have yet to be planted; they get taller, and thicker, each
 * at the pace of its kind; and now and then one is cut down, which leaves a
 * stump, and after a year or two a young one beside it.
 *
 * All of it comes from the pond's seed and its age, so the rewind finds the
 * same trees standing that stood there then. Pure.
 */

import { PASTURE } from './far.ts'
import { dice } from './weather.ts'

export type TreeKind = 'broad' | 'bamboo' | 'palm' | 'shrub'

export interface Place {
  kind: TreeKind
  /** Share across, metres back from the water, metres high when it is done growing. */
  u: number
  back: number
  tall: number
  /** Its own dice: it has the same boughs every year. */
  seed: number
  /** When it came up, in years of the pond: below nought, before it. */
  planted: number
  /** When it is cut down, if ever, and when another comes up there. */
  felled: number
  again: number
}

export interface Tree {
  kind: TreeKind | 'stump'
  u: number
  back: number
  /** Metres. */
  tall: number
  /** How thick with leaves it is, 0 to 1. */
  lush: number
  seed: number
}

/** Years to get two thirds of the way up. */
const PACE: Record<TreeKind, number> = { broad: 6, bamboo: 2.6, palm: 5, shrub: 1.8 }
/** What of a grown tree there is when it is first to be seen from over here. */
const SAPLING = 0.2

export function places(seed: number, width: number): Place[] {
  const r = dice(seed ^ 0x2f6e11)
  const out: Place[] = []
  const add = (kind: TreeKind, u: number, back: number, tall: number) => {
    const own = dice(seed ^ Math.floor(r() * 0x7fffffff))
    const pace = PACE[kind]
    // Most were there, of every age; a third come up in the years after.
    const planted = own() < 0.67 ? -pace * (0.25 + 2 * own() ** 1.5) : 0.4 + 8 * own()
    // A tree is worth cutting down once it is a tree.
    const cut = kind !== 'shrub' && own() < (kind === 'broad' ? 0.42 : 0.25)
    const felled = cut ? Math.max(0.8, planted + pace * 1.2) + 9 * own() : Infinity
    out.push({ kind, u, back, tall, seed: Math.floor(own() * 0x7fffffff), planted, felled, again: felled + 0.9 + 1.4 * own() })
  }
  // Behind the pasture, where the cattle go in front of them.
  for (let u = 0.02; u < 1; u += 0.03 + 0.045 * r()) add(r() < 0.6 ? 'broad' : r() < 0.6 ? 'bamboo' : 'palm', u, 13.5 + 3 * r(), 4.6 + 3.2 * r())
  // Nearer the water, to either side of it.
  for (let u = 0.01; u < 1; u += 0.025 + 0.06 * r()) {
    if (u > PASTURE.from - 0.03 && u < PASTURE.to + 0.03) continue
    const kind = r()
    if (kind < 0.46) add('broad', u, 2 + 6 * r(), 5.4 + 3.4 * r())
    else if (kind < 0.66) add('bamboo', u, 2 + 5 * r(), 5.4 + 2.2 * r())
    else if (kind < 0.8) add('palm', u, 2 + 5 * r(), 6 + 2.4 * r())
    else add('shrub', u, 1 + 4 * r(), 1.1 + 0.8 * r())
  }
  for (let i = 0; i < width / 30; i += 1) {
    const u = r()
    add('shrub', u, u > PASTURE.from && u < PASTURE.to ? 12.5 + 2 * r() : 0.6 + 9 * r(), 0.8 + 0.9 * r())
  }
  return out.sort((a, b) => b.back - a.back)
}

/** What stands there when the pond is `years` old, the furthest first. */
export function treesAt(all: Place[], years: number): Tree[] {
  const out: Tree[] = []
  for (const p of all) {
    if (years < p.planted) continue
    const { u, back } = p
    if (years >= p.felled) out.push({ kind: 'stump', u, back, tall: 0.45, lush: 0, seed: p.seed })
    if (years >= p.felled && years < p.again) continue
    const second = years >= p.felled
    const age = years - (second ? p.again : p.planted)
    const grown = 1 - Math.exp(-age / PACE[p.kind])
    out.push({
      kind: p.kind,
      // The next one comes up beside the stump.
      u: second ? u + 0.004 : u,
      back,
      tall: p.tall * (SAPLING + (1 - SAPLING) * grown),
      // It fills out later than it gets tall.
      lush: 1 - Math.exp(-age / (1.6 * PACE[p.kind])),
      seed: p.seed + (second ? 1 : 0),
    })
  }
  return out
}

/** It is painted again this often, in years: nobody sees a tree grow. */
export const SEASON = 0.25
export const seasonOf = (years: number) => Math.floor(years / SEASON) * SEASON
