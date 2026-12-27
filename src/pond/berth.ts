/**
 * Where a boat lies with nobody in it: tied to a stake by the bank, this side
 * of the pond (27/12/2026; it used to lie off the far one, and seemed to have
 * got away from somebody). By the stepping stones, at the willow's hump, along
 * the near bank, by the frog's leaf or in the cattails: another of them every
 * day, and never on top of what grows there.
 *
 * Pixels on the screen, y up, but for the boat's length, which is metres. Pure.
 */

import { BANK_AT } from './bankArt.ts'
import { slantAt } from './depth.ts'
import { metreAt } from './far.ts'
import type { Round } from './log.ts'
import { steppingStones } from './stepping.ts'
import { dice } from './weather.ts'

export const BERTHS = ['stones', 'hump', 'bank', 'leaf', 'cattail'] as const
export type BerthKind = (typeof BERTHS)[number]

export interface Berth {
  kind: BerthKind
  /** The boat's middle, and how far down the water that is. */
  x: number
  d: number
  /** The end that is tied: 1 the right one, -1 the left. */
  end: 1 | -1
  /** How far the other end lies out from the bank, radians. */
  tilt: number
}

/** The water a berth is looked for on: its size, the middle of the frog's leaf, and half the willow's hump, which grows. */
export interface Pond {
  width: number
  water: number
  leaf: { x: number; y: number }
  hump: number
}

/** From the end of the boat to its stake, metres. */
export const ROPE = 0.55
/** Half a stepping stone, px at the front of the pond, and half the frog's leaf. */
const SLAB = 34
const LEAF = 86
/** The frog dives in on that side of its leaf, and wants the water there to itself. */
const DIVE = 64

/** The one of that kind, for a boat `half` as long, metres; `u`, 0..1, is where along it: there is more than one place by a path. */
export function berthAt(kind: BerthKind, half: number, { width, water, leaf, hump }: Pond, u = 0.5): Berth {
  const from = (d: number) => (half + ROPE) * metreAt(d)
  if (kind === 'stones') {
    // One about half way along the path.
    const by = 0.88 - 0.2 * u
    const stone = steppingStones(width, water).reduce((a, b) => (Math.abs(b.d - by) < Math.abs(a.d - by) ? b : a))
    return { kind, x: stone.x + SLAB * (metreAt(stone.d) / metreAt(1)) + from(stone.d), d: stone.d, end: -1, tilt: 0.16 }
  }
  if (kind === 'hump') {
    const d = BANK_AT.willow.y - 0.01 - 0.03 * u
    return { kind, x: BANK_AT.willow.x * width + hump + from(d), d, end: -1, tilt: -0.12 }
  }
  if (kind === 'bank') return { kind, x: Math.min((0.66 + 0.09 * u) * width, leaf.x - LEAF - 1.3 * DIVE - from(0.945)), d: 0.945, end: 1, tilt: 0.2 }
  if (kind === 'leaf') {
    const d = Math.max(0.6, 1 - (leaf.y + 58 + 36 * u) / Math.max(1, water))
    return { kind, x: leaf.x - LEAF - DIVE * 0.4 - from(d), d, end: 1, tilt: 0.1 }
  }
  const d = BANK_AT.cattail.y + 0.03 * u
  return { kind, x: BANK_AT.cattail.x * width - 30 * (metreAt(d) / metreAt(1)) - from(d), d, end: 1, tilt: -0.1 }
}

/** How much water there is between a boat lying there and the nearest thing on it, px; below 0 it is in it, or hidden by it. */
export function roomAt(b: Berth, half: number, { width, water }: Pond, round: readonly Round[]): number {
  const long = half * metreAt(b.d)
  const y = water * (1 - b.d)
  // All of it on the screen, and out from under the edge of it.
  let room = Math.min(b.x - long, width - b.x - long) - 8
  for (const o of round) {
    const aside = Math.abs(o.x - b.x) - long - 0.8 * o.r
    // What stands before it is tall enough to hide it from further off than what stands behind.
    const down = o.y < y ? y - o.y - 1.1 * o.r : (o.y - y) - o.r * slantAt(b.d) - 10
    room = Math.min(room, Math.max(aside, down))
  }
  return room
}

/** Where it lies that day, of those with room, and of those another boat has not taken; the roomiest, if none has. `has`: what there is on the pond to lie by. */
export function berthOf(o: { seed: number; day: number; half: number; pond: Pond; round: readonly Round[]; has?: (kind: BerthKind) => boolean; not?: readonly Berth[] }): Berth {
  const r = dice((o.seed ^ Math.imul(o.day + 5, 0x9e3779b1)) >>> 0)
  for (let i = 0; i < 3; i += 1) r()
  const taken = (o.not ?? []).map((b) => ({ x: b.x, y: o.pond.water * (1 - b.d), r: 3.2 * metreAt(b.d) }))
  // By the willow only when there is one.
  const all = BERTHS.filter((kind) => o.has?.(kind) ?? true).map((kind) => {
    // A little to one side or the other, wherever there is room there.
    const tries = Array.from({ length: 6 }, () => {
      const berth = berthAt(kind, o.half, o.pond, r())
      return { berth, room: roomAt(berth, o.half, o.pond, [...o.round, ...taken]) }
    })
    return tries.find((b) => b.room >= 0) ?? tries.reduce((a, b) => (b.room > a.room ? b : a))
  })
  const free = all.filter((b) => b.room >= 0)
  if (free.length) return free[Math.floor(r() * free.length)].berth
  return all.sort((a, b) => b.room - a.room)[0].berth
}

type Place = { x: number; out: number }

/** How much of a straight line over the water is through something, looked at every other metre; not its last `short` metres. */
export function through(a: Place, b: Place, blocked: (x: number, out: number) => boolean, short = 0): number {
  const long = Math.hypot(b.x - a.x, b.out - a.out)
  let hits = 0
  for (let m = 2; m < long - short; m += 2) if (blocked(a.x + ((b.x - a.x) * m) / long, a.out + ((b.out - a.out) * m) / long)) hits += 1
  return hits
}

/** The way there: straight, or round by one other place if that is clearer. */
export function wayTo(r: () => number, a: Place, b: Place, blocked: (x: number, out: number) => boolean, short: number): Place[] {
  let best = [b]
  let least = through(a, b, blocked, short)
  const long = Math.hypot(b.x - a.x, b.out - a.out)
  for (let i = 0; i < 60 && least > 0; i += 1) {
    const [u, aside] = [0.2 + 0.6 * r(), (r() - 0.5) * 0.9]
    const by = { x: a.x + (b.x - a.x) * u - (b.out - a.out) * aside, out: a.out + (b.out - a.out) * u + (b.x - a.x) * aside }
    const hits = through(a, by, blocked) + through(by, b, blocked, short)
    if (hits < least && long > 20) [best, least] = [[by, b], hits]
  }
  return best
}
