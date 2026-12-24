import * as THREE from 'three'
import { Beast, guestPx } from '../pet/beast'
import { FACING } from '../pet/guestArt'
import type { LotusPaints } from '../pet/lotus'
import { buildPad, PAD_R, PAD_RY, PAD_Y } from '../pet/pad'
import { HALF } from './canal'
import { fireglow } from './canalLife'
import { sizeAt } from './depth'
import { Rock, type Sea } from './rock'
import { MOUTH, REST, viewOf } from './turn'
import { project } from './tiers'

/**
 * The canal's mouth (UX "Mở ao khi còn vé"): where the pond runs out, at the
 * right shore under the far bank. What stands there is drawn by `canal.ts`;
 * here is what says there is a game to be had. With a ticket the reeds part, a
 * few lotus leaves drift out and lie one behind the other towards the frog,
 * the water glitters round them, and a dragonfly goes to and fro along them —
 * after dark, fireflies. A click there, or on one of the leaves, starts Leaf
 * Hop. Without a ticket the reeds close over it. Hovering it shows the record
 * pole's line, if there is a record.
 */

/** The path: across, as shares of the screen, and down the water. */
const PATH: readonly (readonly [number, number])[] = [
  [0.868, 0.115],
  [0.851, 0.175],
  [0.836, 0.255],
  [0.831, 0.36],
  [0.842, 0.49],
  [0.862, 0.64],
]
/** Smaller leaves than the frog's. */
const LEAF = 0.62

export interface Mouth {
  root: THREE.Group
  readonly open: boolean
  setOpen: (on: boolean) => void
  /** How far the reeds have parted, 0..1. */
  readonly parted: number
  /** The middle of the opening, world px. */
  centre: () => { x: number; y: number }
  hit: (x: number, y: number) => boolean
  /** The land either side of it: no boat goes there. */
  covers: (x: number, y: number) => boolean
  layout: (width: number, height: number, horizon: number) => void
  step: (dt: number, night: number, sea: Sea, ripple: (x: number, y: number, s: number) => void) => void
  /** What fireflies shine with. */
  setLamp: (c: string) => void
  dispose: () => void
}

