import * as THREE from 'three'
import { OUTLINE_PX, toonRamp } from './model'
import { PERCH_INSET } from './physics'

/**
 * The lily pad in the corner, and the water it floats on.
 *
 * Drawn in the pet's own scene, so like everything else there it is measured in
 * CSS pixels (rule 35). The leaf is a disc with a wedge cut out of it, extruded
 * a couple of pixels thick and tilted back towards the camera — the camera is
 * orthographic, so that tilt is exactly a cosine and the ellipse it draws is
 * the same on every screen. Lying flat it would be a line; facing the camera it
 * would be a coin. At 62° it is a leaf seen from a little above, which is the
 * only angle at which a frog can sit on it and still be a frog rather than a
 * sticker.
 *
 * **The whole thing sits well behind the frog in z**, and that is a fix rather
 * than a detail. The leaf is tilted, so its near rim is genuinely closer to the
 * camera than the frog's feet — depth-tested honestly, it draws *over* the
 * frog's lower outline, and a cartoon whose outline is interrupted stops
 * reading as a drawing. Pushing the leaf back costs nothing under an
 * orthographic camera (z does not change where anything lands on screen, only
 * what covers what) and gives the frog its silhouette back.
 *
 * **Why the leaf may sink under the frog when a card may not.** Rule 41 threw
 * away three attempts at a card that stayed bent under the frog's weight,
 * because a sheet of paper lying on a page cannot bend — the page is holding it
 * up. Water is not holding anything up: a leaf with a frog on it *does* float
 * lower, and it does so for as long as the frog is there. So this one keeps a
 * held displacement, and it is the same physics argument that refused one for
 * the cards, run the other way.
 */

/** The leaf's radius. Large on purpose: it is scenery, not a prop. */
export const PAD_R = 86
/** How far back it leans. Straight up is a coin, flat is a line. */
const TILT = THREE.MathUtils.degToRad(62)
/**
 * Where it floats until somebody moves it: the bottom-**right** corner, this
 * far in from the right wall.
 *
 * Left on the web, where that corner is a margin beside the sidebar. On a
 * desktop the bottom-left is where windows are snapped, documents start and
 * the Start menu opens; the bottom-right, above the clock, is the part of the
 * screen people leave empty.
 *
 * It can be picked up and put anywhere (`setAt`), at any height — the pond is
 * wherever the leaf is, and its water goes with it. Until it has been moved it
 * keeps its place from the right wall when the screen changes size.
 */
export const PAD_INSET = 112
/**
 * A point on the water the leaf floats on, in the pad's own group: `u` across
 * and `v` back from under the leaf's middle, in pixels on the water. The water
 * is tilted like the leaf, so a point further back is higher on screen *and*
 * further from the camera — which is what lets a plant behind the leaf stand
 * behind it (the module comment's "meet the water where the water is").
 */
export function waterAt(u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(u, PAD_Y + v * Math.cos(TILT), -v * Math.sin(TILT))
}

/** The leaf's outline, half its height: a circle of `PAD_R` seen at `TILT`. */
export const PAD_RY = Math.round(PAD_R * Math.cos(TILT))
/**
 * The leaf's middle, above the ground line.
 *
 * High enough that the near rim — which reaches about 40px below this, and bobs
 * — clears the bottom of the window. Cut off by the edge of the screen, a leaf
 * stops being a floating thing and becomes a shape that ran out of room.
 */
// 36 on the web, where the ground stood 16px above the window's edge. Here it
// stands 4px above the taskbar (`GROUND_PX`), so the leaf rises by the same 12
// to keep its rim clear of the taskbar it would otherwise be cut off by.
export const PAD_Y = 48
/** Behind the frog, by more than the leaf's own depth. See the note above. */
const PAD_Z = -150

