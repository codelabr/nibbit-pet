import * as THREE from 'three'
import { buildEnvelope } from '../pet/blossom'
import { GROUND_PX } from '../pet/geometry'
import type { LotusMesh, LotusPaints } from '../pet/lotus'
import { buildFrog, LID_PARKED, type FrogRig, type PetColors } from '../pet/model'
import { buildPad, type LilyPad, PAD_INSET, PAD_R, PAD_RY, PAD_Y } from '../pet/pad'
import { PoseSpring } from '../pet/poses'
import { Rock, type Sea } from './rock'
import type { Solid } from './skip'

/**
 * The frog at home, in the big pond: the same leaf in the same place as on
 * the desktop, so opening the pond looks like the pond growing out from under
 * it rather than the frog being taken somewhere else. It sits, breathes,
 * blinks, and watches — the pointer, or whatever the pond is showing — and
 * holds the lunar new year's envelope out while there is one to give.
 *
 * Not the whole pet (`pet.ts`): nothing here hops, and the corner's chores,
 * guests and physics have no business in a window that is closed in a minute.
 */

/** The leaf's spot as the desktop pet keeps it (`pet.ts`, `PAD_KEY`). */
const PAD_KEY = 'nib-pet-pad'

function padSpot(): { x: number; y: number } | null {
  try {
    const raw = localStorage.getItem(PAD_KEY)
    if (!raw) return null
    const at = JSON.parse(raw) as { x?: unknown; y?: unknown }
    return typeof at.x === 'number' && typeof at.y === 'number' ? { x: at.x, y: at.y } : null
  } catch {
    return null
  }
}

export interface Home {
  root: THREE.Group
  pad: LilyPad
  /** Where the leaf's middle is on screen, CSS px from the top-left: the reveal grows from here. */
  centre: () => { x: number; y: number }
  /** The frog's head, for the speech bubble (the bubble's own `Anchor`). */
  anchor: () => { x: number; y: number; feet: number; flying: boolean }
  /** Look at a world point, or null to look ahead. */
  look: (at: { x: number; y: number } | null) => void
  holdEnvelope: (on: boolean) => void
  /** The leaf, for a stone to land on. */
  solids: () => Solid[]
  /** Something is coming at it, low and quick: up, and down again when it has gone by. */
  hop: () => void
  /** Claps: a new stone-skipping record. */
  cheer: () => void
  /** Hidden while Leaf Hop has the frog. */
  setShown: (on: boolean) => void
  hit: (x: number, y: number) => 'frog' | 'envelope' | null
  layout: (width: number, height: number) => void
  step: (dt: number, now: number, sea: Sea) => void
  setColors: (colors: PetColors) => void
  dispose: () => void
}

