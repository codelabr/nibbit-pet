/**
 * Where a boat lies with nobody in it: tied up this side of the pond, with one
 * end against something that can be stepped out on to (27/12/2026). That is
 * the path of stepping stones, by the near bank or further along it, the
 * willow's hump it leads to, and the landing near the frog: another place every
 * day, and never on top of what grows there.
 *
 * Pixels on the screen, y up, but for the boat's length, which is metres. Pure.
 */

import { BANK_AT } from './bankArt.ts'
import { sizeAt, slantAt } from './depth.ts'
import { boatAt } from './far.ts'
import { landingPost, landingRound, landingSide } from './landing.ts'
import type { Round } from './log.ts'
import { steppingStones } from './stepping.ts'
import { dice } from './weather.ts'

export const BERTHS = ['bank', 'path', 'hump', 'landing'] as const
export type BerthKind = (typeof BERTHS)[number]

export interface Berth {
  kind: BerthKind
  /** Where the boat's end lies against the land, and how far down the water that is. */
  x: number
  d: number
  /** Which end that is: 1 the right one, -1 the left. */
  end: 1 | -1
  /** How far the other end lies out from the bank, radians. */
  tilt: number
  /** What it is tied to there, px; without it a stake is driven in. */
  post?: { x: number; y: number }
}

/** The water a berth is looked for on: its size, and half the willow's hump, which grows. */
export interface Pond {
  width: number
  water: number
  hump: number
}

/** Half a stepping stone, px at the front of the pond. */
const SLAB = 34
/** How far the boat's end comes in over the edge of a stone, and up on to the hump, metres of the boat's. */
const OVER = 0.32
const UP = 0.5
/** ...and against the landing's side, which it does not come up on. */
const BY = 0.1

/** The one of that kind; `u`, 0..1, is where along it: there is more than one place by a path. */
export function berthAt(kind: BerthKind, { width, water, hump }: Pond, u = 0.5): Berth {
  if (kind === 'hump') {
    const d = BANK_AT.willow.y + (2 + 4 * u) / Math.max(1, water)
    return { kind, x: BANK_AT.willow.x * width + hump - UP * boatAt(d), d, end: -1, tilt: -0.3 }
  }
  if (kind === 'landing') {
    // Along it towards its end, where the post is.
    const y = 56 + 14 * u
    const d = 1 - y / Math.max(1, water)
    return { kind, x: landingSide(width, y) + BY * boatAt(d), d, end: 1, tilt: 0.16, post: landingPost(width) }
  }
  const by = kind === 'bank' ? 0.92 - 0.1 * u : 0.8 - 0.18 * u
  const stone = steppingStones(width, water).reduce((a, b) => (Math.abs(b.d - by) < Math.abs(a.d - by) ? b : a))
  return { kind, x: stone.x + SLAB * sizeAt(stone.d) - OVER * boatAt(stone.d), d: stone.d, end: -1, tilt: 0.22 }
}

/** The middle of a boat lying there, px. */
export const middleOf = (b: Berth, half: number) => b.x - b.end * half * boatAt(b.d) * Math.cos(b.tilt)

/** How much water there is between a boat lying there and the nearest thing on it, px; below 0 it is in it, or hidden by it. */
export function roomAt(b: Berth, half: number, { width, water }: Pond, round: readonly Round[]): number {
  const long = half * boatAt(b.d)
  const x = middleOf(b, half)
  const y = water * (1 - b.d)
  // All of it on the screen, and out from under the edge of it.
  let room = Math.min(x - long, width - x - long) - 8
  for (const o of round) {
    const aside = Math.abs(o.x - x) - long - 0.8 * o.r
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
  const taken = (o.not ?? []).map((b) => ({ x: middleOf(b, 2.6), y: o.pond.water * (1 - b.d), r: 1.1 * boatAt(b.d) }))
  // By the willow only when there is one.
  const all = BERTHS.filter((kind) => o.has?.(kind) ?? true).map((kind) => {
    const round = kind === 'landing' ? o.round : [...o.round, ...landingRound(o.pond.width)]
    // A little to one side or the other, wherever there is room there.
    const tries = Array.from({ length: 6 }, () => {
      const berth = berthAt(kind, o.pond, r())
      // Rather in the lotus than on top of the other boat.
      const clash = roomAt(berth, o.half, o.pond, taken) < 0
      return { berth, room: roomAt(berth, o.half, o.pond, [...round, ...taken]) - (clash ? 1e4 : 0) }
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