/**
 * The landable span: the whole leaf, exactly.
 *
 * `PERCH_INSET` is taken off this inside the physics — it is there so a frog
 * cannot perch on the very lip of a card — so the span is written as the leaf's
 * radius *plus* that inset, and what is left is the leaf as drawn. Anything
 * coming down over the leaf lands on the leaf; anything past its edge is past
 * its edge. Written as a sum rather than as the number 102 so that changing
 * either of the two makes this follow.
 *
 * It was 54, then 84, and both were guesses at "comfortable to stand on" — the
 * wrong question. A frog fell past a leaf it was plainly above, which reads as
 * the leaf not being solid.
 */
const PERCH_SPAN = PAD_R + PERCH_INSET

/**
 * Nothing else is in the corner, and that took five goes to accept.
 *
 * A bud on a stem; then a bud with reeds; then a bud, reeds and an open lily;
 * then the lily alone. Two things kept beating them. The corner is only as wide
 * as the sidebar and the leaf already fills it, so everything else had to be
 * small — and at that size a piece is mostly its own outline, 2.1px of ink on
 * every side of a 7px petal. And the leaf plus the frog is already a picture:
 * each thing added to it was one more object competing for the same glance.
 *
 * Two things to know if a flower ever comes back. It has to **face the
 * camera**: laid in the water plane like the leaf it is foreshortened to 47%
 * and its petals become slivers — the pads lie down and the flowers look up at
 * you, which is what the reference photograph does and what every painting of a
 * pond does. And whatever grows out of the water has to **meet the water where
 * the water is**: the leaf *is* that plane, and a plane tilted away from the
 * camera sits cot(TILT) higher for every pixel of depth, so a stem that assumes
 * one height starts at the bottom of the screen and passes through the surface
 * on its way up.
 */
const rand = (low: number, high: number) => low + Math.random() * (high - low)

export interface PadColors {
  pad: string
  vein: string
  water: string
  line: string
}

export interface LilyPad {
  root: THREE.Group
  /** Where it floats, and the span a frog may stand on. */
  readonly x: number
  /** How high it floats: 0 is the corner it started in, just over the taskbar. */
  readonly y: number
  readonly left: number
  readonly right: number
  /** Moved: picked up and put down, or the overlay changed size. */
  setAt: (x: number, y: number) => void
  /** The surface, right now — it bobs, so whatever stands on it has to ask. */
  surfaceY: () => number
  /** How far the leaf is rolled, so whatever stands on it leans with it. */
  roll: () => number
  /**
   * A point on the leaf's own surface, in world coordinates: (u, v) across the
   * leaf in pixels from its centre, `h` above it. What the dew on it is drawn at.
   */
  leafPoint: (u: number, v: number, h: number, out: THREE.Vector3) => THREE.Vector3
  /** Something landed: ripples, and the leaf ducks. */
  splash: (force: number) => void
  /** Is the frog sitting on it? A loaded leaf floats lower for as long as it is. */
  setLoad: (on: boolean) => void
  /** Kicked off it: the launch pushes the leaf down before the weight leaves. */
  kick: (speed: number) => void
  /**
   * On a narrow window there is no pond.
   *
   * The pad lives in the bottom-left corner, which on a phone is not a margin
   * beside a sidebar — it is the page. Scenery that sits on top of what
   * somebody is reading is not scenery, it is an obstruction.
   */
  setShown: (on: boolean) => void
  readonly shown: boolean
  step: (dt: number, now: number) => void
  /** True only while something *fast* is happening — the sway never counts. */
  busy: () => boolean
  setColors: (colors: PadColors) => void
  dispose: () => void
}

/** A disc with a wedge taken out of it, which is the whole shape of a lily pad. */
function leafShape(): THREE.Shape {
  const shape = new THREE.Shape()
  // Narrow. At 0.42 the two cut edges are long enough to read as the straight
  // sides of a pie slice, and a leaf with a slice out of it is a pie chart with
  // a frog on it.
  const notch = 0.24
  // Off to one side rather than straight down the middle: the frog sits at the
  // centre, and a symmetric wedge under it splits the leaf in half.
  const open = -Math.PI / 2 + 0.38
  shape.moveTo(0, 0)
  shape.absarc(0, 0, 1, open + notch / 2, open - notch / 2 + Math.PI * 2, false)
  shape.lineTo(0, 0)
  return shape
}

