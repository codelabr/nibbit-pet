import * as THREE from 'three'
import { GROUND_PX } from '../pet/geometry'
import type { LotusPaints } from '../pet/lotus'
import { BASKET } from '../pet/paint/things'
import { type BankMesh, buildStanding } from './bankMesh'
import { sizeAt } from './depth'
import { fromFlick, skip } from './skip'

/**
 * Skipping stones, drawn (UX "Ném thia lia"). A bamboo basket of flat stones
 * stands on the near bank, bottom left; drag one out and let go like a flick.
 * It skips, each touch a small ring on the water, each hop shorter, and sinks;
 * where it went under, the number of skips shows for a moment and fades. A new
 * record is set darker and the frog at home claps.
 *
 * A basket of stones does not say what it is for, so to somebody who has never
 * thrown one it is shown: a hand takes a stone, draws back and flicks it
 * (`teach`), with the one line that says so beside it. After that a stone only
 * stirs now and then, the line is there for whoever points at the basket, and
 * whoever points and does nothing is shown again.
 *
 * A thrown stone is replaced from the bottom of the basket, in about a second.
 */

/** How many lie on top, ready, and where: from the basket's foot, y up. */
const READY: [number, number][] = [
  [-19, 53],
  [19, 54],
  [1, 45],
]
/** How long the next one takes to come up. */
const REFILL_S = 1
/** The basket's foot. */
const AT = { x: 168, y: 10 }
/** Seconds between one stirring and the next: while nobody has thrown one, and after. */
const STIR_S = { fresh: [7, 12], known: [30, 50] }
/** Pointed at this long and not touched, it is shown how. */
const WONDER_S = 1.6
/** The showing: the hand comes, takes hold, draws back, flicks, and is gone. */
const SHOW = { come: 0.6, hold: 0.95, back: 1.75, flick: 1.95, gone: 2.5 }
/** Where the hand is at each of those, from the stone's place, y up. */
const PATH: [number, number, number][] = [
  [0, 46, -34],
  [SHOW.come, 0, 0],
  [SHOW.hold, 0, 6],
  [SHOW.back, -46, 30],
  [SHOW.flick, 74, 92],
  [SHOW.gone, 104, 112],
]
/** How hard it throws, px/s, and which way: across, and away. */
const SHOW_THROW = { speed: 1050, side: 0.82, away: 0.57 }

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
  /** How it is played, in a line. */
  howTo: string | null
  /** They have thrown one before, some other day. */
  known: boolean
  calm: boolean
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
  /** The pointer is over the basket, or no longer is. */
  point: (on: boolean) => void
  /** Shows how it is done, if they have never done it. */
  teach: () => void
  step: (dt: number) => void
  setShown: (on: boolean) => void
  dispose: () => void
}

interface Flight {
  mesh: BankMesh
  x0: number
  y0: number
  /** Unit direction across the screen (x) and away (up). */
  side: number
  away: number
  bounces: { s: number; t: number }[]
  sink: { s: number; t: number }
  t: number
  next: number
  /** Thrown by the hand that shows how: it sets no record. */
  shown: boolean
}

/** One stone in the basket: where it is against its own place, and how far it has come up, 0..1. */
interface Ready {
  mesh: BankMesh
  dx: number
  dy: number
  up: number
  /** Seconds into a stir, or -1. */
  stir: number
}

const smooth = (t: number) => t * t * (3 - 2 * t)

