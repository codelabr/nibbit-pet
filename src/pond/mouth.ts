import type { LotusPaints } from '../pet/lotus'
import * as THREE from 'three'
import { drawBank } from './bankArt'
import { type BankMesh, buildStanding } from './bankMesh'
import { sizeAt } from './depth'
import type { PondColors } from './palette'

/**
 * The river mouth (UX "Mở ao khi còn vé"): where the pond runs out into the
 * river, at the right edge just under the far bank. With a ticket it is open —
 * the reeds either side stand apart and the water between them glints — and a
 * click there starts Leaf Hop. Without one the reeds close over it. Hovering
 * it shows the record pole's line, if there is a record.
 */

/** Across the screen, and below the horizon as a share of the water. */
const AT = { x: 0.865, depth: 0.07 }
/** How big its reeds are, that far off. */
const S = 1.2 * sizeAt(AT.depth)
/** And how tall they stand: no taller than reeds are beside the trees over there. */
const TALL = 0.6 * S
/** Half the gap between the reeds, closed and open, px. */
const SHUT = 15 * S
const OPEN = 100 * S

export interface Mouth {
  root: THREE.Group
  readonly open: boolean
  setOpen: (on: boolean) => void
  /** The middle of the opening, world px. */
  centre: () => { x: number; y: number }
  hit: (x: number, y: number) => boolean
  layout: (width: number, horizon: number) => void
  /** Glints on the water while it is open. */
  step: (dt: number, ripple: (x: number, y: number, s: number) => void) => void
  setShown: (on: boolean) => void
  setColors: (c: PondColors) => void
  dispose: () => void
}

export function createMouth(paints: LotusPaints, colors: PondColors, calm: boolean): Mouth {
  const root = new THREE.Group()
  // The river itself: a pale channel from the gap to the horizon, there only
  // while the mouth is open. Without it the reeds part on nothing.
  const channelMat = new THREE.MeshBasicMaterial({ color: colors.skyLow, transparent: true, opacity: 0, depthWrite: false })
  const channelGeo = new THREE.BufferGeometry()
  channelGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3))
  channelGeo.setIndex([0, 1, 2, 0, 2, 3])
  const channel = new THREE.Mesh(channelGeo, channelMat)
  root.add(channel)
  let horizonY = 0
  const reeds: BankMesh[] = [0, 1].map(() => {
    const m = buildStanding(drawBank('reeds', 1), paints, 1.25, 1.25 * TALL)
    root.add(m.root)
    return m
  })
  let open = false
  let gap = SHUT
  let x = 0
  let y = 0
  let glint = 1

  function place() {
    // Wide at the reeds, narrowing to a thread at the far bank.
    const pos = channelGeo.getAttribute('position') as THREE.BufferAttribute
    const w = gap * 0.75
    pos.setXYZ(0, x - w, y + 2, -795)
    pos.setXYZ(1, x + w, y + 2, -795)
    pos.setXYZ(2, x + 2, horizonY, -795)
    pos.setXYZ(3, x - 2, horizonY, -795)
    pos.needsUpdate = true
    channelMat.opacity = 0.55 * Math.max(0, (gap - SHUT) / (OPEN - SHUT))
    reeds[0].root.position.set(x - gap, y, -790)
    reeds[1].root.position.set(x + gap, y, -790)
    reeds[1].root.scale.set(-TALL, TALL, 1)
    reeds[0].root.scale.set(TALL, TALL, 1)
  }

  return {
    root,
    get open() {
      return open
    },
    setOpen(on) {
      open = on
      if (calm) gap = on ? OPEN : SHUT
      place()
    },
    centre: () => ({ x, y }),
    hit: (px, py) => root.visible && Math.abs(px - x) < OPEN + 30 && py > y - 30 && py < y + 70,
    layout(width, horizon) {
      x = width * AT.x
      y = horizon - horizon * AT.depth
      horizonY = horizon
      place()
    },
    step(dt, ripple) {
      const want = open ? OPEN : SHUT
      if (gap !== want) {
        gap += (want - gap) * Math.min(1, dt * 2.5)
        if (Math.abs(gap - want) < 0.3) gap = want
        place()
      }
      if (!open || calm || !root.visible) return
      glint -= dt
      if (glint <= 0) {
        glint = 0.7 + Math.random() * 1.1
        ripple(x + (Math.random() - 0.5) * gap * 1.2, y - 2 - Math.random() * 8, 0.4)
      }
    },
    setShown(on) {
      root.visible = on
    },
    setColors(c) {
      channelMat.color.set(c.skyLow)
    },
    dispose() {
      channelGeo.dispose()
      channelMat.dispose()
      for (const r of reeds) r.dispose()
    },
  }
}
