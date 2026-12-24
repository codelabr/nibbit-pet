import * as THREE from 'three'
import { GROUND_PX } from '../pet/geometry'
import type { LotusPaints } from '../pet/lotus'
import { BASKET } from '../pet/paint/things'
import { type BankMesh, buildStanding } from './bankMesh'
import { sizeAt } from './depth'
import { fromFlick, onScreen, onWater, RELEASE_H, type Solid, Stone, type View, wayFrom } from './skip'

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
 * It is thrown from the bank: however far out over the pond the hand is, the
 * stone is only an arm's length from the basket. It flies in metres (`skip.ts`)
 * and is drawn where those are, among the things of the pond and behind the
 * nearer ones; and what it runs into is told.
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
/** An arm's length from it, px. */
const ARM = 150
/** How long it goes on with the speed of the hand before it has its own, seconds; and the most of that there is, px/s. */
const FOLLOW = { s: 0.075, most: 2400 }
/** Faster than this and at arm's length, it is thrown: a hand does not stop to let go. */
const FLICKED = 420
/** Out of the hand and away from the eye it is soon seen as small as it is. */
const SMALL = { to: 0.46, s: 0.45 }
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
const SHOW_THROW = { speed: 1300, side: 0.86, away: 0.5 }

export interface SkipDeps {
  /** The pond as it is on the screen now. */
  view: () => View
  /** What there is to run into. */
  solids: () => Solid[]
  /** The stone has struck one of them. */
  knock: (on: Solid['sound'], strength: number) => void
  ripple: (x: number, y: number, strength: number) => void
  plop: (strength: number) => void
  /** Where the stone is, while it flies; null when it has sunk. */
  watch: (at: { x: number; y: number } | null) => void
  /** Sank after `bounces`: true when that is a record. */
  sank: (bounces: number) => Promise<boolean>
  /** It is there, `h` px above the water, and `sx` px/s across the screen: for whoever would rather not be hit. */
  past: (x: number, y: number, h: number, sx: number) => void
  /** Whether what is at that place on the water is nearer than the frog, which nothing on the pond is drawn before. */
  before: (x: number, y: number) => boolean
  /** Time to say how it is played, or no longer. */
  how: (on: boolean) => void
  /** They have thrown one before, some other day. */
  known: boolean
  calm: boolean
}

export interface Skipper {
  root: THREE.Group
  /** Pointer down at a world point: true when a stone was picked up. */
  grab: (x: number, y: number) => boolean
  /** True when that was a throw: the arm is straight, and the stone has gone. */
  move: (x: number, y: number) => boolean
  /** Let go; returns true when it was a throw. */
  drop: () => boolean
  readonly holding: boolean
  hit: (x: number, y: number) => boolean
  /** The pointer is over the basket, or no longer is. */
  point: (on: boolean) => void
  /** Shows how it is done, if they have never done it. */
  /** `anyway`: they know how, and want to see it all the same. */
  teach: (anyway?: boolean) => void
  step: (dt: number) => void
  setShown: (on: boolean) => void
  /** Where each that is flying is drawn. */
  debug: () => number[][]
  dispose: () => void
}

interface Flight {
  mesh: BankMesh
  stone: Stone
  /** How big it was where it was let go. */
  near: number
  /** What is still to be made up between where it left the hand and where it flies, px. */
  off: { x: number; y: number }
  t: number
  /** How it is turned, radians, and how fast. */
  roll: number
  spin: number
  /** Come to rest on land: seconds it is still to be seen. */
  lies: number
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
  let telling = false
  const tell = (on: boolean) => {
    if (on !== telling) d.how(on)
    telling = on
  }
  const finger = document.createElement('div')
  finger.className = 'skip-hand'
  // Two hands in one: open as it comes and goes, closed on the stone between.
  finger.innerHTML =
    '<svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">' +
    '<path class="is-open" d="M9 11.5V5a1.6 1.6 0 0 1 3.2 0v5.2l5.3 1.1a2.4 2.4 0 0 1 1.9 2.7l-.6 4a4 4 0 0 1-4 3.4h-2.6a4 4 0 0 1-3-1.4L4.7 15.2a1.5 1.5 0 0 1 2.2-2z"/>' +
    '<path class="is-shut" d="M7.5 12.5v-2.3a1.5 1.5 0 0 1 3 0v-.7a1.5 1.5 0 0 1 3 0v.5a1.5 1.5 0 0 1 3 0v.9a1.4 1.4 0 0 1 2.8 0v5.1a5.4 5.4 0 0 1-5.4 5.4h-1.5a5.4 5.4 0 0 1-4.5-2.4l-2-3a1.5 1.5 0 0 1 1.6-2.3z"/>' +
    '</svg>'
  page?.append(counts, finger)