export function createSkipper(paints: LotusPaints, d: SkipDeps): Skipper {
  const root = new THREE.Group()
  // No two next to each other alike.
  let made = 0
  const makeStone = () => {
    const stone = buildStanding({ pictures: [{ name: 'flint', x: 0, y: 0, variant: made++ % 3 }], sway: null, foot: null }, paints, 1, 1)
    root.add(stone.root)
    return stone
  }
  const basket = buildStanding({ pictures: [{ name: 'basket', variant: 0, x: 0, y: 0 }], sway: null, foot: null }, paints, 1, 1)
  const front = buildStanding({ pictures: [{ name: 'basketFront', variant: 0, x: 0, y: 0 }], sway: null, foot: null }, paints, 1, 1)
  basket.root.position.set(AT.x, AT.y, 396)
  front.root.position.set(AT.x, AT.y, 410)
  root.add(basket.root, front.root)
  const ready: Ready[] = READY.map(() => ({ mesh: makeStone(), dx: 0, dy: 0, up: 1, stir: -1 }))
  const flying: Flight[] = []
  const page = document.getElementById('pond')
  const counts = document.createElement('div')
  counts.className = 'skip-counts'
  const label = document.createElement('div')
  label.className = 'skip-how'
  label.dir = 'auto'
  label.textContent = d.howTo ?? ''
  label.style.left = `${AT.x - BASKET.rx - 20}px`
  label.style.bottom = `${AT.y + GROUND_PX - BASKET.mouth + 44}px`
  const finger = document.createElement('div')
  finger.className = 'skip-hand'
  // Two hands in one: open as it comes and goes, closed on the stone between.
  finger.innerHTML =
    '<svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">' +
    '<path class="is-open" d="M9 11.5V5a1.6 1.6 0 0 1 3.2 0v5.2l5.3 1.1a2.4 2.4 0 0 1 1.9 2.7l-.6 4a4 4 0 0 1-4 3.4h-2.6a4 4 0 0 1-3-1.4L4.7 15.2a1.5 1.5 0 0 1 2.2-2z"/>' +
    '<path class="is-shut" d="M7.5 12.5v-2.3a1.5 1.5 0 0 1 3 0v-.7a1.5 1.5 0 0 1 3 0v.5a1.5 1.5 0 0 1 3 0v.9a1.4 1.4 0 0 1 2.8 0v5.1a5.4 5.4 0 0 1-5.4 5.4h-1.5a5.4 5.4 0 0 1-4.5-2.4l-2-3a1.5 1.5 0 0 1 1.6-2.3z"/>' +
    '</svg>'
  page?.append(counts, label, finger)

  let held: { i: number; x: number; y: number; vx: number; vy: number; t: number } | null = null
  let shown = true
  let known = d.known
  let pointed = false
  /** Seconds the line stays, nobody pointing. */
  let line = 0
  let stirIn = STIR_S.fresh[0]
  /** Seconds the pointer has been on the basket with nothing done. */
  let wondering = 0
  let demo: { i: number; t: number; thrown: boolean } | null = null

  const homeOf = (i: number) => ({ x: AT.x + READY[i][0], y: AT.y + READY[i][1] })

  function place() {
    ready.forEach((s, i) => {
      const at = homeOf(i)
      const g = s.mesh.root
      const inHand = held?.i === i
      const x = inHand ? held!.x : at.x + s.dx
      // Up from the bottom of the basket, behind its near side.
      const y = inHand ? held!.y : at.y + s.dy - 26 * (1 - smooth(s.up))
      g.visible = s.up > 0
      // Clear of the rim it is in front of the basket; in it, behind.
      g.position.set(x, y, inHand || s.dy > 14 ? 500 : 400 + i)
      g.rotation.z = 0.13 * (i - 1) + (s.stir >= 0 ? 0.22 * Math.sin(s.stir * 21) * Math.exp(-3 * s.stir) : 0)
    })
  }

  function launch(i: number, at: { x: number; y: number }, vx: number, vy: number, isShown: boolean) {
    const speed = Math.hypot(vx, vy)
    // World y is up, the flick's screen y is down.
    const flick = fromFlick(vx, -vy)
    const plan = skip(flick.speed, flick.down)
    const mesh = ready[i].mesh
    ready[i] = { mesh: makeStone(), dx: 0, dy: 0, up: 0, stir: -1 }
    flying.push({ mesh, x0: at.x, y0: at.y, side: vx / speed, away: vy / speed, bounces: plan.bounces, sink: plan.sink, t: 0, next: 0, shown: isShown })
    place()
  }

  function endDemo() {
    if (!demo) return
    demo = null
    finger.classList.remove('is-shown', 'is-holding')
  }

  function stepDemo(dt: number) {
    if (!demo) return
    demo.t += dt
    const { t } = demo
    if (t >= SHOW.gone) return endDemo()
    let k = PATH.findIndex(([at]) => at > t)
    if (k < 1) k = PATH.length - 1
    const [a, b] = [PATH[k - 1], PATH[k]]
    const u = (t - a[0]) / (b[0] - a[0])
    // A flick gathers speed all the way to where it lets go.
    const e = b[0] === SHOW.flick ? u * u : b[0] === SHOW.gone ? 1 - (1 - u) ** 2 : smooth(u)
    const [dx, dy] = [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e]
    const at = homeOf(demo.i)
    const holding = t >= SHOW.come && t < SHOW.flick
    if (holding) Object.assign(ready[demo.i], { dx, dy })
    if (t >= SHOW.flick && !demo.thrown) {
      demo.thrown = true
      const { speed, side, away } = SHOW_THROW
      launch(demo.i, { x: at.x + PATH[4][1], y: at.y + PATH[4][2] }, speed * side, speed * away, true)
    }
    finger.classList.toggle('is-shown', t < SHOW.flick + 0.15)
    finger.classList.toggle('is-holding', holding)
    // Its fingertips on the stone.
    finger.style.transform = `translate(${at.x + dx - 13}px, ${-(at.y + dy + GROUND_PX - 28)}px)`
  }

  function show() {
    if (!shown || held || demo) return
    line = 6
    if (d.calm) return
    const i = 2
    if (ready[i].up < 1) return
    ready[i].stir = -1
    demo = { i, t: 0, thrown: false }
  }

  function showCount(n: number, x: number, y: number, record: boolean) {
    const el = document.createElement('div')
    el.className = record ? 'skip-count is-record' : 'skip-count'
    // The number standing in the water, and what the water shows of it.
    for (const part of ['skip-num', 'skip-num is-below']) {
      const p = document.createElement('span')
      p.className = part
      p.textContent = String(n)
      if (part !== 'skip-num') p.ariaHidden = 'true'
      el.append(p)
    }
    el.style.left = `${x}px`
    // World y is measured from the ground line, which sits GROUND_PX above the window's bottom.
    el.style.bottom = `${y + GROUND_PX}px`
    counts.append(el)
    window.setTimeout(() => el.classList.add('is-gone'), record ? 2200 : 1500)
    window.setTimeout(() => el.remove(), record ? 3500 : 2800)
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
      return shown && Math.abs(x - AT.x) < BASKET.rx + 8 && y > AT.y && y < AT.y - BASKET.mouth + 32
    },
    point(on) {
      if (on && !pointed) {
        const top = ready[2]
        if (!d.calm && !demo && top.stir < 0) top.stir = 0
      }
      if (!on) wondering = 0
      pointed = on
    },
    teach: () => void (known || show()),
    grab(x, y) {
      if (!this.hit(x, y)) return false
      endDemo()
      // Once a visit to the basket is enough, and none at all for a hand that knows.
      wondering = -Infinity
      // The nearest that has come up: a hand put anywhere in the basket finds one.
      let i = -1
      ready.forEach((s, k) => {
        const from = (n: number) => Math.hypot(x - homeOf(n).x, y - homeOf(n).y)
        if (s.up >= 1 && (i < 0 || from(k) < from(i))) i = k
      })
      if (i < 0) return false
      Object.assign(ready[i], { dx: 0, dy: 0, stir: -1 })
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
        // Put down, not thrown: it goes back in, and the line says what was wanted.
        const at = homeOf(h.i)
        Object.assign(ready[h.i], { dx: h.x - at.x, dy: h.y - at.y })
        line = 4
        place()
        return false
      }
      known = true
      line = 0
      launch(h.i, h, vx, vy, false)
      return true
    },
    step(dt) {
      stepDemo(dt)
      line = Math.max(0, line - dt)
      label.classList.toggle('is-shown', shown && !held && !!d.howTo && (pointed || line > 0))
      if (pointed && !held) {
        wondering += dt
        if (wondering > WONDER_S) {
          wondering = -Infinity
          show()
        }
      }
      if (!d.calm && !demo && !held) {
        stirIn -= dt
        if (stirIn <= 0) {
          const [least, most] = known ? STIR_S.known : STIR_S.fresh
          stirIn = least + Math.random() * (most - least)
          const s = ready[Math.floor(Math.random() * ready.length)]
          if (s.up >= 1) s.stir = 0
        }
      }
      ready.forEach((s, i) => {
        if (s.up < 1) s.up = Math.min(1, s.up + dt / REFILL_S)
        if (held?.i === i || (demo?.i === i && !demo.thrown)) return
        if (s.stir >= 0) {
          s.stir += dt
          // Two small hops, the second a third of the first.
          s.dy = s.stir < 0.34 ? 11 * Math.sin((Math.PI * s.stir) / 0.34) : 4 * Math.max(0, Math.sin((Math.PI * (s.stir - 0.34)) / 0.2))
          if (s.stir > 0.54) Object.assign(s, { stir: -1, dy: 0 })
        } else if (s.dx || s.dy) {
          const back = d.calm ? 0 : Math.exp(-dt * 11)
          s.dx *= back
          s.dy *= back
          if (Math.hypot(s.dx, s.dy) < 0.5) s.dx = s.dy = 0
        }
      })
      place()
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
        f.mesh.root.position.set(p.x, p.y + hop, 380)
        f.mesh.root.scale.setScalar(p.scale)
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
          root.remove(f.mesh.root)
          f.mesh.dispose()
          d.watch(null)
          const n = f.bounces.length
          if (f.shown) showCount(n, q.x, q.y, false)
          else void d.sank(n).then((record) => showCount(n, q.x, q.y, record))
        }
      }
    },
    setShown(on) {
      shown = on
      held = null
      pointed = false
      line = 0
      endDemo()
      for (const s of ready) s.dx = s.dy = 0
      if (!on) label.classList.remove('is-shown')
      root.visible = on
      place()
    },
    dispose() {
      for (const s of [basket, front, ...ready.map((r) => r.mesh), ...flying.map((f) => f.mesh)]) s.dispose()
      for (const el of [counts, label, finger]) el.remove()
    },
  }
}

