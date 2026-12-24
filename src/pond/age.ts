/**
 * How the bank grows with the pond's age (24/12/2026). The bank is no reward:
 * the reeds, the willow, the bridge and the rest are there the day the pond is
 * born, small and few, and time makes them big. Nobody has to have rested for
 * a tree to grow, so none of it is in the pond's log: it is worked out here
 * from the day the pond was born, for today and for any day the rewind stops at.
 *
 * Pure.
 */

import { BANK_KINDS, type BankKind } from './bankArt.ts'

/** Midnight UTC of a day, whatever time comes after it: only days are counted. */
const day = (iso: string) => Date.parse(iso.slice(0, 10))

/** Years between two days, never less than none: a clock put back does not shrink a tree. */
export function yearsOld(born: string, at: string): number {
  const years = (day(at) - day(born)) / (365.25 * 864e5)
  return Number.isFinite(years) ? Math.max(0, years) : 0
}

/** The willow goes on when the rest is grown: the years it gets thicker in after its second. */
const LATER = [4, 6, 8, 11]
/** The stages it comes to. */
export const WILLOW_STAGES = 3 + LATER.length

/**
 * The stage a thing has grown to, 0 to 2: once in the first year and once in
 * the second, each in its own month, so that there is one thing on the bank
 * that has changed every month and never twelve.
 */
export function stageAt(kind: BankKind, years: number): number {
  const turn = (BANK_KINDS.indexOf(kind) + 1) / BANK_KINDS.length
  const young = Math.max(0, Math.min(2, Math.floor(years - turn) + 1))
  return kind === 'willow' ? young + LATER.filter((y) => years >= y).length : young
}

/** How big what is alive starts, against what it comes to: a tree has further to go than a reed. */
const YOUNG: Partial<Record<BankKind, number>> = { willow: 0.68, bamboo: 0.66, fern: 0.7, waterLily: 0.74, reeds: 0.78, cattail: 0.78 }
/** Years to get about two thirds of the way; the willow takes its time. */
const SLOW = (kind: BankKind) => (kind === 'willow' ? 3 : 1.8)

/** How big it is at that age, 1 for full grown: quick at first and slower every year, and a stone is a stone. */
export const sizeAtAge = (kind: BankKind, years: number) => 1 - (1 - (YOUNG[kind] ?? 1)) * Math.exp(-years / SLOW(kind))
