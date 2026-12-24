/**
 * Where the sun and the moon are, really: worked out for this minute and for
 * the city the clock's time zone is named after (`zones.ts`), so the pond's
 * sun sets when the one outside does, near enough.
 *
 * The moon used to come up the moment the sun went down, whatever its phase,
 * and to go down at dawn. Only a full moon does that. Each day it is about
 * fifty minutes later than the day before: a young one is already up in the
 * afternoon and gone by mid-evening, an old one does not rise until long
 * after midnight, and both can be seen by day.
 *
 * Low-precision formulas from the Astronomical Almanac: the sun to a hundredth
 * of a degree and the moon to about a third of one, which is a minute or two.
 *
 * Pure: every function takes the moment it is about.
 */

import type { Hemisphere } from './weather.ts'
import { placeOf, type Place } from './zones.ts'

const RAD = Math.PI / 180
const sin = (d: number) => Math.sin(d * RAD)
const cos = (d: number) => Math.cos(d * RAD)
/** Into -180..180. */
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180

/** What bends round the edge of the earth: the top of a disc shows until its middle is this far down, degrees. */
const RIM = 0.833

/** A body in the sky. */
export interface Body {
  /** Above the horizon, degrees; below it, negative. */
  alt: number
  /**
   * Across the sky as it is drawn, 0 at rising, 0.5 at its highest, 1 at
   * setting; under the horizon it runs on past the ends. The pond looks
   * towards the equator, so south of it the sky goes the other way.
   */
  across: number
}

export interface Moon extends Body {
  /** 0 new, 0.5 full, and round again. */
  phase: number
  /** How much of the disc is lit, 0..1. */
  lit: number
  /** Which way the lit side faces on the screen, radians from the right: towards the sun, wherever that is. */
  towards: number
}

export interface Sky {
  sun: Body
  moon: Moon
}

/** The place to work the sky out for. A zone with no city in it gets the middle of its hours and a middling latitude. */
export function where(zone: string, d: Date, h: Hemisphere): Place {
  return placeOf(zone) ?? { lat: h === 'south' ? -30 : 30, lon: -d.getTimezoneOffset() / 4 }
}

/** Ecliptic to equator, degrees. */
function equator(lon: number, lat: number, tilt: number): { ra: number; dec: number } {
  const x = cos(lat) * cos(lon)
  const y = cos(tilt) * cos(lat) * sin(lon) - sin(tilt) * sin(lat)
  const z = sin(tilt) * cos(lat) * sin(lon) + cos(tilt) * sin(lat)
  return { ra: Math.atan2(y, x) / RAD, dec: Math.asin(z) / RAD }
}

/** East, north and up of a body, of length one. */
type Way = [number, number, number]
const dot = (a: Way, b: Way) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function local(ra: number, dec: number, sidereal: number, at: Place, south: boolean) {
  const hour = wrap(sidereal + at.lon - ra)
  const way: Way = [
    -cos(dec) * sin(hour),
    cos(at.lat) * sin(dec) - sin(at.lat) * cos(dec) * cos(hour),
    sin(at.lat) * sin(dec) + cos(at.lat) * cos(dec) * cos(hour),
  ]
  // Half its time above the horizon, as an angle. All day or never, near the poles.
  const c = (sin(-RIM) - sin(at.lat) * sin(dec)) / Math.max(1e-6, cos(at.lat) * cos(dec))
  const half = Math.max(1, Math.acos(Math.min(1, Math.max(-1, c))) / RAD)
  const u = hour / (2 * half)
  return { way, alt: Math.asin(way[2]) / RAD, across: 0.5 + (south ? -u : u) }
}

export function skyAt(d: Date, at: Place): Sky {
  const n = (d.getTime() - Date.UTC(2000, 0, 1, 12)) / 86_400_000
  const T = n / 36525
  const tilt = 23.439 - 0.0000004 * n
  const sidereal = 280.46061837 + 360.98564736629 * n
  const south = at.lat < 0

  const g = 357.528 + 0.9856003 * n
  const sunLon = 280.46 + 0.9856474 * n + 1.915 * sin(g) + 0.02 * sin(2 * g)
  const sunAt = equator(sunLon, 0, tilt)
  const sun = local(sunAt.ra, sunAt.dec, sidereal, at, south)

  const moonLon =
    218.32 +
    481267.881 * T +
    6.29 * sin(135 + 477198.87 * T) -
    1.27 * sin(259.3 - 413335.36 * T) +
    0.66 * sin(235.7 + 890534.22 * T) +
    0.21 * sin(269.9 + 954397.74 * T) -
    0.19 * sin(357.5 + 35999.05 * T) -
    0.11 * sin(186.5 + 966404.03 * T)
  const moonLat =
    5.13 * sin(93.3 + 483202.02 * T) +
    0.28 * sin(228.2 + 960400.89 * T) -
    0.28 * sin(318.3 + 6003.15 * T) -
    0.17 * sin(217.6 - 407332.21 * T)
  const moonAt = equator(moonLon, moonLat, tilt)
  const moon = local(moonAt.ra, moonAt.dec, sidereal, at, south)
  // It is near enough that standing on the earth and not at its middle lowers it by up to a degree.
  const alt = moon.alt - 0.95 * cos(moon.alt)

  const phase = ((((moonLon - sunLon) / 360) % 1) + 1) % 1
  // Facing it with the zenith up, right is the way it is crossed with up.
  const m = moon.way
  const up: Way = [-m[2] * m[0], -m[2] * m[1], 1 - m[2] * m[2]]
  const right: Way = [m[1], -m[0], 0]
  // From between the tropics it may pass on the other side of the zenith from
  // the one the pond looks at: drawn on this side, it is seen in a mirror.
  const mirrored = moonAt.dec > at.lat !== south
  const towards = Math.atan2(dot(sun.way, up), dot(sun.way, right) * (mirrored ? -1 : 1))
  return {
    sun: { alt: sun.alt, across: sun.across },
    moon: { alt, across: moon.across, phase, lit: (1 - Math.cos(2 * Math.PI * phase)) / 2, towards },
  }
}

/**
 * How high a body of radius `r` px stands on the screen, from the water's far
 * edge up, in a sky `room` px high: its top is on that edge exactly when it
 * rises and sets, and the zenith is the top of the sky.
 */
export const heightAt = (alt: number, r: number, room: number) => -r + (room + r) * Math.sin(Math.max(-90, Math.min(90, alt + RIM)) * RAD)

/**
 * How far into night the pond is, from how high the sun is: 0 is day (the
 * Paper palette), 1 is night (Night), and dawn and dusk pass through the
 * middle as it crosses the horizon. Somebody who keeps the app on Night is
 * never shown a sky brighter than the midpoint — they chose a dark screen.
 */
export function nightness(sunAlt: number, nightTheme: boolean): number {
  const t = Math.min(1, Math.max(0, (6 - RIM - sunAlt) / 12))
  const n = t * t * (3 - 2 * t)
  return nightTheme ? Math.max(0.5, n) : n
}

/**
 * How much of the sun comes through a petal, 0..1, from how high it stands:
 * nothing at noon, when it falls on them from above, and most of it when it is
 * low behind them, early and late.
 */
export function shineThrough(sunAlt: number): number {
  const step = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  return step(-3, 2, sunAlt) * (1 - step(7, 30, sunAlt))
}
