/**
 * Children on the stepping stones: how they play, without how they look
 * (`figure.ts`). They come from this side one after the other, up from below
 * the edge of the screen, hop out over the stones to the willow, stand about
 * and talk and sit in the grass under it, go out on the stones to splash or to
 * keep their balance, and after a while go home the way they came.
 *
 * Two kinds of place. The stones are a line, one child to a stone, and nobody
 * can pass anybody there: whoever is in the way of somebody on their way in
 * goes on in themselves. The hump under the willow (`mound.ts`) is ground, and
 * there is room on it for five of them and not for five who run about at once:
 * whoever goes somewhere has a way there first that is nobody else's
 * (`walk.ts`), or stays where they are and does something else. Whoever stands
 * where somebody has to get by goes somewhere else.
 *
 * Pure: the stones are numbers here, and only the way between two of them is
 * asked for; the hump is metres from its middle.
 */

import { along, APART, crosses, gap, type Land, longOf, offWay, onto, paceAt, PASS, type Point, route, standable } from './walk.ts'

export type Act = 'stand' | 'run' | 'splash' | 'wave' | 'balance' | 'jump' | 'laugh' | 'point' | 'look' | 'rest' | 'poke' | 'talk'
/** Down on the ground: they get up first, and then go. */
export const LOW: readonly Act[] = ['rest', 'poke', 'splash']

export interface Child {
  id: number
  age: number
  /** The place they are at, and the one they are on the way to; the same when they stand, or go about on the hump. */
  at: number
  to: number
  /** 0..1 of the way, and how many seconds all of it takes. */
  u: number
  long: number
  act: Act
  /** Seconds into it, and how long it lasts. */
  t: number
  lasts: number
  /** The place they want to be. */
  goal: number
  /** Steps taken: which foot is ahead. */
  steps: number
  /** Running, and not walking. */
  fast: boolean
  /** They do not stop at the place they are coming to: they are on their way through. */
  through: boolean
  /** They did not stop at the one they left. */
  flying: boolean
  /** Seconds waiting for somebody to be out of the way, and seconds stood at all. */
  stuck: number
  still: number
  /** Somebody to look at, or -1. */
  eye: number
  /** On the hump: metres right of its middle and away from us; the way they are going, how far along it they are, how fast, and which way that is. */
  x: number
  z: number
  path: Point[] | null
  gone: number
  v: number
  dx: number
  dz: number
}

export type Mood = 'come' | 'play' | 'home' | 'gone'

export interface PlayOptions {
  r: () => number
  ages: number[]
  stones: number
  /** Metres from one place to another. */
  far: (a: number, b: number) => number
  land: () => Land
  /** They are at it already. */
  there?: boolean
  /** How long they stay, seconds. */
  lasts?: number
}

/** Metres a second: over the stones, up to the first of them from where they come from, and on the hump. */
export const RUN = 2.5
const COME = 1.7
const PACE = { walk: 0.8, run: 1.4 }
/** The doorway is kept clear: nobody settles this near to where the stones come in. */
const DOORWAY = 0.52
/** How often whoever has no way to where they have to go looks for one, seconds. */
const AGAIN = 0.25

export class Play {
  readonly kids: Child[] = []
  mood: Mood = 'come'
  /** Stones on the line; 0 is home, off the screen, and the hump comes after them. */
  readonly stones: number
  readonly hump: number
  private readonly r: () => number
  private readonly far: (a: number, b: number) => number
  private readonly land: () => Land
  private left: number

