import type * as THREE from 'three'
import { Angler } from './angler.ts'
import { Boat, inTheWay, newPlace, wrap } from './boat.ts'
import { type Berth, wayTo } from './berth.ts'
import { drawBoat as paintBoat, drawMooring, ENDS, HALF, onBoat, onWater, type Style, TIED } from './boatArt.ts'
import { drawnUp, slantAt } from './depth.ts'
import { bar, metreAt, outAt, type Tris } from './far.ts'

/**
 * Somebody out fishing, with their boat: the two of them (`angler.ts`,
 * `boat.ts`) put together, moved about the far end of the pond and drawn, with
 * the wake behind. Any number of these may be out; `shore.ts` says how many
 * today. A boat nobody is in is tied up by the near bank (`berth.ts`).
 */

/** Where the boat may lie: across, as shares of the width, and down the water. */
const BOAT = { x: [0.13, 0.7], d: [0.06, 0.19] } as const
/** How long somebody has to have been looking before it sets off, seconds; and how long it stays anywhere after that. */
const FIRST = [35, 70] as const
const STAY = [80, 190] as const
/** How long its wake can be seen, seconds, and how far apart it is remembered, metres. */
const WAKE = 9
const EVERY = 0.35
/** This near to where it goes round something it turns to where it is going, metres. */
const BY = 7
/** How fast it is pulled in on its rope and turned, metres and radians a second. */
const PULL_IN = 0.4
const TURN_IN = 0.16
/** What was drawn with a boat out there in mind is so much bigger nearer by. */
const FAR_METRE = 10.6

export interface FisherDeps {
  seed: number
  /** What they go in, and what they wear. */
  style: Style
  calm: boolean
  /** Where it is drawn, by itself. */
  layer: { tris: Tris; mesh: THREE.Mesh; send: () => void; air: (near: number) => void }
  surface: { ripple: (x: number, y: number, s: number) => void; stir: (x: number, y: number, width: number, hard: number) => void; taken: (x: number, y: number) => boolean }
  /** Where a place on the water is on the screen, and what a metre is there. */
  seen: (x: number, out: number) => { x: number; y: number; d: number; metre: number }
  world: () => { width: number; horizon: number; time: number; lamp: number }
  /** Whether another boat lies about there. */
  near: (x: number, out: number) => boolean
  /** Where it is tied up when nobody is in it, for a boat half as long as this, metres. */
  berth: (half: number) => Berth
  /** Whether something stands or floats there, anywhere on the pond. */
  blocked: (x: number, out: number) => boolean
}

export interface Fisher {
  craft: Boat
  mesh: THREE.Mesh
  /** There is a boat of theirs to be seen, out or at the bank. */
  readonly shown: boolean
  /** Where it is tied up, or on its way to be. */
  readonly berth: Berth | null
  /** Half its length, metres. */
  readonly half: number
  /** Something has struck it, so hard, 0..1, from that side. */
  knock: (hard: number, side: number) => void
  /** `boat`: it is there at all. `out`: they are out in it, and not at home. */
  want: (boat: boolean, out: boolean) => void
  resize: (width: number, horizon: number) => void
  step: (dt: number) => void
  draw: () => void
  setOff: () => void
  debug: () => unknown
}

