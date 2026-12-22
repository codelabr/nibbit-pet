import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GROUND_PX } from './geometry'
import { outlineMaterial, toonRamp } from './model'

/**
 * The frog's own menu, opened by a right-click on the frog and on nothing else.
 *
 * The frog sits under a soap-bubble dome. Out of it run lengths of fishing
 * line, pulled taut, tied on at its surface; at the far end of each hangs a
 * small bubble, and in each small
 * bubble an object turns over on its own — a gear, an eye, a question mark.
 * Closing the menu pops the big bubble and reels the small ones in.
 *
 * Everything is drawn in the frog's scene with the frog's materials — toon
 * bands and the inverted-hull outline — so it is the same kind of thing as the
 * animal and its leaf, not stickers laid over them.
 *
 * What an item *does* is not this module's business: an item is an id, a label
 * and a glyph, and the page decides what the id means. Adding a feature later is
 * adding an item, not touching the drawing.
 *
 * World units are CSS pixels with y up from the ground line (rule 35).
 */

/** Which object floats in an item's bubble. */
export type Glyph = 'gear' | 'eye-off' | 'soon' | 'more'

export interface MenuItem {
  id: string
  label: string
  glyph: Glyph
  /** A placeholder: pressed, it shakes its head rather than doing anything. */
  soon?: boolean
}

export interface MenuColors {
  /** An object that does something: the frog's belly, light, so ink reads on it. */
  face: string
  /** A placeholder: the frog's skin, a step darker — present, not yet alive. */
  soonFace: string
  /** The objects' outline: the frog's own outline ink. */
  line: string
  /** The bubble's edge and the fishing line: ink on paper, pale at night (`--pet-stroke`). */
  stroke: string
  /** The bubbles' film: the whites of the frog's eyes — a film is bright, never grey. */
  film: string
  /** The shine on a bubble and a glint on a line: the whites of the frog's eyes. */
  shine: string
}

export interface FanMenu {
  root: THREE.Group
  /** Opening or open: taking input. */
  readonly open: boolean
  /** On screen at all, the closing animation included. */
  readonly shown: boolean
  readonly hovered: number
  /** How tall an item is, for whoever places a label over one. */
  readonly size: number
  show: (items: MenuItem[], cx: number, cy: number) => void
  hide: () => void
  /** The frog moved (it rides windows): the fan comes with it. */
  follow: (cx: number, cy: number) => void
  /** Which item is under a world point, or -1. */
  pick: (x: number, y: number) => number
  setHover: (index: number) => void
  /** A placeholder pressed: it wobbles, no. */
  shake: (index: number) => void
  /** An item's centre in world coordinates, as drawn right now. */
  at: (index: number) => { x: number; y: number }
  step: (dt: number, now: number) => void
  busy: () => boolean
  setColors: (colors: MenuColors) => void
  dispose: () => void
}

/**
 * Six on one arc, and no more. Anything past six is cut here; the day there
 * are more, the sixth becomes the `more` glyph and opens the rest.
 */
export const MENU_MAX = 6

const DEG = Math.PI / 180
/** Spacing between neighbours on the arc, widest first. 22° is where they nearly touch. */
const STEPS = [34, 30, 26, 22].map((d) => d * DEG)
/** Where the fan may point, best first: up, then leaning off whichever edge is near. */
const AIMS = [90, 62, 118, 34, 146, 6, 174, -28, 208, -90].map((d) => d * DEG)

/*
 * The lines are fishing line: a hair, half there, dead straight because it is
 * under tension. What says "nylon" rather than "string" is that it is barely
 * seen until the light runs down it — so it is ink at half strength, and every
 * few seconds a glint travels from the bubble to the item.
 */
const LINE_PX = 1.1
const LINE_ALPHA = 0.55
const GLINT_PX = 11

/*
 * A soap bubble is bright at its edge, not dark. The first build gave these
 * the frog's own drawing — a 2.4px ink edge, a grey film, a clear shadow
 * crescent — and on a real desktop, white behind it, that read as a grey
 * ring: a glass ball, not a film. What carries the bubble now is light — a
 * pale film, the rainbow, the shine — with the ink down to a hairline at half
 * strength, there to say where the edge is and nothing more.
 */
/** The big bubble's ink edge at its heaviest, on the side away from the light. */
const RIM_PX = 1.3
/** A small bubble's: lighter again, or six of them shout over the frog. */
const ORB_RIM_PX = 0.9
/** How dark the edge is drawn: a hairline, not an outline. */
const RIM_ALPHA = 0.5
/** Where the light comes from, as on the frog: up and to the left. */
const LIGHT = new THREE.Vector2(-0.62, 0.78).normalize()
/** How long the bubble takes to blow up before the lines run out of it. */
const BLOW = 0.14
/** The pop: droplets thrown off the skin, and how long they last at most. */
const DROPS = 12
const POP = 0.38
/** The burst lines round a pop. */
const BURSTS = 7
/** The dome, as angles: from a little below level on the right, over the top, to the same on the left. */
const DOME_FROM = -20 * DEG
const DOME_SWEEP = 220 * DEG

