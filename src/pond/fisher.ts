import type * as THREE from 'three'
import { Angler } from './angler'
import { Boat, inTheWay, newPlace } from './boat'
import { drawBoat as paintBoat, onWater, type Style } from './boatArt'
import { slantAt } from './depth'
import { bar, metreAt, outAt, type Tris } from './far'

/**
 * Somebody out fishing, with their boat: the two of them (`angler.ts`,
 * `boat.ts`) put together, moved about the far end of the pond and drawn, with
 * the wake behind. Any number of these may be out; `shore.ts` says how many
 * today.
 */

/** Where the boat may lie: across, as shares of the width, and down the water. Late at night it is by the bank. */
const BOAT = { x: [0.13, 0.7], d: [0.06, 0.19], home: 0.014 } as const
/** How long somebody has to have been looking before it sets off, seconds; and how long it stays anywhere after that. */
const FIRST = [35, 70] as const
const STAY = [80, 190] as const
/** How long its wake can be seen, seconds, and how far apart it is remembered, metres. */
const WAKE = 9
const EVERY = 0.35

export interface FisherDeps {
  seed: number
  /** What they go in, and what they wear. */
  style: Style
  calm: boolean
  /** Where it is drawn, by itself. */
  layer: { tris: Tris; mesh: THREE.Mesh; send: () => void }
  surface: { ripple: (x: number, y: number, s: number) => void; stir: (x: number, y: number, width: number, hard: number) => void; taken: (x: number, y: number) => boolean }
  /** Where a place on the water is on the screen, and what a metre is there. */
  seen: (x: number, out: number) => { x: number; y: number; d: number; metre: number }
  world: () => { width: number; horizon: number; time: number; lamp: number }
  /** Whether another boat lies about there. */
  near: (x: number, out: number) => boolean
}

export interface Fisher {
  craft: Boat
  mesh: THREE.Mesh
  /** There is a boat of theirs to be seen, out or at the bank. */
  readonly shown: boolean
  /** `boat`: it is there at all. `out`: they are out in it, and not at home. */
  want: (boat: boolean, out: boolean) => void
  resize: (width: number, horizon: number) => void
  step: (dt: number) => void
  draw: () => void
  setOff: () => void
  debug: () => unknown
}