/**
 * The leaf's outline, as a shape: the leaf grown by `OUTLINE_PX` *on screen*.
 *
 * The leaf is flat and tilted away by `TILT`, so a band of ink that is even on
 * screen is not even on the leaf: it has to be 1/cos(TILT) times as wide
 * front-to-back as it is side-to-side. So the outline is grown in screen space
 * — squash the shape to how it is seen, offset every edge outward, unsquash —
 * which gives the same 2.1px all the way round, including into the notch, where
 * two edges meet at a sharp inside corner and the ink fills it the way a pen
 * would.
 *
 * It used to be a slab, extruded and ringed with the inverted hull everything
 * else wears. Seen at 62 degrees the slab's near edge was a band of its own,
 * and the hull drew round both faces of it: a thick lip along the front of a
 * leaf that is supposed to be a sheet.
 */
function grownLeaf(points: THREE.Vector2[], by: number): THREE.Shape {
  const squash = Math.cos(TILT)
  const seen = points.map((p) => new THREE.Vector2(p.x, p.y * squash))
  // Drop a closing point that repeats the first.
  if (seen.length > 2 && seen[0].distanceTo(seen[seen.length - 1]) < 1e-6) seen.pop()
  // The shape winds counter-clockwise, so outward is to the right of each edge.
  const n = seen.length
  const out: THREE.Vector2[] = []
  for (let i = 0; i < n; i += 1) {
    const a = seen[(i - 1 + n) % n]
    const b = seen[i]
    const c = seen[(i + 1) % n]
    const e1 = b.clone().sub(a).normalize()
    const e2 = c.clone().sub(b).normalize()
    const n1 = new THREE.Vector2(e1.y, -e1.x)
    const n2 = new THREE.Vector2(e2.y, -e2.x)
    // The two offset edges meet at b + m * (n1 + n2) / |n1 + n2|, with the
    // miter length set so each edge is exactly `by` away from its offset.
    const sum = n1.clone().add(n2)
    const len = sum.length()
    const cos = len / 2
    const miter = len < 1e-6 ? by : by / Math.max(cos, 0.08)
    out.push(b.clone().add(len < 1e-6 ? n1.multiplyScalar(by) : sum.multiplyScalar(miter / len)))
  }
  return new THREE.Shape(out.map((p) => new THREE.Vector2(p.x, p.y / squash)))
}

const RIPPLES = 6

interface Ripple {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>
  age: number
  life: number
  from: number
  to: number
  peak: number
}

