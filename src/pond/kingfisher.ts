import { sizeAt } from './depth.ts'

/**
 * A kingfisher sits or flies, and there is nothing between the two. It sits on
 * the rail of the bridge, in a place of its own; now and then it goes off low
 * over the water for a round or two and comes back. In the air it is never
 * without speed: it turns towards wherever it is going next, and only comes to
 * a stop where its feet are.
 *
 * Pure. Px on the screen, y up; `d` is how far down the pond the water under it is.
 */

export interface Perch {
  x: number
  y: number
  d: number
}

/** Px a second, near: about its business, and frightened. */
const SPEED = { easy: 210, fright: 380 }
/** Radians a second it can come round. */
const TURN = 3.4

export class Kingfisher {
  x = 0
  y = 0
  d = 0.3
  vx = 0
  vy = 0
  flying = false
  /** Seconds more it sits, or stays out. */
  left: number
  private fright = 0
  private to: Perch = { x: 0, y: 0, d: 0.3 }
  private readonly r: () => number

  constructor(r: () => number) {
    this.r = r
    this.left = 8 + 25 * r()
  }

  sit(at: Perch) {
    Object.assign(this, at)
    this.vx = this.vy = 0
    this.flying = false
    this.fright = 0
    this.left = 14 + 30 * this.r()
  }

  /** Off, `side` first; frightened or of its own accord. */
  off(side: number, width: number, horizon: number, fright = false) {
    const s = sizeAt(this.d)
    if (!this.flying) {
      this.vx = side * 120 * s
      this.vy = 90 * s
    }
    this.flying = true
    this.fright = fright ? 1.6 : 0
    this.left = 5 + 7 * this.r()
    this.next(width, horizon, side)
  }

  private next(width: number, horizon: number, side = this.vx < 0 ? -1 : 1) {
    const { r } = this
    // On the way it was going, unless that is the end of the pond.
    let x = this.x + side * width * (0.12 + 0.2 * r())
    if (x < 50 || x > width - 50) x = this.x - side * width * (0.15 + 0.2 * r())
    const d = 0.2 + 0.35 * r()
    this.to = { x: Math.min(width - 50, Math.max(50, x)), y: horizon * (1 - d) + (34 + 70 * r()) * sizeAt(d), d }
  }

  step(dt: number, perch: Perch, width: number, horizon: number) {
    this.left -= dt
    this.fright -= dt
    if (!this.flying) {
      Object.assign(this, perch)
      if (this.left <= 0) this.off(this.r() < 0.5 ? -1 : 1, width, horizon)
      return
    }
    const home = this.left <= 0
    const to = home ? perch : this.to
    const [dx, dy] = [to.x - this.x, to.y - this.y]
    const far = Math.hypot(dx, dy)
    const s = sizeAt(this.d)
    if (home && far < 4) {
      this.sit(perch)
      return
    }
    if (!home && far < 50 * s) this.next(width, horizon)
    const near = home ? Math.min(1, far / (90 * s)) : 1
    const speed = (this.fright > 0 ? SPEED.fright : SPEED.easy) * s * (0.38 + 0.62 * near)
    // It comes round to where it is going; close to its perch, sooner.
    const now = Math.atan2(this.vy, this.vx)
    const want = Math.atan2(dy, dx)
    let turn = want - now
    turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI))
    const most = TURN * dt * (home ? 1 + 5 * (1 - near) + Math.max(0, -this.left) * 0.4 : 1)
    const a = now + Math.max(-most, Math.min(most, turn))
    const v = Math.hypot(this.vx, this.vy)
    const next = v + (speed - v) * Math.min(1, dt * 4)
    this.vx = Math.cos(a) * next
    this.vy = Math.sin(a) * next
    const go = Math.min(1, home ? far / Math.max(1e-3, next * dt) : 1)
    this.x += this.vx * dt * go
    this.y += this.vy * dt * go
    this.d += (to.d - this.d) * Math.min(1, (next * dt) / Math.max(far, 1))
  }
}