  constructor({ r, ages, stones, far, land, there = false, lasts = 70 + 110 * r() }: PlayOptions) {
    this.r = r
    this.stones = stones
    this.hump = stones + 1
    this.far = far
    this.land = land
    this.left = lasts
    const at = there ? this.hump : 0
    let wait = 0.2
    ages.forEach((age, id) => {
      const k: Child = { id, age, at, to: at, u: 1, long: 1, act: 'stand', t: 0, lasts: there ? 1 + 2 * r() : wait, goal: this.hump, steps: 0, fast: true, through: false, flying: false, stuck: 0, still: 0, eye: -1, x: 0, z: 0, path: null, gone: 0, v: 0, dx: 0, dz: -1 }
      wait += 1 + 1.6 * r()
      if (there) Object.assign(k, this.places(k)[0])
      this.kids.push(k)
      // Been at it a while: not all of them on their feet.
      if (there && r() < 0.4) this.begin(k, 'rest', 4 + 9 * r())
    })
    if (there) this.mood = 'play'
  }

  /** On the hump, and not on their way onto it or off it. */
  ashore(k: Child) {
    return k.at === this.hump && k.to === this.hump
  }

  private begin(k: Child, act: Act, lasts: number) {
    k.act = act
    k.t = 0
    k.lasts = lasts
  }

  // ── The stones ──

  /** Whoever is on that stone, or will be; or, for the hump, whoever is where one would come down. */
  private holder(n: number, me: Child): Child | undefined {
    if (n === 0) return undefined
    if (n === this.hump) {
      const { door } = this.land()
      return this.kids.find((k) => k !== me && ((k.to === n && k.at !== n) || (this.ashore(k) && (k.path ? offWay(door, this.rest(k)) < PASS : gap(k, door) < APART))))
    }
    return this.kids.find((k) => k !== me && (k.at === n || k.to === n) && !(k.at === n && k.to !== n && k.u > 0.45))
  }

  /** Off to the next place on the line, if there is room there. */
  private hopOn(k: Child): boolean {
    const n = k.goal > k.at ? k.at + 1 : k.at - 1
    const by = this.holder(n, k)
    if (by) {
      this.makeWay(by, k)
      return false
    }
    // Up from below the edge of the screen, or down there again: some steps of it, and no hop.
    const walked = k.at === 0 || n === 0
    k.flying = k.act === 'run' && k.t < 0.05
    k.to = n
    k.u = 0
    k.act = 'run'
    k.steps += 1
    k.fast = true
    const far = this.far(k.at, n)
    k.long = walked ? Math.max(0.5, far / COME) : Math.max(0.24, far / (RUN * (this.mood === 'play' ? 1 : 0.94) * (k.age >= 13 ? 0.62 : 0.88 + 0.03 * Math.min(9, k.age))))
    k.stuck = 0
    const on = k.goal > n ? n + 1 : n - 1
    k.through = n !== k.goal && !this.holder(on, k)
    return true
  }

  /** `by` stands where `k` has to go. */
  private makeWay(by: Child, k: Child) {
    if (this.mood === 'home' || by.at !== by.to) return
    if (this.ashore(by)) this.aside(by, k)
    else if (k.goal > k.at && by.goal <= by.at) {
      // On a stone there is no aside: on in, ahead of them.
      by.goal = this.hump
      by.lasts = Math.min(by.lasts, by.t + 0.35)
    }
  }

  // ── The hump ──

  /** What is left of the way somebody is going. */
  private rest(k: Child): Point[] {
    const way: Point[] = [{ x: k.x, z: k.z }]
    let s = 0
    for (let i = 1; i < k.path!.length; i += 1) {
      s += gap(k.path![i - 1], k.path![i])
      if (s > k.gone + 1e-3) way.push(k.path![i])
    }
    return way
  }

  /** Whoever stands, and where somebody is about to come down; and the ways of those who walk. */
  private taken(me: Child): { stand: Point[]; ways: Point[][] } {
    const stand: Point[] = []
    const ways: Point[][] = []
    for (const o of this.kids) {
      if (o === me) continue
      if (this.ashore(o)) {
        if (o.path) ways.push(this.rest(o))
        else stand.push(o)
      } else if (o.to === this.hump) stand.push(this.land().door)
    }
    return { stand, ways }
  }