/*
 * A plain sphere. For a few builds the lines pulled necks of film up out of
 * the skin where they were tied on; they were taken out again because the
 * bubble reads better round, and the lines say "tied on" well enough without
 * them.
 */
const BUBBLE_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying float vHeight;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vHeight = position.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

/*
 * Under an orthographic camera a sphere is a disc, and what makes it a ball is
 * entirely how it is shaded. Layers, each composited over the last:
 *  - the film: nothing where it faces you, a sheen gathering at the rim, which
 *    is how a soap film looks — you see it where you look through it slant;
 *  - a rainbow over that, towards the rim: a soap film's colour is its
 *    thickness at a slant, so the hue runs in rings and wanders as it drains;
 *  - a crescent of faint ink on the side away from the light, the one thing
 *    that turns a ring into something round;
 *  - the edge, in ink, measured in pixels in from the silhouette so it is a
 *    line and not a gradient, heaviest away from the light and lifting off
 *    entirely towards it: a drawn bubble is left open where the shine is.
 * `uDome` fades the lower half away, for the big bubble: it is over the frog.
 */
const BUBBLE_FRAGMENT = /* glsl */ `
  uniform vec3 uInk;
  uniform vec3 uFilm;
  uniform vec2 uLight;
  uniform float uRadius;
  uniform float uRim;
  uniform float uFade;
  uniform float uTime;
  uniform float uSheen;
  uniform float uDome;
  varying vec3 vNormal;
  varying float vHeight;
  void main() {
    vec3 n = normalize(vNormal);
    float across = length(n.xy);
    float toward = dot(n.xy / max(across, 1e-4), uLight);
    float inPx = (1.0 - across) * uRadius;

    float filmA = pow(1.0 - n.z, 2.4) * 0.32;

    float thickness = (1.0 - n.z) * 1.7
      + 0.22 * sin(n.x * 3.1 + uTime * 0.55)
      + 0.18 * sin(n.y * 4.3 - uTime * 0.4);
    vec3 hue = 0.5 + 0.5 * cos(6.28318 * (thickness + vec3(0.0, 0.33, 0.67)));
    hue = pow(mix(hue, vec3(1.0), 0.3), vec3(2.2));
    // From halfway out: further in, it tints whatever is inside rather than the bubble.
    float sheenA = smoothstep(0.5, 0.97, across) * 0.3 * uSheen;

    float shadeA = smoothstep(0.45, 0.97, across) * smoothstep(0.15, -0.85, toward) * 0.05;
    float width = uRim * smoothstep(0.62, -0.3, toward);
    float inkA = (1.0 - smoothstep(width - 0.6, width + 0.6, inPx))
      * smoothstep(0.1, 0.5, width) * ${RIM_ALPHA.toFixed(2)};

    vec3 p = uFilm * filmA;
    float a = filmA;
    p = hue * sheenA + p * (1.0 - sheenA);
    a = sheenA + a * (1.0 - sheenA);
    p = uInk * shadeA + p * (1.0 - shadeA);
    a = shadeA + a * (1.0 - shadeA);
    p = uInk * inkA + p * (1.0 - inkA);
    a = inkA + a * (1.0 - inkA);
    // Below its middle the dome thins away like a brush running dry.
    float dome = mix(1.0, smoothstep(-0.62, 0.18, vHeight), uDome);
    gl_FragColor = vec4(p / max(a, 1e-4), a * dome * uFade);
    #include <colorspace_fragment>
  }
`

/**
 * A stroke: a ribbon along a path, its width a function of how far along it is.
 * `at` and `width` take t in 0..1.
 */
