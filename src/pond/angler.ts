/**
 * Somebody fishing from a small boat, out at the far end of the pond: a
 * conical hat, a long rod, and mostly waiting: the rod is worked a little, the
 * float bobs, there is a look round and a stretch. Now and then it comes up,
 * the line is looked at, and it is cast again; now and then there is a fish on
 * it. After a while somewhere the line is wound in, the rod laid down and the
 * paddle taken up, and the fishing goes on in another place: how the boat gets
 * there is `boat.ts`, and how all of it is drawn `boatArt.ts`. After dark there
 * is a lamp in the boat, and late at night it lies at the bank with nobody in it.
 *
 * The line is a line: as long as it is, with something on the end that has
 * weight. Nothing puts the hook where it ought to be. The rod goes up, the line
 * comes taut and takes the hook out of the water, and it swings in under the
 * tip; for it to come to the hand the rod has to stand upright, and so it does.
 *
 * Metres in the boat: ahead of its middle, and up from the water. Pure.
 */

import type { P } from './far.ts'
import { dice } from './weather.ts'

type Act = 'wait' | 'lift' | 'take in' | 'hold' | 'back' | 'cast' | 'stow' | 'take' | 'row' | 'put' | 'ready'

/** Where the rod is held, and where its butt lies when it is not. */
const GRIP: P = [-0.36, 0.64]
const DOWN: P = [-0.9, 0.42]
export const ROD = 3.4
/** The line, from the tip of the rod to the hook. */
export const LINE = 3.1
/** The rod's angle while it waits, radians up from level. */
const REST = 0.5
/** ...lying along the boat... */
const LAID = 0.06
/** ...and upright, a little past it: what hangs on it pulls the tip forward again. */
const UPRIGHT = 1.72
/** How far out the float lies, from the boat's middle. */
const OUT = 4.6
/** Where the free hand takes hold of the line. */
const HAND: P = [-0.3, 0.98]
/** Within this of the hand, and slower than this, it can be caught, metres and metres a second. */
const NEAR = 0.45
const SLOW = 3.6
const G = 9.8

const mix = (a: number, b: number, u: number) => a + (b - a) * u
const smooth = (u: number) => u * u * (3 - 2 * u)

export class Angler {
  private r: () => number
  act: Act = 'wait'
  /** Seconds into it, and how long it lasts. */
  t = 0
  long: number
  /** The rod, radians. */
  rod = REST
  /** What it was when this began. */
  private was = REST
  /** How far the tip hangs below where the butt points, radians. */
  bend = 0.12
  /** The end of the line, from the boat's middle, and how fast it goes. */
  float: P = [OUT, 0]
  private v: P = [0, 0]
  private from: P = [OUT, 0]
  /** How much of the line is out. */
  private line = LINE
  fish = false
  /** How far they lean, radians, back above 0; and where the head is turned, -1..1. */
  lean = 0
  look = 0
  private leanTo = 0
  private lookTo = 0
  clock = 0
  /** 0..1: how far the rod is laid down, and how far the paddle is in hand. */
  laid = 0
  oar = 0
  /** 0..1: how far the free hand is out at the line. */
  reach = 0
  private out = 0
  private leaving = false
  /** Seconds to the next small thing: a twitch of the rod, a nibble, a look round. */
  private next = { twitch: 2, nibble: 4, look: 3 }
  private twitch = 0
  private nibble = 0

  constructor(seed: number) {
    this.r = dice(seed ^ 0x1f83d9ab)
    this.long = 6 + 8 * this.r()
  }

  /** The rod's near end, and its tip. */
  grip(): P {
    const u = this.laid
    return [GRIP[0] + (DOWN[0] - GRIP[0]) * u, GRIP[1] + (DOWN[1] - GRIP[1]) * u]
  }
  /** Any place along it, 0..1: it is bent the more the nearer the end. */
  along(u: number): P {
    const [x, y] = this.grip()
    const k = this.rod - this.bend * u * u
    return [x + Math.cos(k) * ROD * u, y + Math.sin(k) * ROD * u]
  }
  tip(): P {
    return this.along(1)
  }

