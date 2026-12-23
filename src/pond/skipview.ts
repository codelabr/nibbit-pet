import * as THREE from 'three'
import { GROUND_PX } from '../pet/geometry'
import { sizeAt } from './depth'
import type { PondColors } from './palette'
import { fromFlick, skip } from './skip'

/**
 * Skipping stones, drawn (UX "Ném thia lia"). A few flat stones lie at the
 * near bank, bottom left; drag one and let go like a flick. It skips, each
 * touch a small ring on the water, each hop shorter, and sinks; where it went
 * under, the number of skips shows for a moment and fades. A new record is
 * set darker and the frog at home claps. No words.
 *
 * A thrown stone is replaced at once — but only one throw a second.
 */

/** How many lie ready. */
const READY = 3
/** One throw a second. */
const REFILL_S = 1
/** Stone size, px. */
const STONE = 15

export interface SkipDeps {
  /** World y of the horizon (water is below). */
  horizon: () => number
  ripple: (x: number, y: number, strength: number) => void
  plop: (strength: number) => void
  /** Where the stone is, while it flies; null when it has sunk. */
  watch: (at: { x: number; y: number } | null) => void
  /** Sank after `bounces`: true when that is a record. */
  sank: (bounces: number) => Promise<boolean>
  /** Bumps whatever a stone passes over (clumps, guests). */
  brush: (x: number, y: number, vx: number) => void
}

export interface Skipper {
  root: THREE.Group
  /** Pointer down at a world point: true when a stone was picked up. */
  grab: (x: number, y: number) => boolean
  move: (x: number, y: number) => void
  /** Let go; returns true when it was a throw. */
  drop: () => boolean
  readonly holding: boolean
  hit: (x: number, y: number) => boolean
  layout: (width: number) => void
  step: (dt: number) => void
  setColors: (c: PondColors) => void
  setShown: (on: boolean) => void
  dispose: () => void
}

interface Flight {
  mesh: THREE.Group
  x0: number
  y0: number
  /** Unit direction across the screen (x) and away (up). */
  side: number
  away: number
  bounces: { s: number; t: number }[]
  sink: { s: number; t: number }
  t: number
  next: number
}