  let held: { i: number; x: number; y: number; vx: number; vy: number; t: number; at: { x: number; y: number } } | null = null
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
      const x = inHand ? held!.at.x : at.x + s.dx
      // Up from the bottom of the basket, behind its near side.
      const y = inHand ? held!.at.y : at.y + s.dy - 26 * (1 - smooth(s.up))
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
    const v = d.view()
    // It leaves the hand at the hand's speed, and is at its own a moment later:
    // so it flies from a little further on, and is drawn on its way to there.
    const foot = (y: number) => Math.max(4, y - RELEASE_H * onScreen(v, onWater(v, at.x, y)).metre)
    const way = wayFrom(v, at.x, foot(at.y), vx / speed, vy / speed)
    const a = onWater(v, at.x, foot(at.y))
    const b = onScreen(v, { x: a.x + way.x * flick.speed * 0.01, out: a.out + way.out * flick.speed * 0.01 })
    const own = Math.hypot(b.x - at.x, b.y - foot(at.y)) / 0.01
    const ahead = Math.max(0, Math.min(speed, FOLLOW.most) - own) * FOLLOW.s
    const [x, y] = [at.x + (vx / speed) * ahead, foot(at.y) + (vy / speed) * ahead]
    const stone = new Stone(onWater(v, x, y), wayFrom(v, x, y, vx / speed, vy / speed), flick.speed, flick.down)
    const p = onScreen(v, stone)
    const off = { x: at.x - p.x, y: at.y - p.y - stone.h * p.metre }
    const mesh = ready[i].mesh
    ready[i] = { mesh: makeStone(), dx: 0, dy: 0, up: 0, stir: -1 }
    flying.push({ mesh, stone, near: sizeAt(p.d), off, t: 0, roll: 0, spin: 0, lies: 0, shown: isShown })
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

  /** Where the hand can have the stone: an arm's length from the basket, however far it reaches. */
  function inReach(x: number, y: number) {
    const [dx, dy] = [x - AT.x, y - AT.y - 40]
    const far = Math.max(1, Math.hypot(dx, dy))
    // The last of it comes harder and harder: an arm does not stop with a jerk.
    const free = ARM * 0.7
    const k = far < free ? 1 : (free + (ARM - free) * (1 - Math.exp(-(far - free) / (ARM - free)))) / far
    return { x: AT.x + dx * k, y: Math.max(6, AT.y + 40 + dy * k) }
  }

  function gone(f: Flight) {
    flying.splice(flying.indexOf(f), 1)
    root.remove(f.mesh.root)
    f.mesh.dispose()
  }

  /** It is done: how often it skipped, there where it went under. */
  function ended(f: Flight, x: number, y: number) {
    d.watch(null)
    const n = f.stone.bounces
    const wide = d.view().middle * 2
    const at = Math.min(wide - 30, Math.max(30, x))
    if (f.shown) showCount(n, at, y, false)
    else void d.sank(n).then((record) => showCount(n, at, y, record))
  }