export function createFisher({ seed, style, calm, layer, surface, seen, world, near }: FisherDeps): Fisher {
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
  let wake: { x: number; out: number; way: number; t: number; v: number }[] = []

  function drawBoat() {
    const { tris } = layer
    const { horizon, time, lamp } = world()
    tris.clear()
    const at = seen(craft.x, craft.out)
    const slant = slantAt(at.d)
    // It lies to its line, and goes a little to and fro on it.
    const sway = calm ? 0 : still * (0.8 * Math.sin(time * 0.06) + 0.3 * Math.sin(time * 0.19))
    const y = at.y + (calm ? 0 : 0.6 * Math.sin(time * 1.25) + 0.3 * Math.sin(time * 0.7))
    // It rocks, leans away from the stroke, and out of a turn.
    const heel = calm ? 0 : 0.028 * Math.sin(time * 1.1) + 0.016 * Math.sin(time * 1.73) + Math.cos(craft.way) * (0.02 * craft.drive * craft.side + 0.05 * craft.turn)
    const lie = { x: at.x + sway * at.metre, y, metre: at.metre, slant, way: craft.way, heel }
    // The wake: two low waves that open behind it, bent where it turned.
    for (const k of [-1, 1])
      for (let i = 1; i < wake.length; i += 1) {
        const [p, q] = [wake[i - 1], wake[i]].map((w) => {
          const age = time - w.t
          const aside = k * (0.3 + 0.2 * age)
          return { ...seen(w.x - Math.sin(w.way) * aside, w.out + Math.cos(w.way) * aside), left: Math.max(0, 1 - age / WAKE), v: w.v }
        })
        const strong = Math.min(1, q.v / 0.8) * q.left * Math.min(1, (time - wake[i].t) * 2 + 0.3)
        if (strong > 0.02) bar(tris, [p.x, p.y], [q.x, q.y], 1.3, 1.3, 1.6, 0.75 * strong)
      }
    paintBoat(tris, craft, angler, lie, { who, lamp, style, mirror: time * 1.7 })
    paintBoat(tris, craft, angler, lie, { who, lamp, style })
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
  /** Where it is when the pond is opened: fishing somewhere, or by the bank. */
  function putBoat() {
    placed = true
    Object.assign(craft, anywhere())
    if (!there) craft.out = outAt(BOAT.home, world().horizon)
    craft.way = (luck() < 0.5 ? 0 : Math.PI) + 0.5 * (luck() - 0.5)
    who = there ? 1 : 0
  }
  function moor(dt: number) {
    const { horizon, time } = world()
    const home = outAt(BOAT.home, horizon)
    const atBank = craft.out > home - 3
    if (!craft.going) {
      if (!there && atBank) who = Math.max(0, who - dt / 2.5)
      else if (there && atBank && who < 1) {
        if (!who) angler.board()
        who = Math.min(1, who + dt / 2.5)
        stay = 0
      } else if (who === 1) stay -= dt
      if (who === 1 && (stay <= 0 || (!there && !atBank))) {
        if (angler.act !== 'row') angler.leave()
        else {
          // From the bank it is further out to the fish than from one place to the next.
          const goal = !there ? clearest(() => ({ x: craft.x + 50 * (luck() - 0.5), out: home })) : atBank ? clearest(anywhere) : newPlace(luck, craft, room(), taken)
          if (goal) craft.go(goal)
          else angler.arrive()
          stay = between(STAY)
        }
      }
    }
    still += ((craft.going || angler.act === 'row' ? 0 : 1) - still) * Math.min(1, dt * 0.8)
    const working = craft.drive
    if (craft.step(dt) && (there || !atBank)) angler.arrive()
    if (craft.going) {
      const blade = onWater(craft, -0.7, 0.85 * craft.side)
      const at = seen(blade.x, blade.out)
      // The blade goes in, pulls, and comes out dripping.
      if (craft.drive > 0) surface.stir(at.x, at.y, 14, 7 * craft.drive)
      if (!working && craft.drive > 0) surface.ripple(at.x, at.y, 0.5)
      if (working > 0 && !craft.drive) surface.ripple(at.x, at.y, 0.65)
      const bow = seen(craft.x + 2 * Math.cos(craft.way), craft.out + 2 * Math.sin(craft.way))
      surface.stir(bow.x, bow.y, 16, 3 * craft.v)
    }
    const last = wake[wake.length - 1]
    const stern = onWater(craft, -1.7, 0)
    if (craft.v > 0.08 && (!last || Math.hypot(stern.x - last.x, stern.out - last.out) > EVERY)) wake.push({ ...stern, way: craft.way, t: time, v: craft.v })
    wake = wake.filter((w) => time - w.t < WAKE)
  }

  return {
    craft,
    mesh: layer.mesh,
    get shown() {
      return shown
    },
    want(boat, out) {
      there = out
      // It does not vanish from under anybody: only once it lies at the bank, empty.
      if (boat || !placed || who === 0) shown = boat
      if (!placed && world().horizon > 1) putBoat()
      layer.mesh.visible = shown
    },
    resize(w, hz) {
      if (!placed) return
      // The same place on another size of screen.
      const was = seen(craft.x, craft.out)
      craft.x *= w / Math.max(1, world().width)
      craft.out = outAt(was.d, hz)
      wake = []
    },
    step(dt) {
      if (!shown) return
      if (who > 0)
        angler.step(dt, (ahead, s) => {
          const at = onWater(craft, ahead, 0)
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
      corners: layer.tris.n,
    }),
  }
}
