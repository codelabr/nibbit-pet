/**
 * The people of this side of the pond, over the years. Five children live
 * nearby the day the pond is born, five to nine years old, and they grow up in
 * real years: they come down to the stones to play most days, then less, one
 * by one less often, and about sixteen they come to sit and look. Of those who
 * are grown, a girl and a boy fall in love, and some evenings they stand out
 * on the stones and talk. Years after that there is a child of theirs, and the
 * stones have somebody small on them again.
 *
 * And who is out fishing on a day: nobody, one, or two of them.
 *
 * All of it is worked out from the pond's seed and the calendar, nothing is
 * kept: the same pond on the same day has the same people. Pure.
 */

import { dice } from './weather.ts'

const YEAR = 365.25 * 864e5
/** Grown, and not before. */
export const GROWN = 18

export interface Person {
  id: number
  girl: boolean
  /** Born on, ms. */
  birth: number
  /** Their own number, for how they look. */
  look: number
  /** Whose child, if not one of the first. */
  of?: number
}

export interface Couple {
  id: number
  who: [Person, Person]
  /** Since when, ms. */
  since: number
}

export interface Day {
  /** Who comes to play, if anybody does. */
  children: Person[]
  /** Who comes in the evening. */
  couple: Couple | null
  /** How many boats are out, 0 to 2. */
  boats: number
}

const at = (iso: string) => Date.parse(iso.slice(0, 10))
export const ageOf = (p: Person, now: number) => (now - p.birth) / YEAR

/** As tall as people are at that age, metres. */
export function tall(age: number, girl: boolean): number {
  const at: [number, number, number][] = [[3, 0.95, 0.95], [5, 1.09, 1.08], [7, 1.21, 1.2], [9, 1.32, 1.32], [11, 1.43, 1.44], [13, 1.55, 1.54], [15, 1.67, 1.58], [18, 1.72, 1.6]]
  const k = girl ? 2 : 1
  if (age <= at[0][0]) return at[0][k]
  for (let i = 1; i < at.length; i += 1) {
    const [a, b] = [at[i - 1], at[i]]
    if (age < b[0]) return a[k] + ((b[k] - a[k]) * (age - a[0])) / (b[0] - a[0])
  }
  return at[at.length - 1][k]
}

function firstOnes(seed: number, born: number): Person[] {
  const r = dice(seed ^ 0x2f6b1c3d)
  // Boys and girls in turn, so that there is always one of each about of an age.
  const from = r() < 0.5 ? 0 : 1
  const ages = [5, 6, 7, 8, 9].sort(() => r() - 0.5)
  return ages.map((age, id) => ({ id, girl: (id + from) % 2 === 0, birth: born - (age + 0.9 * r()) * YEAR, look: Math.floor(r() * 1e6) }))
}

/** Who is with whom by then: grown, both of them, for a year or so at least. */
export function couples(seed: number, bornOn: string): Couple[] {
  const people = firstOnes(seed, at(bornOn))
  const r = dice(seed ^ 0x71c9e405)
  const boys = people.filter((p) => !p.girl).sort((a, b) => a.birth - b.birth)
  const girls = people.filter((p) => p.girl).sort((a, b) => a.birth - b.birth)
  const out: Couple[] = []
  for (let id = 0; id < Math.min(boys.length, girls.length); id += 1) {
    const later = Math.max(boys[id].birth, girls[id].birth)
    const since = later + (GROWN + 0.6 + 2.4 * r()) * YEAR
    // The first two of them always; the others may, and may not.
    if (id === 0 || r() < 0.6) out.push({ id, who: [girls[id], boys[id]], since })
  }
  return out
}

/** Everybody there is, by that day. */
export function people(seed: number, bornOn: string, on: string): Person[] {
  const now = at(on)
  const all = firstOnes(seed, at(bornOn))
  for (const c of couples(seed, bornOn)) {
    const r = dice(seed ^ (0x5bd1e995 + c.id * 977))
    let next = c.since + (4 + 2 * r()) * YEAR
    for (let k = 0; k < 2; k += 1) {
      if (next < now) all.push({ id: 100 + c.id * 10 + k, girl: r() < 0.5, birth: next, look: Math.floor(r() * 1e6), of: c.id })
      next += (2.5 + 2 * r()) * YEAR
    }
  }
  return all
}

/** How likely somebody that old is to come and play, on a dry day. */
export function keen(age: number): number {
  if (age < 4.5 || age >= GROWN) return 0
  if (age < 10) return 0.8
  return 0.8 - (0.72 * (age - 10)) / (GROWN - 10)
}

/** A time the children are out, hours by the clock. */
export interface Outing {
  from: number
  to: number
}
/** When they may set out: not before school, not in the heat of the day, and home while it is light. */
export const LET_OUT = { morning: [7.25, 10.75], afternoon: [14.5, 17] } as const

/**
 * When they come down that day: once, or once in the morning and once in the
 * afternoon, for a quarter of an hour or so. By the calendar, and not by when
 * the pond was opened: opening it again does not bring them out again.
 */
export function outingsOf(seed: number, on: string): Outing[] {
  const r = dice((seed ^ Math.imul(Math.floor(at(on) / 864e5), 0x85ebca6b) ^ 0x3b1f) >>> 0)
  for (let i = 0; i < 3; i += 1) r()
  const many = r()
  const out = ([a, b]: readonly [number, number]) => {
    const from = a + (b - a) * r()
    return { from, to: from + (10 + 10 * r()) / 60 }
  }
  const [early, late] = [out(LET_OUT.morning), out(LET_OUT.afternoon)]
  return many < 0.45 ? [early, late] : many < 0.68 ? [early] : [late]
}

/** A day by the pond. `wet`: it is raining, and nobody comes. */
export function dayOf(seed: number, bornOn: string, on: string): Day {
  const now = at(on)
  const day = Math.floor(now / 864e5)
  const r = dice((seed ^ Math.imul(day, 0x9e3779b1)) >>> 0)
  for (let i = 0; i < 3; i += 1) r()
  const boats = ((d) => (d < 0.24 ? 0 : d < 0.72 ? 1 : 2))(r())
  const all = people(seed, bornOn, on)
  const children = all.filter((p) => r() < keen(ageOf(p, now)))
  // A small one does not come down to the water alone.
  if (children.length === 1 && ageOf(children[0], now) < 11) {
    const with_ = all.find((p) => p !== children[0] && keen(ageOf(p, now)) > 0)
    if (with_) children.push(with_)
    else children.length = 0
  }
  // The longer they are together the fewer evenings, but never none.
  const inLove = couples(seed, bornOn).filter((c) => c.since < now)
  const out = inLove.filter((c) => r() < 0.6 - 0.4 * Math.min(1, (now - c.since) / YEAR / 6))
  return { children: children.slice(0, 5), couple: out[Math.floor(r() * out.length)] ?? null, boats }
}
