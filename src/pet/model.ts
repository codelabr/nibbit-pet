import * as THREE from 'three'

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

const OUTLINE_PX = 2.1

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

/** Where the torso's front surface is at (x, y), `out` pixels proud of it. */
function faceZ(x: number, y: number, out = 0.014): number {
  const inside = 1 - (x / TORSO_A) ** 2 - ((y - TORSO_Y) / TORSO_B) ** 2
  return TORSO_C * Math.sqrt(Math.max(0, inside)) + out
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
  /** And the brush strokes of the right-click menu (`menu.ts`). */
  stroke: string
}

/** Everything the animator is allowed to move. */
export interface FrogRig {
  root: THREE.Group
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
   * The tongue, hidden until it is fired.
   *
   * Hung on `root` rather than on `body`, deliberately: the body carries the
   * squash, and a tongue that stretched and leaned with the frog's own breath
   * would have to be un-squashed again at the far end to point where it was
   * aimed. On `root` one radian is one radian.
   */
  tongue: THREE.Object3D
  tongueShaft: THREE.Object3D
  tongueTip: THREE.Object3D
  haunches: THREE.Object3D[]
  feet: THREE.Object3D[]
  shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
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
  const body = new THREE.Group()
  root.add(body)

  // The torso is the frog: head and body are one blob, the way they are in the
  // reference sticker. Everything else is a bump on it.
  const torso = part(new THREE.SphereGeometry(0.46, 40, 28), skin)
  torso.scale.set(1.04, 0.94, 0.97)
  torso.position.y = 0.44
  body.add(torso)

  // Haunches. Slightly proud of the torso so the outline draws a seam where
  // they meet, which is the line the sticker has.
  const haunches = [-1, 1].map((side) => {
    const mesh = part(new THREE.SphereGeometry(0.235, 24, 18), skin)
    mesh.scale.set(0.92, 0.86, 1.02)
    mesh.position.set(side * 0.385, 0.215, 0.03)
    body.add(mesh)
    return mesh
  })

  // Front feet, splayed forward.
  const feet = [-1, 1].map((side) => {
    const mesh = part(new THREE.SphereGeometry(0.135, 20, 14), skin)
    mesh.scale.set(0.95, 0.52, 1.35)
    mesh.position.set(side * 0.165, 0.068, 0.3)
    body.add(mesh)
    return mesh
  })

  // The throat sac sits *inside* the torso at rest, so it costs nothing until
  // it inflates past the surface — at which point its outline comes with it.
  const throat = part(new THREE.SphereGeometry(0.2, 24, 18), belly)
  throat.scale.set(1, 0.78, 0.62)
  throat.position.set(0, 0.315, 0.235)
  body.add(throat)

  // The face rides in its own group whose origin is the torso's centre, so a
  // yaw orbits the eyes around the blob instead of sliding them across it.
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
    const dot = new THREE.Mesh(track(new THREE.SphereGeometry(0.093, 18, 14)), pupil)
    dot.position.set(side * 0.235, 0.425, 0.235)
    head.add(dot)
    pupils.push(dot)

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
    hinge.position.set(side * 0.235, 0.42, 0.085)
    head.add(hinge)
    const cap = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.25, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2)),
      skin,
    )
    hinge.add(cap)
    hinge.rotation.x = -Math.PI / 2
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
  }

  // The tongue. Points straight up at rest and is aimed by rotating the group,
  // so the only number the animator writes is an angle and a length. It sits a
  // little proud of the face (z past the torso's own surface) so that it always
  // draws in front of the head rather than half inside it.
  const tongue = new THREE.Group()
  tongue.position.set(0, 0.6, 0.5)
  tongue.visible = false
  root.add(tongue)
  const tongueShaft = part(new THREE.CylinderGeometry(0.05, 0.062, 1, 8), belly)
  // Base at the mouth, so scaling y is a length and not a stretch about the
  // middle — half a tongue sticking backwards out of the frog's head is a
  // memorable bug.
  tongueShaft.geometry.translate(0, 0.5, 0)
  tongue.add(tongueShaft)
  const tongueTip = part(new THREE.SphereGeometry(0.075, 12, 10), belly)
  tongue.add(tongueTip)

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
    pupil.color.setStyle(next.pupil)
    line.color.setStyle(next.line)
    lineColor.setStyle(next.line)
    shadow.material.color.setStyle(next.shadow)
  }
  setColors(colors)

  return {
    root,
    body,
    head,
    eyes,
    pupils,
    lids,
    throat,
    mouth,
    maw,
    tongue,
    tongueShaft,
    tongueTip,
    haunches,
    feet,
    shadow,
    setColors,
    dispose() {
      for (const geometry of geometries) geometry.dispose()
      for (const material of [skin, belly, eyeWhite, spotSkin, pupil, line, outline])
        material.dispose()
      shadow.material.dispose()
      shadowMap.dispose()
      ramp.dispose()
    },
  }
}
