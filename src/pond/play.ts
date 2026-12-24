/**
 * Children on the stepping stones: how they play, without how they look
 * (`figure.ts`). They come from this side, run out over the stones to the
 * willow, chase each other round it and back over the water, stop to splash,
 * to wave, to keep their balance, and after a few minutes go home.
 *
 * Where they can be is a line of places, home first, stone after stone, and at
 * the end of it a ring round the tree. A place holds one of them. On a line
 * nobody can pass anybody, so whoever is chased out over the stones turns
 * round when they are caught, and then it is the other's turn to run.
 *
 * Pure: places are numbers here, and only the time between two of them is
 * asked for.
 */

export type Act = 'stand' | 'run' | 'splash' | 'wave' | 'balance' | 'jump' | 'laugh' | 'point' | 'look' | 'rest'

export interface Child {
  id: number
  age: number
  /** The place they are at, and the one they are on the way to; the same when they stand. */
  at: number
  to: number
  /** 0..1 of the way, and how many seconds all of it takes. */
  u: number
  long: number
  act: Act
  /** Seconds into it, and how long it lasts. */
  t: number
  lasts: number
  goal: number
  /** Steps taken: which foot is ahead. */
  steps: number
  /** Running, and not walking. */
  fast: boolean
  /** They do not stop at the place they are coming to: they are on their way through. */
  through: boolean
  /** They did not stop at the one they left. */
  flying: boolean
  /** Seconds stood waiting for somebody to be out of the way, and seconds stood at all. */
  stuck: number
  still: number
  /** Somebody to look at, or -1. */
  eye: number
}

export type Mood = 'come' | 'play' | 'home' | 'gone'

/** Metres a second over the stones; and round the tree, where only the chased and the one after them run. */
export const RUN = 2.5
const ROUND = { walk: 1.15, jog: 1.8, run: 2.3 }
const RING = 6

export class Play {
  readonly kids: Child[] = []
  mood: Mood = 'come'
  /** Stones on the line; 0 is home, off the screen, and the ring begins after them. */
  readonly stones: number
  private readonly r: () => number
  private readonly far: (a: number, b: number) => number
  private left: number
  /** Whoever is it, and whoever they are after. */
  private tag: { it: number; after: number } | null = null
  private tagIn = 6

  /** `far` is metres from one place to another; `there` to have them at it already; `lasts` how long they stay, seconds. */
  constructor(r: () => number, ages: number[], stones: number, far: (a: number, b: number) => number, there = false, lasts = 70 + 110 * r()) {
    this.r = r
    this.stones = stones
    this.far = far
    this.left = lasts
    ages.forEach((age, id) => {
      const at = there ? this.ring((id * 2 + (id > 2 ? 1 : 0)) % RING) : 0
      this.kids.push({ id, age, at, to: at, u: 1, long: 1, act: 'stand', t: 0, lasts: there ? 1 + 2 * r() : 0.7 * id + 0.3 * r(), goal: this.ring((RING - 1 - id * 2 + 12) % RING), steps: 0, fast: true, through: false, flying: false, stuck: 0, still: 0, eye: -1 })
    })
    if (there) this.mood = 'play'
  }

  private ring(i: number) {
    return this.stones + 1 + (((i % RING) + RING) % RING)
  }
  onRing(n: number) {
    return n > this.stones
  }

  /** The next place from `a` on the way to `b`; round the ring by `side` or the shorter way. */
  next(a: number, b: number, side = 0): number {
    if (a === b) return a
    const first = this.stones + 1
    if (!this.onRing(a)) return this.onRing(b) || b > a ? a + 1 : a - 1
    const target = this.onRing(b) ? b : first
    if (a === target) return a - 1 < first ? this.stones : a
    const gap = (((target - a) % RING) + RING) % RING
    const way = side || (gap <= RING / 2 ? 1 : -1)
    return this.ring(a - first + way)
  }

  /** Whether somebody else is there, or will be. */
  private held(n: number, me: Child) {
    return n !== 0 && this.kids.some((k) => k !== me && (k.at === n || k.to === n) && !(k.at === n && k.to !== n && k.u > 0.45))
  }

  private begin(k: Child, act: Act, lasts: number) {
    k.act = act
    k.t = 0
    k.lasts = lasts
  }

