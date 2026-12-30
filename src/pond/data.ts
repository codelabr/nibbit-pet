/**
 * The pond as Rust sends it (`care::pond::Pond`, camelCase), and the few
 * questions the page asks of it. Only the fields the big pond draws.
 */

import { BLOOM, type Corner, CORNER_PODS, type CornerPlant, type CornerPod, drawingStage, SLOT_AT } from '../pet/corner.ts'
import { OLD_STAGES, type OwnFlower } from './clumpArt.ts'
import type { GuestKind } from '../pet/guestArt.ts'

/** A flower or pod of theirs, standing in a clump, with what it has to say for itself. */
export type Own = OwnFlower & ({ kind: 'plant'; plant: CornerPlant } | { kind: 'pod'; pod: CornerPod })

export interface Clump {
  month?: string
  tet?: number
  seeds: number
  x: number
  y: number
  shape: number
  /** 0..1 of the way up, on the month still going on (`clumpsOf`); a whole clump without it. */
  grown?: number
  /** Theirs, when some of what grows by the leaf in the corner belongs to this month (`clumpsOf`). */
  own?: Own[]
}

export interface Guest {
  id: number
  kind: GuestKind
  week: string
  why: { count?: number; minutes?: number; days?: number }
  seen: boolean
  born: string
}

/** A lotus still growing by the home leaf, with when it reached each stage. */
export interface Plant {
  id: number
  slot: number
  stage: number
  born: string
  log: [string, number][]
}

export interface Pod {
  id: number
  at: string
  seeds: number
}

export interface Pond {
  seed: number
  born: string
  breaks: number
  plants: Plant[]
  pods: Pod[]
  /** The month going on: its breaks are how far its clump has grown. */
  pouch: { month: string; seeds: number; breaks: number }
  clumps: Clump[]
  pendingTet: number | null
  heronBack: number
  guests: Guest[]
}

export interface Snapshot {
  pond: Pond
  today: string
  rewind?: { year: number; from: string; to: string }
  recede?: number
  heronBack?: number
  newGuests: number[]
}

export interface Frame {
  at: string
  pond: Pond
}

/**
 * What stands by the home leaf in a pond of any day, the way `care_corner`
 * tells it for today (Rust `Garden::corner`): every plant growing, and the
 * newest pods. Without how long the break behind a flower was, which only the
 * log knows; the rewind, which this is for, has no captions.
 */
export function cornerOf(p: Pond): Corner {
  return {
    plants: p.plants.map((q) => ({
      id: q.id,
      slot: q.slot,
      stage: q.stage,
      born: q.born,
      bloomed: q.log.find(([, s]) => s >= BLOOM)?.[0],
    })),
    pods: newestFirst(p.pods).slice(0, CORNER_PODS),
  }
}

const newestFirst = (pods: Pod[]) => [...pods].sort((a, b) => (a.at === b.at ? b.id - a.id : a.at < b.at ? 1 : -1))

/** Breaks to about two thirds grown. Four a day fills a clump out in its month, and every break still shows. */
const GROW_BREAKS = 20

/** One word for what `own` holds, to tell whether a clump has to be drawn again. */
export const ownKey = (c: Clump) =>
  (c.own ?? []).map((o) => `${o.kind}${o.kind === 'plant' ? o.plant.id : o.pod.id}:${o.stage}@${o.place}`).join(' ')

/**
 * The pond's clumps as they stand that day. What grows by the leaf in the
 * corner is, in the big pond, in its month's clump: a flower in the month it
 * came up, a pod in the month it was picked. One break, one flower, seen in
 * one place. A month with no clump lends its flowers to the newest one. The
 * pods that have left the corner grow old in theirs, a stage at a time as new
 * ones come, for as long as there is a stage for them (`OLD_STAGES`).
 *
 * And the month still going on has one
 * coming up a little with every break, faster at first, and it is whole when
 * the month is over however few there were.
 */
export function clumpsOf(p: Pond, corner: Corner = cornerOf(p)): Clump[] {
  const months = p.clumps.flatMap((c) => (c.month ? [c.month] : [])).sort()
  const newest = months[months.length - 1]
  const own = new Map<string, Own[]>()
  const put = (at: string, o: Own) => {
    const month = months.includes(at.slice(0, 7)) ? at.slice(0, 7) : newest
    if (month) own.set(month, [...(own.get(month) ?? []), o])
  }
  for (const plant of corner.plants) put(plant.born, { kind: 'plant', plant, stage: drawingStage(plant), place: plant.slot })
  corner.pods.forEach((pod, i) => put(pod.at, { kind: 'pod', pod, stage: 6, place: SLOT_AT.length + i }))
  const pods = newestFirst(p.pods)
  OLD_STAGES.forEach((stage, i) => {
    const pod = pods[CORNER_PODS + i]
    // Counted from the first pod ever: the same side at every age.
    if (pod) put(pod.at, { kind: 'pod', pod, stage, place: (pods.length - CORNER_PODS - 1 - i) % OLD_STAGES.length })
  })
  return p.clumps.map((c) => ({
    ...c,
    ...(c.month && c.month === p.pouch.month ? { grown: 1 - Math.exp(-p.pouch.breaks / GROW_BREAKS) } : {}),
    ...(c.month && own.has(c.month) ? { own: own.get(c.month) } : {}),
  }))
}

/** The year a clump belongs to: its month's, or its lunar new year's. */
export function clumpYear(c: Clump): number | null {
  if (c.month) {
    const y = Number(c.month.slice(0, 4))
    return Number.isFinite(y) ? y : null
  }
  return c.tet ?? null
}

/** One key a clump keeps for ever, to tell an old clump from a new one between two ponds. */
export const clumpKey = (c: Clump) => `${c.month ?? `tet${c.tet}`}:${c.shape}`

/**
 * A month for a sentence: "March" where the language writes the name, and
 * "3" in Vietnamese, whose lines already say "tháng {month}". The month on its
 * own, so Russian and Ukrainian get the standalone form a sentence needs.
 */
export function monthName(month: string, lang: string): string {
  const [y, m] = month.split('-').map(Number)
  if (!y || !m) return month
  if (lang.startsWith('vi')) return String(m)
  try {
    return new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date(y, m - 1, 15))
  } catch {
    return String(m)
  }
}

/** The newest few of each kind: three dragonflies is a pond, thirty is a swarm. */
export function shownGuests(guests: Guest[], most = 3): Guest[] {
  const by = new Map<string, Guest[]>()
  for (const g of guests) {
    const list = by.get(g.kind) ?? []
    list.push(g)
    by.set(g.kind, list)
  }
  const out: Guest[] = []
  for (const list of by.values()) out.push(...list.sort((a, b) => (a.week < b.week ? 1 : -1)).slice(0, most))
  return out.sort((a, b) => a.id - b.id)
}