  /** Time to try somewhere else: the line comes in, and then the paddle comes up. */
  leave() {
    if (this.act !== 'row' && this.act !== 'take' && this.act !== 'stow') this.leaving = true
  }
  /** They are there: the paddle goes down, and the line goes out again. */
  arrive() {
    if (this.act === 'row') this.go('put', 1.5)
  }
  /** As they are when they have just got into the boat, the paddle in hand. */
  board() {
    this.leaving = false
    this.laid = this.oar = 1
    this.reach = 0
    this.rod = LAID
    this.fish = false
    this.go('row', Infinity)
  }

  private go(act: Act, long: number) {
    this.act = act
    this.t = 0
    this.long = long
    this.was = this.rod
    this.from = this.float
  }

  /** What is on the end of the line falls, swings and is held by it; in the water it is carried and held back. */
  private hang(dt: number, still: number) {
    const n = Math.max(1, Math.ceil(dt * 120))
    const h = dt / n
    const [tx, ty] = this.tip()
    let [x, y] = this.float
    let [vx, vy] = this.v
    for (let i = 0; i < n; i += 1) {
      const wet = y < 0
      vy += (wet ? -y * 60 - vy * 9 : -G) * h
      const drag = Math.exp(-(wet ? 3.2 : still) * h)
      vx *= drag
      if (!wet) vy *= drag
      x += vx * h
      y += vy * h
      const [dx, dy] = [x - tx, y - ty]
      const far = Math.hypot(dx, dy)
      if (far > this.line) {
        // Taut: it goes round the tip and not away from it.
        const [nx, ny] = [dx / far, dy / far]
        x = tx + nx * this.line
        y = ty + ny * this.line
        const out = vx * nx + vy * ny
        // The tip draws it along as it goes, and no quicker than that.
        const pulled = Math.min(6, (far - this.line) / h)
        if (out > -pulled) {
          vx -= (out + pulled) * nx
          vy -= (out + pulled) * ny
        }
      }
    }
    this.float = [x, y]
    this.v = [vx, vy]
  }

  /** In the hand, wherever that is. */
  private held(to: P, dt: number) {
    const k = 1 - Math.exp(-dt * 7)
    const [x, y] = this.float
    this.float = [mix(x, to[0], k), mix(y, to[1], k)]
    this.v = [0, 0]
  }

