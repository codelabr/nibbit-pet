/**
 * Children on the stepping stones: how they play, without how they look
 * (`figure.ts`). They come from this side, run out over the stones to the
 * willow, stand and sit about under it, chase each other a little, go out on
 * the stones to splash or to keep their balance, and after a while go home.
 *
 * Two kinds of place. The stones are a line, one child to a stone, and nobody
 * can pass anybody there: whoever is in the way of somebody on their way in
 * goes on in themselves. The hump under the willow (`mound.ts`) is ground: on
 * it they go where they like, round the tree and round each other. Each takes
 * up room. Whoever is walking steers past those who stand, whoever stands is
 * moved aside by somebody who has to get by, and two who run into each other
 * have run into each other.
 *
 * Pure: the stones are numbers here, and only the way between two of them is
 * asked for; the hump is metres from its middle.
 */

export type Act = 'stand' | 'run' | 'splash' | 'wave' | 'balance' | 'jump' | 'laugh' | 'point' | 'look' | 'rest'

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
  /** Seconds stood waiting for somebody to be out of the way, and seconds stood at all. */
  stuck: number
  still: number
  /** Somebody to look at, or -1. */
  eye: number
  /** On the hump: metres right of its middle and away from us, how fast they go, and where to; null: they are where they want to be. */
  x: number
  z: number
  vx: number
  vz: number
  spot: { x: number; z: number } | null
}

export type Mood = 'come' | 'play' | 'home' | 'gone'

/** The hump: half as wide and half as deep as there is ground to stand on, the tree, and where the stones come in. Metres. */
export interface Land {
  rx: number
  rz: number
  tree: { x: number; z: number; r: number }
  door: { x: number; z: number }
}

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

/** Metres a second over the stones; and on the hump, where only the chased and the one after them run. */
export const RUN = 2.5
const PACE = { walk: 0.85, run: 1.55 }
/** Nobody stands nearer to anybody than this, metres, middle to middle; and half of somebody, against a trunk. */
export const APART = 0.36
const HALF = 0.16
/** From this far off they see that somebody is in the way. */
const SEE = 0.85
/** The doorway is kept clear: nobody settles this near to where the stones come in. */
const DOORWAY = 0.5

export class Play {
  readonly kids: Child[] = []
  mood: Mood = 'come'
  /** Stones on the line; 0 is home, off the screen, and the hump comes after them. */
  readonly stones: number
  readonly hump: number
  /** How often somebody has been run into. */
  bumps = 0
  private readonly r: () => number
  private readonly far: (a: number, b: number) => number
  private readonly land: () => Land
  private left: number
  /** Whoever is it, and whoever they are after. */
  private tag: { it: number; after: number; turn: number } | null = null
  private tagIn = 12

