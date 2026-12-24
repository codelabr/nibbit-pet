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
 * Metres in the boat: ahead of its middle, and up from the water. Pure.
 */

import type { P } from './far.ts'
import { dice } from './weather.ts'

type Act = 'wait' | 'lift' | 'hold' | 'back' | 'cast' | 'stow' | 'take' | 'row' | 'put' | 'ready'

/** Where the rod is held, and where its butt lies when it is not. */
const GRIP: P = [-0.36, 0.64]
const DOWN: P = [-0.9, 0.42]
export const ROD = 3.4
/** The rod's angle while it waits, radians up from level. */
const REST = 0.5
/** ...and lying along the boat. */
const LAID = 0.06
/** How far out the float lies, from the boat's middle. */
const OUT = 5.4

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
  /** The end of the line, from the boat's middle. */
  float: P = [OUT, 0]
  private from: P = [OUT, 0]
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
  tip(): P {
    const [x, y] = this.grip()
    return [x + Math.cos(this.rod) * ROD, y + Math.sin(this.rod) * ROD]
  }

  /** Time to try somewhere else: the line comes in, and then the paddle comes up. */
  leave() {
    if (this.act !== 'row' && this.act !== 'take' && this.act !== 'stow') this.leaving = true
  }
  /** They are there: the paddle goes down, and the line goes out again. */
  arrive() {
    if (this.act === 'row') this.go('put', 1.3)
  }
  /** As they are when they have just got into the boat, the paddle in hand. */
  board() {
    this.leaving = false
    this.laid = this.oar = 1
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

  /** Calls `plop` when something breaks the water, metres from the boat's middle. */
  step(dt: number, plop: (x: number, strength: number) => void) {
    this.t += dt
    this.clock += dt
    const u = Math.min(1, this.t / this.long)
    const ease = u * u * (3 - 2 * u)
    const to = (a: number, b: number) => a + (b - a) * ease
    const tip = this.tip()
    // The back goes with the rod; between times they look round and shift about.
    this.next.look -= dt
    if (this.next.look < 0) {
      this.next.look = 2.5 + 5 * this.r()
      this.lookTo = this.r() < 0.45 ? 0 : 2 * this.r() - 1
      this.leanTo = 0.26 * (this.r() - 0.6)
    }
    const busy = this.act === 'lift' || this.act === 'hold' || this.act === 'back'
    const pull = this.act === 'cast' ? -0.3 : busy ? 0.24 : this.act === 'stow' || this.act === 'take' || this.act === 'put' ? -0.34 : this.leanTo
    this.lean += (pull + 0.025 * Math.sin(this.clock * 1.6) - this.lean) * Math.min(1, dt * (this.act === 'wait' ? 1.6 : 4))
    this.look += ((this.act === 'wait' ? this.lookTo : 0.2) - this.look) * Math.min(1, dt * 3)
    switch (this.act) {
      case 'wait':
        // It settles, and then only breathes.
        this.next.twitch -= dt
        if (this.next.twitch < 0) [this.next.twitch, this.twitch] = [3 + 5 * this.r(), 1]
        this.twitch = Math.max(0, this.twitch - dt / 1.1)
        this.next.nibble -= dt
        if (this.next.nibble < 0) {
          ;[this.next.nibble, this.nibble] = [4 + 7 * this.r(), 1]
          plop(OUT, 0.12)
        }
        this.nibble = Math.max(0, this.nibble - dt / 1.6)
        this.rod += (REST + 0.03 * Math.sin(this.clock * 0.8) + 0.2 * Math.sin(Math.PI * this.twitch) - this.rod) * Math.min(1, dt * 4)
        this.float = [OUT - 0.25 * Math.sin(Math.PI * this.twitch), 0.04 * Math.sin(this.clock * 2.1) - 0.16 * this.nibble * Math.abs(Math.sin(this.clock * 7))]
        if (u >= 1 || this.leaving) {
          this.fish = !this.leaving && this.r() < 0.3
          plop(OUT, this.fish ? 0.42 : 0.2)
          this.go('lift', this.fish ? 2.2 : 1.6)
        }
        break
      case 'lift':
        this.rod = to(this.was, 1.25)
        // In towards the boat, hanging from the tip by the end of it.
        this.float = [to(this.from[0], tip[0] + 0.1), to(0, tip[1] - 2.7)]
        if (u >= 1) this.go('hold', this.fish ? 5 + 3 * this.r() : 2 + 2 * this.r())
        break
      case 'hold': {
        this.rod += (1.2 - this.rod) * Math.min(1, dt * 2)
        const still = Math.exp(-this.t * 0.6)
        const a = 0.35 * still * Math.sin(this.t * 1.9)
        this.float = [tip[0] + 2.7 * Math.sin(a), tip[1] - 2.7 * Math.cos(a)]
        // Off the hook and into the boat.
        if (this.fish && u > 0.7) this.fish = false
        if (this.leaving && this.t > 1.2) this.go('stow', 1.7)
        else if (u >= 1) this.go('back', 0.7)
        break
      }
      case 'stow':
        // The line is wound round the rod, and the rod laid along the boat.
        this.laid = ease
        this.rod = to(this.was, LAID)
        this.float = [to(this.from[0], tip[0]), to(this.from[1], tip[1] - 0.1)]
        this.leaving = false
        if (u >= 1) this.go('take', 1.3)
        break
      case 'take':
        this.oar = ease
        this.float = [tip[0], tip[1] - 0.1]
        if (u >= 1) this.go('row', Infinity)
        break
      case 'row':
        this.float = [tip[0], tip[1] - 0.1]
        break
      case 'put':
        this.oar = 1 - ease
        this.float = [tip[0], tip[1] - 0.1]
        if (u >= 1) this.go('ready', 1.9)
        break
      case 'ready':
        this.laid = 1 - ease
        this.rod = to(this.was, 1.2)
        this.float = [tip[0], tip[1] - 0.1 - 2.6 * ease * ease]
        if (u >= 1) this.go('hold', 1.6)
        break
      case 'back':
        this.rod = to(this.was, 1.95)
        this.float = [to(this.from[0], tip[0] - 1.6), to(this.from[1], tip[1] - 1.2)]
        if (u >= 1) this.go('cast', 1.1)
        break
      case 'cast': {
        const v = Math.min(1, this.t / 0.32)
        this.rod = this.was + (0.28 - this.was) * v * v * (3 - 2 * v)
        // Out over the water in a low arc.
        this.float = [this.from[0] + (OUT - this.from[0]) * u, this.from[1] * (1 - u) + 1.5 * 4 * u * (1 - u) * 0.5]
        if (u >= 1) {
          plop(OUT, 0.3)
          this.float = [OUT, 0]
          this.go('wait', 11 + 22 * this.r())
        }
        break
      }
    }
  }
}