  function fly(f: Flight, dt: number, solids: Solid[]) {
    const v = d.view()
    const { stone, mesh } = f
    if (stone.sunk) {
      // It lies in the grass a while.
      f.lies -= dt
      if (f.lies <= 0) gone(f)
      else mesh.root.scale.setScalar(mesh.root.scale.x * Math.min(1, 0.9 + f.lies))
      return
    }
    stone.step(dt, v, solids, (h) => {
      const big = sizeAt(1 - h.y / v.horizon)
      if (h.what === 'knock') {
        d.knock(h.solid.sound, h.hard)
        if (h.solid.kind !== 'stalks') d.ripple(h.x, h.y, 0.3 + 0.4 * h.hard)
        if (h.solid.kind === 'hard') f.spin += (stone.vx < 0 ? 1 : -1) * (6 + 14 * h.hard)
      } else if (h.what === 'skip') {
        d.ripple(h.x, h.y, (0.35 + 0.45 * h.hard) * big)
        d.plop(0.14 + 0.2 * h.hard)
      } else if (h.what === 'sink') {
        d.ripple(h.x, h.y, (0.7 + 0.4 * h.hard) * big)
        d.plop(0.5)
        gone(f)
        ended(f, h.x, h.y)
      } else {
        d.knock('leaf', h.hard)
        f.lies = 2.5
        ended(f, h.x, h.y)
      }
    })
    if (stone.sunk && !f.lies) return
    const at = stone.now
    const p = onScreen(v, at)
    const up = at.h * p.metre
    f.t += dt
    const rest = Math.exp(-f.t / FOLLOW.s)
    const off = { x: f.off.x * rest, y: f.off.y * rest }
    f.roll += f.spin * dt
    const small = 1 - (1 - SMALL.to) * smooth(Math.min(1, stone.t / SMALL.s))
    mesh.root.position.set(p.x + off.x, p.y + up + off.y, d.before(p.x, p.y) ? 100 : -800 + (v.horizon - p.y) * 0.8)
    // Skimming, it lies back on the air it goes over.
    mesh.root.rotation.z = f.roll + (stone.flat ? 0.14 * Math.sign(stone.vx) : 0)
    mesh.root.scale.setScalar((small * sizeAt(p.d)) / f.near)
    d.watch({ x: p.x, y: p.y + up })
    d.past(p.x, p.y, up, stone.vx * p.metre)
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
    teach: (anyway = false) => void ((known && !anyway) || show()),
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
      held = { i, x, y, vx: 0, vy: 0, t: performance.now(), at: inReach(x, y) }
      place()
      return true
    },
    move(x, y) {
      if (!held) return false
      const now = performance.now()
      const gap = Math.max(4, now - held.t) / 1000
      // Smoothed, so the last jitter before letting go does not decide the throw.
      held.vx = held.vx * 0.5 + ((x - held.x) / gap) * 0.5
      held.vy = held.vy * 0.5 + ((y - held.y) / gap) * 0.5
      held.x = x
      held.y = y
      held.t = now
      Object.assign(held.at, inReach(x, y))
      place()
      return held.vy > 0 && Math.hypot(held.vx, held.vy) > FLICKED && Math.hypot(x - AT.x, y - AT.y - 40) > ARM && this.drop()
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
        Object.assign(ready[h.i], { dx: h.at.x - at.x, dy: h.at.y - at.y })
        line = 4
        place()
        return false
      }
      known = true
      line = 0
      launch(h.i, h.at, vx, vy, false)
      return true
    },
    step(dt) {
      stepDemo(dt)
      line = Math.max(0, line - dt)
      tell(shown && !held && (pointed || line > 0))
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
      if (flying.length) {
        const solids = d.solids()
        for (const f of [...flying]) fly(f, dt, solids)
      }
    },
    setShown(on) {
      shown = on
      held = null
      pointed = false
      line = 0
      endDemo()
      for (const s of ready) s.dx = s.dy = 0
      if (!on) tell(false)
      root.visible = on
      place()
    },
    debug: () => flying.map((f) => [f.mesh.root.position.x, f.mesh.root.position.y, f.mesh.root.scale.x]),
    dispose() {
      for (const s of [basket, front, ...ready.map((r) => r.mesh), ...flying.map((f) => f.mesh)]) s.dispose()
      for (const el of [counts, finger]) el.remove()
    },
  }
}

