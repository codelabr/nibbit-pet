import * as THREE from 'three'
import { Flex } from './flex'
import type { Album } from './paint/sprites'
import { PERCH_INSET } from './physics'
import { FLAT, floatOn, STILL, type Water, waterFlow } from './swell'

/**
 * The lily pad in the corner, and the water it floats on.
 *
 * Drawn in the pet's own scene, so like everything else there it is measured in
 * CSS pixels (rule 35). The leaf is a disc with a wedge cut out of it, a soft
 * sheet (`flex.ts`) tilted back towards the camera — the camera is
 * orthographic, so that tilt is exactly a cosine and the ellipse it draws is
 * the same on every screen. Lying flat it would be a line; facing the camera it
 * would be a coin. At 62° it is a leaf seen from a little above, which is the
 * only angle at which a frog can sit on it and still be a frog rather than a
 * sticker.
 *
 * **The whole thing sits well behind the frog in z**, and that is a fix rather
 * than a detail. The leaf is tilted, so its near rim is genuinely closer to the
 * camera than the frog's feet — depth-tested honestly, it draws *over* the
 * frog's lower edge, and a frog cut off at the feet stops reading as one
 * animal. Pushing the leaf back costs nothing under an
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
 * small — and at that size, drawn in ink, a piece was mostly its own outline,
 * 2.1px on every side of a 7px petal. And the leaf plus the frog is already a picture:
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

/** The water's rings. The leaf itself is painted, and takes its colours from its album. */
export interface PadColors {
  water: string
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
  /** How far the leaf is tipped, as seen: + with the right side up. Whatever stands on it leans with it. */
  roll: () => number
  /** The surface `dx` across from its middle: tipped, and bent. */
  surfaceAt: (dx: number) => number
  /** The water it floats on, at (u, v) from under its middle, `late` seconds ago: what grows beside it stands in the same swell. */
  flow: (u: number, v: number, late: number) => Water
  /**
   * A point on the leaf's own surface, in world coordinates: (u, v) across the
   * leaf in pixels from its centre, `h` above it. What the dew on it is drawn at.
   */
  leafPoint: (u: number, v: number, h: number, out: THREE.Vector3) => THREE.Vector3
  /** Something landed: ripples, and the leaf ducks. */
  /** The pond's own waves under it: how far they lift its middle, and by how much more its right and its far rim, px. */
  ride: (lift: number, across: number, along: number) => void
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

const RIPPLES = 6

interface Ripple {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>
  age: number
  life: number
  from: number
  to: number
  peak: number
}

export function buildPad(colors: PadColors, album: Album, calm: boolean): LilyPad {
  const root = new THREE.Group()
  let padX = Math.max(PAD_INSET, window.innerWidth - PAD_INSET)
  let baseY = 0
  root.position.set(padX, baseY, PAD_Z)

  // What floats: the leaf, and nothing else. Its own group, because the bud
  // beside it is rooted in the mud and does not go up and down with it.
  const float = new THREE.Group()
  float.position.y = PAD_Y
  root.add(float)

  const leaf = new THREE.Group()
  leaf.rotation.x = -TILT
  float.add(leaf)

  const waterPaint = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, vertexColors: true })
  const geometries: THREE.BufferGeometry[] = []
  const track = <T extends THREE.BufferGeometry>(geometry: T): T => {
    geometries.push(geometry)
    return geometry
  }
  // The leaf is one soft sheet with its picture on it (`paint/plants.ts`,
  // `home`): a disc a little wider than the leaf, for the halo, and round all
  // the way, the notch being in the picture. `bend` moves every point of it.
  const flex = new Flex(PAD_R, calm)
  const seen = Math.sin(TILT)
  const picture = album.sprite('home', 0, 1)
  const sheetPaint = album.sheet(picture.page)
  const RINGS = 10
  const AROUND = 48
  const WIDE = PAD_R * 1.09
  const cells: [number, number][] = [[0, 0]]
  for (let j = 1; j <= RINGS; j += 1)
    for (let i = 0; i < AROUND; i += 1) {
      const a = (i / AROUND) * Math.PI * 2
      cells.push([(Math.cos(a) * WIDE * j) / RINGS, (Math.sin(a) * WIDE * j) / RINGS])
    }
  const index: number[] = []
  /** The point at ring `j` (0 the middle), `i` round. */
  const cell = (j: number, i: number) => (j === 0 ? 0 : 1 + (j - 1) * AROUND + ((i + AROUND) % AROUND))
  for (let j = 0; j < RINGS; j += 1)
    for (let i = 0; i < AROUND; i += 1) {
      index.push(cell(j, i), cell(j + 1, i), cell(j + 1, i + 1))
      if (j) index.push(cell(j, i), cell(j + 1, i + 1), cell(j, i + 1))
    }
  const [x0, y0, x1, y1] = picture.frame
  const [u0, v0, u1, v1] = picture.uv
  const geometry = track(new THREE.BufferGeometry())
  const sheet = new THREE.BufferAttribute(new Float32Array(cells.flatMap(([x, y]) => [x, y, 0])), 3).setUsage(THREE.DynamicDrawUsage)
  const lit = new THREE.BufferAttribute(new Float32Array(cells.length), 1).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', sheet)
  geometry.setAttribute('aLit', lit)
  geometry.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(
      // The picture is y down, and the leaf's far edge is its top.
      cells.flatMap(([x, y]) => [u0 + ((u1 - u0) * (x - x0)) / (x1 - x0), v1 + ((v0 - v1) * (-y - y0)) / (y1 - y0)]),
      2,
    ),
  )
  geometry.setIndex(index)
  const blade = new THREE.Mesh(geometry, sheetPaint)
  // Its bounds were taken lying flat.
  blade.frustumCulled = false
  leaf.add(blade)

  /** Frames so far, from anywhere: so that not all the leaves bend in the same one. */
  let frame = Math.floor(Math.random() * 4)

  function bend() {
    for (let i = 0; i < cells.length; i += 1) sheet.setZ(i, flex.at(cells[i][0], cells[i][1]) / seen)
    sheet.needsUpdate = true
    // A shade lighter where it turns to the light, up and to the left, and
    // darker where it turns away.
    const step = WIDE / RINGS
    for (let j = 1; j <= RINGS; j += 1)
      for (let i = 0; i < AROUND; i += 1) {
        const far = Math.min(RINGS, j + 1)
        const out = (sheet.getZ(cell(far, i)) - sheet.getZ(cell(j - 1, i))) / ((far - j + 1) * step)
        const round = (sheet.getZ(cell(j, i + 1)) - sheet.getZ(cell(j, i - 1))) / ((j * step * 4 * Math.PI) / AROUND)
        const a = (i / AROUND) * Math.PI * 2
        const up = (out * Math.cos(a) - round * Math.sin(a)) * -0.7 + (out * Math.sin(a) + round * Math.cos(a)) * 0.7
        lit.setX(cell(j, i), Math.max(-0.14, Math.min(0.12, -0.9 * up)))
      }
    lit.setX(0, lit.getX(1))
    lit.needsUpdate = true
  }

  // Water. Rings at the leaf's own tilt, so they lie on the surface it floats
  // on rather than standing up behind it.
  const ringGeom = track(new THREE.RingGeometry(0.92, 1.02, 56, 2))
  // Full along the crest, nothing at either side of it: water has no edge.
  ringGeom.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(Array.from({ length: 3 * 57 }, (_, i) => [1, 1, 1, Math.floor(i / 57) === 1 ? 1 : 0]).flat(), 4),
  )
  const water = new THREE.Group()
  water.position.y = PAD_Y
  // Under the leaf, also when the frog's weight has it a little lower.
  water.position.z = -24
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
  let sea = { lift: 0, across: 0, along: 0 }
  let bob = 0
  let clock = 0

  function setColors(next: PadColors) {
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
    surfaceAt: (dx) => baseY + PAD_Y + bob + sinkValue + rollNow * dx + flex.at(dx, 0),
    flow: (u, v, late) => (calm ? STILL : waterFlow(u, v, clock - late)),
    leafPoint(u, v, h, out) {
      leaf.updateWorldMatrix(true, false)
      return leaf.localToWorld(out.set(u, v, h + flex.at(u, v) / seen))
    },

    ride(lift, across, along) {
      sea = { lift, across: across / PAD_R, along: along / PAD_R }
    },

    splash(force: number) {
      const strength = Math.min(1, Math.max(0, force))
      sinkVelocity -= 26 + 44 * strength
      flex.hit(0.35 + 0.65 * strength)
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
      flex.hit(0.4 + 0.6 * push)
      if (!calm) ring(0.8, 1.3 + 0.35 * push, 1.3, 0.2 + 0.16 * push)
    },

    step(dt: number, now: number) {
      const t = now / 1000
      clock = t
      const own = calm ? FLAT : floatOn(PAD_R, t)
      const s = { ...own, bob: own.bob + sea.lift, roll: own.roll + sea.across, pitch: own.pitch + sea.along }
      rollNow = s.roll
      bob = s.bob
      // It tips on the water: across about the line that runs away from you,
      // and front to back about the line across. Not about the line of sight,
      // which is a plate turning on a wall. The slopes come as they are seen,
      // and a rise of the water is seen foreshortened by the tilt.
      leaf.rotation.y = -Math.atan(s.roll / seen)
      leaf.rotation.x = -TILT + Math.atan(s.pitch / seen)
      float.position.y = PAD_Y + bob + sinkValue
      // The rings lie on the same water: as high, and as sloped.
      water.position.y = PAD_Y + bob
      water.rotation.copy(leaf.rotation)

      // Semi-implicit, like every other spring here.
      sinkVelocity += (-210 * (sinkValue - sinkTarget) - 17 * sinkVelocity) * dt
      sinkValue += sinkVelocity * dt
      flex.step(dt, t, s, sinkValue, sinkVelocity)
      // Drawn small, far off, it bends by a fraction of a pixel in a frame:
      // every other frame is often enough, or every fourth.
      const size = root.scale.x
      frame += 1
      if (frame % (size > 0.7 ? 1 : size > 0.35 ? 2 : 4) === 0) bend()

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
      waterPaint.dispose()
      for (const r of ripples) r.mesh.material.dispose()
    },
  }
}