export function createSkipper(colors: PondColors, d: SkipDeps): Skipper {
  const root = new THREE.Group()
  const fill = new THREE.MeshBasicMaterial({ color: colors.bank })
  const ink = new THREE.MeshBasicMaterial({ color: colors.line })
  const disc = new THREE.CircleGeometry(1, 20)
  const makeStone = () => {
    const g = new THREE.Group()
    const edge = new THREE.Mesh(disc, ink)
    edge.scale.set(STONE + 1.6, STONE * 0.52 + 1.6, 1)
    const face = new THREE.Mesh(disc, fill)
    face.scale.set(STONE, STONE * 0.52, 1)
    face.position.z = 0.1
    g.add(edge, face)
    root.add(g)
    return g
  }
  const ready: THREE.Group[] = []
  for (let i = 0; i < READY; i++) ready.push(makeStone())
  const flying: Flight[] = []
  const counts = document.createElement('div')
  counts.className = 'skip-counts'
  document.getElementById('pond')?.append(counts)

  let width = 1
  let held: { i: number; x: number; y: number; vx: number; vy: number; t: number } | null = null
  let cool = 0
  let shown = true
  const spots = () =>
    ready.map((_, i) => ({ x: 132 + i * 34 + (i % 2) * 6, y: 26 + (i % 2) * 10 }))

  function place() {
    const at = spots()
    ready.forEach((g, i) => {
      g.visible = shown && (held?.i !== i || false) && !(cool > 0 && i === 0)
      if (held?.i === i) {
        g.visible = shown
        g.position.set(held.x, held.y, 500)
      } else {
        g.position.set(at[i].x, at[i].y, 400)
      }
      g.rotation.z = 0.15 * (i - 1)
    })
  }

  function showCount(n: number, x: number, y: number, record: boolean) {
    const el = document.createElement('div')
    el.className = record ? 'skip-count is-record' : 'skip-count'
    el.textContent = String(n)
    el.style.left = `${x}px`
    // World y is measured from the ground line, which sits GROUND_PX above the window's bottom.
    el.style.bottom = `${y + GROUND_PX}px`
    counts.append(el)
    window.setTimeout(() => el.classList.add('is-gone'), 900)
    window.setTimeout(() => el.remove(), 2200)
  }

  /** Where a stone `s` px along its path is on screen: further away is higher and closer together. */
  function at(f: Flight, s: number) {
    const hz = d.horizon()
    const room = Math.max(40, hz - f.y0 - 12)
    const depth = s * f.away
    const y = f.y0 + room * (1 - Math.exp(-depth / (room * 2.2)))
    return { x: f.x0 + s * f.side * 0.7, y, scale: sizeAt(1 - y / hz) / sizeAt(1 - f.y0 / hz) }
  }

  return {
    root,
    get holding() {
      return held !== null
    },
    hit(x, y) {
      if (!shown) return false
      return spots().some((p, i) => !(cool > 0 && i === 0) && Math.hypot(x - p.x, (y - p.y) * 1.6) < STONE + 8)
    },
    grab(x, y) {
      if (!shown) return false
      const i = spots().findIndex((p, i) => !(cool > 0 && i === 0) && Math.hypot(x - p.x, (y - p.y) * 1.6) < STONE + 8)
      if (i < 0) return false
      held = { i, x, y, vx: 0, vy: 0, t: performance.now() }
      place()
      return true
    },
    move(x, y) {
      if (!held) return
      const now = performance.now()
      const gap = Math.max(4, now - held.t) / 1000
      // Smoothed, so the last jitter before letting go does not decide the throw.
      held.vx = held.vx * 0.5 + ((x - held.x) / gap) * 0.5
      held.vy = held.vy * 0.5 + ((y - held.y) / gap) * 0.5
      held.x = x
      held.y = y
      held.t = now
      place()
    },
    drop() {
      if (!held) return false
      const h = held
      held = null
      const stale = performance.now() - h.t > 120
      const vx = stale ? 0 : h.vx
      const vy = stale ? 0 : h.vy
      const speed = Math.hypot(vx, vy)
      if (speed < 120 || vy <= 0) {
        place()
        return false
      }
      // World y is up, the flick's screen y is down.
      const flick = fromFlick(vx, -vy)
      const plan = skip(flick.speed, flick.down)
      const mesh = ready.splice(h.i, 1)[0]
      ready.unshift(makeStone())
      cool = REFILL_S
      flying.push({
        mesh,
        x0: h.x,
        y0: h.y,
        side: vx / speed,
        away: vy / speed,
        bounces: plan.bounces,
        sink: plan.sink,
        t: 0,
        next: 0,
      })
      place()
      return true
    },
    layout(w) {
      width = w
      place()
    },
    step(dt) {
      if (cool > 0) {
        cool = Math.max(0, cool - dt)
        if (cool === 0) place()
      }
      for (const f of [...flying]) {
        f.t += dt
        // Between touches the stone is in the air: where along, and how high.
        const pts = [{ s: 0, t: 0 }, ...f.bounces, f.sink]
        let k = pts.findIndex((p) => p.t > f.t)
        if (k < 0) k = pts.length - 1
        const a = pts[Math.max(0, k - 1)]
        const b = pts[k]
        const u = b.t > a.t ? Math.min(1, (f.t - a.t) / (b.t - a.t)) : 1
        const s = a.s + (b.s - a.s) * u
        const p = at(f, s)
        const hop = 4 * u * (1 - u) * Math.min(40, (b.s - a.s) * 0.12) * p.scale
        f.mesh.position.set(p.x, p.y + hop, 380)
        f.mesh.scale.setScalar(p.scale)
        d.watch({ x: p.x, y: p.y })
        d.brush(p.x, p.y, f.side * 600)
        while (f.next < f.bounces.length && f.bounces[f.next].t <= f.t) {
          const q = at(f, f.bounces[f.next].s)
          d.ripple(q.x, q.y, 0.6)
          d.plop(0.25)
          f.next += 1
        }
        if (f.t >= f.sink.t) {
          const q = at(f, f.sink.s)
          d.ripple(q.x, q.y, 0.9)
          d.plop(0.5)
          flying.splice(flying.indexOf(f), 1)
          root.remove(f.mesh)
          d.watch(null)
          const n = f.bounces.length
          void d.sank(n).then((record) => showCount(n, q.x, q.y + 14, record))
        }
      }
      void width
    },
    setColors(c) {
      fill.color.set(c.bank)
      ink.color.set(c.line)
    },
    setShown(on) {
      shown = on
      held = null
      root.visible = on
      place()
    },
    dispose() {
      disc.dispose()
      fill.dispose()
      ink.dispose()
      counts.remove()
    },
  }
}