  /** Something to do where they are. */
  private idle(k: Child) {
    const r = this.r
    const calm = k.age >= 13
    const wet = !this.onRing(k.at) && k.at > 0
    const all: [Act, number, number][] = calm
      ? [['look', 5, 6], ['stand', 4, 3], ['rest', this.onRing(k.at) ? 5 : 1.5, 9], ['point', 1.2, 2.4], ['splash', wet ? 1 : 0, 3], ['laugh', 1, 2]]
      : [['splash', wet ? 5 : 0, 3.2], ['balance', wet ? 3 : 0, 2.4], ['jump', 2.4, 1.6], ['wave', 1.4, 2.2], ['laugh', 1.8, 1.8], ['point', 1.1, 2], ['look', 1.2, 2], ['rest', this.onRing(k.at) ? 1 : 0, 4]]
    let pick = r() * all.reduce((a, [, w]) => a + w, 0)
    const got = all.find(([, w]) => (pick -= w) <= 0) ?? all[0]
    this.begin(k, got[0], got[2] * (0.7 + 0.7 * r()))
    const others = this.kids.filter((o) => o !== k && o.at !== 0)
    k.eye = others.length && r() < 0.6 ? others[Math.floor(r() * others.length)].id : -1
  }

  private wander(k: Child) {
    const r = this.r
    const { stones } = this
    if (k.still > 14 && this.onRing(k.at)) {
      // Long enough on one spot: along to whichever side has room.
      const free = [1, -1].map((by) => this.ring(k.at - stones - 1 + by)).filter((n) => !this.held(n, k))
      if (free.length) {
        k.goal = free[Math.floor(r() * free.length)]
        return
      }
    }
    // Out over the water only if nobody is on their way in.
    const out = this.kids.some((o) => o !== k && ((!this.onRing(o.at) && o.at !== 0) || (!this.onRing(o.to) && o.to !== 0)))
    if (!out && r() < 0.22) k.goal = Math.max(1, stones - 1 - Math.floor(r() * Math.min(6, stones - 2)))
    else for (let i = 0; i < 6; i += 1) {
      k.goal = this.ring(Math.floor(r() * RING))
      if (k.goal !== k.at && !this.held(this.next(k.at, k.goal), k)) break
    }
  }

  private step1(k: Child) {
    let n = this.next(k.at, k.goal)
    if (this.held(n, k) && this.onRing(k.at) && this.onRing(k.goal)) n = this.next(k.at, k.goal, this.ring(k.at - this.stones) === n ? -1 : 1)
    if (this.held(n, k)) return false
    k.flying = k.act === 'run' && k.t < 0.05
    k.to = n
    k.u = 0
    k.act = 'run'
    k.steps += 1
    const chased = this.tagged(k)
    const land = this.onRing(k.at) && this.onRing(n)
    const keen = chased ? 1.12 : this.mood === 'play' ? 1 : 0.94
    k.fast = !land || chased || this.mood !== 'play'
    const v = (land ? (chased ? ROUND.run : k.fast ? ROUND.jog : ROUND.walk) : RUN * keen) * (k.age >= 13 ? 0.62 : 0.88 + 0.03 * Math.min(9, k.age))
    k.long = Math.max(0.24, this.far(k.at, n) / v)
    k.stuck = 0
    k.through = n !== k.goal && !this.held(this.next(n, k.goal), k)
    return true
  }