function strokeGeometry(
  segments: number,
  at: (t: number) => readonly [number, number],
  width: (t: number) => number,
): THREE.BufferGeometry {
  const positions = new Float32Array((segments + 1) * 6)
  const index: number[] = []
  const e = 0.5 / segments
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments
    const [x, y] = at(t)
    const [ax, ay] = at(Math.max(0, t - e))
    const [bx, by] = at(Math.min(1, t + e))
    let nx = -(by - ay)
    let ny = bx - ax
    const length = Math.hypot(nx, ny) || 1
    nx /= length
    ny /= length
    const half = width(t) / 2
    positions.set([x + nx * half, y + ny * half, 0, x - nx * half, y - ny * half, 0], i * 6)
    if (i < segments) {
      const a = i * 2
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(index)
  return geometry
}

/**
 * The outline's copy of a shape: the same surface with its seams welded and
 * its normals averaged. The outline pushes every vertex out along its normal,
 * and a hard edge — a gear tooth, a seam — has two normals at one corner, so
 * the outline splits open there. Averaged, it goes round the corner.
 */
function hullOf(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const bare = new THREE.BufferGeometry()
  bare.setAttribute('position', geometry.getAttribute('position'))
  if (geometry.index) bare.setIndex(geometry.index)
  const welded = mergeVertices(bare, 1e-3)
  welded.computeVertexNormals()
  return welded
}

/** A gear, flat, toothed and holed, extruded into a thick coin. */
function gearGeometry(): THREE.BufferGeometry {
  // Few and deep: at thirty pixels eight fine teeth blur into a lumpy coin.
  const teeth = 6
  const outer = 0.52
  const rootR = 0.34
  const shape = new THREE.Shape()
  const tooth = (Math.PI * 2) / teeth
  for (let i = 0; i < teeth; i += 1) {
    const a = i * tooth
    const points: [number, number][] = [
      [rootR, a - tooth * 0.27],
      [outer, a - tooth * 0.17],
      [outer, a + tooth * 0.17],
      [rootR, a + tooth * 0.27],
    ]
    points.forEach(([r, angle], k) => {
      const x = Math.cos(angle) * r
      const y = Math.sin(angle) * r
      if (i === 0 && k === 0) shape.moveTo(x, y)
      else shape.lineTo(x, y)
    })
  }
  shape.closePath()
  const hole = new THREE.Path()
  hole.absarc(0, 0, 0.13, 0, Math.PI * 2, true)
  shape.holes.push(hole)
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.2,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
    curveSegments: 8,
  })
  geometry.center()
  return geometry
}

/** A question mark: a tube along the hook, and the dot under it. */
function questionGeometry(): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3(
    [
      [-0.2, 0.24],
      [-0.13, 0.4],
      [0.03, 0.46],
      [0.19, 0.37],
      [0.2, 0.19],
      [0.06, 0.07],
      [0.0, -0.05],
      [0.0, -0.13],
    ].map(([x, y]) => new THREE.Vector3(x, y - 0.06, 0)),
  )
  return new THREE.TubeGeometry(curve, 40, 0.072, 10, false)
}