  /** A way there that is nobody else's, or null. */
  private wayTo(me: Child, to: Point): Point[] | null {
    const { stand, ways } = this.taken(me)
    if (ways.some((w) => offWay(to, w) < PASS)) return null
    const way = route(this.land(), me, to, stand)
    return way && !ways.some((w) => crosses(way, w)) ? way : null
  }

  /** Places on it with room about them, and not in anybody's way, the best first. */
  private places(me: Child): Point[] {
    const { r } = this
    const land = this.land()
    const { rx, rz, tree, door } = land
    const { stand, ways } = this.taken(me)
    const ends = [...stand, ...ways.map((w) => w[w.length - 1])]
    const all: { at: Point; like: number }[] = []
    for (let i = 0; i < 26; i += 1) {
      const a = r() * Math.PI * 2
      const d = 0.93 * Math.sqrt(r())
      const at = { x: rx * d * Math.cos(a), z: rz * d * Math.sin(a) }
      if (!standable(land, at)) continue
      // Side by side rather than one behind the other: they are seen from the front.
      const room = Math.min(0.85, ...ends.map((o) => (gap(at, o) < APART ? -9 : Math.hypot(at.x - o.x, (at.z - o.z) * 0.7))))
      if (room < 0) continue
      // Behind the trunk nobody would see them.
      const hidden = at.z > tree.z && Math.abs(at.x - tree.x) < 0.3 ? 0.4 : 0
      const inDoor = Math.max(0, DOORWAY - gap(at, door))
      all.push({ at, like: room + 0.22 * r() - hidden - 2 * inDoor })
    }
    all.sort((a, b) => b.like - a.like)
    return all.length ? all.map((p) => p.at) : [onto(land, { x: 0, z: -rz / 2 })]
  }

  private setOff(k: Child, way: Point[], fast: boolean) {
    k.path = way
    k.gone = 0
    k.v = 0
    k.stuck = 0
    k.fast = fast
    this.begin(k, 'run', 0)
  }

  /** Somewhere else on the grass, if there is a way to anywhere. */
  private stroll(k: Child): boolean {
    for (const at of this.places(k).slice(0, 6)) {
      if (gap(at, k) < 0.3) continue
      const way = this.wayTo(k, at)
      if (!way) continue
      this.setOff(k, way, k.age < 12 && longOf(way) > 0.75 && this.r() < 0.45)
      return true
    }
    return false
  }

  /** Out of somebody's way, looking who it is. Whoever sits gets up for it. */
  private aside(by: Child, k: Child) {
    if (by.path || by.goal !== this.hump) return
    if (LOW.includes(by.act)) this.begin(by, 'stand', 0.5)
    else if ((by.act !== 'stand' || by.t >= 0.4) && !this.stroll(by)) this.begin(by, 'stand', 0.3)
    by.eye = k.id
  }

  /** Whoever stands nearest to the straight way there is asked to let them by. */
  private excuse(k: Child, to: Point) {
    const by = this.kids.filter((o) => o !== k && this.ashore(o) && !o.path && offWay(o, [k, to]) < APART + 0.1).sort((a, b) => gap(a, k) - gap(b, k))[0]
    if (by) this.aside(by, k)
  }

  private walk(k: Child, dt: number) {
    const long = longOf(k.path!)
    const pace = (k.fast ? PACE.run : PACE.walk) * (0.86 + 0.02 * Math.min(12, k.age))
    k.v = paceAt(k.v, pace, long - k.gone, dt)
    k.gone += k.v * dt
    Object.assign(k, along(k.path!, k.gone))
    if (k.gone < long - 0.004) return
    k.path = null
    k.v = 0
    this.begin(k, 'stand', k.goal === this.hump ? 0.3 + 0.7 * this.r() : 0)
  }

  // ── What they do ──