  private chase(dt: number) {
    const young = this.kids.filter((k) => k.age < 13)
    if (this.mood !== 'play' || young.length < 2) {
      this.tag = null
      return
    }
    if (!this.tag) {
      this.tagIn -= dt
      if (this.tagIn > 0) return
      const it = young[Math.floor(this.r() * young.length)]
      const rest = young.filter((k) => k !== it)
      this.tag = { it: it.id, after: rest[Math.floor(this.r() * rest.length)].id }
      this.tagIn = 9 + 8 * this.r()
      return
    }
    // It has its time, and then they have had enough of it.
    this.tagIn -= dt
    const [it, after] = [this.kids[this.tag.it], this.kids[this.tag.after]]
    if (this.tagIn <= 0 || it.still > 2.2 || after.still > 3) {
      this.tag = null
      this.tagIn = 20 + 40 * this.r()
      this.begin(it, 'laugh', 2)
      return
    }
    it.goal = after.at
    // The one that is after them is never where they are going.
    if (after.at === after.to && (after.goal === after.at || !this.next(after.at, after.goal))) {
      const others = this.kids.some((o) => o !== it && o !== after && !this.onRing(o.at))
      if (!others && this.r() < 0.3 && this.onRing(after.at) && this.onRing(it.at)) after.goal = Math.max(1, this.stones - 2 - Math.floor(this.r() * 5))
      else if (this.onRing(after.at)) after.goal = this.onRing(it.at) ? this.ring(it.at - this.stones - 1 + 3) : this.ring(3)
      else if (it.at < after.at) after.goal = this.ring(3)
    }
    if (it.at === it.to && after.at === after.to && this.next(it.at, after.at) === after.at) {
      // Caught: a shriek, and now it is the other way about.
      this.begin(after, 'jump', 0.8)
      this.begin(it, 'laugh', 0.5)
      this.tag = { it: after.id, after: it.id }
      it.goal = this.onRing(it.at) ? this.ring(it.at - this.stones - 1 + 3) : it.at < after.at ? Math.max(1, it.at - 4) : this.ring(3)
    }
  }

  /** `tell` hears a hand in the water: at which place, and how hard. */
  step(dt: number, tell: (what: 'splash', at: number, id: number) => void) {
    if (this.mood === 'gone') return
    this.left -= dt
    if (this.mood === 'play' && this.left <= 0) this.leave()
    this.chase(dt)
    // Going out the furthest go first, coming home the nearest.
    const order = [...this.kids].sort((a, b) => (this.mood === 'home' ? a.at - b.at : b.at - a.at))
    for (const k of order) {
      k.t += dt
      k.still = k.at === k.to ? k.still + dt : 0
      if (k.at !== k.to) {
        k.u += dt / k.long
        if (k.u < 1) continue
        const over = (k.u - 1) * k.long
        k.at = k.to
        k.u = 1
        k.act = 'run'
        k.t = 0
        if (k.at !== k.goal && this.step1(k)) {
          k.u = Math.min(0.9, over / k.long)
          continue
        }
        this.begin(k, 'stand', this.tagged(k) ? 0.05 : 0.15 + 0.5 * this.r())
        continue
      }
      if (k.act === 'splash' && Math.floor(k.t / 0.62) !== Math.floor((k.t - dt) / 0.62) && k.t > 0.5) tell('splash', k.at, k.id)
      if (k.t < k.lasts) continue
      if (k.goal !== k.at) {
        if (this.step1(k)) continue
        k.stuck += dt
        // Somebody is in the way and is not going: that is not where they want to be, then.
        if (k.stuck > 1.1 && this.mood !== 'home') {
          k.stuck = 0
          k.goal = k.at
          this.idle(k)
        } else if (k.act === 'run') this.begin(k, 'stand', 0)
        continue
      }
      if (this.mood === 'home') continue
      if (this.tagged(k)) continue
      if ((k.act === 'stand' && this.r() < 0.8) || (k.still < 14 && this.r() < 0.45)) this.idle(k)
      else {
        this.wander(k)
        this.begin(k, 'stand', 0.1)
      }
    }
    if (this.mood === 'come' && this.kids.every((k) => this.onRing(k.at) || k.at > this.stones - 3)) this.mood = 'play'
    if (this.mood === 'home' && this.kids.every((k) => k.at === 0)) this.mood = 'gone'
  }

  private tagged(k: Child) {
    return !!this.tag && (this.tag.it === k.id || this.tag.after === k.id)
  }

  /** Time to go: rain, dusk, or somebody has called them. */
  leave() {
    if (this.mood === 'gone' || this.mood === 'home') return
    this.mood = 'home'
    this.tag = null
    for (const k of this.kids) {
      k.goal = 0
      if (k.at === k.to) this.begin(k, k.act === 'run' ? 'stand' : k.act, 0.3 + 0.5 * this.r())
    }
  }

  /** Something has gone by over the water: look at it. */
  notice() {
    for (const k of this.kids) if (k.at === k.to && k.act !== 'run' && k.act !== 'jump' && this.mood === 'play' && !this.tagged(k)) this.begin(k, this.r() < 0.5 ? 'jump' : 'point', 1.6)
  }
}