export function createMouth(paints: LotusPaints, calm: boolean): Mouth {
  const root = new THREE.Group()
  const leaves = PATH.map(() => {
    const pad = buildPad({ water: '' }, paints.album, calm)
    pad.root.visible = false
    root.add(pad.root)
    return { pad, rock: new Rock(), x: 0, y: 0, s: 1 }
  })
  const flyers = (['dragonfly', 'firefly', 'firefly', 'firefly', 'firefly', 'firefly'] as const).map((kind, i) => {
    const px = guestPx(kind)
    const beast = new Beast(kind, paints.album, px, { seen: px }, i * 2.7)
    const g = new THREE.Group()
    g.add(beast.root)
    g.visible = false
    root.add(g)
    const glow = kind === 'firefly' ? fireglow() : null
    if (glow) {
      glow.mesh.scale.setScalar(44)
      glow.mesh.position.z = 1
      g.add(glow.mesh)
    }
    return { kind, beast, glow, g, u: i * 0.23, to: 0.5, wait: 0, face: 1, show: 0, phase: i * 1.9 }
  })
  let open = false
  let parted = 0
  /** How far along the leaves have come, 0..1. */
  let out = 0
  let at = { x: 0, y: 0, px: 1 }
  let width = 1
  let horizon = 1
  let glint = 0.5
  let t = 0

  /** A place on the path, 0 at the mouth and 1 at its last leaf. */
  const along = (u: number) => {
    const f = Math.min(1, Math.max(0, u)) * PATH.length
    const i = Math.min(PATH.length - 1, Math.floor(f))
    const a = i ? PATH[i - 1] : [at.x / width, (horizon - at.y) / horizon - 0.02]
    const b = PATH[i]
    const depth = a[1] + (b[1] - a[1]) * (f - i)
    return { x: width * (a[0] + (b[0] - a[0]) * (f - i)), y: horizon * (1 - depth), s: sizeAt(depth) }
  }

  return {
    root,
    get open() {
      return open
    },
    setOpen(on) {
      open = on
      if (calm) parted = out = on ? 1 : 0
    },
    get parted() {
      return parted
    },
    centre: () => ({ x: at.x, y: at.y }),
    hit(px, py) {
      if (Math.abs(px - at.x) < at.px * (HALF + 1.6) && py > at.y - 14 && py < at.y + at.px * 3.2) return true
      return open && leaves.some((l) => l.pad.root.visible && Math.abs(px - l.x) < PAD_R * l.s + 6 && Math.abs(py - l.y) < PAD_RY * l.s + 8)
    },
    covers: (px, py) => px > at.x - at.px * (HALF + 8) && py > at.y - 16,
    layout(w, h, hz) {
      width = w
      horizon = hz
      const v = viewOf(w, h, hz, PAD_R / 0.5)
      const p = project(0, MOUTH + REST.back, 0, v)
      at = { x: REST.x * w, y: hz - p.y, px: p.scale * v.unit }
    },
    step(dt, night, sea, ripple) {
      t += dt
      const want = open ? 1 : 0
      parted += (want - parted) * (1 - Math.exp(-1.6 * dt))
      if (Math.abs(parted - want) < 0.003) parted = want
      // The leaves come once there is a way out for them.
      const go = open && parted > 0.5 ? 1 : open ? out : 0
      out += Math.sign(go - out) * Math.min(Math.abs(go - out), dt / 6)
      const eased = out * out * (3 - 2 * out)
      leaves.forEach((l, i) => {
        // The first out goes the furthest.
        const u = eased * ((i + 1) / PATH.length)
        const p = along(u)
        const s = p.s * LEAF
        l.x = p.x + (calm ? 0 : 3 * p.s * Math.sin(t * 0.5 + i * 1.3))
        l.y = p.y
        l.s = s
        l.pad.root.visible = out > 0.02
        if (!l.pad.root.visible) return
        l.pad.root.position.set(l.x, l.y - PAD_Y * s, -800 + 0.8 * (horizon - l.y))
        l.pad.root.scale.setScalar(s * Math.min(1, u * 12))
        if (!calm) {
          l.rock.step(dt, sea, l.x, l.y, PAD_R * s, PAD_RY / PAD_R, s)
          l.pad.ride(l.rock.lift / Math.max(0.2, s), l.rock.across, l.rock.along)
        }
        l.pad.step(dt, t * 1000)
      })
      // One goes to and fro by day, as they do: a dash, and then it hangs there.
      for (const f of flyers) {
        const mine = (f.kind === 'firefly') === night > 0.5
        f.show += ((open && mine ? 1 : 0) - f.show) * (1 - Math.exp(-1.5 * dt))
        f.g.visible = f.show > 0.03
        if (!f.g.visible) continue
        const was = along(f.u).x
        f.wait -= dt
        if (f.wait <= 0) {
          if (Math.abs(f.to - f.u) < 0.02) {
            f.to = f.kind === 'dragonfly' ? (f.u > 0.5 ? 0.35 * Math.random() : 0.6 + 0.4 * Math.random()) : Math.random()
            f.wait = f.kind === 'dragonfly' ? 0.5 + 1.1 * Math.random() : 0.4
          } else f.u += (f.to - f.u) * (1 - Math.exp(-(f.kind === 'dragonfly' ? 3.2 : 0.5) * dt))
        }
        const p = along(calm ? 0.6 : f.u)
        if (Math.abs(p.x - was) > 0.05) f.face = Math.sign(p.x - was)
        const hang = calm ? 0 : Math.sin(t * 2.3 + f.phase) * 5 + Math.sin(t * 3.7 + f.phase * 2) * 3
        const drift = f.kind === 'firefly' && !calm ? 34 * Math.sin(t * 0.6 + f.phase) : 0
        const s = Math.max(0.42, p.s)
        f.g.position.set(p.x + drift * p.s, p.y + (52 + hang + (f.kind === 'firefly' ? 26 * Math.sin(t * 0.45 + f.phase * 3) : 0)) * s, -790 + 0.8 * (horizon - p.y))
        f.g.scale.set(s * f.show * f.face * FACING[f.kind], s * f.show, 1)
        const lit = f.kind === 'firefly' ? 0.25 + 0.75 * Math.max(0, Math.sin(t * 1.4 + f.phase * 2)) : 0
        f.beast.step(dt, { up: 1, lit }, calm)
        f.glow?.lit(lit)
      }
      if (!open || calm) return
      // Glitter, out along the leaves and back.
      glint -= dt
      if (glint > 0) return
      glint = 0.22 + Math.random() * 0.35
      const p = along(Math.random() * eased)
      ripple(p.x + (Math.random() - 0.5) * 70 * p.s, p.y + (Math.random() - 0.5) * 12 * p.s, 0.16 + 0.12 * Math.random())
    },
    setLamp(c) {
      for (const f of flyers) f.glow?.color.set(c)
    },
    dispose() {
      for (const l of leaves) l.pad.dispose()
      for (const f of flyers) f.beast.dispose()
    },
  }
}