  /** Calls `plop` when something breaks the water, metres from the boat's middle. */
  step(dt: number, plop: (x: number, strength: number) => void) {
    this.t += dt
    this.clock += dt
    const u = Math.min(1, this.t / this.long)
    const ease = smooth(u)
    const to = (a: number, b: number) => a + (b - a) * ease
    // The back goes with the rod; between times they look round and shift about.
    this.next.look -= dt
    if (this.next.look < 0) {
      this.next.look = 2.5 + 5 * this.r()
      this.lookTo = this.r() < 0.45 ? 0 : 2 * this.r() - 1
      this.leanTo = 0.26 * (this.r() - 0.6)
    }
    const { act } = this
    const pull = act === 'cast' ? -0.22 : act === 'lift' ? 0.2 : act === 'take in' || act === 'hold' || act === 'back' ? 0.02 : act === 'stow' || act === 'take' || act === 'put' ? -0.26 : this.leanTo
    // It begins to lean before it leans: a back has weight too.
    this.leaning += (pull - this.leaning) * Math.min(1, dt * (act === 'wait' ? 1.6 : 3.2))
    this.lean += (this.leaning + 0.025 * Math.sin(this.clock * 1.6) - this.lean) * Math.min(1, dt * 5)
    this.look += ((act === 'wait' ? this.lookTo : 0.2) - this.look) * Math.min(1, dt * 3)
    const load = this.fish ? (act === 'lift' ? 0.42 : 0.26) : act === 'back' || act === 'cast' || act === 'lift' ? 0.2 : 0.12
    this.bend += (load * (1 - this.laid) - this.bend) * Math.min(1, dt * 5)
    const hand = act === 'take in' || (act === 'lift' && u > 0.72) || act === 'hold' || act === 'back' || (act === 'stow' && u < 0.5)
    this.out += (((hand ? 1 : 0) - this.reach) * 49 - this.out * 14) * Math.min(dt, 0.033)
    this.reach += this.out * Math.min(dt, 0.033)
    switch (act) {
      case 'wait': {
        // It settles, and then only breathes.
        this.next.twitch -= dt
        if (this.next.twitch < 0) [this.next.twitch, this.twitch] = [3 + 5 * this.r(), 1]
        this.twitch = Math.max(0, this.twitch - dt / 1.1)
        this.next.nibble -= dt
        if (this.next.nibble < 0) {
          ;[this.next.nibble, this.nibble] = [4 + 7 * this.r(), 1]
          plop(this.float[0], 0.12)
        }
        this.nibble = Math.max(0, this.nibble - dt / 1.6)
        this.rod += (REST + 0.03 * Math.sin(this.clock * 0.8) + 0.14 * Math.sin(Math.PI * this.twitch) - this.rod) * Math.min(1, dt * 4)
        this.hang(dt, 0.6)
        // It rides the water, and goes under with a nibble.
        const ride = 0.04 * Math.sin(this.clock * 2.1) - 0.16 * this.nibble * Math.abs(Math.sin(this.clock * 7))
        this.float = [this.float[0], mix(this.float[1], ride, Math.min(1, dt * 10))]
        if (u >= 1 || this.leaving) {
          this.fish = !this.leaving && this.r() < 0.3
          plop(this.float[0], this.fish ? 0.42 : 0.2)
          this.go('lift', this.fish ? 2.6 : 2.2)
        }
        break
      }
      case 'lift':
        // Upright, and what hangs on it comes in by itself.
        this.rod = to(this.was, UPRIGHT)
        this.hang(dt, 0.9)
        if (u >= 1) this.go('take in', Infinity)
        break
      case 'take in': {
        this.rod += (UPRIGHT + 0.02 * Math.sin(this.clock * 2) - this.rod) * Math.min(1, dt * 3)
        this.hang(dt, 1.1)
        const [x, y] = this.float
        const near = Math.hypot(x - HAND[0], y - HAND[1]) < NEAR && Math.hypot(...this.v) < SLOW
        if ((near && this.reach > 0.7) || this.t > 6) this.go('hold', this.fish ? 3.4 + 1.6 * this.r() : 1.5 + 1.2 * this.r())
        break
      }
      case 'hold':
        // Off the hook, and into the boat; or something new on it.
        this.held(HAND, dt)
        if (this.fish && u > 0.75) this.fish = false
        if (u >= 1) {
          if (this.leaving) this.go('stow', 2)
          else this.go('back', 0.8)
        }
        break
      case 'stow':
        // The line is wound round the rod, and the rod laid along the boat.
        this.laid = ease
        this.rod = to(this.was, LAID)
        this.wind(ease)
        this.leaving = false
        if (u >= 1) this.go('take', 1.5)
        break
      case 'take':
        this.oar = ease
        this.wind(1)
        if (u >= 1) this.go('row', Infinity)
        break
      case 'row':
        this.wind(1)
        break
      case 'put':
        this.oar = 1 - ease
        this.wind(1)
        if (u >= 1) this.go('ready', 2)
        break
      case 'ready':
        // Up with the rod, and the line runs off it.
        this.laid = 1 - ease
        this.rod = to(this.was, UPRIGHT)
        this.line = to(0.1, LINE)
        this.hang(dt, 1.4)
        if (u >= 1) this.go('take in', Infinity)
        break
      case 'back':
        // The rod goes over with the hook still in the hand...
        this.rod = to(this.was, 1.3)
        this.held([HAND[0], HAND[1]], dt)
        if (u >= 1) {
          this.go('cast', 1.7)
          // ...and it is let go, with a flick.
          this.v = [3.4, 1.4]
        }
        break
      case 'cast':
        // It swings out under the tip, which goes down after it.
        // Not before it is past, or it would be in the water under the bow.
        this.rod = u < 0.4 ? mix(this.was, 1.14, smooth(u / 0.4)) : mix(1.14, REST, smooth((u - 0.4) / 0.6))
        this.hang(dt, 0.05)
        if ((this.float[1] <= 0 && this.t > 0.5) || this.t > 4) {
          plop(this.float[0], 0.3)
          this.go('wait', 11 + 22 * this.r())
        }
        break
    }
    if (this.act !== 'ready' && this.laid < 0.001) this.line = LINE
  }

  private leaning = 0

  /** Wound up: `u` of it is on the rod, and the hook is at the tip. */
  private wind(u: number) {
    const [x, y] = this.tip()
    this.float = [mix(this.from[0], x, u), mix(this.from[1], y - 0.1, u)]
    this.v = [0, 0]
    this.line = mix(LINE, 0.1, u)
  }
}
