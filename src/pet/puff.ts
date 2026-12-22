import * as THREE from 'three'

/**
 * Cartoon gas: a few soft clouds that bloom, drift and thin out.
 *
 * Drawn in the pet's own scene, so like everything else there it is measured in
 * CSS pixels. Each cloud is two meshes — a filled disc and a ring around it —
 * because a filled blob alone reads as a smudge next to a frog that has a hard
 * outline. Matching the outline is what makes it belong to the same drawing.
 *
 * The pool is fixed and reused. A burst allocating geometry would hitch the
 * frame it happens on, which is the one frame anybody is looking at.
 */

const POOL = 10

/** Where a cloud is in its life, and what it looked like getting there. */
interface Cloud {
  disc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>
  x: number
  y: number
  vx: number
  vy: number
  size: number
  grow: number
  age: number
  life: number
}

export interface PuffCloud {
  root: THREE.Group
  /** Let gas out at (x, y). `side` is -1 for leftwards, +1 for rightwards. */
  burst: (x: number, y: number, side: -1 | 1, count: number) => void
  step: (dt: number) => void
  /** True while anything is still on screen, so the loop knows to keep drawing. */
  busy: () => boolean
  setColors: (fill: string, line: string) => void
  dispose: () => void
}

const rand = (low: number, high: number) => low + Math.random() * (high - low)

export function buildPuffs(fill: string, line: string): PuffCloud {
  const root = new THREE.Group()
  const discGeom = new THREE.CircleGeometry(1, 20)
  const ringGeom = new THREE.RingGeometry(0.86, 1, 22)
  const clouds: Cloud[] = []

  for (let i = 0; i < POOL; i += 1) {
    const disc = new THREE.Mesh(
      discGeom,
      new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }),
    )
    const ring = new THREE.Mesh(
      ringGeom,
      new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }),
    )
    // Behind the frog. Gas leaving an animal goes away from the viewer, and
    // more to the point the animal is the thing worth looking at.
    disc.renderOrder = -12
    ring.renderOrder = -11
    disc.visible = false
    ring.visible = false
    disc.frustumCulled = false
    ring.frustumCulled = false
    root.add(disc, ring)
    clouds.push({ disc, ring, x: 0, y: 0, vx: 0, vy: 0, size: 1, grow: 0, age: 0, life: 0 })
  }

  const setColors = (nextFill: string, nextLine: string) => {
    for (const cloud of clouds) {
      cloud.disc.material.color.setStyle(nextFill)
      cloud.ring.material.color.setStyle(nextLine)
    }
  }
  setColors(fill, line)

  let alive = 0

  const burst: PuffCloud['burst'] = (x, y, side, count) => {
    let made = 0
    for (const cloud of clouds) {
      if (made >= count) break
      if (cloud.age < cloud.life) continue
      made += 1
      alive += 1
      cloud.x = x + rand(-5, 5)
      cloud.y = y + rand(-3, 6)
      // Out and away, with a rise: gas is lighter than the room it is in.
      cloud.vx = side * rand(26, 74)
      cloud.vy = rand(10, 42)
      cloud.size = rand(5, 10)
      cloud.grow = rand(26, 46)
      cloud.age = 0
      // Staggered lifetimes, so the cloud thins out raggedly instead of
      // vanishing all at once like a light going off.
      cloud.life = rand(0.85, 1.45)
    }
  }

  const step = (dt: number) => {
    if (alive === 0) return
    alive = 0
    for (const cloud of clouds) {
      if (cloud.age >= cloud.life) {
        cloud.disc.visible = false
        cloud.ring.visible = false
        continue
      }
      alive += 1
      cloud.age += dt
      const through = Math.min(1, cloud.age / cloud.life)

      // Drag, so it shoots out and then loiters — gas does not travel in a
      // straight line at constant speed, and a puff that does looks fired.
      const drag = Math.exp(-2.4 * dt)
      cloud.vx *= drag
      cloud.vy = cloud.vy * drag + 26 * dt
      cloud.x += cloud.vx * dt
      cloud.y += cloud.vy * dt

      const size = cloud.size + cloud.grow * through
      // Up fast, down slow: it arrives as a pop and leaves as a haze.
      const fade = through < 0.16 ? through / 0.16 : 1 - (through - 0.16) / 0.84

      cloud.disc.visible = true
      cloud.ring.visible = true
      cloud.disc.position.set(cloud.x, cloud.y, 0)
      cloud.ring.position.set(cloud.x, cloud.y, 0)
      cloud.disc.scale.setScalar(size)
      cloud.ring.scale.setScalar(size)
      cloud.disc.material.opacity = 0.38 * fade
      cloud.ring.material.opacity = 0.5 * fade
    }
  }

  return {
    root,
    burst,
    step,
    busy: () => alive > 0,
    setColors,
    dispose() {
      discGeom.dispose()
      ringGeom.dispose()
      for (const cloud of clouds) {
        cloud.disc.material.dispose()
        cloud.ring.material.dispose()
      }
    },
  }
}