export function buildPad(colors: PadColors, calm: boolean): LilyPad {
  const root = new THREE.Group()
  let padX = Math.max(PAD_INSET, window.innerWidth - PAD_INSET)
  let baseY = 0
  root.position.set(padX, baseY, PAD_Z)

  // What floats: the leaf, and nothing else. Its own group, because the bud
  // beside it is rooted in the mud and does not bob with the frog's weight.
  const float = new THREE.Group()
  float.position.y = PAD_Y
  root.add(float)

  const leaf = new THREE.Group()
  leaf.rotation.x = -TILT
  float.add(leaf)

  const ramp = toonRamp()
  const skin = new THREE.MeshToonMaterial({ gradientMap: ramp })
  const veinPaint = new THREE.MeshBasicMaterial()
  const waterPaint = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
  const ink = new THREE.MeshBasicMaterial()

  const geometries: THREE.BufferGeometry[] = []
  const track = <T extends THREE.BufferGeometry>(geometry: T): T => {
    geometries.push(geometry)
    return geometry
  }
  // A sheet: the leaf, and its outline as a slightly larger shape just behind.
  const shape = leafShape()
  const sheet = track(new THREE.ShapeGeometry(shape, 48))
  sheet.scale(PAD_R, PAD_R, 1)
  leaf.add(new THREE.Mesh(sheet, skin))
  const rim = track(
    new THREE.ShapeGeometry(
      grownLeaf(
        shape.getPoints(48).map((p) => p.multiplyScalar(PAD_R)),
        OUTLINE_PX,
      ),
    ),
  )
  const rimMesh = new THREE.Mesh(rim, ink)
  rimMesh.position.z = -0.6
  leaf.add(rimMesh)

  // Veins. Flat fills with no outline of their own, the way the frog's spots
  // are: an outlined hairline at this size reads as a crack in the leaf. They
  // stop well short of the centre, so the frog is not standing on a starburst.
  const veinGeom = track(new THREE.PlaneGeometry(1, 1))
  const veins = new THREE.Group()
  veins.position.z = PAD_R * 0.019
  leaf.add(veins)
  for (let i = 0; i < 7; i += 1) {
    const angle = -Math.PI / 2 + 0.38 + 0.24 + (i + 0.5) * ((Math.PI * 2 - 0.48) / 7)
    const inner = PAD_R * 0.26
    const outer = PAD_R * 0.9
    const mid = (inner + outer) / 2
    const vein = new THREE.Mesh(veinGeom, veinPaint)
    vein.scale.set(outer - inner, 1.7, 1)
    vein.position.set(Math.cos(angle) * mid, Math.sin(angle) * mid, 0)
    vein.rotation.z = angle
    veins.add(vein)
  }

  // Water. Rings at the leaf's own tilt, so they lie on the surface it floats
  // on rather than standing up behind it.
  const ringGeom = track(new THREE.RingGeometry(0.94, 1, 40))
  const water = new THREE.Group()
  water.position.y = PAD_Y
  water.rotation.x = -TILT
  root.add(water)
  const ripples: Ripple[] = []
  for (let i = 0; i < RIPPLES; i += 1) {
    const mesh = new THREE.Mesh(ringGeom, waterPaint.clone())
    mesh.visible = false
    water.add(mesh)
    ripples.push({ mesh, age: 0, life: 0, from: 1, to: 1, peak: 0 })
  }

  function ring(from: number, to: number, life: number, peak: number) {
    const free = ripples.find((r) => r.life <= 0)
    if (!free) return
    free.age = 0
    free.life = life
    free.from = from
    free.to = to
    free.peak = peak
    free.mesh.visible = true
    free.mesh.scale.setScalar(from * PAD_R)
  }

  // Two springs, and they are different things. `bob` is the water moving the
  // leaf; `sink` is the leaf answering a weight on it.
  let sinkValue = 0
  let sinkVelocity = 0
  let sinkTarget = 0
  let ambientIn = rand(1.4, 3.2)
  let rollNow = 0
  let bob = 0

  function setColors(next: PadColors) {
    skin.color.set(next.pad)
    veinPaint.color.set(next.vein)
    ink.color.set(next.line)
    for (const r of ripples) r.mesh.material.color.set(next.water)
  }
  setColors(colors)

  let shown = true

  return {
    root,
    get x() {
      return padX
    },
    get y() {
      return baseY
    },
    get left() {
      return padX - PERCH_SPAN
    },
    get right() {
      return padX + PERCH_SPAN
    },
    setAt(x: number, y: number) {
      padX = x
      baseY = y
      root.position.x = x
      root.position.y = y
    },
    get shown() {
      return shown
    },
    setShown(on: boolean) {
      shown = on
      root.visible = on
      if (!on) {
        // Nothing may carry over into the next time it appears: a leaf that
        // comes back still sunk under a frog that left is a bug you only see
        // after a resize.
        sinkTarget = 0
        sinkValue = 0
        sinkVelocity = 0
        for (const r of ripples) {
          r.life = 0
          r.mesh.visible = false
        }
      }
    },
    surfaceY: () => baseY + PAD_Y + bob + sinkValue,
    roll: () => rollNow,
    leafPoint(u, v, h, out) {
      leaf.updateWorldMatrix(true, false)
      return leaf.localToWorld(out.set(u, v, h))
    },

    splash(force: number) {
      const strength = Math.min(1, Math.max(0, force))
      sinkVelocity -= 26 + 44 * strength
      if (calm) return
      ring(0.86, 1.5 + 0.5 * strength, 1.5, 0.34 + 0.2 * strength)
      ring(0.7, 1.15 + 0.35 * strength, 1.1, 0.22 + 0.14 * strength)
    },

    setLoad(on: boolean) {
      // A held displacement, unlike the cards — see the note at the top.
      sinkTarget = on ? -3.4 : 0
    },

    /**
     * A frog leaving. The leaf goes *down*, which is the half of this that
     * gets left out: to go up, the frog pushes down, and the only thing under
     * it is the leaf. Releasing the load alone makes the leaf rise as the frog
     * springs off it — the two moving apart like opposite poles of a magnet,
     * which is the exact opposite of what a push is.
     *
     * The dip comes first and the rebound follows once the weight is gone, so
     * the leaf overshoots upward a moment later on its own.
     */
    kick(speed: number) {
      const push = Math.min(1, Math.abs(speed) / 700)
      sinkVelocity -= 34 + 52 * push
      if (!calm) ring(0.8, 1.3 + 0.35 * push, 1.3, 0.2 + 0.16 * push)
    },

    step(dt: number, now: number) {
      const t = now / 1000
      if (calm) {
        rollNow = 0
        bob = 0
      } else {
        // Two components at incommensurate rates, so the leaf never returns to
        // the same pose on a beat you can count. One sine is a metronome.
        // About six degrees at the extremes. Small enough to be weather and not
        // a storm, big enough that the frog standing on it visibly leans: at
        // 72px tall, six degrees moves its head eight pixels.
        rollNow = 0.079 * Math.sin(t * 1.07) + 0.03 * Math.sin(t * 1.83 + 1.1)
        bob = 2.1 * Math.sin(t * 1.31 + 0.6) + 0.8 * Math.sin(t * 0.74)
        leaf.rotation.y = 0.05 * Math.sin(t * 0.61 + 2.2)
        leaf.rotation.x = -TILT + 0.022 * Math.sin(t * 0.86 + 0.4)
      }
      float.rotation.z = rollNow
      float.position.y = PAD_Y + bob + sinkValue
      water.position.y = PAD_Y + bob * 0.5

      // Semi-implicit, like every other spring here.
      sinkVelocity += (-210 * (sinkValue - sinkTarget) - 17 * sinkVelocity) * dt
      sinkValue += sinkVelocity * dt

      if (!calm) {
        ambientIn -= dt
        if (ambientIn <= 0) {
          ambientIn = rand(2.6, 5.4)
          ring(0.92, 1.28, 2.4, 0.16)
        }
      }

      for (const r of ripples) {
        if (r.life <= 0) continue
        r.age += dt
        const through = Math.min(1, r.age / r.life)
        if (through >= 1) {
          r.life = 0
          r.mesh.visible = false
          continue
        }
        // Out fast, then slower — a ripple loses speed as it spreads.
        const eased = 1 - (1 - through) ** 2
        r.mesh.scale.setScalar((r.from + (r.to - r.from) * eased) * PAD_R)
        // Up quickly, then away. A ring that starts at full strength appears
        // rather than spreads.
        r.mesh.material.opacity = r.peak * Math.min(1, through / 0.14) * (1 - through) ** 1.4
      }
    },

    busy: () =>
      Math.abs(sinkVelocity) > 0.4 ||
      Math.abs(sinkValue - sinkTarget) > 0.15 ||
      ripples.some((r) => r.life > 0),

    setColors,

    dispose() {
      for (const geometry of geometries) geometry.dispose()
      skin.dispose()
      veinPaint.dispose()
      waterPaint.dispose()
      ink.dispose()
      ramp.dispose()
      for (const r of ripples) r.mesh.material.dispose()
    },
  }
}
