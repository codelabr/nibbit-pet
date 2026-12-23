import * as THREE from 'three'
import type { LiveArm, LiveLeg, LivePose, V3 } from './poses'
import { type P2, type Ring, RINGS, TIP_RING, tongueRings, type TongueState } from './tongue'

/**
 * The frog, built out of spheres.
 *
 * No model file. Nine primitives and a shader get close enough to the chunky
 * sticker shape, and everything about it stays tunable in code — which matters
 * more than fidelity here, because the proportions have to be argued with a
 * dozen times before the thing stops looking like a toad.
 *
 * Two things make it read as a drawing rather than as grey geometry:
 *
 * - **Toon shading.** `MeshToonMaterial` with a three-step gradient map, so
 *   light lands in flat bands instead of a smooth falloff.
 * - **An inverted-hull outline.** Every part carries a back-facing copy of
 *   itself whose vertices are pushed out along their normals *in view space*,
 *   which is the whole trick: pushing in model space makes the outline thick on
 *   the body and hairline-thin on the eyes, and the eyes are where a cartoon
 *   frog lives. In view space one number is one number of pixels everywhere.
 *
 * The world is measured in CSS pixels (see `scene.ts`), so `OUTLINE_PX` is
 * literally the outline's width on screen.
 */

export const OUTLINE_PX = 2.1

/**
 * Where the mouth's pivot sits at rest.
 *
 * Exported because the animator moves the mouth — the grin drops it a little —
 * and a value written every frame needs somewhere to come back to. Hard-coding
 * 0.63 in two files is how a mouth ends up a millimetre off its face.
 */
export const MOUTH_REST = 0.63

/**
 * The smile, which is also the top edge of the opening.
 *
 * `SMILE_X` is the half-width, `SMILE_Y` the lowest point, `SMILE_RISE` how much
 * higher the corners sit — y = SMILE_Y + SMILE_RISE·t² across t ∈ [-1, 1]. The
 * mouth line is swept along it and the opening is bounded above by it, which is
 * the whole reason there is only ever one mouth: the two are the same curve, so
 * an opening cannot poke out above its own lip.
 */
const SMILE_X = 0.215
const SMILE_Y = 0.6
const SMILE_RISE = 0.075

/** How far the middle of the lower lip falls when the mouth is fully open. */
const OPEN_DROP = 0.225

/**
 * The torso's semi-axes, and the surface they describe.
 *
 * Anything that belongs *on* the face — the mouth, the nostrils, the spots —
 * has to be placed against this rather than at a guessed depth. The first
 * version put the mouth on a flat arc at a fixed z and it vanished completely:
 * a straight line laid across a sphere is inside it everywhere except the one
 * point it was measured at, and the frog spent an afternoon with no mouth for
 * that reason.
 */
const TORSO_A = 0.46 * 1.04
const TORSO_B = 0.46 * 0.94
const TORSO_C = 0.46 * 0.97
const TORSO_Y = 0.44

/**
 * The snout: a flat block pushed forward out of the face.
 *
 * Seen from the front it lies inside the torso's outline, so the frog that faces
 * you is the frog it always was. Turned side-on it is what makes a round body
 * read as a frog's head rather than a ball with eyes — the one thing the old
 * frog had no answer to, because it had never been seen from the side.
 */
const SNOUT_Y = 0.555
const SNOUT_Z = 0.27
const SNOUT_A = 0.2
const SNOUT_B = 0.16
const SNOUT_C = 0.29
/** The mouth in profile: its hinge, how far forward it runs, how far it drops, half its width. */
const GOB_Y = 0.63
const GOB_Z = 0.1
const GOB_LONG = 0.455
const GOB_DROP = 0.2
const GOB_WIDE = 0.215

/**
 * Where the face's front surface is at (x, y), `out` proud of it: the torso or
 * the snout, whichever stands further forward. Everything on the face is placed
 * against this, so the mouth sits on the snout where the snout is and on the
 * torso beyond it, and nothing on the face is ever inside either.
 */
function faceZ(x: number, y: number, out = 0.014): number {
  const inside = 1 - (x / TORSO_A) ** 2 - ((y - TORSO_Y) / TORSO_B) ** 2
  const torso = TORSO_C * Math.sqrt(Math.max(0, inside))
  const inSnout = 1 - (x / SNOUT_A) ** 2 - ((y - SNOUT_Y) / SNOUT_B) ** 2
  const snout = inSnout > 0 ? SNOUT_Z + SNOUT_C * Math.sqrt(inSnout) : -Infinity
  return Math.max(torso, snout) + out
}

/** The torso's surface at (y, z) on the frog's left flank, `out` proud of it. */
function flankX(y: number, z: number, out = 0): number {
  const inside = 1 - ((y - TORSO_Y) / TORSO_B) ** 2 - (z / TORSO_C) ** 2
  return TORSO_A * Math.sqrt(Math.max(0, inside)) + out
}

/** The same on the back, behind the frog. */
function backZ(x: number, y: number, out = 0.014): number {
  const inside = 1 - (x / TORSO_A) ** 2 - ((y - TORSO_Y) / TORSO_B) ** 2
  return -(TORSO_C * Math.sqrt(Math.max(0, inside)) + out)
}

export interface PetColors {
  skin: string
  belly: string
  line: string
  eye: string
  pupil: string
  spot: string
  /** Not the frog: the gas. Kept here so one object carries every token. */
  puff: string
  shadow: string
  /** Nor these: the lily pad and the water it floats on. Same reason. */
  pad: string
  padVein: string
  water: string
}