/** One item in the fan: its little bubble, what is in it, and its line. */
interface Slot {
  /** At the item's centre; scaled by how far out it is and the hover swell. */
  pivot: THREE.Group
  /** What floats inside, and how it moves. */
  thing: THREE.Group
  animate: (t: number, dt: number, energy: number) => void
  line: THREE.Mesh
  glint: THREE.Mesh
  angle: number
  /** How far it has come out, 0..1 with overshoot. */
  pop: number
  popV: number
  /** Hover swell. */
  swell: number
  swellV: number
  /** How much the hover has woken what is inside, 0..1. */
  energy: number
  energyV: number
  /** The no-no wobble of a placeholder. */
  shakeV: number
  shake: number
  /** Its own clock, so six things do not move in step. */
  clock: number
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const ease = (t: number) => 1 - (1 - t) ** 3

export function buildMenu(petPx: number, colors: MenuColors, calm: boolean): FanMenu {
  const root = new THREE.Group()
  // In front of everything else in the scene: a menu is the thing being used.
  root.position.z = 300
  root.visible = false

  /** A small bubble's radius. */
  const ORB = Math.round(petPx * 0.3)
  /** From the big bubble's middle to a small one's. */
  const REACH = petPx * 1.92
  /** The big bubble's radius. */
  const BUBBLE = petPx * 0.8

  const ramp = toonRamp()
  const face = new THREE.MeshToonMaterial({ gradientMap: ramp })
  const soonFace = new THREE.MeshToonMaterial({ gradientMap: ramp })
  const white = new THREE.MeshToonMaterial({ gradientMap: ramp })
  // The lid: a cap, seen from inside when it is parked behind the eye.
  const lidFace = new THREE.MeshToonMaterial({ gradientMap: ramp, side: THREE.DoubleSide })
  const lineColor = new THREE.Color()
  const pupil = new THREE.MeshBasicMaterial({ color: lineColor })
  // A finer outline than the frog's: these objects are a third of its size.
  const outline = outlineMaterial(lineColor)
  outline.uniforms.uThickness.value = 1.5
  // Opaque ink, for the pop: a droplet shrinks to nothing rather than thinning.
  // Both sides, because a ribbon winds whichever way its path turns.
  const ink = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  const lineInk = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: LINE_ALPHA,
    depthWrite: false,
    side: THREE.DoubleSide,
  })

  const skinUniforms = (rim: number, radius: number, dome: number) => ({
    uInk: { value: new THREE.Color() },
    uFilm: { value: new THREE.Color() },
    uLight: { value: LIGHT },
    uRadius: { value: radius },
    uRim: { value: rim },
    uFade: { value: 1 },
    uTime: { value: 0 },
    uSheen: { value: 1 },
    uDome: { value: dome },
  })
  const skinOf = (rim: number, radius: number, dome: number) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: skinUniforms(rim, radius, dome),
      vertexShader: BUBBLE_VERTEX,
      fragmentShader: BUBBLE_FRAGMENT,
    })

  // ── The big bubble. A unit sphere in a group scaled to the bubble's size, so
  // the shine painted on it rides every wobble.
  const bubble = new THREE.Group()
  root.add(bubble)
  const sphere = new THREE.SphereGeometry(1, 64, 32)
  const skin = skinOf(RIM_PX, BUBBLE, 1)
  bubble.add(new THREE.Mesh(sphere, skin))

  // The shine: a window reflected in the skin, as a cartoon draws it — a
  // curved streak towards the light and a dot a little after it. Built in a
  // bubble's unit space, so a width is pixels over the radius.
  const shine = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const shineArc = (radius: number, heaviest: number) =>
    strokeGeometry(
      20,
      (t) => {
        const a = (108 + 44 * t) * DEG
        return [Math.cos(a) * 0.74, Math.sin(a) * 0.74] as const
      },
      (t) => (heaviest / radius) * Math.sin(Math.PI * t) ** 0.7,
    )
  function addShine(group: THREE.Group, streak: THREE.BufferGeometry, dot: THREE.BufferGeometry) {
    const arc = new THREE.Mesh(streak, shine)
    arc.position.z = 1.02
    const spot = new THREE.Mesh(dot, shine)
    spot.position.set(Math.cos(166 * DEG) * 0.72, Math.sin(166 * DEG) * 0.72, 1.02)
    group.add(arc, spot)
  }
  const bigStreak = shineArc(BUBBLE, 4.2)
  const bigDot = new THREE.CircleGeometry(2.1 / BUBBLE, 14)
  addShine(bubble, bigStreak, bigDot)

  /** How blown up it is: 0..1, overshooting on the way. */
  let blow = 0
  let blowV = 0
  /** The jelly of a bubble just blown: stretched one way, then the other. */
  let jiggle = 0
  let sx = 1
  let sy = 1

  // ── The small bubbles: one skin for all six, full spheres — they hang in
  // the air, there is nothing for them to sit on.
  const orbSphere = new THREE.SphereGeometry(1, 40, 24)
  const orbSkin = skinOf(ORB_RIM_PX, ORB, 0)
  const orbStreak = shineArc(ORB, 2.6)
  const orbDot = new THREE.CircleGeometry(1.5 / ORB, 12)

  // ── What floats in them. Built once, shared by every item that shows it.
  const gear = gearGeometry()
  const gearHull = hullOf(gear)
  const eyeball = new THREE.SphereGeometry(0.42, 28, 18)
  const eyeballHull = hullOf(eyeball)
  const pupilBall = new THREE.SphereGeometry(0.17, 18, 12)
  // Larger than the eye, so the pupil standing proud of it is covered too
  // (the frog's own lid, rule 41e in the web app).
  const lid = new THREE.SphereGeometry(0.5, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2)
  const question = questionGeometry()
  const questionHull = hullOf(question)
  const knob = new THREE.SphereGeometry(0.072, 12, 8)
  const knobHull = hullOf(knob)
  const questionDot = new THREE.SphereGeometry(0.088, 14, 10)
  const questionDotHull = hullOf(questionDot)
  const bead = new THREE.SphereGeometry(0.14, 18, 12)
  const beadHull = hullOf(bead)

  function part(geometry: THREE.BufferGeometry, hull: THREE.BufferGeometry | null, material: THREE.Material) {
    const mesh = new THREE.Mesh(geometry, material)
    if (hull) mesh.add(new THREE.Mesh(hull, outline))
    return mesh
  }

  /**
   * The object for a glyph, and how it moves. `energy` is the hover, 0..1:
   * pointing at an item wakes the thing inside it, which is the answer a
   * pointer wants — this one, yes.
   */
  function thingFor(item: MenuItem): Pick<Slot, 'thing' | 'animate'> {
    const thing = new THREE.Group()
    const body = item.soon ? soonFace : face
    if (item.glyph === 'gear') {
      const wheel = part(gear, gearHull, body)
      // Tipped towards the light, so it reads as a thick coin and not a cut-out.
      // Face on it is a flat cut-out; tipped this far its thickness shows, and
      // any further the teeth fold into one another.
      thing.rotation.set(-0.55, 0.4, 0)
      // Its teeth are its widest part and stood out to 0.68 of the bubble's
      // radius, into the rim: the film and the edge drew over the tips and the
      // gear looked cut off. At 0.8 it sits inside with the eye's margin.
      wheel.scale.setScalar(0.8)
      thing.add(wheel)
      return {
        thing,
        animate: (_t, dt, energy) => {
          wheel.rotation.z -= dt * (0.7 + 5 * energy)
        },
      }
    }
    if (item.glyph === 'eye-off') {
      // An eye — the frog's own, white with an ink pupil — that grows sleepy,
      // and shuts when you point at it: hiding is going to sleep.
      const ball = part(eyeball, eyeballHull, white)
      const look = new THREE.Group()
      const dot = new THREE.Mesh(pupilBall, pupil)
      dot.scale.set(1, 1, 0.45)
      dot.position.z = 0.4
      look.add(dot)
      const hinge = new THREE.Group()
      hinge.add(new THREE.Mesh(lid, lidFace))
      thing.add(ball, look, hinge)
      thing.rotation.y = 0.25
      let shut = 0
      let shutV = 0
      return {
        thing,
        animate: (t, dt, energy) => {
          look.rotation.y = Math.sin(t * 0.9) * 0.38
          look.rotation.x = Math.sin(t * 0.55) * 0.18
          // A blink every few seconds, and heavy lids under the pointer.
          const cycle = t % 3.4
          const blink = cycle < 0.16 ? Math.sin((cycle / 0.16) * Math.PI) : 0
          // Resting a little heavy-lidded — any more and the lid is over the
          // pupil, and an eye without its pupil is a ball.
          const target = Math.max(blink, 0.12 + 0.88 * energy)
          shutV += ((target - shut) * 220 - shutV * 22) * dt
          shut += shutV * dt
          hinge.rotation.x = -Math.PI / 2 + clamp(shut, 0, 1) * Math.PI
        },
      }
    }
    if (item.glyph === 'soon') {
      const hook = part(question, questionHull, body)
      const curve = question.parameters.path
      const top = part(knob, knobHull, body)
      top.position.copy(curve.getPoint(0))
      const tail = part(knob, knobHull, body)
      tail.position.copy(curve.getPoint(1))
      const point = part(questionDot, questionDotHull, body)
      point.position.set(0, -0.36, 0)
      const mark = new THREE.Group()
      mark.add(hook, top, tail, point)
      thing.add(mark)
      let spin = 0
      return {
        thing,
        animate: (t, dt, energy) => {
          // Turning it over, wondering; under the pointer it spins.
          spin += dt * 7 * energy
          mark.rotation.y = Math.sin(t * 1.2) * 0.6 + spin
          mark.position.y = Math.sin(t * 2.1) * 0.03
        },
      }
    }
    // More: three beads circling one another.
    const ring = new THREE.Group()
    for (let i = 0; i < 3; i += 1) {
      const b = part(bead, beadHull, body)
      const a = (i / 3) * Math.PI * 2
      b.position.set(Math.cos(a) * 0.27, 0, Math.sin(a) * 0.27)
      ring.add(b)
    }
    thing.add(ring)
    thing.rotation.x = 0.5
    return {
      thing,
      animate: (_t, dt, energy) => {
        ring.rotation.y += dt * (1 + 4 * energy)
      },
    }
  }

  // ── The line: a unit quad stretched between its two ends, and its glint, a
  // short bright stroke that runs down it.
  const lineShape = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0)
  const glintShape = strokeGeometry(
    8,
    (t) => [t, 0] as const,
    (t) => LINE_PX * 1.6 * Math.sin(Math.PI * t),
  )

  // ── The pop: the skin goes in a frame, and what is left is a few droplets
  // thrown off it and a ring of short burst lines — the two marks a comic
  // draws for a bubble that has just been there. Fixed pools, like the puffs:
  // a pop is the one moment somebody is looking, and it allocates nothing.
  const dropShape = new THREE.CircleGeometry(1, 12)
  const drops = Array.from({ length: DROPS }, () => {
    const mesh = new THREE.Mesh(dropShape, ink)
    mesh.visible = false
    root.add(mesh)
    return { mesh, x: 0, y: 0, vx: 0, vy: 0, size: 0, life: 0 }
  })
  const burstShape = strokeGeometry(
    8,
    (t) => [t, 0] as const,
    (t) => 1.6 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.6,
  )
  const bursts = Array.from({ length: BURSTS }, () => {
    const mesh = new THREE.Mesh(burstShape, ink)
    mesh.visible = false
    root.add(mesh)
    return mesh
  })
  /** Seconds since the pop; past `POP` there is nothing left of it. */
  let popAge = POP
  let popX = 0
  let popY = 0
  let popR = BUBBLE

  let slots: Slot[] = []
  let isOpen = false
  let shown = false
  let age = 0
  let closeAge = 0
  let hovered = -1
  let cx = 0
  let cy = 0

  function clear() {
    for (const slot of slots) {
      root.remove(slot.pivot)
      root.remove(slot.line)
      root.remove(slot.glint)
    }
    slots = []
  }

  /**
   * Where the fan points and how far apart its items are: the widest spacing
   * at which every item, and the label over it, is on screen, and at that
   * spacing the first aim in `AIMS`. A frog in a corner has a quarter of a
   * circle to fan into, and six items 34° apart need half of one, so in a
   * corner they close up — down to a spacing where they still do not touch.
   */
  function aim(count: number, x: number, y: number): { centre: number; step: number } {
    const top = window.innerHeight - GROUND_PX
    const width = window.innerWidth
    const margin = ORB * 1.2
    // Room above an item for its label.
    const label = 30
    let best = { centre: AIMS[0], step: STEPS[STEPS.length - 1] }
    let bestFit = -1
    for (const step of STEPS) {
      const spread = (count - 1) * step
      for (const centre of AIMS) {
        let fit = 0
        for (let i = 0; i < count; i += 1) {
          const a = centre + spread / 2 - i * step
          const px = x + Math.cos(a) * REACH
          const py = y + Math.sin(a) * REACH
          if (px > margin && px < width - margin && py > margin && py < top - margin - label) fit += 1
        }
        if (fit === count) return { centre, step }
        if (fit > bestFit) {
          bestFit = fit
          best = { centre, step }
        }
      }
    }
    return best
  }

  /** The bubble's surface along an angle, as stretched right now: an ellipse. */
  function surface(angle: number) {
    const r = BUBBLE * Math.max(0.001, blow)
    return r / Math.hypot(Math.cos(angle) / sx, Math.sin(angle) / sy)
  }

  function show(items: MenuItem[], x: number, y: number) {
    clear()
    cx = x
    cy = y
    const list = items.slice(0, MENU_MAX)
    const { centre, step } = aim(list.length, x, y)
    const spread = (list.length - 1) * step
    list.forEach((item, i) => {
      const pivot = new THREE.Group()
      const orb = new THREE.Group()
      orb.scale.setScalar(ORB)
      orb.add(new THREE.Mesh(orbSphere, orbSkin))
      addShine(orb, orbStreak, orbDot)
      const { thing, animate } = thingFor(item)
      thing.scale.multiplyScalar(ORB * 1.3)
      pivot.add(thing, orb)
      const line = new THREE.Mesh(lineShape, lineInk)
      line.position.z = -30
      const glint = new THREE.Mesh(glintShape, shine)
      glint.position.z = -29
      glint.visible = false
      root.add(line, glint, pivot)
      const slot: Slot = {
        pivot,
        thing,
        animate,
        line,
        glint,
        angle: centre + spread / 2 - i * step,
        pop: calm ? 1 : 0,
        popV: 0,
        swell: 1,
        swellV: 0,
        energy: 0,
        energyV: 0,
        shake: 0,
        shakeV: 0,
        clock: i * 1.37,
      }
      // Posed once, so a frozen (reduced-motion) menu still shows each thing
      // the right way round.
      animate(slot.clock, 0, 0)
      slots.push(slot)
    })

    // Blown from small, not from nothing: a bubble starts as a skin across
    // something, and a dot that swells reads as one where a speck does not.
    blow = calm ? 1 : 0.18
    blowV = 0
    jiggle = calm ? 0 : 1
    sx = 1
    sy = 1
    bubble.visible = true
    bubble.position.set(cx, cy, 0)
    hovered = -1
    age = 0
    closeAge = 0
    isOpen = true
    shown = true
    root.visible = true
  }

  function pop() {
    popAge = 0
    popX = cx
    popY = cy
    popR = BUBBLE * Math.max(0.2, blow)
    bubble.visible = false
    drops.forEach((drop, i) => {
      // Spread over the dome — the part there was to burst — but not evenly:
      // a burst is never tidy.
      const a = DOME_FROM + (i / (DROPS - 1)) * DOME_SWEEP + (Math.random() - 0.5) * 0.4
      const speed = 70 + Math.random() * 90
      drop.x = popX + Math.cos(a) * popR
      drop.y = popY + Math.sin(a) * popR
      drop.vx = Math.cos(a) * speed
      drop.vy = Math.sin(a) * speed + 30
      drop.size = 1.2 + Math.random() * 1.5
      drop.life = POP * (0.6 + Math.random() * 0.4)
      drop.mesh.visible = true
    })
    bursts.forEach((mesh, i) => {
      mesh.rotation.z = DOME_FROM + ((i + 0.5) / BURSTS) * DOME_SWEEP
      mesh.visible = true
    })
  }

  function stepPop(dt: number) {
    if (popAge >= POP) return
    popAge += dt
    for (const drop of drops) {
      const left = 1 - popAge / drop.life
      if (left <= 0) {
        drop.mesh.visible = false
        continue
      }
      drop.vy -= 420 * dt
      drop.x += drop.vx * dt
      drop.y += drop.vy * dt
      drop.mesh.position.set(drop.x, drop.y, 0)
      drop.mesh.scale.setScalar(Math.max(0.001, drop.size * Math.sqrt(left)))
    }
    // The burst lines flick out from just past the skin and are gone in a
    // sixth of a second: long enough to register, short enough to be a pop.
    const t = popAge / 0.17
    bursts.forEach((mesh, i) => {
      if (t >= 1) {
        mesh.visible = false
        return
      }
      const a = mesh.rotation.z
      const from = popR + 5 + 14 * ease(t)
      const length = 11 * Math.sin(Math.PI * t) * (i % 2 ? 0.7 : 1)
      mesh.position.set(popX + Math.cos(a) * from, popY + Math.sin(a) * from, 0)
      mesh.scale.set(Math.max(0.001, length), 1, 1)
    })
  }

  function hide() {
    if (!isOpen) return
    isOpen = false
    hovered = -1
    closeAge = 0
    if (calm) {
      shown = false
      root.visible = false
      return
    }
    pop()
  }

  /** A semi-implicit spring step (the web app's gotcha about explicit Euler). */
  function spring(value: number, velocity: number, target: number, k: number, d: number, dt: number) {
    const v = velocity + ((target - value) * k - velocity * d) * dt
    return [value + v * dt, v] as const
  }

  function step(dt: number, now: number) {
    if (!shown) return
    if (isOpen) age += dt
    else closeAge += dt

    // ── the bubble: blown up past its size and settling, wobbling like jelly
    // as it does, then breathing a very little for as long as it is out
    if (isOpen && !calm) {
      const [b, bV] = spring(blow, blowV, 1, 150, 10, dt)
      blow = b
      blowV = bV
      jiggle *= Math.exp(-3.6 * dt)
      const wobble =
        0.085 * jiggle * Math.sin(age * 19) + 0.011 * Math.sin(now * 0.0023) * (1 - jiggle)
      sx = 1 + wobble
      sy = 1 - wobble
    }
    bubble.position.set(cx, cy, 0)
    if (isOpen) {
      bubble.scale.set(BUBBLE * blow * sx, BUBBLE * blow * sy, BUBBLE * blow)
      skin.uniforms.uRadius.value = BUBBLE * blow
      // Held still under reduced motion: a swirl is motion too.
      if (!calm) {
        skin.uniforms.uTime.value = now * 0.001
        orbSkin.uniforms.uTime.value = now * 0.001 + 7
      }
    }
    stepPop(dt)

    slots.forEach((slot, i) => {
      // ── coming out in turn, and reeled back in all together
      if (!calm) {
        const due = age > BLOW + i * 0.045
        const target = isOpen ? (due ? 1 : 0) : 0
        const [pop, popV] = isOpen
          ? spring(slot.pop, slot.popV, target, 260, 13, dt)
          : spring(slot.pop, slot.popV, 0, 520, 34, dt)
        slot.pop = pop
        slot.popV = popV
        const [swell, swellV] = spring(slot.swell, slot.swellV, i === hovered ? 1.2 : 1, 300, 18, dt)
        slot.swell = swell
        slot.swellV = swellV
        const [energy, energyV] = spring(slot.energy, slot.energyV, i === hovered ? 1 : 0, 60, 14, dt)
        slot.energy = energy
        slot.energyV = energyV
        const [shake, shakeV] = spring(slot.shake, slot.shakeV, 0, 380, 9, dt)
        slot.shake = shake
        slot.shakeV = shakeV
        slot.clock += dt
        slot.animate(slot.clock, dt, clamp(slot.energy, 0, 1))
      } else {
        slot.pop = isOpen ? 1 : 0
        slot.swell = i === hovered ? 1.12 : 1
      }

      // ── where it hangs: out along its line, bobbing a very little — out of
      // step with the others, so the fan reads as so many things on so many
      // lines and not as one picture
      const out = 0.35 + 0.65 * clamp(slot.pop, 0, 1.2)
      const bob = calm ? 0 : Math.sin(now * 0.0011 + i * 1.7)
      const px = cx + Math.cos(slot.angle) * REACH * out + slot.shake * 7
      const py = cy + Math.sin(slot.angle) * REACH * out + bob * 2.5
      slot.pivot.position.set(px, py, 0)
      slot.pivot.scale.setScalar(Math.max(0.001, slot.pop * slot.swell))
      slot.thing.rotation.z = slot.shake * 0.6

      // ── the line: tied to the skin, straight to the small bubble's skin
      const angle = Math.atan2(py - cy, px - cx)
      const reeled = isOpen ? 1 : 1 - clamp(closeAge / 0.08, 0, 1)
      const runOut = calm ? 1 : ease(clamp((age - BLOW - i * 0.04) / 0.16, 0, 1))
      const tie = surface(angle)
      const ax = cx + Math.cos(angle) * tie
      const ay = cy + Math.sin(angle) * tie
      const reach = Math.hypot(px - ax, py - ay) - ORB * slot.pop * slot.swell
      const length = Math.max(0.001, reach * runOut * reeled)
      slot.line.visible = reach > 1
      slot.line.position.set(ax, ay, -30)
      slot.line.rotation.z = angle
      slot.line.scale.set(length, LINE_PX, 1)

      // The glint: every few seconds the light runs down the line, bubble to
      // item, and is gone. Most of the time there is none — nylon is the thing
      // you see only when it catches the light.
      const phase = (now * 0.00045 + i * 0.21) % 1
      const running = !calm && isOpen && runOut >= 1 && phase < 0.4 && length > GLINT_PX * 2
      slot.glint.visible = running
      if (running) {
        const along = (phase / 0.4) * (length - GLINT_PX)
        slot.glint.position.set(ax + Math.cos(angle) * along, ay + Math.sin(angle) * along, -29)
        slot.glint.rotation.z = angle
        slot.glint.scale.set(GLINT_PX, 1, 1)
      }
    })

    if (!isOpen && closeAge > POP) {
      shown = false
      root.visible = false
    }
  }

  function applyColors(next: MenuColors) {
    face.color.setStyle(next.face)
    soonFace.color.setStyle(next.soonFace)
    lidFace.color.setStyle(next.soonFace)
    white.color.setStyle(next.shine)
    lineColor.setStyle(next.line)
    // A material copies a colour handed to it, so this one is set, not shared.
    pupil.color.copy(lineColor)
    ink.color.setStyle(next.stroke)
    lineInk.color.setStyle(next.stroke)
    for (const material of [skin, orbSkin]) {
      material.uniforms.uInk.value.setStyle(next.stroke)
      material.uniforms.uFilm.value.setStyle(next.film)
    }
    shine.color.setStyle(next.shine)
  }
  applyColors(colors)

  return {
    root,
    get open() {
      return isOpen
    },
    get shown() {
      return shown
    },
    get hovered() {
      return hovered
    },
    size: ORB * 1.5,
    show,
    hide,
    follow(x, y) {
      cx = x
      cy = y
    },
    pick(x, y) {
      if (!isOpen) return -1
      let best = -1
      let bestD = ORB * 1.3
      slots.forEach((slot, i) => {
        const d = Math.hypot(slot.pivot.position.x - x, slot.pivot.position.y - y)
        if (d < bestD) {
          bestD = d
          best = i
        }
      })
      return best
    },
    setHover(index) {
      hovered = index
    },
    shake(index) {
      const slot = slots[index]
      if (slot && !calm) slot.shakeV += 9
    },
    at(index) {
      const slot = slots[index]
      return slot ? { x: slot.pivot.position.x, y: slot.pivot.position.y } : { x: cx, y: cy }
    },
    step,
    busy: () => shown,
    setColors: applyColors,
    dispose() {
      clear()
      for (const geometry of [
        sphere,
        bigStreak,
        bigDot,
        orbSphere,
        orbStreak,
        orbDot,
        gear,
        gearHull,
        eyeball,
        eyeballHull,
        pupilBall,
        lid,
        question,
        questionHull,
        knob,
        knobHull,
        questionDot,
        questionDotHull,
        bead,
        beadHull,
        lineShape,
        glintShape,
        dropShape,
        burstShape,
      ]) {
        geometry.dispose()
      }
      for (const material of [face, soonFace, white, lidFace, pupil, outline, ink, lineInk, skin, orbSkin, shine]) {
        material.dispose()
      }
      ramp.dispose()
    },
  }
}
