import * as THREE from 'three'

/**
 * The water round the foot of a stem.
 *
 * It was one drawn ellipse, part of the plant, and it gave the pond away: a
 * stem swaying in a ring that never changed looks like a peg in a washer.
 * Water answers what moves in it. So there is a rim that clings to the stem
 * and goes where it goes, and every few pixels the stem travels it sheds a
 * ring, which stays where it was shed, spreads, and is gone in a few seconds.
 * Rings come from the movement and not from a clock: a stem at the end of its
 * swing makes none, and one brushed by the pointer makes several.
 */

/** How far a foot travels between one ring and the next, px. */
const EVERY = 2.4
/** Never two rings closer than this, seconds: a shaken plant is not a drum. */
const GAP = 0.45
const LIFE = 3
/** At once, besides the rim. The oldest gives way. */
const MOST = 5
/** The rim's size, and how far a ring spreads from it, px. */
const RIM = 4.6
const REACH = 9.5
/** How flat a ring lies: the same as the drawing's. */
const FLAT = 0.26
/** How far a crest runs out to either side, px: water has no edge to draw. */
const LINE = 1.15

export interface Ring {
  /** Its middle, across from the plant's root, px. */
  x: number
  r: number
  alpha: number
  /** Turns its unevenness, so that no two rings are the same shape. */
  spin: number
}

/** Which rings there are. Pure: no scene, no clock of its own. */
export class Wake {
  private live: { x: number; age: number; spin: number; peak: number }[] = []
  private last: { x: number; stir: number } | null = null
  private travel = 0
  private since = GAP
  private spin: number

  constructor(jitter: number) {
    this.spin = jitter * 6.28
    // Out of step with its neighbours from the first ring on.
    this.travel = jitter * EVERY
  }

  /** The foot is at `x`; `stir` is how far the rest of the plant has swung, px, which shakes it. */
  step(dt: number, x: number, stir: number) {
    if (this.last) this.travel += Math.abs(x - this.last.x) + 0.25 * Math.abs(stir - this.last.stir)
    this.last = { x, stir }
    this.since += dt
    for (const r of this.live) r.age += dt
    this.live = this.live.filter((r) => r.age < LIFE)
    if (this.travel < EVERY || this.since < GAP) return
    // Made quickly, it is a stronger ring.
    const speed = EVERY / this.since
    this.live.push({ x, age: 0, spin: this.spin, peak: Math.min(1, 0.6 + 0.12 * speed) })
    if (this.live.length > MOST) this.live.shift()
    this.spin += 2.4
    this.travel = 0
    this.since = 0
  }

  /** The rim first, then the rings, oldest first. */
  rings(): Ring[] {
    const rim: Ring = { x: this.last?.x ?? 0, r: RIM, alpha: 0.9, spin: this.spin * 0.1 }
    return [
      rim,
      ...this.live.map((r) => {
        const k = r.age / LIFE
        // Out fast, then slower: a ring loses speed as it spreads.
        return { x: r.x, r: RIM + REACH * (1 - (1 - k) ** 1.7), alpha: r.peak * Math.min(1, k * 8) * (1 - k), spin: r.spin }
      }),
    ]
  }
}

const SEGMENTS = 32

/** The rings as one mesh, drawn over again each frame: six hundred points. */
export class WakeMesh {
  readonly root: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  private readonly xyz: THREE.BufferAttribute
  private readonly rgba: THREE.BufferAttribute

  /** `color` is the pond's own, shared, so it follows the theme by itself. */
  constructor(color: THREE.Color) {
    const n = (MOST + 1) * SEGMENTS * 3
    this.xyz = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this.rgba = new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4).setUsage(THREE.DynamicDrawUsage)
    const index: number[] = []
    for (let k = 0; k <= MOST; k += 1)
      for (let i = 0; i < SEGMENTS; i += 1) {
        const a = (k * SEGMENTS + i) * 3
        const b = (k * SEGMENTS + ((i + 1) % SEGMENTS)) * 3
        for (const j of [0, 1]) index.push(a + j, a + j + 1, b + j, b + j, a + j + 1, b + j + 1)
      }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', this.xyz)
    geometry.setAttribute('color', this.rgba)
    geometry.setIndex(index)
    const material = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      side: THREE.DoubleSide,
    })
    material.color = color
    this.root = new THREE.Mesh(geometry, material)
    // Its bounds are never measured: they change every frame.
    this.root.frustumCulled = false
  }

  draw(rings: Ring[]) {
    for (let k = 0; k <= MOST; k += 1) {
      const ring = rings[k]
      for (let i = 0; i < SEGMENTS; i += 1) {
        const v = (k * SEGMENTS + i) * 3
        // Full along the crest, nothing at either side of it.
        this.rgba.setW(v, 0)
        this.rgba.setW(v + 1, ring?.alpha ?? 0)
        this.rgba.setW(v + 2, 0)
        if (!ring) continue
        const a = (i / SEGMENTS) * Math.PI * 2
        // A little out of round, more as it spreads: drawn by water, not a compass.
        const loose = 0.012 * ring.r
        const r = ring.r * (1 + loose * (0.6 * Math.sin(2 * a + ring.spin) + 0.4 * Math.sin(3 * a - ring.spin)))
        for (const [j, side] of [-1, 0, 1].entries()) {
          // The line is as thick at the sides as at the front and back.
          const x = Math.cos(a) * (r + side * LINE)
          const y = Math.sin(a) * (r * FLAT + side * LINE)
          this.xyz.setXYZ(v + j, ring.x + x, y, 0)
        }
      }
    }
    this.xyz.needsUpdate = true
    this.rgba.needsUpdate = true
  }

  dispose() {
    this.root.removeFromParent()
    this.root.geometry.dispose()
    this.root.material.dispose()
  }
}