/**
 * A limb, as the meshes that draw it.
 *
 * Every piece is a direct child of `body` and is placed from the pose's points
 * each frame — no bone hierarchy, so there is no chain of rotations to unpick:
 * a sphere at each joint, a tapered tube between each pair, and the hand or
 * foot as a group set on the end. The pieces overlap at the joints, and since
 * each carries its own outline and the outlines lose to any skin in front of
 * them, the whole limb draws as one silhouette with one line round it.
 */
interface Limb {
  joints: THREE.Mesh[]
  tubes: THREE.Mesh[]
  end: THREE.Group
  /** The toes or fingers, positioned inside `end`. */
  digits: THREE.Object3D[]
  web?: THREE.Object3D
}

/**
 * How big a lid is while it is parked behind the eye, as a share of its full
 * size: small enough to be inside the eye (0.195 against 0.205), so parked it
 * is nowhere. Full size it would ring the back of the eye with skin, which
 * from the side is a grey half-moon on a white eye. It has to be full size
 * only on its way over the front, to clear the pupil, and grows to it in the
 * first third of a blink.
 */
export const LID_PARKED = 0.78

/** Everything the animator is allowed to move. */
export interface FrogRig {
  root: THREE.Group
  /**
   * The whole frog turned about the vertical: 0 faces you, ±π/2 is side-on
   * (positive faces right), π is its back. Turned here and not on `root`,
   * because `root` also carries the shadow, which is round and does not turn.
   */
  turn: THREE.Group
  body: THREE.Group
  head: THREE.Group
  eyes: THREE.Object3D[]
  pupils: THREE.Object3D[]
  /**
   * The lids, as pivots at the centre of each eye.
   *
   * Rotate these; do not scale the eye. A blink drawn by squashing the eyeball
   * flat changes the *shape of the socket*, which is a frog turning into a
   * different frog for a tenth of a second — and held half-way, for a doze, it
   * is simply a frog with small eyes. What actually happens is a membrane
   * sliding down over an eye that does not move, so the lid is a cap on a
   * slightly larger sphere and closing it is one rotation: `-PI/2` parks it
   * behind the eye, `+PI/2` brings it over the front.
   */
  lids: THREE.Object3D[]
  throat: THREE.Object3D
  /**
   * The whole mouth: the lip line and the opening, in one pivot.
   *
   * Rotate and widen *this* — a smirk is a tilt of the mouth, and when the line
   * and the opening had tilts of their own they came apart at the corners and
   * the frog had two of them.
   */
  mouth: THREE.Object3D
  /**
   * The opening, hung from the lip line inside `mouth`.
   *
   * A grin drawn by bending the mouth *line* is a thicker line: the frog's
   * mouth is a tube swept along its face, and no amount of curving it opens
   * anything. What says "open" is this — a lens bounded above by the smile
   * itself and below by a deeper arc, standing in front of the face and
   * therefore in front of the lip, scaled to nothing in y until a jaw drops.
   */
  maw: THREE.Object3D
  /**
   * Open the mouth, 0..1, whichever way the frog is turned: the lens in the
   * smile from the front, a jaw that drops from the side. After `setView`.
   */
  setGape: (gape: number) => void
  /**
   * Where the tongue is rooted, in world units: the back of the open mouth as
   * it is drawn this frame, wherever the turn, the lean and the squash put it.
   */
  mouthAt: (out: THREE.Vector3) => THREE.Vector3
  /**
   * Draw the tongue from the mouth to a point in the world, or put it away
   * (`null`). It hangs on `root` and not on `body`: one end is in the mouth and
   * the other is on a fly, and the frog's breath should not move the fly's end.
   */
  setTongue: (to: P2 | null, forward?: number, state?: TongueState, ripple?: number) => void
  /** The middle of the pad on the end of it, in the world: where a caught fly is stuck. */
  tongueTip: () => P2
  shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  /** Put the four limbs where a pose (or a pose spring, mid-way) says. */
  applyPose: (pose: LivePose) => void
  /**
   * Tell the drawing which way it is turned, so parts that only make sense from
   * one side can come and go: the eardrums and the mouth's run back along the
   * cheek are side-view parts, and seen face-on they would be slivers at the
   * edge of the body or a smile twice as wide.
   */
  setView: (yaw: number) => void
  setColors: (colors: PetColors) => void
  dispose: () => void
}

/** Three flat bands. Four looks airbrushed, two looks like a bug. */
export function toonRamp(): THREE.DataTexture {
  const steps = new Uint8Array([90, 175, 255])
  const texture = new THREE.DataTexture(steps, steps.length, 1, THREE.RedFormat)
  texture.minFilter = THREE.NearestFilter
  texture.magFilter = THREE.NearestFilter
  texture.needsUpdate = true
  return texture
}

const OUTLINE_VERTEX = [
  'uniform float uThickness;',
  'void main() {',
  '  vec4 view = modelViewMatrix * vec4(position, 1.0);',
  '  view.xyz += normalize(normalMatrix * normal) * uThickness;',
  '  gl_Position = projectionMatrix * view;',
  '}',
].join('\n')

const OUTLINE_FRAGMENT = [
  'uniform vec3 uColor;',
  'void main() { gl_FragColor = vec4(uColor, 1.0); }',
].join('\n')

/** Shared with the lily pad, so one drawing cannot drift from the other. */
export function outlineMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uThickness: { value: OUTLINE_PX }, uColor: { value: color } },
    vertexShader: OUTLINE_VERTEX,
    fragmentShader: OUTLINE_FRAGMENT,
    side: THREE.BackSide,
  })
}

/**
 * A blurred ellipse, drawn once into a canvas — cheaper and softer than a real
 * shadow map, and a shadow map for one object is all cost and no benefit.
 *
 * The literal colours here are white-to-transparent, which is not a colour
 * choice: the texture is a mask, and the material's `color` (a token) is what
 * it is multiplied by. Rule 13 is about what the eye ends up seeing.
 */
function shadowTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const paint = canvas.getContext('2d')
  if (paint) {
    const gradient = paint.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.45, 'rgba(255,255,255,0.72)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    paint.fillStyle = gradient
    paint.fillRect(0, 0, size, size)
  }
  return new THREE.CanvasTexture(canvas)
}

export function buildFrog(colors: PetColors): FrogRig {
  const ramp = toonRamp()
  const skin = new THREE.MeshToonMaterial({ gradientMap: ramp })
  const belly = new THREE.MeshToonMaterial({ gradientMap: ramp })
  const eyeWhite = new THREE.MeshToonMaterial({ gradientMap: ramp })
  const spotSkin = new THREE.MeshToonMaterial({ gradientMap: ramp })
  const pupil = new THREE.MeshBasicMaterial()
  const line = new THREE.MeshBasicMaterial()
  const lineColor = new THREE.Color()
  const outline = outlineMaterial(lineColor)

  const geometries: THREE.BufferGeometry[] = []
  const track = <T extends THREE.BufferGeometry>(geometry: T): T => {
    geometries.push(geometry)
    return geometry
  }

  /** A part plus its outline, as one object the animator can move. */
  const part = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(track(geometry), material)
    mesh.add(new THREE.Mesh(geometry, outline))
    return mesh
  }

  const root = new THREE.Group()
  const turn = new THREE.Group()
  // The turn first, then the lean in the picture plane (see pet.ts).
  turn.rotation.order = 'ZYX'
  const body = new THREE.Group()
  root.add(turn)
  turn.add(body)

  // The torso is the frog: head and body are one blob, the way they are in the
  // reference sticker. Everything else is a bump on it.
  const torso = part(new THREE.SphereGeometry(0.46, 40, 28), skin)
  torso.scale.set(1.04, 0.94, 0.97)
  torso.position.y = 0.44
  body.add(torso)

  /** Spots and ridges: drawn on the torso, so they go where the torso goes. */
  const marks: THREE.Object3D[] = []

  const snout = part(new THREE.SphereGeometry(1, 32, 20), skin)
  snout.scale.set(SNOUT_A, SNOUT_B, SNOUT_C)
  snout.position.set(0, SNOUT_Y, SNOUT_Z)
  body.add(snout)

  // The throat sac sits *inside* the torso at rest, so it costs nothing until
  // it inflates past the surface — at which point its outline comes with it.
  const throat = part(new THREE.SphereGeometry(0.2, 24, 18), belly)
  throat.scale.set(1, 0.78, 0.62)
  throat.position.set(0, 0.315, 0.235)
  body.add(throat)

  // The face rides in its own group whose origin is the torso's centre, so a
  // yaw orbits the eyes around the blob instead of sliding them across it.
  const sockets: THREE.Object3D[] = []
  const gazes: THREE.Object3D[] = []
  const head = new THREE.Group()
  head.position.y = 0.44
  body.add(head)

  const eyes: THREE.Object3D[] = []
  const pupils: THREE.Object3D[] = []
  const lids: THREE.Object3D[] = []
  for (const side of [-1, 1]) {
    const eye = part(new THREE.SphereGeometry(0.205, 28, 20), eyeWhite)
    eye.position.set(side * 0.235, 0.42, 0.085)
    head.add(eye)
    eyes.push(eye)

    // No outline on a pupil: it is already the darkest thing on the face, and
    // ringing it turns two eyes into two buttons.
    //
    // Proud of the eyeball, and it has to be: sunk inside an opaque sphere it
    // is simply not there, which is what two blank white eyes looked like.
    //
    // It hangs in a pivot at the eye's centre, with the lid, so that a frog
    // turned side-on can roll its eye towards you: a frog's eyes are on the
    // sides of its head, and a profile with the pupil reduced to a sliver on
    // the far edge of a white ball reads as a frog with no eyes at all.
    const gaze = new THREE.Group()
    gaze.position.set(side * 0.235, 0.42, 0.085)
    head.add(gaze)
    gazes.push(gaze)
    const dot = new THREE.Mesh(track(new THREE.SphereGeometry(0.093, 18, 14)), pupil)
    dot.position.set(0, 0.005, 0.15)
    gaze.add(dot)
    pupils.push(dot)

    // The back of the eye, in skin: what a frog's eye looks like from behind
    // is a bump on its head, not a second eye looking the other way. Turned
    // to the back and in towards the middle, so from the side it is behind the
    // eye and the eye reads whole; from behind it covers nearly all of it.
    // (Shown only from behind: see setView.)
    const socket = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.212, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2)),
      skin,
    )
    socket.position.set(side * 0.235, 0.42, 0.085)
    socket.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(-side * 0.3, 0.15, -0.94).normalize(),
    )
    head.add(socket)
    sockets.push(socket)

    // The lid: a cap on a sphere larger than the eye, hung in a pivot at the
    // eye's own centre.
    //
    // 0.25 against the eye's 0.205, which is not slack — it has to clear the
    // pupil, which stands proud of the eyeball. Parked behind the eye its rim
    // does stick out all round, and that costs nothing: the lid is the skin
    // colour and what is behind the eye is skin.
    //
    // No outline. An inverted hull here would ring the eye with 2.1px of ink
    // even wide open, and the eye already draws its own circle. The edge where
    // skin crosses eye-white is the lid line, and it needs no help.
    const hinge = new THREE.Group()
    gaze.add(hinge)
    const cap = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.25, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2)),
      skin,
    )
    hinge.add(cap)
    hinge.rotation.x = -Math.PI / 2
    hinge.scale.setScalar(LID_PARKED)
    lids.push(hinge)
  }

  // The mouth is a tube swept along the torso's own surface, sampled at eleven
  // points: the middle low, the ends higher, which is what makes a smile a
  // smile rather than a line. It lives in `body` and not in `head`, because the
  // mouth is on the blob and only the eyes orbit.
  // The mouth hangs in a pivot at its own middle rather than sitting directly
  // in the body. A smirk is a smile with one corner higher than the other,
  // which is a small rotation about the mouth's centre — and rotating the mesh
  // itself would turn it about the frog's feet and swing the whole smile off
  // its face.
  const MOUTH_Y = MOUTH_REST
  const smile: THREE.Vector3[] = []
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 5 - 1
    const x = 0.215 * t
    const y = 0.6 + 0.075 * t * t
    smile.push(new THREE.Vector3(x, y - MOUTH_Y, faceZ(x, y, 0.004)))
  }
  const nostrils: THREE.Object3D[] = []
  const mouth = new THREE.Group()
  mouth.position.set(0, MOUTH_Y, 0)
  mouth.add(
    new THREE.Mesh(
      track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(smile), 26, 0.021, 8, false)),
      line,
    ),
  )
  // The dark inside, bounded above by the smile itself.
  //
  // It was an ellipsoid for several builds, and an ellipsoid is an O: its top
  // edge arches *up* in the middle where a smile bows *down*, so it crossed the
  // lip line instead of hanging under it, and a wide O on a face is a frog that
  // has had a shock rather than one that is laughing. This is a lens — the
  // smile along the top, a deeper arc under it, meeting at the two corners — so
  // it has corners, which is the difference between an open mouth and a hole.
  const lens = new THREE.Shape()
  const SAMPLES = 18
  const smileY = (t: number) => SMILE_Y + SMILE_RISE * t * t
  for (let i = 0; i <= SAMPLES; i += 1) {
    const t = -1 + (2 * i) / SAMPLES
    const y = smileY(t) - SMILE_Y
    if (i === 0) lens.moveTo(SMILE_X * t, y)
    else lens.lineTo(SMILE_X * t, y)
  }
  for (let i = SAMPLES; i >= 0; i -= 1) {
    const t = -1 + (2 * i) / SAMPLES
    // ^0.75 rather than a plain parabola: a fuller lower lip, and it still
    // closes on the corners at t = ±1, which is what makes them corners.
    lens.lineTo(SMILE_X * t, smileY(t) - SMILE_Y - OPEN_DROP * (1 - t * t) ** 0.75)
  }
  // Its own group, hung from the smile's lowest point, because *that* is the
  // pivot the jaw drops from: scaling this in y leaves the top edge where it is
  // and takes the lower lip down, which is what a mouth does. Scaled from
  // anywhere else the whole mouth slides up the face as it closes.
  const maw = new THREE.Group()
  maw.position.set(0, SMILE_Y - MOUTH_Y, 0.47)
  maw.scale.y = 0
  maw.visible = false
  // Well proud of the face, not on it. The torso bulges to z=0.446 at its
  // middle, so anything placed at the surface *under* the mouth is inside the
  // head: two builds of this "opened" and nothing appeared, leaving a mouth
  // line that had been tilted for no reason. Standing 0.05 in front of the face
  // is, under an orthographic camera, exactly what a hole in it looks like —
  // and it puts the opening in front of the lip tube as well, so an open mouth
  // covers its own line instead of drawing a second one beside it.
  maw.add(part(new THREE.ExtrudeGeometry(lens, { depth: 0.03, bevelEnabled: false }), pupil))
  // Inside the mouth's pivot, not beside it. One smirk, one rotation, one
  // widening: when these were two objects with two tilts of their own, the lip
  // and the opening leaned by different amounts and the corners of the line
  // came out from behind the hole — the "second, crooked mouth" that three
  // builds went into chasing.
  mouth.add(maw)
  body.add(mouth)

  for (const side of [-1, 1]) {
    const x = side * 0.062
    const y = 0.715
    const nostril = new THREE.Mesh(track(new THREE.SphereGeometry(0.024, 10, 8)), line)
    nostril.position.set(x, y, faceZ(x, y, -0.004))
    nostril.scale.set(1, 0.8, 0.6)
    body.add(nostril)
    nostrils.push(nostril)
  }

  // The mouth in profile. From the side there is no smile to open: the lens
  // above is a sheet facing forward, and edge-on a sheet is a splinter. What a
  // frog opens from the side is a jaw, so here is one — the dark of the mouth,
  // a wedge as wide as the snout, and under it the lower lip, hinged together
  // back by the cheek. Only ever drawn side-on (`setGape`).
  const gob = new THREE.Group()
  gob.position.set(0, GOB_Y, GOB_Z)
  gob.visible = false
  body.add(gob)
  //
  // Built in slices from the hinge to the lips, each a hair wider than the
  // snout is there: any narrower and skin shows through the hole, any wider and
  // its corners stand out past the lips like a pair of dark glasses. (An
  // extruded outline did both at once, its long triangles cutting across.)
  const SLICES = 14
  const dark: number[] = []
  const darkFaces: number[] = []
  for (let i = 0; i <= SLICES; i += 1) {
    const t = i / SLICES
    const z = GOB_LONG * t
    const ahead = Math.max(0, z + GOB_Z - SNOUT_Z) / SNOUT_C
    const half = SNOUT_A * Math.sqrt(Math.max(0, 1 - ahead * ahead)) + 0.028
    const top = 0.012 + 0.012 * Math.sin(Math.PI * t)
    // Down with the jaw, and rounded up again behind the lips.
    const round = t > 0.86 ? Math.sqrt(1 - ((t - 0.86) / 0.14) ** 2 * 0.75) : 1
    const low = -GOB_DROP * 1.04 * t * round
    dark.push(half, top, z, half, low, z, -half, low, z, -half, top, z)
    // Both ways round: it is a hole, and is looked at from either side.
    const quad = (a: number, b: number, c: number, d: number) =>
      darkFaces.push(a, b, c, a, c, d, a, c, b, a, d, c)
    const k = i * 4
    if (i > 0) for (let j = 0; j < 4; j += 1) quad(k + j - 4, k + ((j + 1) % 4) - 4, k + ((j + 1) % 4), k + j)
    if (i === SLICES) quad(k, k + 1, k + 2, k + 3)
  }
  const gulletGeometry = track(new THREE.BufferGeometry())
  gulletGeometry.setAttribute('position', new THREE.Float32BufferAttribute(dark, 3))
  gulletGeometry.setIndex(darkFaces)
  const gullet = new THREE.Mesh(gulletGeometry, pupil)
  gob.add(gullet)
  const jaw = new THREE.Group()
  gob.add(jaw)
  const lip = part(new THREE.SphereGeometry(1, 20, 14), skin)
  lip.scale.set(GOB_WIDE + 0.012, 0.052, GOB_LONG * 0.5)
  lip.position.set(0, -0.036, GOB_LONG * 0.485)
  jaw.add(lip)

  // The tongue: one skin over a row of rings that `tongue.ts` lays along a
  // curve, rewritten every frame it is out (a fifth of a second, now and then).
  const AROUND = 10
  const tongueGeometry = track(new THREE.BufferGeometry())
  const tonguePoints = new THREE.BufferAttribute(new Float32Array(RINGS * AROUND * 3), 3)
  const tongueNormals = new THREE.BufferAttribute(new Float32Array(RINGS * AROUND * 3), 3)
  tonguePoints.setUsage(THREE.DynamicDrawUsage)
  tongueNormals.setUsage(THREE.DynamicDrawUsage)
  tongueGeometry.setAttribute('position', tonguePoints)
  tongueGeometry.setAttribute('normal', tongueNormals)
  const faces: number[] = []
  for (let i = 0; i < RINGS - 1; i += 1)
    for (let j = 0; j < AROUND; j += 1) {
      const a = i * AROUND + j
      const b = i * AROUND + ((j + 1) % AROUND)
      faces.push(a, b, a + AROUND, b, b + AROUND, a + AROUND)
    }
  tongueGeometry.setIndex(faces)
  const tongue = part(tongueGeometry, belly)
  tongue.visible = false
  // It is never where its bounding sphere was when it was built.
  tongue.frustumCulled = false
  for (const child of tongue.children) child.frustumCulled = false
  root.add(tongue)
  const rings: Ring[] = Array.from({ length: RINGS }, () => ({ x: 0, y: 0, r: 0, lean: 0 }))

  let profile = false
  let gaping = 0
  const setGape = (gape: number) => {
    gaping = gape
    const open = gape > 0.02
    maw.visible = open && !profile
    maw.scale.y = gape
    gob.visible = open && profile
    gullet.scale.y = Math.max(gape, 0.01)
    jaw.rotation.x = Math.atan2(GOB_DROP * gape, GOB_LONG - 0.045)
  }
  const mouthAt = (out: THREE.Vector3) => {
    // Well back in the dark, and low: a tongue lies on the floor of a mouth.
    out.set(0, -GOB_DROP * 0.42 * gaping, GOB_LONG * 0.4)
    gob.updateWorldMatrix(true, false)
    return gob.localToWorld(out)
  }
  const mouthNow = new THREE.Vector3()
  const setTongue: FrogRig['setTongue'] = (to, forward = 1, state, ripple = 0) => {
    tongue.visible = to !== null && state !== undefined && state.out > 0.02
    if (!tongue.visible || !to || !state) return
    root.worldToLocal(mouthAt(mouthNow))
    const size = root.scale.x
    const target = { x: (to.x - root.position.x) / size, y: (to.y - root.position.y) / size }
    tongueRings(rings, mouthNow, target, forward, state, ripple)
    // In front of the snout and the mouth both, or the near cheek closes over it.
    const depth = 0.55
    for (let i = 0; i < RINGS; i += 1) {
      const ring = rings[i]
      const a = rings[Math.max(0, i - 1)]
      const b = rings[Math.min(RINGS - 1, i + 1)]
      const run = Math.hypot(b.x - a.x, b.y - a.y) || 1
      const tx = (b.x - a.x) / run
      const ty = (b.y - a.y) / run
      const out = Math.sqrt(Math.max(0, 1 - ring.lean * ring.lean))
      for (let j = 0; j < AROUND; j += 1) {
        const angle = (j / AROUND) * Math.PI * 2
        const c = Math.cos(angle)
        const s = Math.sin(angle)
        tonguePoints.setXYZ(i * AROUND + j, ring.x - ty * c * ring.r, ring.y + tx * c * ring.r, depth + s * ring.r)
        tongueNormals.setXYZ(
          i * AROUND + j,
          -ty * c * out + tx * ring.lean,
          tx * c * out + ty * ring.lean,
          s * out,
        )
      }
    }
    tonguePoints.needsUpdate = true
    tongueNormals.needsUpdate = true
  }

  // Spots, because a frog with none reads as a balloon. Sunk slightly into the
  // surface and flattened, so they are patches of skin and not warts.
  const spotPlan: [number, number, number][] = [
    [-0.3, 0.5, 0.055],
    [0.315, 0.565, 0.042],
    [-0.12, 0.335, 0.038],
  ]
  for (const [x, y, radius] of spotPlan) {
    const spot = new THREE.Mesh(track(new THREE.SphereGeometry(radius, 12, 10)), spotSkin)
    spot.position.set(x, y, faceZ(x, y, -0.012))
    spot.scale.set(1, 1, 0.45)
    body.add(spot)
    marks.push(spot)
  }

  // ── the side and the back
  //
  // Eardrums: a flat disc behind each eye, the frog's most recognisable mark
  // from the side. A thin ring of ink rather than the 2.1px outline, which on
  // something this small would be most of it.
  const puffSkin = new THREE.MeshToonMaterial({ gradientMap: ramp })
  const thinOutline = outlineMaterial(lineColor)
  thinOutline.uniforms.uThickness.value = 1.1
  const eardrums = [-1, 1].map((side) => {
    const geometry = track(new THREE.SphereGeometry(1, 16, 12))
    const disc = new THREE.Mesh(geometry, puffSkin)
    disc.add(new THREE.Mesh(geometry, thinOutline))
    const y = 0.64
    const z = 0.1
    disc.position.set(side * flankX(y, z, -0.012), y, z)
    disc.scale.set(0.022, 0.068, 0.068)
    disc.visible = false
    body.add(disc)
    return disc
  })

  // The mouth carried back along each cheek from the corner of the smile, so
  // a frog in profile still has a mouth. Seen from the front it would be a
  // smile twice as wide, so it only shows once the frog has turned.
  const cheeks = [-1, 1].map((side) => {
    const points: THREE.Vector3[] = []
    for (let i = 0; i <= 8; i += 1) {
      const t = i / 8
      const y = 0.672 - 0.03 * t
      // Round the corner from the face onto the flank.
      const x = side * (0.2 + 0.2 * Math.sin((t * Math.PI) / 2))
      const z = Math.max(faceZ(x, y, 0.004), 0.04)
      points.push(new THREE.Vector3(x, y, z * (1 - 0.65 * t)))
    }
    for (const point of points) {
      // Keep it on the skin all the way round: project onto the flank where
      // the face formula no longer reaches.
      if (Math.abs(point.x) > 0.3) point.x = side * flankX(point.y, point.z, 0.004)
    }
    const mesh = new THREE.Mesh(
      track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 16, 0.019, 6, false)),
      line,
    )
    mesh.visible = false
    body.add(mesh)
    return mesh
  })

  // The back: two ridges down it and more spots than the front shows. The
  // backs of the eyes are already skin, since that is where the lids park.
  for (const side of [-1, 1]) {
    const points: THREE.Vector3[] = []
    for (let i = 0; i <= 8; i += 1) {
      const y = 0.76 - 0.5 * (i / 8)
      const x = side * (0.18 + 0.06 * Math.sin((i / 8) * Math.PI))
      points.push(new THREE.Vector3(x, y, backZ(x, y, 0.004)))
    }
    const ridge = new THREE.Mesh(
      track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 16, 0.013, 6, false)),
      spotSkin,
    )
    body.add(ridge)
    marks.push(ridge)
  }
  const backSpots: [number, number, number][] = [
    [-0.1, 0.6, 0.05],
    [0.12, 0.48, 0.06],
    [-0.06, 0.34, 0.042],
    [0.26, 0.66, 0.036],
    [-0.3, 0.52, 0.038],
    [0.04, 0.74, 0.034],
  ]
  for (const [x, y, radius] of backSpots) {
    const spot = new THREE.Mesh(track(new THREE.SphereGeometry(radius, 12, 10)), spotSkin)
    spot.position.set(x, y, backZ(x, y, -0.012))
    spot.scale.set(1, 1, 0.45)
    body.add(spot)
    marks.push(spot)
  }

  // ── limbs
  //
  // One unit sphere and one tapered tube per *ratio* are shared by every piece
  // that uses them; each mesh is sized by its scale. Radii are cast.py's,
  // divided by a hundred.
  const sphere = track(new THREE.SphereGeometry(1, 18, 12))
  const tubeCache = new Map<number, THREE.CylinderGeometry>()
  /** A tube with base radius 1 and top radius `ratio`, base at y=0, top at y=1. */
  const tubeOf = (ratio: number) => {
    const key = Math.round(ratio * 100)
    let geometry = tubeCache.get(key)
    if (!geometry) {
      geometry = track(new THREE.CylinderGeometry(key / 100, 1, 1, 16, 1, true))
      geometry.translate(0, 0.5, 0)
      tubeCache.set(key, geometry)
    }
    return geometry
  }
  const ball = (r: number) => {
    const mesh = part(sphere, skin)
    mesh.scale.setScalar(r)
    body.add(mesh)
    return mesh
  }
  const tube = (ratio: number, parent: THREE.Object3D = body) => {
    const mesh = part(tubeOf(ratio), skin)
    parent.add(mesh)
    return mesh
  }

  const UP = new THREE.Vector3(0, 1, 0)
  const from = new THREE.Vector3()
  const span = new THREE.Vector3()
  /** Run a tube from p to q, `r` thick at p. */
  const lay = (mesh: THREE.Object3D, p: V3, q: V3, r: number) => {
    from.set(p[0], p[1], p[2])
    span.set(q[0] - p[0], q[1] - p[1], q[2] - p[2])
    const length = span.length() || 1e-4
    mesh.position.copy(from)
    mesh.quaternion.setFromUnitVectors(UP, span.divideScalar(length))
    mesh.scale.set(r, length, r)
  }

  const handFrame = new THREE.Matrix4()
  const axisX = new THREE.Vector3()
  const axisY = new THREE.Vector3()
  const axisZ = new THREE.Vector3()
  /** Point a hand or a foot: its +y along `dir`, its +z out of the palm or sole. */
  const aim = (group: THREE.Group, at: V3, dir: V3, face: V3, side: number) => {
    axisY.set(dir[0], dir[1], dir[2]).normalize()
    axisZ.set(face[0], face[1], face[2])
    axisZ.addScaledVector(axisY, -axisZ.dot(axisY))
    if (axisZ.lengthSq() < 1e-6) axisZ.set(0, 0, 1)
    axisZ.normalize()
    // Mirrored for the right hand: the long toe and the thumb side stay on the
    // same side of the frog rather than the same side of the screen.
    axisX.crossVectors(axisY, axisZ).multiplyScalar(side)
    if (side < 0) axisZ.negate()
    handFrame.makeBasis(axisX, axisY, axisZ)
    group.quaternion.setFromRotationMatrix(handFrame)
    group.position.set(at[0], at[1], at[2])
  }

  /** A digit: a slender tube and a round tip, in skin with no ink of its own. */
  const digit = (length: number, r: number) => {
    const g = new THREE.Group()
    const shaft = new THREE.Mesh(tubeOf(0.8), skin)
    shaft.scale.set(r, length, r)
    g.add(shaft)
    const tip = new THREE.Mesh(sphere, skin)
    tip.scale.setScalar(r * 1.25)
    tip.position.y = length
    g.add(tip)
    return g
  }

  // A hand: a palm and four short fingers fanned from its far end. The palm
  // *is* the old front foot, size for size, so a hand laid flat on the ground
  // is the foot the frog always had; the fingers fold away under it.
  //
  // Fingers and toes carry no outline (the drawings' rule: small things carry
  // no ink). At 72px a finger is three pixels, and a ring of ink round the end
  // of one pointing at you is a button, not a finger.
  const FINGERS: [number, number][] = [
    [-52, 0.06],
    [-17, 0.08],
    [17, 0.078],
    [52, 0.058],
  ]
  const makeHand = () => {
    const end = new THREE.Group()
    body.add(end)
    const palm = part(sphere, skin)
    palm.scale.set(0.122, 0.17, 0.068)
    palm.position.set(0, 0.06, 0)
    end.add(palm)
    const digits: THREE.Object3D[] = []
    for (const [angle, length] of FINGERS) {
      const a = (angle * Math.PI) / 180
      const finger = digit(length, 0.02)
      finger.position.set(Math.sin(a) * 0.07, 0.06 + Math.cos(a) * 0.13, 0)
      finger.rotation.z = -a
      end.add(finger)
      digits.push(finger)
    }
    return { end, digits }
  }

  // A foot: the long foot and five webbed toes, the fourth the longest, and the
  // web between them a flat fill with no outline (small things carry no ink).
  const TOES: [number, number][] = [
    [-34, 0.07],
    [-17, 0.1],
    [0, 0.13],
    [17, 0.17],
    [34, 0.12],
  ]
  const webShape = new THREE.Shape()
  webShape.moveTo(0, 0)
  TOES.forEach(([angle, length], i) => {
    const a = (angle * Math.PI) / 180
    const x = Math.sin(a) * length * 0.72
    const y = Math.cos(a) * length * 0.72
    if (i === 0) webShape.lineTo(x, y)
    else {
      const [pa, pl] = TOES[i - 1]
      const mid = (((pa + angle) / 2) * Math.PI) / 180
      const ml = ((pl + length) / 2) * 0.72 * 0.62
      webShape.quadraticCurveTo(Math.sin(mid) * ml, Math.cos(mid) * ml, x, y)
    }
  })
  webShape.lineTo(0, 0)
  const webGeometry = track(new THREE.ShapeGeometry(webShape))
  const makeFoot = () => {
    const end = new THREE.Group()
    body.add(end)
    const digits: THREE.Object3D[] = []
    for (const [, length] of TOES) {
      const toe = digit(length, 0.018)
      end.add(toe)
      digits.push(toe)
    }
    const web = new THREE.Mesh(webGeometry, puffSkin)
    web.material.side = THREE.DoubleSide
    end.add(web)
    return { end, digits, web }
  }

  const arms: Limb[] = [0, 1].map(() => {
    const joints = [ball(0.066), ball(0.054), ball(0.042)]
    const tubes = [tube(0.82), tube(0.78)]
    const { end, digits } = makeHand()
    return { joints, tubes, end, digits }
  })
  const legs: Limb[] = [0, 1].map(() => {
    // Hip, knee, ankle, ball of the foot.
    const joints = [ball(0.2), ball(0.12), ball(0.048), ball(0.036)]
    const tubes = [tube(0.62), tube(0.65), tube(0.78)]
    const { end, digits, web } = makeFoot()
    return { joints, tubes, end, digits, web }
  })

  const placeArm = (limb: Limb, a: LiveArm, side: number) => {
    limb.joints[0].position.set(a.shoulder[0], a.shoulder[1], a.shoulder[2])
    limb.joints[1].position.set(a.elbow[0], a.elbow[1], a.elbow[2])
    limb.joints[2].position.set(a.wrist[0], a.wrist[1], a.wrist[2])
    lay(limb.tubes[0], a.shoulder, a.elbow, 0.066)
    lay(limb.tubes[1], a.elbow, a.wrist, 0.054)
    aim(limb.end, a.wrist, a.hand, a.palm, side)
    const out = Math.max(0, Math.min(1, a.fingers))
    for (const finger of limb.digits) {
      finger.visible = out > 0.05
      finger.scale.setScalar(out)
    }
  }

  const placeLeg = (limb: Limb, l: LiveLeg, side: number) => {
    const thigh = l.thigh
    const knee = thigh * 0.62
    limb.joints[0].position.set(l.hip[0], l.hip[1], l.hip[2])
    // A touch flatter than round, which is the haunch's shape: sat on, its
    // bottom clears the ground by the same pixel the old haunch did.
    limb.joints[0].scale.set(thigh, thigh * 0.94, thigh)
    limb.joints[1].position.set(l.knee[0], l.knee[1], l.knee[2])
    limb.joints[1].scale.setScalar(Math.max(knee, 0.074))
    limb.joints[2].position.set(l.ankle[0], l.ankle[1], l.ankle[2])
    limb.joints[3].position.set(l.ball[0], l.ball[1], l.ball[2])
    lay(limb.tubes[0], l.hip, l.knee, thigh)
    lay(limb.tubes[1], l.knee, l.ankle, 0.074)
    lay(limb.tubes[2], l.ankle, l.ball, 0.046)
    aim(limb.end, l.ball, l.toe, l.sole, side)
    // A resting foot draws its toes in as well as together.
    const reach = 0.55 + 0.45 * l.spread
    TOES.forEach(([angle], i) => {
      limb.digits[i].rotation.z = -(angle * Math.PI * l.spread) / 180
      limb.digits[i].scale.set(1, reach, 1)
    })
    if (limb.web) limb.web.scale.set(Math.max(0.2, l.spread), 1, 1)
  }

  const applyPose = (pose: LivePose) => {
    placeArm(arms[0], pose.arms[0], 1)
    placeArm(arms[1], pose.arms[1], -1)
    placeLeg(legs[0], pose.legs[0], 1)
    placeLeg(legs[1], pose.legs[1], -1)
  }

  // ── the turn
  //
  // The drawings are not one solid: from the front the frog is a tall round
  // blob with its eyes on top, from the side a long low body with the head
  // pushed forward. No single shape is both, and the frog that is drawn is the
  // frog people will recognise, so the model leans towards whichever view it
  // is closest to: the body goes long and low, and everything on the face
  // goes forward with the head. Under an orthographic camera nobody can see a
  // frog change shape as it turns; they see one that looks right at both ends.
  const fore = new THREE.Group()
  body.add(fore)
  for (const o of [snout, head, mouth, gob, ...nostrils, ...cheeks, ...eardrums]) fore.attach(o)
  // The torso and what is drawn on it, scaled together about the torso's
  // centre; scaling the torso alone left the spots and ridges floating off a
  // surface that had moved out from under them.
  const shell = new THREE.Group()
  shell.position.y = TORSO_Y
  body.add(shell)
  for (const o of [torso, ...marks]) shell.attach(o)
  const SIDE_FORWARD = 0.22
  /** The drawing's body is tipped 16 degrees nose-up seen from the side. */
  const SIDE_PITCH = 0.26
  const EYE_ROLL = 0.95
  const SIDE_DROP = 0.07
  const SIDE_LOW = 0.16
  const SIDE_LONG = 0.1

  /** From behind, the eyes are two low bumps half sunk behind the head, not a pair of ears. */
  const BACK_SMALL = 0.13
  const BACK_LIFT = 0.04
  const BACK_FORWARD = 0.14

  const setView = (yaw: number) => {
    const side = Math.abs(Math.sin(yaw))
    const away = Math.cos(yaw) < -0.2
    profile = side > 0.85
    for (const disc of eardrums) disc.visible = side > 0.35
    for (const cheek of cheeks) cheek.visible = side > 0.35 && !away
    const back = Math.max(0, -Math.cos(yaw)) ** 2
    fore.position.set(0, -SIDE_DROP * side + BACK_LIFT * back, SIDE_FORWARD * side + BACK_FORWARD * back)
    fore.scale.setScalar(1 - BACK_SMALL * back)
    const low = 1 - SIDE_LOW * side
    shell.scale.set(1, low, 1 + SIDE_LONG * side)
    // Feet stay where they are: the torso shrinks towards its own bottom.
    shell.position.y = TORSO_Y - TORSO_B * (1 - low)
    // The skin over the back of each eye is only for a frog seen from behind.
    // From the side it would be a grey crescent across an eye that should read
    // whole, and no one angle of the cap serves both.
    for (const socket of sockets) socket.visible = Math.cos(yaw) < -0.3
    // Eyes rolled towards you, most of the way; the frog stays a frog looking
    // where it is going, and you still see that it has pupils.
    const toward = Math.cos(yaw) > -0.3 ? -Math.sin(yaw) * EYE_ROLL : 0
    for (const gaze of gazes) gaze.rotation.y = toward
    shell.rotation.x = -SIDE_PITCH * side
  }

  const shadowMap = shadowTexture()
  const shadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1, 1)),
    new THREE.MeshBasicMaterial({
      map: shadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.3,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.004
  shadow.renderOrder = -1
  root.add(shadow)

  const setColors = (next: PetColors) => {
    skin.color.setStyle(next.skin)
    belly.color.setStyle(next.belly)
    eyeWhite.color.setStyle(next.eye)
    spotSkin.color.setStyle(next.spot)
    puffSkin.color.setStyle(next.puff)
    pupil.color.setStyle(next.pupil)
    line.color.setStyle(next.line)
    lineColor.setStyle(next.line)
    shadow.material.color.setStyle(next.shadow)
  }
  setColors(colors)

  return {
    root,
    turn,
    body,
    head,
    eyes,
    pupils,
    lids,
    throat,
    mouth,
    maw,
    setGape,
    mouthAt,
    setTongue,
    tongueTip: () => ({
      x: rings[TIP_RING].x * root.scale.x + root.position.x,
      y: rings[TIP_RING].y * root.scale.x + root.position.y,
    }),
    shadow,
    applyPose,
    setView,
    setColors,
    dispose() {
      for (const geometry of geometries) geometry.dispose()
      for (const material of [skin, belly, eyeWhite, spotSkin, puffSkin, pupil, line, outline, thinOutline])
        material.dispose()
      shadow.material.dispose()
      shadowMap.dispose()
      ramp.dispose()
    },
  }
}
