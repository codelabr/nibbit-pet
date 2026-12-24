/**
 * Years to depth (architecture §10, "Ba tầng"). The pond is one screen for
 * ever, so it archives with distance: this year is the near water, the last
 * year with a clump sits in the middle, and every year before that is packed
 * against the far bank, smaller and fainter the older it is. How much smaller
 * is not for this to say: a clump is as big as anything else would be where
 * it stands (`depth.ts`).
 *
 * Pure: a list of years and a water height in, a band per year out, so ten
 * years and thirty can be checked without drawing either.
 */

import { livesAt } from './depth.ts'

export interface Band {
  year: number
  /** From the horizon down, in px: where the band starts and ends. */
  top: number
  bottom: number
  /** The size a clump is drawn at, at the band's front edge. */
  scale: number
  /** How much of it shows through the haze. */
  alpha: number
  tier: 'near' | 'mid' | 'far'
}

/** Shares of the water, from the bottom of the screen up. */
export const NEAR_SHARE = 0.5
export const MID_SHARE = 0.25
/**
 * What is left of the far bank's newest year and its oldest: they are drawn
 * flat, without the haze the rest gets from the scene, so it is in here.
 */
const FAR_ALPHA = [0.66, 0.4] as const
/** No band thinner than this: below it a year is a line nobody can point at. */
export const MIN_BAND = 1.5

/**
 * `years` are the years with at least one clump, any order; `now` is this
 * year, which always has the near water even when it holds nothing yet — a
 * January pond with an empty front is the room this year grows into. A year
 * with no clump takes no band at all.
 */
export function tiers(years: Iterable<number>, now: number, water: number): Band[] {
  const past = [...new Set(years)].filter((y) => y < now).sort((a, b) => b - a)
  const near = water * NEAR_SHARE
  const mid = water * MID_SHARE
  const bands: Band[] = [{ year: now, top: water - near, bottom: water, scale: livesAt(1), alpha: 1, tier: 'near' }]
  if (!past.length) return bands
  bands.push({ year: past[0], top: water - near - mid, bottom: water - near, scale: livesAt(1 - NEAR_SHARE), alpha: 1, tier: 'mid' })
  const far = past.slice(1)
  if (!far.length) return bands
  // Newest first, each taking half of what is left in front of the older ones,
  // so adding a year leaves this year and last year exactly where they were.
  const room = water - near - mid
  const sizes = shares(far.length, room)
  let bottom = room
  far.forEach((year, i) => {
    const t = far.length === 1 ? 0 : i / (far.length - 1)
    const top = Math.max(0, bottom - sizes[i])
    bands.push({
      year,
      top,
      bottom,
      scale: livesAt(bottom / water),
      alpha: FAR_ALPHA[0] + (FAR_ALPHA[1] - FAR_ALPHA[0]) * t,
      tier: 'far',
    })
    bottom = top
  })
  return bands
}

/**
 * Halves, newest first, the oldest taking what is left — but none under
 * `MIN_BAND`. Where the halving would go thinner, the thin ones are held at
 * the floor and the room they need is taken back from the wide ones in
 * proportion, so the order of sizes survives.
 */
function shares(n: number, room: number): number[] {
  const raw = Array.from({ length: n }, (_, i) => (i === n - 1 ? 0.5 ** (n - 1) : 0.5 ** (i + 1)))
  const floor = Math.min(MIN_BAND, room / n)
  const held = new Array<boolean>(n).fill(false)
  for (let pass = 0; pass < n; pass += 1) {
    const free = raw.reduce((s, r, i) => (held[i] ? s : s + r), 0)
    const left = room - floor * held.filter(Boolean).length
    let changed = false
    raw.forEach((r, i) => {
      if (!held[i] && (r / free) * left < floor) {
        held[i] = true
        changed = true
      }
    })
    if (!changed) break
  }
  const free = raw.reduce((s, r, i) => (held[i] ? s : s + r), 0)
  const left = room - floor * held.filter(Boolean).length
  return raw.map((r, i) => (held[i] ? floor : (r / free) * left))
}

/** The band a point at `y` (from the horizon down) belongs to: hovering the far bank finds a year by its strip. */
export function bandAt(bands: Band[], y: number): Band | null {
  return bands.find((b) => y >= b.top && y < b.bottom) ?? null
}

/**
 * Where a clump at (x, y) in 0..1 of its band stands, in px from the left and
 * from the horizon down, and how big, on water `water` px high.
 */
export function placeIn(b: Band, x: number, y: number, width: number, water: number): { x: number; y: number; scale: number } {
  const margin = b.tier === 'near' ? NEAR_MARGIN : b.tier === 'mid' ? 60 : 24
  const depth = b.top + (b.bottom - b.top) * (0.15 + 0.75 * y)
  return {
    x: margin + (width - 2 * margin) * x,
    y: depth,
    scale: livesAt(depth / water),
  }
}

/** Water at each side of this year's band that no clump is sown in, px. */
export const NEAR_MARGIN = 90

/** Room for the home leaf with the lotus round it, and half a clump beside that. */
const LEAF_WIDE = 210
/** A clump this far behind the leaf, or in front of it, is not in its way: px down the screen. */
const LEAF_BEHIND = 170
const LEAF_FRONT = 120

/**
 * A clump the frog sowed, moved along the water off the home leaf. Rust picks
 * the spot and cannot know where the leaf is: that is wherever it was dragged
 * to on the desktop. To the nearer side, unless that side has no water left.
 */
export function clearOfLeaf(p: { x: number; y: number }, leaf: { x: number; y: number }, width: number): number {
  const down = p.y - leaf.y
  if (Math.abs(p.x - leaf.x) >= LEAF_WIDE || down < -LEAF_BEHIND || down > LEAF_FRONT) return p.x
  const left = leaf.x - LEAF_WIDE
  const right = leaf.x + LEAF_WIDE
  const fits = (x: number) => x > 60 && x < width - 60
  const [near, far] = p.x < leaf.x ? [left, right] : [right, left]
  return fits(near) ? near : fits(far) ? far : p.x
}

// ── Leaf Hop's depth (architecture §9, "Xa gần trong Nhảy lá") ──

/** How fast things shrink with depth: scale 1 / (1 + PERSPECTIVE·(z − camZ)). */
export const PERSPECTIVE = 0.45

/** What the river is drawn into: where the frog's row and the horizon are on screen, and the size of one world unit there. */
export interface View {
  /** The screen x of the river's centre line at the frog's row. */
  cx: number
  /** The frog's row (px from the horizon down, like the bands). */
  row: number
  /** px per world unit at the frog's row. */
  unit: number
}

/**
 * Where a point on the water (x across, z away from you, in world units) is
 * drawn, with the camera at depth `camZ`: px across, px below the horizon,
 * and how big. The same orthographic camera as the pond, with depth done by
 * hand so soft edges keep their width; only `z − camZ` matters, which is why a
 * hop of the same strength looks the same length at every depth once the
 * camera has caught up.
 */
export function project(x: number, z: number, camZ: number, v: View): { x: number; y: number; scale: number } {
  const scale = 1 / Math.max(0.05, 1 + PERSPECTIVE * (z - camZ))
  return { x: v.cx + x * v.unit * scale, y: v.row * scale, scale }
}
