/**
 * The windows on the desktop, seen as things a frog can sit on.
 *
 * The web app's version of this file read `.g-card`s out of the DOM. Here the
 * sheets are other programs' windows, and the page cannot see them: the Rust
 * side enumerates them (`desktop.rs`) and sends the list over as events, and
 * this module keeps the latest copy and answers the pet's two questions from
 * it — what can I land on, and is the thing I am sitting on still there.
 *
 * Everything here is in the pet's world coordinates: x is CSS pixels from the
 * left of the overlay, y is CSS pixels **above the ground line**, so a
 * window's top edge is a floor at some height and the taskbar is zero.
 */

export interface Platform {
  /**
   * The window, as the HWND the Rust side named it with, kept so the frog can
   * ride it while somebody drags it about.
   *
   * `null` for the platforms that are not windows: the lily pad, and the ledge
   * a `PresentSpot` hands over.
   */
  id: number | null
  /** One visible stretch of the window's top edge. */
  left: number
  right: number
  /** World height of the window's top edge — the surface stood on. */
  y: number
  /**
   * The window's own left edge. A perch is held as an offset from *this* and
   * not from the stretch, because the stretch changes whenever another window
   * slides across the edge, and the window's own corner does not.
   */
  anchor?: number
  /**
   * A floor rather than a one-way platform.
   *
   * A window's edge is one-way: you land on it only by falling through the
   * plane it occupies, so a frog hopping past a window's side is not
   * teleported onto it. The lily pad is not — there is nothing under a lily
   * pad but water.
   */
  solid?: boolean
  /**
   * How far below its surface a solid floor still catches, if not all the way
   * down. The lily pad can be put anywhere on the screen, and lifted off the
   * taskbar there is empty desktop under it rather than water: a frog walking
   * along a window edge far beneath it must not be pulled up onto it. Only the
   * leaf's own depth — what a short hop or a frog let go of just under it
   * reaches — counts as water.
   */
  depth?: number
}

/** What `desktop.rs` sends: one window's top edge and its uncovered stretches. */
export interface Plat {
  id: number
  left: number
  right: number
  top: number
  segs: [number, number][]
}

/** What `desktop.rs` sends every tick for the window being ridden. */
export interface Edge {
  id: number
  left: number
  right: number
  top: number
}

/** Too narrow to stand on; a frog straddling a sliver of title bar looks like a bug. */
const MIN_WIDTH = 72

interface Known {
  plat: Plat
  /** Where its left edge and top were, and when, for the velocity. */
  seenX: number
  seenY: number
  seenAt: number
  /** Smoothed movement in CSS px/s, screen-down positive. */
  vx: number
  vy: number
}

export interface World {
  /** Everything landable, for a frog whose feet may go no higher than `ceiling`. */
  scan: (groundY: number, ceiling: number) => Platform[]
  /**
   * Where the frog sitting `dx` in from window `id`'s left edge is now, or
   * null if it has lost its footing: the window is gone, minimised, moved
   * off, or something is lying across the spot.
   */
  ride: (id: number, dx: number, groundY: number, ceiling: number) => Platform | null
  /** How fast window `id` is moving, in CSS px/s — the drag that flings. */
  speed: (id: number) => { vx: number; vy: number }
  /** Feed from the `platforms` event. */
  setPlats: (list: Plat[]) => void
  /** Feed from the `perch` event. */
  setEdge: (edge: Edge | null) => void
}

export function createWorld(): World {
  const known = new Map<number, Known>()

  function track(entry: Known, left: number, top: number) {
    const now = performance.now()
    const gap = Math.max(8, now - entry.seenAt) / 1000
    // Over a long gap the window was simply not moving.
    if (gap > 0.25) {
      entry.vx = 0
      entry.vy = 0
    } else {
      entry.vx = entry.vx * 0.5 + ((left - entry.seenX) / gap) * 0.5
      entry.vy = entry.vy * 0.5 + ((top - entry.seenY) / gap) * 0.5
    }
    entry.seenX = left
    entry.seenY = top
    entry.seenAt = now
  }

  function shifted(plat: Plat, left: number, top: number, right: number): Plat {
    const dx = left - plat.left
    return {
      id: plat.id,
      left,
      right,
      top,
      segs: plat.segs.map(([l, r]) => [l + dx, r + dx]),
    }
  }

  return {
    scan(groundY, ceiling) {
      const found: Platform[] = []
      for (const { plat } of known.values()) {
        const y = groundY - plat.top
        if (y <= 8 || y > ceiling) continue
        for (const [left, right] of plat.segs) {
          if (right - left < MIN_WIDTH) continue
          found.push({ id: plat.id, left, right, y, anchor: plat.left })
        }
      }
      return found
    },

    ride(id, dx, groundY, ceiling) {
      const entry = known.get(id)
      if (!entry) return null
      const plat = entry.plat
      const y = groundY - plat.top
      if (y <= 0 || y > ceiling) return null
      const x = plat.left + dx
      for (const [left, right] of plat.segs) {
        if (x >= left && x <= right && right - left >= MIN_WIDTH / 2) {
          return { id, left, right, y, anchor: plat.left }
        }
      }
      return null
    },

    speed(id) {
      const entry = known.get(id)
      if (!entry) return { vx: 0, vy: 0 }
      // A window let go of after a fast drag is not still moving a moment
      // later, and no event is sent to say so.
      if (performance.now() - entry.seenAt > 120) return { vx: 0, vy: 0 }
      return { vx: entry.vx, vy: entry.vy }
    },

    setPlats(list) {
      const ids = new Set<number>()
      for (const plat of list) {
        ids.add(plat.id)
        const entry = known.get(plat.id)
        if (entry) {
          if (entry.plat.left !== plat.left || entry.plat.top !== plat.top) {
            track(entry, plat.left, plat.top)
          }
          entry.plat = plat
        } else {
          known.set(plat.id, {
            plat,
            seenX: plat.left,
            seenY: plat.top,
            seenAt: performance.now(),
            vx: 0,
            vy: 0,
          })
        }
      }
      for (const id of known.keys()) if (!ids.has(id)) known.delete(id)
    },

    setEdge(edge) {
      if (!edge) return
      const entry = known.get(edge.id)
      // Not in the list yet, or no longer: the next full scan decides.
      if (!entry) return
      if (entry.plat.left !== edge.left || entry.plat.top !== edge.top) {
        track(entry, edge.left, edge.top)
      }
      entry.plat = shifted(entry.plat, edge.left, edge.top, edge.right)
    },
  }
}