  constructor({ r, ages, stones, far, land, there = false, lasts = 70 + 110 * r() }: PlayOptions) {
    this.r = r
    this.stones = stones
    this.hump = stones + 1
    this.far = far
    this.land = land
    this.left = lasts
    const at = there ? this.hump : 0
    ages.forEach((age, id) => {
      const k: Child = { id, age, at, to: at, u: 1, long: 1, act: 'stand', t: 0, lasts: there ? 1 + 2 * r() : 0.7 * id + 0.3 * r(), goal: this.hump, steps: 0, fast: true, through: false, flying: false, stuck: 0, still: 0, eye: -1, x: 0, z: 0, vx: 0, vz: 0, spot: null }
      if (there) Object.assign(k, this.somewhere(k))
      this.kids.push(k)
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

  private tagged(k: Child) {
    return !!this.tag && (this.tag.it === k.id || this.tag.after === k.id)
  }

  // ── The stones ──

  /** Whoever is on that stone, or will be; or, for the hump, whoever stands where one would come down. */
  private holder(n: number, me: Child): Child | undefined {
    if (n === 0) return undefined
    if (n === this.hump) {
      const { door } = this.land()
      return this.kids.find((k) => k !== me && ((k.to === n && k.at !== n) || (this.ashore(k) && Math.hypot(k.x - door.x, k.z - door.z) < APART + 0.04)))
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
    k.flying = k.act === 'run' && k.t < 0.05
    k.to = n
    k.u = 0
    k.act = 'run'
    k.steps += 1
    k.fast = true
    k.long = Math.max(0.24, this.far(k.at, n) / (RUN * (this.mood === 'play' ? 1 : 0.94) * (k.age >= 13 ? 0.62 : 0.88 + 0.03 * Math.min(9, k.age))))
    k.stuck = 0
    const on = k.goal > n ? n + 1 : n - 1
    k.through = n !== k.goal && !this.holder(on, k)
    return true
  }

  /** `by` stands where `k` has to go. */
  private makeWay(by: Child, k: Child) {
    if (this.mood === 'home' || by.at !== by.to) return
    if (this.ashore(by)) {
      // Out of the doorway, and they look who is coming.
      if (!by.spot && by.goal === this.hump) by.spot = this.somewhere(by)
      by.eye = k.id
    } else if (k.goal > k.at && by.goal <= by.at) {
      // On a stone there is no aside: on in, ahead of them.
      by.goal = this.hump
      by.lasts = Math.min(by.lasts, by.t + 0.35)
    }
  }

  // ── The hump ──

  /** Somewhere on it with room about it, and not in anybody's way; `from`: and well away from there. */
  private somewhere(me: Child, from?: { x: number; z: number }): { x: number; z: number } {
    const { r } = this
    const { rx, rz, tree, door } = this.land()
    let best = { x: 0, z: -rz / 2 }
    let most = -Infinity
    for (let i = 0; i < 22; i += 1) {
      const a = r() * Math.PI * 2
      const d = 0.94 * Math.sqrt(r())
      const at = { x: rx * d * Math.cos(a), z: rz * d * Math.sin(a) }
      if (Math.hypot(at.x - tree.x, at.z - tree.z) < tree.r + HALF + 0.06) continue
      let room = 0.75
      for (const o of this.kids) {
        if (o === me || o.at !== this.hump) continue
        const to = o.spot ?? o
        // Side by side rather than one behind the other: they are seen from the front.
        room = Math.min(room, Math.hypot(at.x - to.x, (at.z - to.z) * 0.7))
      }
      // Behind the trunk nobody would see them.
      const hidden = at.z > tree.z && Math.abs(at.x - tree.x) < 0.3 ? 0.4 : 0
      const inDoor = Math.max(0, DOORWAY - Math.hypot(at.x - door.x, at.z - door.z))
      const like = room + 0.18 * r() - hidden - 1.6 * inDoor + (from ? 0.5 * Math.hypot(at.x - from.x, at.z - from.z) : 0)
      if (like > most) [best, most] = [at, like]
    }
    return best
  }

  /** Which way to go to get to `to`: straight, or past the tree on the side they are on, if there is ground there. And how far it is. */
  private heading(k: Child, to: { x: number; z: number }): [number, number, number] {
    const { rz, tree } = this.land()
    const [dx, dz] = [to.x - k.x, to.z - k.z]
    const far = Math.hypot(dx, dz) || 1e-6
    const [nx, nz] = [dx / far, dz / far]
    const [tx, tz] = [tree.x - k.x, tree.z - k.z]
    const along = tx * nx + tz * nz
    const off = nx * tz - nz * tx
    const wide = tree.r + HALF + 0.07
    if (along > 0 && along < far && Math.abs(off) < wide) {
      // 1: the tree is on their right as they go by.
      let side = off > 0 ? -1 : 1
      if (tree.z + nx * side * wide > rz * 0.9) side = -side
      const [ax, az] = [tx - nz * side * wide, tz + nx * side * wide]
      const l = Math.hypot(ax, az)
      if (l > 0.05) return [ax / l, az / l, far]
    }
    return [nx, nz, far]
  }

  private go(k: Child, dt: number) {
    let wx = 0
    let wz = 0
    // Caught, they have their shriek first.
    const shriek = this.tagged(k) && k.act !== 'run' && k.t < k.lasts
    if (k.spot && !shriek) {
      const [nx, nz, far] = this.heading(k, k.spot)
      k.fast = this.tagged(k) || this.mood === 'home'
      const pace = (k.fast ? PACE.run : PACE.walk) * (0.86 + 0.02 * Math.min(12, k.age)) * Math.min(1, 0.25 + far / 0.35)
      ;[wx, wz] = [nx * pace, nz * pace]
      // Past whoever is ahead, on the side they are not on.
      for (const o of this.kids) {
        if (o === k || !this.ashore(o)) continue
        const [ox, oz] = [o.x - k.x, o.z - k.z]
        const d = Math.hypot(ox, oz) || 1e-6
        const ahead = ox * nx + oz * nz
        if (d > SEE || ahead < 0 || ahead > far + 0.1) continue
        // Whoever is after somebody does not go round them.
        if (this.tag?.it === k.id && this.tag.after === o.id) continue
        const aside = nx * oz - nz * ox
        // Straight at each other: each to their own right, and it works out.
        const side = Math.abs(aside) < 0.03 ? 1 : Math.sign(aside)
        const near = Math.min(1, (SEE - d) / (SEE - APART)) * Math.max(0, 1 - Math.abs(aside) / 0.5)
        const ease = 1 - 0.45 * near
        wx = (wx + nz * side * pace * 1.1 * near) * ease
        wz = (wz - nx * side * pace * 1.1 * near) * ease
      }
    }
    const f = Math.min(1, dt * (k.spot ? 6 : 9))
    k.vx += (wx - k.vx) * f
    k.vz += (wz - k.vz) * f
    k.x += k.vx * dt
    k.z += k.vz * dt
  }

  /** Nobody is where somebody else is, or in the tree, or off the edge. */
  private settle() {
    const on = this.kids.filter((k) => this.ashore(k))
    const { rx, rz, tree } = this.land()
    for (let pass = 0; pass < 4; pass += 1) {
      for (let i = 0; i < on.length; i += 1)
        for (let j = i + 1; j < on.length; j += 1) {
          const [a, b] = [on[i], on[j]]
          let [dx, dz] = [b.x - a.x, b.z - a.z]
          let d = Math.hypot(dx, dz)
          if (d >= APART) continue
          if (d < 1e-4) [dx, dz, d] = [1e-3, 0, 1e-3]
          const [nx, nz] = [dx / d, dz / d]
          const into = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
          if (pass === 0 && into > 0.95) this.bump(a, b)
          if (into > 0) {
            // What there was of speed that way they share now.
            const half = into / 2
            a.vx -= half * nx
            a.vz -= half * nz
            b.vx += half * nx
            b.vz += half * nz
          }
          // Whoever stands gives a little less than whoever comes.
          const mine = a.spot && !b.spot ? 0.6 : b.spot && !a.spot ? 0.4 : 0.5
          const by = APART - d
          a.x -= nx * by * mine
          a.z -= nz * by * mine
          b.x += nx * by * (1 - mine)
          b.z += nz * by * (1 - mine)
        }
      for (const k of on) {
        const [tx, tz] = [k.x - tree.x, k.z - tree.z]
        const t = Math.hypot(tx, tz) || 1e-6
        const wide = tree.r + HALF
        if (t < wide) {
          k.x = tree.x + (tx / t) * wide
          k.z = tree.z + (tz / t) * wide
        }
        const e = Math.hypot(k.x / rx, k.z / rz)
        if (e > 1) {
          k.x /= e
          k.z /= e
          // Along the edge, not over it.
          const [nx, nz] = [k.x / rx ** 2, k.z / rz ** 2]
          const l = Math.hypot(nx, nz) || 1
          const out = (k.vx * nx + k.vz * nz) / l
          if (out > 0) {
            k.vx -= (out * nx) / l
            k.vz -= (out * nz) / l
          }
        }
      }
    }
  }

  /** One has run into the other: both stop, look, and find it funny. */
  private bump(a: Child, b: Child) {
    this.bumps += 1
    for (const [k, o] of [[a, b], [b, a]]) {
      k.eye = o.id
      if (this.mood !== 'play' || this.tagged(k)) continue
      k.spot = null
      this.begin(k, k.id < o.id ? 'balance' : 'laugh', 1 + 0.5 * this.r())
    }
  }

  // ── What they do ──

  /** Something to do where they are. */
  private idle(k: Child) {
    const r = this.r
    const calm = k.age >= 13
    const grass = k.at === this.hump
    const wet = !grass && k.at > 0
    const all: [Act, number, number][] = calm
      ? [['look', 5, 6], ['stand', 4, 3], ['rest', grass ? 5 : 1.5, 9], ['point', 1.2, 2.4], ['splash', wet ? 1 : 0, 3], ['laugh', 1, 2]]
      : [['splash', wet ? 5 : 0, 3.2], ['balance', wet ? 3 : 0, 2.4], ['jump', 1.4, 1.6], ['wave', 1.2, 2.2], ['laugh', 1.8, 1.8], ['point', 1.1, 2], ['look', 1.8, 3], ['rest', grass ? 1.6 : 0, 6]]
    let pick = r() * all.reduce((a, [, w]) => a + w, 0)
    const got = all.find(([, w]) => (pick -= w) <= 0) ?? all[0]
    this.begin(k, got[0], got[2] * (0.7 + 0.7 * r()))
    const others = this.kids.filter((o) => o !== k && o.at !== 0)
    k.eye = others.length && r() < 0.6 ? others[Math.floor(r() * others.length)].id : -1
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
    if (!out && r() < 0.2 && stones > 2) k.goal = Math.max(1, stones - Math.floor(r() * Math.min(6, stones - 1)))
    else k.spot = this.somewhere(k)
  }

  private chase(dt: number) {
    const young = this.kids.filter((k) => k.age < 13 && this.ashore(k) && k.goal === this.hump)
    if (this.mood !== 'play' || young.length < 2) {
      this.tag = null
      return
    }
    this.tagIn -= dt
    if (!this.tag) {
      if (this.tagIn > 0) return
      const it = young[Math.floor(this.r() * young.length)]
      const rest = young.filter((k) => k !== it)
      this.tag = { it: it.id, after: rest[Math.floor(this.r() * rest.length)].id, turn: 0 }
      this.tagIn = 5 + 5 * this.r()
      return
    }
    this.tag.turn -= dt
    const [it, after] = [this.kids[this.tag.it], this.kids[this.tag.after]]
    // It has its time, and then they have had enough of it.
    if (this.tagIn <= 0 || !young.includes(it) || !young.includes(after)) {
      this.tag = null
      this.tagIn = 35 + 50 * this.r()
      for (const k of [it, after]) if (this.ashore(k)) k.spot = this.somewhere(k)
      return
    }
    it.spot = { x: after.x, z: after.z }
    if (this.tag.turn <= 0 || !after.spot) {
      this.tag.turn = 0.7
      after.spot = this.somewhere(after, it)
    }
    if (it.act === 'run' && Math.hypot(it.x - after.x, it.z - after.z) < APART + 0.09) {
      // Caught: a shriek, and now it is the other way about.
      this.tag = { it: after.id, after: it.id, turn: 0 }
      this.begin(after, 'jump', 0.9)
      this.begin(it, 'laugh', 0.4)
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
      k.still = k.at === k.to && !k.spot ? k.still + dt : 0
      if (k.at !== k.to) this.flight(k, dt)
      else if (k.at === this.hump) this.about(k, dt)
      else this.stood(k, dt, tell)
    }
    this.settle()
    if (this.mood === 'come' && this.kids.every((k) => k.at === this.hump || k.at > this.stones - 3)) this.mood = 'play'
    if (this.mood === 'home' && this.kids.every((k) => k.at === 0)) this.mood = 'gone'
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
      Object.assign(k, { x: door.x, z: door.z, vx: 0, vz: 0.5, spot: this.somewhere(k), goal: this.mood === 'home' ? 0 : this.hump })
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
    if (k.act === 'splash' && Math.floor(k.t / 0.62) !== Math.floor((k.t - dt) / 0.62) && k.t > 0.5) tell('splash', k.at, k.id)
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
    const leaving = k.goal !== this.hump
    if (leaving) {
      // Off it by where the stones begin, and nowhere else; as near to it as two of them can both stand.
      const { door } = this.land()
      if (Math.hypot(k.x - door.x, k.z - door.z) < 0.26) {
        if (this.hopOn(k)) {
          k.spot = null
          k.vx = k.vz = 0
          return
        }
        k.stuck += dt
        if (k.stuck > 1.6 && this.mood === 'play') {
          k.goal = this.hump
          k.spot = this.somewhere(k)
        }
      }
      if (k.t >= k.lasts || k.act === 'run') k.spot = { ...door }
    }
    this.go(k, dt)
    if (k.spot) {
      const shriek = this.tagged(k) && k.t < k.lasts
      if (k.act !== 'run' && !shriek) this.begin(k, 'run', 0)
      if (leaving || this.tagged(k)) return
      k.stuck = Math.hypot(k.vx, k.vz) < 0.12 ? k.stuck + dt : 0
      // There; or as near to it as anybody is going to let them.
      if (Math.hypot(k.x - k.spot.x, k.z - k.spot.z) > 0.07 && k.stuck < 0.8) return
      k.spot = null
      k.stuck = 0
      this.begin(k, 'stand', 0.2 + 0.6 * this.r())
      return
    }
    if (k.t >= k.lasts && !this.tagged(k) && !leaving) this.next(k)
  }

  /** What they were at is done. */
  private next(k: Child) {
    if ((k.act === 'stand' && this.r() < 0.8) || (k.still < 16 && this.r() < 0.5)) this.idle(k)
    else {
      this.begin(k, 'stand', 0.1)
      this.wander(k)
    }
  }

  /** Time to go: rain, dusk, or somebody has called them. */
  leave() {
    if (this.mood === 'gone' || this.mood === 'home') return
    this.mood = 'home'
    this.tag = null
    for (const k of this.kids) {
      k.goal = 0
      if (k.at === k.to && k.act !== 'run') k.lasts = Math.min(k.lasts, k.t + 0.3 + 0.5 * this.r())
    }
  }

  /** Something has gone by over the water: look at it. */
  notice() {
    for (const k of this.kids) if (k.at === k.to && !k.spot && k.act !== 'run' && k.act !== 'jump' && this.mood === 'play' && !this.tagged(k)) this.begin(k, this.r() < 0.5 ? 'jump' : 'point', 1.6)
  }
}
