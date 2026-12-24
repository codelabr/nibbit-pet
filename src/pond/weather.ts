/**
 * Today's sky, worked out on this machine (architecture §10): the app only
 * goes online to ask for updates, so there is no real weather. Rain, wind and
 * frost come from the pond's seed and the date — opening the pond twice in a
 * day shows the same sky. The sun and the moon are in `sky.ts`.
 *
 * Pure: every function takes the date it is about.
 */

import type { WindKind } from '../pet/wind.ts'

export type Hemisphere = 'north' | 'south'
export type Season = 'spring' | 'summer' | 'autumn' | 'winter'

/** A small seeded generator (mulberry32): the same day, the same sky. */
export function dice(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A day as a number: the seed of its weather. */
const dayKey = (d: Date) => d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate()

export function seasonOf(d: Date, h: Hemisphere): Season {
  const m = d.getMonth()
  const north: Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter']
  const s = north[m]
  if (h === 'north') return s
  return ({ winter: 'summer', summer: 'winter', spring: 'autumn', autumn: 'spring' } as const)[s]
}

export interface Weather {
  wind: WindKind
  /** +1 blows to the right. */
  dir: 1 | -1
  /** The hours it rains today, if it does. */
  rain: { from: number; to: number } | null
  /** Rime on the leaves, on a cold morning. */
  frost: boolean
}

/**
 * Today's weather from the pond's seed. Rain is likelier in the wet half of
 * the year; the wind gets up before it and drops after it.
 */
export function weatherOf(seed: number, d: Date, h: Hemisphere): Weather {
  const r = dice((seed ^ Math.imul(dayKey(d), 0x9e3779b1)) >>> 0)
  const season = seasonOf(d, h)
  const wet = season === 'summer' ? 0.32 : season === 'winter' ? 0.12 : 0.2
  let rain: Weather['rain'] = null
  if (r() < wet) {
    const from = 5 + Math.floor(r() * 15)
    rain = { from, to: Math.min(24, from + 1 + Math.floor(r() * 4)) }
  }
  const w = r()
  let wind: WindKind = w < 0.3 ? 'calm' : w < 0.82 ? 'breezy' : 'gusty'
  const hour = d.getHours()
  if (rain && hour >= rain.from - 1 && hour < rain.from) wind = 'gusty'
  else if (rain && hour >= rain.to && hour < rain.to + 2) wind = 'calm'
  const dir = r() < 0.5 ? 1 : -1
  const frost = season === 'winter' && r() < 0.35
  return { wind, dir, rain, frost }
}

/** Is it raining now? */
export const raining = (w: Weather, d: Date) => !!w.rain && d.getHours() >= w.rain.from && d.getHours() < w.rain.to

/** Frost shows on a cold morning only, and is gone by mid-morning. */
export const frosty = (w: Weather, d: Date) => w.frost && d.getHours() < 10

/** Mixes two colours, `#rrggbb`, by `t`. */
export function mix(a: string, b: string, t: number): string {
  const p = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
  const [x, y] = [p(a), p(b)]
  if (x.some(Number.isNaN) || y.some(Number.isNaN)) return t < 0.5 ? a : b
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')
}

/** How light a colour looks, 0..1 (WCAG's relative luminance). */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * North or south, from the time zone: the app knows nothing else about where
 * it is, and the zone is enough to put midsummer in the right month.
 */
export function hemisphereOf(zone: string): Hemisphere {
  if (/^(Australia|Antarctica)\//.test(zone)) return 'south'
  if (/^Pacific\/(Auckland|Chatham|Fiji|Tongatapu|Apia|Noumea|Efate|Port_Moresby)$/.test(zone)) return 'south'
  if (/^Africa\/(Johannesburg|Maputo|Harare|Lusaka|Windhoek|Gaborone|Maseru|Mbabane|Blantyre|Lubumbashi|Luanda)$/.test(zone)) return 'south'
  if (/^Indian\/(Antananarivo|Mauritius|Reunion|Mayotte)$/.test(zone)) return 'south'
  if (/^America\/(Sao_Paulo|Argentina\/.*|Buenos_Aires|Santiago|Montevideo|Asuncion|La_Paz|Lima|Bahia|Recife|Fortaleza|Belem|Maceio|Cuiaba|Campo_Grande|Porto_Velho|Punta_Arenas)$/.test(zone)) return 'south'
  return 'north'
}
