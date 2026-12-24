import * as THREE from 'three'
import { buildEnvelope } from '../pet/blossom'
import { GROUND_PX } from '../pet/geometry'
import type { LotusMesh, LotusPaints } from '../pet/lotus'
import { buildFrog, LID_PARKED, type FrogRig, type PetColors } from '../pet/model'
import { buildPad, type LilyPad, PAD_INSET, PAD_R, PAD_RY, PAD_Y } from '../pet/pad'
import { plant, PoseSpring } from '../pet/poses'
import { type CroakPlan, planCroak } from '../pet/croak'
import { type DipPhase, dipAt, OUT } from './dip'
import { Rock, type Sea } from './rock'
import type { Solid } from './skip'

/**
 * The frog at home, in the big pond: always at the bottom right, wherever its
 * leaf was dragged to on the desktop (24/12/2026). The pond is laid out round
 * that corner; the desktop's leaf is only where it opens from and closes to,
 * so it still looks like that leaf growing into a pond. It sits, breathes,
 * blinks, and watches — the pointer, or whatever the pond is showing — and
 * holds the lunar new year's envelope out while there is one to give.
 *
 * Clicked, it leaps into the water and comes back up (`dip.ts`); it is not
 * picked up in here. Not the whole pet (`pet.ts`): the corner's chores,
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
  /** Where the desktop's leaf is, CSS px from the top-left: the reveal grows from here. `moved` if that is not this one. */
  opensFrom: () => { x: number; y: number; moved: boolean }
  /** The frog's head, for the speech bubble (the bubble's own `Anchor`). */
  anchor: () => { x: number; y: number; feet: number; flying: boolean }
  /** Look at a world point, or null to look ahead. */
  look: (at: { x: number; y: number } | null) => void
  holdEnvelope: (on: boolean) => void
  /** The leaf, for a stone to land on. */
  solids: () => Solid[]
  /** Something is coming at it, low and quick: up, and down again when it has gone by. */
  hop: () => void
  /** Clicked: it starts, and dives. False while it cannot. */
  poke: () => boolean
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

/** What its dive does to the water and to the ear. */
export interface HomeDrive {
  ripple: (x: number, y: number, strength: number) => void
  plop: (strength: number) => void
  croak: (plan: CroakPlan) => void
}

