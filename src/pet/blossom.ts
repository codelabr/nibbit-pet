import * as THREE from 'three'
import { BRANCH_FLOWERS } from './paint/festive.ts'
import { buildLotus, type Drawing, type LotusMesh, type LotusPaints } from './lotus.ts'

/**
 * Tết in the corner (UX §9, "Tết âm lịch"; plan M2-13): a blossoming branch
 * reaching in from the left edge of the screen, a petal let go now and then,
 * and the frog sitting with a lucky-money envelope held to its belly until
 * the pond is opened.
 *
 * Shapes from Appendix A ("New year"), painted in `paint/festive.ts`. Greys have
 * no pink and no yellow, so a peach branch and an apricot branch are one drawing: five
 * round petals on bare dark wood, for the north of Vietnam, the south, China
 * and Korea alike. And there is no red: the envelope is known by its shape —
 * the flap, the round seal and the flower printed on it.
 */

/** A petal on its own, falling or fallen. */
export const drawPetal = (variant = 0): Drawing => ({ anchor: [0, 0], art: { head: [{ name: 'petal', variant, x: 0, y: 0 }] } })

/** The branch, its base at (-66, -50) — which is where the screen's edge goes. */
export const drawBranch = (): Drawing => ({ anchor: [-66, -50], art: { head: [{ name: 'branch', variant: 0, x: 0, y: 0 }] } })

/** The envelope, shut or torn open, centred on (0, 0). Held in the frog's hands, in the frog's own units: seen about this big. */
export const drawEnvelope = (opened = false): Drawing => ({
  anchor: [0, 0],
  art: { head: [{ name: 'envelope', variant: opened ? 1 : 0, x: 0, y: 0, seen: 1.4 }] },
})

// ── Drawn ───────────────────────────────────────────────────────────────────

/** How big the branch is drawn, px a unit: about 180px from the screen's edge to its tip. */
export const BRANCH_PX = 1.6
/** How high its base comes in from the left edge, above the ground. */
export const BRANCH_Y = 210

interface Petal {
  mesh: LotusMesh
  x: number
  y: number
  vx: number
  vy: number
  spin: number
  age: number
  phase: number
  /** Seconds on the ground; null while falling. */
  down: number | null
}

export interface Blossom {
  root: THREE.Group
  setShown: (on: boolean) => void
  /** The wind's lean at the branch, for its sway and the petals' drift. */
  step: (dt: number, wind: number) => void
  dispose: () => void
}

/**
 * The branch and its petals. A petal leaves now and then — every half a
 * minute to a minute and a half, which is rare on purpose: the corner is
 * quiet in working hours (UX §9) — and flutters down, drifting with the
 * corner's breeze, to the ground, where it is gone.
 */
export function createBlossom(paints: LotusPaints, calm: boolean): Blossom {
  const root = new THREE.Group()
  root.visible = false
  const branch = buildLotus(drawBranch(), paints, BRANCH_PX)
  // Its anchor is the base: put that on the screen's edge.
  branch.root.position.set(-branch.head.position.x, -branch.head.position.y, 0)
  const pivot = new THREE.Group()
  pivot.add(branch.root)
  pivot.position.set(0, BRANCH_Y, -40)
  root.add(pivot)
  const petals: Petal[] = []
  let nextIn = 6
  let sway = 0
  let swayV = 0

  function drop() {
    const [x, y] = BRANCH_FLOWERS[Math.floor(Math.random() * BRANCH_FLOWERS.length)]
    const mesh = buildLotus(drawPetal(Math.random() < 0.5 ? 0 : 1), paints, BRANCH_PX)
    root.add(mesh.root)
    petals.push({
      mesh,
      x: (x + 66) * BRANCH_PX,
      y: BRANCH_Y - (y + 50) * BRANCH_PX,
      vx: 0,
      vy: 0,
      spin: Math.random() * Math.PI,
      age: 0,
      phase: Math.random() * Math.PI * 2,
      down: null,
    })
  }
  const remove = (p: Petal) => {
    p.mesh.root.removeFromParent()
    p.mesh.dispose()
  }

  return {
    root,
    setShown(on) {
      root.visible = on
      if (!on) {
        for (const p of petals) remove(p)
        petals.length = 0
      }
    },
    step(dt, wind) {
      if (!root.visible) return
      if (!calm) {
        // A branch held at one end: a slow spring, the wind its rest angle.
        const target = -wind * 0.6
        swayV += (14 * (target - sway) - 2.2 * swayV) * dt
        sway += swayV * dt
        pivot.rotation.z = sway
        nextIn -= dt
        if (nextIn <= 0 && petals.length < 3) {
          drop()
          nextIn = 30 + Math.random() * 60
        }
      }
      for (let i = petals.length - 1; i >= 0; i -= 1) {
        const p = petals[i]
        p.age += dt
        if (p.down === null) {
          // Falling as a leaf falls: slowly, side to side, with the breeze.
          p.vy = -22
          p.vx = 14 + 260 * wind + 18 * Math.sin(p.age * 2.3 + p.phase)
          p.x += p.vx * dt
          p.y += p.vy * dt
          p.spin += dt * 1.7
          if (p.y <= 2) {
            p.y = 2
            p.down = 0
          }
        } else {
          // On the ground it lies a moment, then shrinks away.
          p.down += dt
          const left = Math.min(1, Math.max(0, 1 - (p.down - 1.5) / 1.5))
          p.mesh.root.scale.setScalar(left)
          if (left <= 0.02) {
            remove(p)
            petals.splice(i, 1)
            continue
          }
        }
        p.mesh.root.position.set(p.x, p.y, -39)
        p.mesh.root.rotation.z = Math.sin(p.spin) * 0.9
      }
    },
    dispose() {
      for (const p of petals) remove(p)
      branch.dispose()
      root.removeFromParent()
    },
  }
}

/**
 * The envelope in the frog's hands, in the frog's own units (1 is its
 * height): held to its belly the way `cast-frog-envelope` holds it. Flattened
 * in depth, so its paint order does not reach back through the frog.
 */
export function buildEnvelope(paints: LotusPaints, opened = false): LotusMesh {
  const mesh = buildLotus(drawEnvelope(opened), paints, 1.6 / 100)
  mesh.root.position.set(-mesh.head.position.x, 0.33 - mesh.head.position.y, 0.47)
  mesh.root.scale.z = 0.05
  return mesh
}