export function createFisher({ seed, style, calm, layer, surface, seen, world, near, berth: findBerth, blocked }: FisherDeps): Fisher {
  // Where it is found is a matter of luck; who is in it is not.
  const luck = Math.random
  const between = ([a, b]: readonly [number, number]) => a + (b - a) * luck()
  const angler = new Angler(seed)
  const craft = new Boat()
  let placed = false
  let shown = false
  let there = true
  let stay = between(FIRST)
  /** 0..1: how much of the angler is there. They come and go at the bank. */
  let who = 1
  /** 0..1: how quietly it lies, and so how much it drifts about on its line. */
  let still = 1
  const half = HALF[style.craft]
  /** Where it is tied up, or being taken to be; null while it is out. */
  let berth: Berth | null = null
  /** The screen is another size, and the berth not yet where it is on that. */
  let moved = false
  /** 0..1: how far the rope is made fast; and how much of the stake is there. */
  let tied = 0
  let stake = 0
  /** Got there, and being pulled in. */
  let pulling = false
  /** The places still to go by. */
  let route: { x: number; out: number }[] = []
  /** What is left of a knock: how far it is rocked, radians, and since when. */
  let knocked = { much: 0, at: 0 }
  let wake: { x: number; out: number; way: number; t: number; v: number; k: number }[] = []

  /** Where a point of the boat is on the water, as big as it is drawn there. */
  const on = (ahead: number, left: number) => {
    const k = drawnUp(seen(craft.x, craft.out).d)
    return onWater(craft, ahead * k, left * k)
  }

  function drawBoat() {
    const { tris } = layer
    const { horizon, time, lamp } = world()
    tris.clear()
    const at = seen(craft.x, craft.out)
    const slant = slantAt(at.d)
    const metre = at.metre * drawnUp(at.d)
    const big = metre / FAR_METRE
    // It lies to its line, and goes a little to and fro on it; tied, it only swings about the end that is.
    const sway = calm ? 0 : still * (1 - tied) * (0.8 * Math.sin(time * 0.06) + 0.3 * Math.sin(time * 0.19))
    const swing = calm ? 0 : tied * (0.035 * Math.sin(time * 0.21) + 0.02 * Math.sin(time * 0.47))
    const y = at.y + (calm ? 0 : (0.6 * Math.sin(time * 1.25) + 0.3 * Math.sin(time * 0.7)) * Math.min(1.5, big))
    // It rocks, leans away from the stroke, and out of a turn.
    const since = time - knocked.at
    const rocked = knocked.much * Math.exp(-0.9 * since) * Math.cos(4.2 * since)
    const heel = calm ? 0 : (0.028 * Math.sin(time * 1.1) + 0.016 * Math.sin(time * 1.73)) * (1 - 0.45 * tied) + rocked + Math.cos(craft.way) * (0.02 * craft.drive * craft.side + 0.05 * craft.turn)
    const lie = { x: at.x + sway * metre, y, metre, slant, way: craft.way, heel }
    if (swing && berth) {
      const fast = TIED[style.craft][berth.end * Math.cos(craft.way) > 0 ? 0 : 1][0]
      lie.way += swing
      lie.x += fast * (Math.cos(craft.way) - Math.cos(lie.way)) * metre
      lie.y += fast * (Math.sin(craft.way) - Math.sin(lie.way)) * metre * slant
    }
    // The wake: two low waves that open behind it, bent where it turned.
    for (const k of [-1, 1])
      for (let i = 1; i < wake.length; i += 1) {
        const [p, q] = [wake[i - 1], wake[i]].map((w) => {
          const age = time - w.t
          const aside = k * (0.3 + 0.2 * age) * w.k
          return { ...seen(w.x - Math.sin(w.way) * aside, w.out + Math.cos(w.way) * aside), left: Math.max(0, 1 - age / WAKE), v: w.v }
        })
        const strong = Math.min(1, q.v / 0.8) * q.left * Math.min(1, (time - wake[i].t) * 2 + 0.3)
        if (strong > 0.02) bar(tris, [p.x, p.y], [q.x, q.y], 1.3 * Math.min(1.6, big), 1.3 * Math.min(1.6, big), 1.6, (0.75 * strong) / Math.max(1, big))
      }
    paintBoat(tris, craft, angler, lie, { who, lamp, style, mirror: time * 1.7 })
    paintBoat(tris, craft, angler, lie, { who, lamp, style })
    if (berth && stake > 0.01) {
      const by = berthed(berth)
      const end = TIED[style.craft][berth.end * Math.cos(craft.way) > 0 ? 0 : 1]
      const foot = seen(by.stake.x, by.stake.out)
      drawMooring(tris, [foot.x, foot.y], onBoat(end, lie), metre, { stake, tied, seed, mirror: time * 1.7, post: berth.post })
    }
    layer.air(Math.min(1, at.d / 0.5))
    layer.mesh.position.z = -800 + horizon * at.d * 0.8
    layer.send()
  }

  const room = () => {
    // By the narrowest of it: a boat at either end is still on the screen.
    const { width, horizon } = world()
    const wide = width / metreAt(BOAT.d[1])
    return { x: [(BOAT.x[0] - 0.5) * wide, (BOAT.x[1] - 0.5) * wide] as const, out: [outAt(BOAT.d[1], horizon), outAt(BOAT.d[0], horizon)] as const }
  }
  const taken = (x: number, out: number) => {
    const at = seen(x, out)
    return surface.taken(at.x, at.y) || near(x, out)
  }
  /** Anywhere it could be fishing. */
  function anywhere() {
    const { x, out } = room()
    let at = { x: between(x), out: between(out) }
    for (let i = 0; i < 80 && taken(at.x, at.out); i += 1) at = { x: between(x), out: between(out) }
    return at
  }
  /** The one of a few such places with the least in the way to it. */
  const clearest = (pick: () => { x: number; out: number }) =>
    Array.from({ length: 10 }, () => {
      const to = pick()
      return { to, hits: inTheWay(craft, to, taken) }
    }).sort((a, b) => a.hits - b.hits)[0].to
  /** A berth on the water, metres: the boat in it, which way it lies there, bow or stern to the stake, and the stake. */
  function berthed(b: Berth) {
    const { width, horizon } = world()
    const k = drawnUp(b.d)
    const [x, out] = [(b.x - width / 2) / metreAt(b.d), outAt(b.d, horizon)]
    const bow = berth === b && placed ? Math.cos(craft.way) >= 0 : luck() < 0.5
    const way = wrap((bow ? 0 : Math.PI) - b.end * b.tilt)
    const far = ENDS[style.craft][bow === b.end > 0 ? 0 : 1] * k
    // The stake stands behind the end of it, on the land's edge.
    return { x: x - b.end * far * Math.cos(b.tilt), out: out + far * Math.sin(b.tilt), way, stake: { x: x + b.end * 0.12 * k, out: out + 0.75 * k } }
  }
  /** Tied up, as it is found. */
  function tieUp(b: Berth) {
    const { x, out, way } = berthed(b)
    berth = b
    Object.assign(craft, { x, out, way, v: 0, turn: 0 })
    tied = stake = 1
    pulling = moved = false
  }
  /** Where it is when the pond is opened: fishing somewhere, or tied up by the bank. */
  function putBoat() {
    placed = true
    who = there ? 1 : 0
    if (!there) return tieUp(findBerth(half))
    berth = null
    tied = stake = 0
    Object.assign(craft, anywhere())
    craft.way = (luck() < 0.5 ? 0 : Math.PI) + 0.5 * (luck() - 0.5)
  }
  /** Off to there, round what is in the way. */
  function set(goal: { x: number; out: number }, short: number) {
    route = wayTo(luck, craft, goal, blocked, short)
    craft.go(route.shift()!)
  }
  /** Pulled in on the rope the last of the way, slower and slower. True once it lies there. */
  function pullIn(dt: number, b: Berth) {
    const to = berthed(b)
    const [dx, dz, da] = [to.x - craft.x, to.out - craft.out, wrap(to.way - craft.way)]
    const far = Math.hypot(dx, dz)
    const go = Math.min(far, dt * Math.min(PULL_IN, 0.04 + 0.5 * far))
    if (far > 1e-6) {
      craft.x += (dx / far) * go
      craft.out += (dz / far) * go
    }
    craft.way = wrap(craft.way + Math.sign(da) * Math.min(Math.abs(da), dt * Math.min(TURN_IN, 0.02 + 0.6 * Math.abs(da))))
    return far < 0.01 && Math.abs(da) < 0.01
  }
  function moor(dt: number) {
    const { time } = world()
    // The stake is there as they come up to it, and for a while after they have gone.
    if (berth) {
      const near = Math.hypot(berthed(berth).x - craft.x, berthed(berth).out - craft.out) < 16
      stake = Math.min(1, Math.max(0, stake + (near ? dt / 3 : -dt / 5)))
      if (there && !tied && !stake) berth = null
    }
    if (!craft.going) {
      const lies = berth !== null && (tied > 0 || pulling)
      if (lies) tied = Math.min(1, tied + dt / 4)
      if (pulling) pulling = !pullIn(dt, berth!)
      else if (!there && lies) who = Math.max(0, who - dt / 2.5)
      else if (there && lies && who < 1) {
        if (!who) angler.board()
        who = Math.min(1, who + dt / 2.5)
        stay = 0
      } else if (who === 1) stay -= dt
      if (!pulling && who === 1 && (stay <= 0 || (!there && !lies))) {
        if (angler.act !== 'row') angler.leave()
        else {
          if (!there) {
            berth = findBerth(half)
            stake = 0
            set(berthed(berth), half + 4)
          } else {
            // From the bank it is further out to the fish than from one place to the next.
            const goal = lies ? clearest(anywhere) : newPlace(luck, craft, room(), taken)
            tied = 0
            if (goal && lies) set(goal, 0)
            else if (goal) craft.go(goal)
            else angler.arrive()
          }
          stay = between(STAY)
        }
      }
    } else if (route.length && craft.nearGoal(BY)) craft.go(route.shift()!, true)
    still += ((craft.going || angler.act === 'row' ? 0 : 1) - still) * Math.min(1, dt * 0.8)
    const working = craft.drive
    if (craft.step(dt)) {
      if (berth && !tied && !there) pulling = true
      else angler.arrive()
    }
    if (craft.going) {
      const blade = on(-0.7, 0.85 * craft.side)
      const at = seen(blade.x, blade.out)
      // The blade goes in, pulls, and comes out dripping.
      // Waves are as wide on the screen whoever makes them: near by the same ones are small.
      const calmer = Math.min(1, FAR_METRE / at.metre) ** 1.5
      if (craft.drive > 0) surface.stir(at.x, at.y, 14, 7 * craft.drive * calmer)
      if (!working && craft.drive > 0) surface.ripple(at.x, at.y, 0.5)
      if (working > 0 && !craft.drive) surface.ripple(at.x, at.y, 0.65)
      const prow = on(2, 0)
      const bow = seen(prow.x, prow.out)
      surface.stir(bow.x, bow.y, 16, 3 * craft.v * calmer)
    }
    const last = wake[wake.length - 1]
    const stern = on(-1.7, 0)
    if (craft.v > 0.08 && (!last || Math.hypot(stern.x - last.x, stern.out - last.out) > EVERY)) wake.push({ ...stern, way: craft.way, t: time, v: craft.v, k: drawnUp(seen(craft.x, craft.out).d) })
    wake = wake.filter((w) => time - w.t < WAKE)
  }

  return {
    craft,
    mesh: layer.mesh,
    get shown() {
      return shown
    },
    get berth() {
      return shown || who > 0 ? berth : null
    },
    half,
    knock(hard, side) {
      if (!calm) knocked = { much: 0.09 * hard * side, at: world().time }
    },
    want(boat, out) {
      const other = out !== there
      there = out
      // It does not vanish from under anybody: only once it lies at the bank, empty.
      if (boat || !placed || who === 0) shown = boat
      if (world().horizon > 1) {
        // Where nothing moves nobody rows there either.
        if (!placed || (calm && other)) putBoat()
        else if (moved && berth) {
          if (tied === 1 && !craft.going) tieUp(findBerth(half))
          else if (!there) {
            // On its way in, and the bank is somewhere else now.
            berth = findBerth(half)
            pulling = false
            tied = 0
            set(berthed(berth), half + 4)
          }
        }
        moved = false
      }
      layer.mesh.visible = shown
    },
    resize(w, hz) {
      if (!placed) return
      // The same place on another size of screen.
      const was = seen(craft.x, craft.out)
      craft.x *= w / Math.max(1, world().width)
      craft.out = outAt(was.d, hz)
      wake = []
      // What there is to lie by has not been laid out yet: at the next word of who is out.
      moved = true
    },
    step(dt) {
      if (!shown) return
      if (who > 0)
        angler.step(dt, (ahead, s) => {
          const at = on(ahead, 0)
          const { x, y } = seen(at.x, at.out)
          surface.ripple(x, y, s)
        })
      moor(dt)
      drawBoat()
    },
    draw: drawBoat,
    setOff() {
      stay = 0
    },
    debug: () => ({
      craft: style.craft,
      ...seen(craft.x, craft.out),
      shown,
      act: angler.act,
      t: +angler.t.toFixed(1),
      long: +angler.long.toFixed(1),
      lean: +angler.lean.toFixed(2),
      way: +craft.way.toFixed(2),
      v: +craft.v.toFixed(2),
      doing: craft.doing,
      going: craft.going,
      who,
      stay: +stay.toFixed(0),
      berth: berth?.kind,
      tied: +tied.toFixed(2),
      corners: layer.tris.n,
    }),
  }
}