export function createHome(colors: PetColors, paints: LotusPaints, size: number, calm: boolean, drive: HomeDrive): Home {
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

  // The water over it when it is in it: only in the depth buffer, after the
  // pond and before the frog, as on the river (`hopview.ts`). The frog has to
  // go after everything see-through for that, but only then.
  const under = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true }))
  under.renderOrder = 1
  under.visible = false
  root.add(under)
  const parts: { o: THREE.Object3D; m: THREE.Material; clear: boolean }[] = []
  rig.root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined
    if (m) parts.push({ o, m, clear: m.transparent })
  })
  function wet(on: boolean) {
    under.visible = on
    for (const { o, m, clear } of parts) {
      o.renderOrder = on ? (clear ? 3 : 2) : 0
      m.transparent = on || clear
    }
  }

  // What it throws up going in and coming out: a handful of drops, one of
  // which is always the first to land.
  const spray = { geometry: new THREE.SphereGeometry(1, 10, 8), material: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85 }) }
  const drops = Array.from({ length: 12 }, () => {
    const mesh = new THREE.Mesh(spray.geometry, spray.material)
    mesh.visible = false
    mesh.renderOrder = 4
    root.add(mesh)
    return { mesh, vx: 0, vy: 0, floor: 0 }
  })
  const tint = (c: PetColors) => spray.material.color.set(c.eye).lerp(new THREE.Color(c.water), 0.35)
  tint(colors)
  function throwUp(x: number, y: number, hard: number, lean: number) {
    if (calm) return
    for (const d of drops) {
      const out = Math.random() * 2 - 1
      d.mesh.position.set(x + out * size * 0.24, y, size * 2.5)
      d.mesh.scale.setScalar(size * (0.012 + 0.024 * Math.random()))
      d.vx = size * hard * (out * 1.5 + lean)
      d.vy = size * hard * (1.6 + 2.6 * Math.random()) * (1 - 0.45 * Math.abs(out))
      d.floor = y
      d.mesh.visible = true
    }
  }
  function fall(dt: number) {
    for (const d of drops) {
      if (!d.mesh.visible) continue
      d.vy -= size * 13 * dt
      d.mesh.position.x += d.vx * dt
      d.mesh.position.y += d.vy * dt
      if (d.mesh.position.y < d.floor) d.mesh.visible = false
    }
  }

  let height = 1
  let wide = 1
  /** How long it has been diving, seconds; -1: it is not. */
  let dip = -1
  let phase: DipPhase = 'done'
  let croak: CroakPlan | null = null
  let ringIn = 0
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

  /** The side of its leaf it dives off: where the pond is. */
  const side = () => (pad.x > wide / 2 ? -1 : 1)
  /** Where it goes in: past the edge of the leaf by most of itself. */
  const beside = () => ({ x: pad.x + side() * (PAD_R + size * 0.7), y: pad.surfaceY() - 14 })
  /** The middle of it, which it turns about in the air, in frogs. */
  const MIDDLE = 0.42

  function endDip() {
    if (dip < 0) return
    dip = -1
    phase = 'done'
    wet(false)
    pad.setLoad(true)
    limbs.set(holding ? 'hold' : 'sit')
    rig.setGape(0)
    rig.throat.scale.setScalar(1)
    rig.turn.rotation.set(0, 0, 0)
    rig.shadow.visible = true
  }

  /** Something new begins: a pose for it, and what is heard and seen of it. */
  function turnTo(next: DipPhase) {
    phase = next
    const at = beside()
    const way = side()
    if (next === 'peep' || next === 'gather' || next === 'climb') at.x = pad.x + (at.x - pad.x) * OUT
    if (next === 'leap') {
      limbs.set('leap')
      pad.setLoad(false)
      pad.kick(420)
    } else if (next === 'under') {
      wet(true)
      drive.ripple(at.x, at.y, 1.5)
      drive.plop(1.3)
      throwUp(at.x, at.y, 1, way * 0.5)
      ringIn = 0.22
    } else if (next === 'peep') {
      // Its arms are under the water, along its sides.
      limbs.set('kick')
      drive.ripple(at.x, at.y, 0.45)
      drive.plop(0.35)
      ringIn = 0.7
    } else if (next === 'climb') {
      limbs.set('leap')
      drive.ripple(at.x, at.y, 1)
      drive.plop(0.6)
      throwUp(at.x, at.y, 0.7, -way * 0.7)
    } else if (next === 'shake') {
      wet(false)
      limbs.set('sit')
      pad.setLoad(true)
      pad.splash(0.8)
    }
  }

  /** Puts the frog where its dive has got to. */
  function dive(dt: number, s: number) {
    dip += dt
    const d = dipAt(dip)
    if (d.phase !== phase) {
      if (d.phase === 'done') return endDip()
      turnTo(d.phase)
    }
    // Its legs come in under it before it is down.
    if (d.phase === 'climb' && d.u > 0.5) limbs.set('touchdown')
    const at = beside()
    const way = side()
    const base = pad.surfaceY() + (at.y - pad.surfaceY()) * Math.min(1, d.over)
    const x = pad.x + (at.x - pad.x) * d.over
    // Afloat, it goes with the water.
    const bob = d.phase === 'peep' ? Math.sin(s * 3.1) * 1.6 : 0
    // Pitched about its middle, not about its feet.
    const lean = -way * d.tip
    rig.root.position.set(x + Math.sin(lean) * MIDDLE * size, base + (d.up + (1 - Math.cos(lean)) * MIDDLE) * size + bob, 0)
    // The water off its head.
    const shake = d.phase === 'shake' ? Math.sin((d.u - 0.45) * 44) * 0.3 * Math.max(0, Math.min(1, (d.u - 0.45) * 12)) * (1 - d.u) ** 0.8 : 0
    rig.turn.rotation.set(0, way * d.face * 0.95 + shake, lean + (d.over ? 0 : pad.roll() * 1.3))
    rig.shadow.visible = d.over === 0
    under.position.set(x, at.y - size * 1.5, size * 2)
    under.scale.set(size * 3, size * 3, 1)
    const swell = croak && dip < croak.duration + 0.05 ? Math.sin((Math.PI * dip) / (croak.duration + 0.05)) * croak.swell : 0
    rig.throat.scale.setScalar(1 + 0.6 * swell)
    // A gasp when it is touched; and up again, it laughs.
    const gasp = d.phase === 'start' && !croak ? 0.7 * Math.sin(Math.PI * Math.min(1, d.u * 1.2)) : 0
    const laugh = d.phase === 'peep' ? 0.75 * Math.max(0, Math.min(1, 9 * (d.u - 0.5), 9 * (0.96 - d.u))) : 0
    rig.setGape(Math.max(gasp, laugh))
    if (d.phase === 'under' || d.phase === 'peep') {
      ringIn -= dt
      if (ringIn <= 0) {
        // Where it is, down there, and round it once it is up.
        ringIn = d.phase === 'under' ? 0.3 : 0.75
        drive.ripple(x, at.y, d.phase === 'under' ? 0.45 : 0.35)
      }
    }
    return d
  }

  function layout(width: number, h: number) {
    height = h
    wide = width
    pad.setAt(Math.max(PAD_R + 4, width - PAD_INSET), 0)
  }

  function opensFrom() {
    const want = padSpot() ?? { x: pad.x, y: pad.y }
    const top = Math.max(0, height - GROUND_PX - size * 1.12 - PAD_Y - 100)
    // Held on the screen as the desktop holds it.
    const x = Math.min(Math.max(want.x, PAD_R + 4), Math.max(PAD_R + 4, wide - PAD_R - 4))
    const up = Math.min(Math.max(want.y, 0), top) - pad.y
    return { x, y: height - GROUND_PX - pad.surfaceY() - up, moved: Math.hypot(x - pad.x, up) > size / 2 }
  }

  return {
    root,
    pad,
    opensFrom,
    anchor: () => {
      const feet = height - GROUND_PX - pad.surfaceY()
      return { x: pad.x, y: feet - size * 1.05, feet, flying: false }
    },
    look(at) {
      lookAt = at
    },
    holdEnvelope(on) {
      endDip()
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
      if (calm || holding || air >= 0 || dip >= 0) return
      air = 0
      pad.setLoad(false)
      pad.kick(520)
      window.clearTimeout(cheerTimer)
      limbs.set('leap')
    },
    poke() {
      if (holding || air >= 0 || dip >= 0) return false
      window.clearTimeout(cheerTimer)
      croak = Math.random() < 0.6 || calm ? planCroak() : null
      if (croak) drive.croak(croak)
      dip = 0
      phase = 'start'
      return true
    },
    cheer() {
      if (holding || air >= 0 || dip >= 0) return
      window.clearTimeout(cheerTimer)
      limbs.set('cheer')
      cheerTimer = window.setTimeout(() => limbs.set(holding ? 'hold' : 'sit'), 1300)
    },
    setShown(on) {
      endDip()
      root.visible = on
    },
    hit(x, y) {
      const fy = pad.surfaceY()
      if (dip >= 0) return null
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
      fall(dt)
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
      let crouch = 0
      if (dip >= 0 && calm) {
        // It only says something: nothing leaps where nothing is to move.
        dip += dt
        const u = Math.min(1, dip / 0.6)
        rig.throat.scale.setScalar(1 + 0.45 * Math.sin(Math.PI * u))
        if (u >= 1) endDip()
      } else if (dip >= 0) {
        const d = dive(dt, s)
        crouch = d?.squash ?? 0
        // The feet that touch the leaf stay on it, and the rest comes down onto them.
        if (d && (d.phase === 'shake' || (d.phase === 'climb' && d.over < 0.7))) plant(limbs.now, () => -d.up / (1 - crouch))
      }
      rig.applyPose(limbs.now)
      if (dip < 0 || calm) {
        rig.root.position.set(pad.x, pad.surfaceY() + up, 0)
        rig.turn.rotation.z = pad.roll() * 1.3
      }
      // Breath: slow, and nothing at all with reduced motion asked for.
      const breath = calm ? 0 : Math.sin(s * 2.1) * 0.018
      rig.body.scale.set(1 - breath * 0.5 + crouch * 0.6, 1 + breath - crouch, 1 - breath * 0.5 + crouch * 0.6)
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
      // In a leap it looks where it is going, not over its shoulder.
      const busy = dip >= 0 && !calm && phase !== 'peep' && phase !== 'done'
      if (lookAt && !busy) {
        const dx = lookAt.x - pad.x
        const dy = lookAt.y - (pad.surfaceY() + size * 0.7)
        wantYaw = Math.max(-0.75, Math.min(0.75, dx / 500))
        wantPitch = Math.max(-0.3, Math.min(0.3, -dy / 900))
      }
      const k = Math.min(1, dt * (busy ? 14 : 6))
      yaw += (wantYaw - yaw) * k
      pitch += (wantPitch - pitch) * k
      rig.head.rotation.y = yaw
      rig.head.rotation.x = pitch
      rig.setView(yaw * 0.5 + (dip >= 0 ? rig.turn.rotation.y : 0))
      rig.shadow.position.y = 0.004
    },
    setColors(c) {
      rig.setColors(c)
      pad.setColors({ water: c.water })
      tint(c)
    },
    dispose() {
      rig.dispose()
      pad.dispose()
      envelope.dispose()
      spray.geometry.dispose()
      spray.material.dispose()
      under.geometry.dispose()
      under.material.dispose()
    },
  }
}