export function createHome(colors: PetColors, paints: LotusPaints, size: number, calm: boolean): Home {
  const root = new THREE.Group()
  const pad = buildPad({ water: colors.water }, paints.album, calm)
  pad.setShown(true)
  root.add(pad.root)
  const rig: FrogRig = buildFrog(colors)
  rig.root.scale.setScalar(size)
  root.add(rig.root)
  const limbs = new PoseSpring('sit')
  const rock = new Rock()
  const envelope: LotusMesh = buildEnvelope(paints)
  envelope.root.visible = false
  rig.body.add(envelope.root)
  pad.setLoad(true)

  let height = 1
  let lookAt: { x: number; y: number } | null = null
  let yaw = 0
  let pitch = 0
  let blinkIn = 2 + Math.random() * 3
  let blink = 0
  let holding = false
  let cheerTimer = 0
  /** How far it is through its hop, seconds; -1: it is sitting. */
  let air = -1
  const HOP = { s: 0.62, high: 74 }

  function layout(width: number, h: number) {
    height = h
    const want = padSpot() ?? { x: width - PAD_INSET, y: 0 }
    const top = Math.max(0, h - GROUND_PX - size * 1.12 - PAD_Y - 100)
    pad.setAt(Math.min(Math.max(want.x, PAD_R + 4), Math.max(PAD_R + 4, width - PAD_R - 4)), Math.min(Math.max(want.y, 0), top))
  }

  return {
    root,
    pad,
    centre: () => ({ x: pad.x, y: height - GROUND_PX - pad.surfaceY() }),
    anchor: () => {
      const feet = height - GROUND_PX - pad.surfaceY()
      return { x: pad.x, y: feet - size * 1.05, feet, flying: false }
    },
    look(at) {
      lookAt = at
    },
    holdEnvelope(on) {
      holding = on
      envelope.root.visible = on
      limbs.set(on ? 'hold' : 'sit')
    },
    solids: () => [
      {
        id: pad,
        x: pad.x,
        y: pad.surfaceY(),
        rx: PAD_R * 0.96,
        ry: PAD_RY * 0.96,
        top: 3,
        kind: 'leaf',
        sound: 'leaf',
        keep: 0.6,
        hit: ({ hard }) => pad.splash(0.3 + 0.7 * hard),
      },
    ],
    hop() {
      if (calm || holding || air >= 0) return
      air = 0
      pad.setLoad(false)
      pad.kick(520)
      window.clearTimeout(cheerTimer)
      limbs.set('leap')
    },
    cheer() {
      if (holding || air >= 0) return
      window.clearTimeout(cheerTimer)
      limbs.set('cheer')
      cheerTimer = window.setTimeout(() => limbs.set(holding ? 'hold' : 'sit'), 1300)
    },
    setShown(on) {
      root.visible = on
    },
    hit(x, y) {
      const fy = pad.surfaceY()
      if (Math.abs(x - pad.x) < size * 0.6 && y > fy && y < fy + size * 1.1) return holding ? 'envelope' : 'frog'
      return null
    },
    layout,
    step(dt, now, sea) {
      if (!calm) {
        rock.step(dt, sea, pad.x, pad.y + PAD_Y, PAD_R, PAD_RY / PAD_R, 1)
        // It is a big leaf with a frog on it.
        pad.ride(rock.lift * 0.7, rock.across * 0.7, rock.along * 0.7)
      }
      pad.step(dt, now)
      limbs.step(dt)
      rig.applyPose(limbs.now)
      const s = now / 1000
      let up = 0
      if (air >= 0) {
        air += dt
        const u = air / HOP.s
        up = u < 1 ? 4 * u * (1 - u) * HOP.high : 0
        if (u >= 1) {
          air = -1
          pad.setLoad(true)
          pad.splash(0.7)
          limbs.set('sit')
        }
      }
      rig.root.position.set(pad.x, pad.surfaceY() + up, 0)
      rig.turn.rotation.z = pad.roll() * 1.3
      // Breath: slow, and nothing at all with reduced motion asked for.
      const breath = calm ? 0 : Math.sin(s * 2.1) * 0.018
      rig.body.scale.set(1 - breath * 0.5, 1 + breath, 1 - breath * 0.5)
      // Blink now and then, quickly.
      blinkIn -= dt
      if (blinkIn <= 0) {
        blink = 1
        blinkIn = 2.5 + Math.random() * 4
      }
      blink = Math.max(0, blink - dt * 7)
      const shut = blink > 0 ? Math.sin(blink * Math.PI) : 0
      for (const hinge of rig.lids) {
        hinge.rotation.x = (shut - 0.5) * Math.PI
        hinge.scale.setScalar(LID_PARKED + (1 - LID_PARKED) * Math.min(1, shut * 3))
      }
      for (const pupil of rig.pupils) pupil.visible = shut < 0.97
      // The head turns to what it is watching, about as far as a neck lets it.
      let wantYaw = 0
      let wantPitch = 0
      if (lookAt) {
        const dx = lookAt.x - pad.x
        const dy = lookAt.y - (pad.surfaceY() + size * 0.7)
        wantYaw = Math.max(-0.75, Math.min(0.75, dx / 500))
        wantPitch = Math.max(-0.3, Math.min(0.3, -dy / 900))
      }
      const k = Math.min(1, dt * 6)
      yaw += (wantYaw - yaw) * k
      pitch += (wantPitch - pitch) * k
      rig.head.rotation.y = yaw
      rig.head.rotation.x = pitch
      rig.setView(yaw * 0.5)
      rig.shadow.position.y = 0.004
    },
    setColors(c) {
      rig.setColors(c)
      pad.setColors({ water: c.water })
    },
    dispose() {
      rig.dispose()
      pad.dispose()
      envelope.dispose()
    },
  }
}