  /** Something to do where they are. */
  private idle(k: Child) {
    const r = this.r
    const calm = k.age >= 13
    const grass = k.at === this.hump
    const wet = !grass && k.at > 0
    const near = this.kids.filter((o) => o !== k && grass && this.ashore(o) && !o.path && o.goal === this.hump && gap(o, k) < 1.3)
    const talk = near.length ? 1 : 0
    const all: [Act, number, number][] = calm
      ? [['look', 4, 6], ['talk', 4 * talk, 6], ['rest', grass ? 5 : 0, 14], ['point', 1, 2.6], ['splash', wet ? 1 : 0, 3], ['laugh', 0.8, 2]]
      : grass
        ? [['talk', 3.4 * talk, 4.5], ['rest', 2.4, 11], ['poke', 1.5, 6], ['look', 1.6, 3.4], ['point', 1.2, 2.4], ['laugh', 1.2 * talk, 2], ['wave', 0.7, 2.2], ['jump', 0.6, 1.2]]
        : [['splash', wet ? 5 : 0, 3.4], ['balance', wet ? 3 : 0, 2.6], ['jump', 1, 1.2], ['wave', 1.2, 2.2], ['point', 1.1, 2.2], ['look', 1.6, 3]]
    let pick = r() * all.reduce((a, [, w]) => a + w, 0)
    const got = all.find(([, w]) => w > 0 && (pick -= w) <= 0) ?? all[0]
    this.begin(k, got[0], got[2] * (0.7 + 0.7 * r()))
    const others = this.kids.filter((o) => o !== k && o.at !== 0)
    k.eye = others.length && r() < 0.6 ? others[Math.floor(r() * others.length)].id : -1
    if (got[0] === 'talk' || got[0] === 'laugh') {
      const friend = near[Math.floor(r() * near.length)]
      if (!friend) return
      k.eye = friend.id
      // It takes two.
      if (friend.act === 'stand' || friend.act === 'look') {
        this.begin(friend, 'talk', k.lasts * (0.8 + 0.4 * r()))
        friend.eye = k.id
      }
    }
  }

  /** Somewhere else: mostly on the grass, now and then out on the stones. */
  private wander(k: Child) {
    const { r, stones, hump } = this
    if (k.at !== hump) {
      k.goal = hump
      return
    }
    // Out over the water only if nobody is out there.
    const out = this.kids.some((o) => o !== k && ((o.at !== hump && o.at !== 0) || o.goal !== hump))
    if (!out && r() < 0.24 && stones > 2) k.goal = Math.max(1, stones - Math.floor(r() * Math.min(6, stones - 1)))
    else if (!this.stroll(k)) this.idle(k)
  }

  /** `tell` hears a hand in the water: at which place, and how hard. */
  step(dt: number, tell: (what: 'splash', at: number, id: number) => void) {
    if (this.mood === 'gone') return
    this.left -= dt
    if (this.mood === 'play' && this.left <= 0) this.leave()
    // Going out the furthest go first, coming home the nearest.
    const order = [...this.kids].sort((a, b) => (this.mood === 'home' ? a.at - b.at || gap(a, this.land().door) - gap(b, this.land().door) : b.at - a.at))
    for (const k of order) {
      k.t += dt
      k.still = k.at === k.to && !k.path ? k.still + dt : 0
      if (k.at !== k.to) this.flight(k, dt)
      else if (k.at === this.hump) this.about(k, dt)
      else this.stood(k, dt, tell)
    }
    if (this.mood === 'come' && this.kids.every((k) => k.at === this.hump || k.at > this.stones - 3)) this.mood = 'play'
    if (this.mood === 'home' && this.kids.every((k) => k.at === 0 && k.to === 0)) this.mood = 'gone'
  }

  /** In the air, from one stone to the next. */
  private flight(k: Child, dt: number) {
    k.u += dt / k.long
    if (k.u < 1) return
    const over = (k.u - 1) * k.long
    k.at = k.to
    k.u = 1
    k.act = 'run'
    k.t = 0
    if (k.at === this.hump) {
      // Down on the grass, and on into it: the next one is right behind.
      const { door } = this.land()
      Object.assign(k, { x: door.x, z: door.z, path: null, goal: this.mood === 'home' ? 0 : this.hump })
      if (k.goal === 0 || !this.stroll(k)) this.begin(k, 'stand', 0.1)
      // It has its speed from the hop.
      k.v = k.path ? 0.6 : 0
      return
    }
    if (k.at !== k.goal && this.hopOn(k)) {
      k.u = Math.min(0.9, over / k.long)
      return
    }
    this.begin(k, 'stand', 0.15 + 0.5 * this.r())
  }

  /** On a stone, or not set out yet. */
  private stood(k: Child, dt: number, tell: (what: 'splash', at: number, id: number) => void) {
    if (k.act === 'splash' && Math.floor(k.t / 0.62) !== Math.floor((k.t - dt) / 0.62) && k.t > 0.7) tell('splash', k.at, k.id)
    if (k.t < k.lasts) return
    if (k.goal !== k.at) {
      if (this.hopOn(k)) return
      k.stuck += dt
      // Somebody is in the way and is not going: that is not where they want to be, then.
      if (k.stuck > 1.6 && this.mood === 'play' && k.goal !== this.hump) {
        k.stuck = 0
        k.goal = k.at
        this.idle(k)
      } else if (k.act === 'run') this.begin(k, 'stand', 0)
      return
    }
    if (this.mood === 'play') this.next(k)
  }

  /** On the grass. */
  private about(k: Child, dt: number) {
    const land = this.land()
    if (k.path) return this.walk(k, dt)
    // The ground is not quite where it was: the tree has grown, or the window.
    if (!standable(land, k) && gap(k, land.door) > 0.05) Object.assign(k, onto(land, k))
    if (k.t < k.lasts) return
    if (k.goal === this.hump) {
      // Come in and not found a way on yet: that is a doorway to be out of.
      if (gap(k, land.door) < DOORWAY * 0.7) {
        if (!this.stroll(k)) {
          this.excuse(k, { x: 0, z: 0 })
          this.begin(k, 'stand', AGAIN)
        }
      } else if (this.mood !== 'home') this.next(k)
      return
    }
    // Off it by where the stones begin, and nowhere else.
    if (LOW.includes(k.act)) return this.begin(k, 'stand', 0.5)
    if (gap(k, land.door) < 0.06) {
      if (this.hopOn(k)) return
    } else {
      const way = this.wayTo(k, land.door)
      if (way) return this.setOff(k, way, this.mood === 'home' && k.age < 12)
      this.excuse(k, land.door)
    }
    k.stuck += AGAIN
    if (k.stuck > 1.6 && this.mood === 'play') {
      k.stuck = 0
      k.goal = this.hump
    }
    this.begin(k, 'stand', AGAIN)
  }

  /** What they were at is done. */
  private next(k: Child) {
    if (LOW.includes(k.act)) this.begin(k, 'stand', 0.6 + 0.4 * this.r())
    else if ((k.act === 'stand' && this.r() < 0.6) || (k.still < 14 && this.r() < 0.5)) this.idle(k)
    else {
      this.begin(k, 'stand', 0.1)
      this.wander(k)
    }
  }

  /** Time to go: rain, dusk, or somebody has called them. */
  leave() {
    if (this.mood === 'gone' || this.mood === 'home') return
    this.mood = 'home'
    for (const k of this.kids) {
      k.goal = 0
      if (k.at === k.to && !k.path) k.lasts = Math.min(k.lasts, k.t + 0.3 + 0.5 * this.r())
    }
  }

  /** Something has gone by over the water: look at it. */
  notice() {
    for (const k of this.kids) if (k.at === k.to && !k.path && !LOW.includes(k.act) && k.act !== 'jump' && this.mood === 'play') this.begin(k, this.r() < 0.3 ? 'jump' : 'point', 1.6)
  }
}
