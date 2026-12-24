import * as THREE from 'three'
import { Beast, guestPx, type Mood } from '../pet/beast'
import { FACING, type GuestKind } from '../pet/guestArt'
import type { LotusPaints } from '../pet/lotus'
import { HALF, rise } from './canal'

/**
 * Who is about along the canal while Leaf Hop is played: butterflies going
 * from flower to flower, dragonflies over the water, a kingfisher that waits
 * on a stake and dives, a heron and a turtle at the edge, fish that jump, and
 * leaves coming down off the trees. After dark there are fireflies instead of
 * whatever sleeps then, and in the rain nothing flies.
 *
 * All of it is in the river's units, and passed by like the rest of the bank:
 * what is left behind comes again further up.
 */

/** Where a place on the water is on the screen, and px to a unit there. */
export type At = (x: number, z: number) => { x: number; y: number; px: number }

interface Around {
  /** The camera's depth. */
  from: number
  at: At
  /** Where the middle of the water is, that far away. */
  course: (z: number) => number
  horizon: number
  night: number
  wet: number
  /** Whether there is only water there: a fish does not leap up through a leaf. */
  clear: (x: number, z: number) => boolean
}

export interface CanalLife {
  root: THREE.Group
  /** Everybody to a place ahead of `from`. */
  settle: (from: number) => void
  step: (dt: number, a: Around) => void
  setColors: (leaf: THREE.ColorRepresentation, lamp: THREE.ColorRepresentation) => void
  /** Where everybody is, px. */
  where: () => { kind: GuestKind; x: number; y: number; s: number; h: number }[]
  dispose: () => void
}

interface One {
  kind: GuestKind
  beast: Beast
  glow: ReturnType<typeof fireglow> | null
  g: THREE.Group
  /** Across from the middle of the water, away, and up. */
  x: number
  z: number
  h: number
  goal: { x: number; z: number; h: number }
  side: -1 | 1
  wait: number
  /** Doing what: a kingfisher waits, dives and comes up; a fish is under, or jumping. */
  doing: 'rest' | 'go' | 'dive' | 'rise'
  u: number
  face: number
  show: number
  phase: number
}

const CAST: readonly GuestKind[] = [
  'butterfly', 'butterfly', 'dragonfly', 'kingfisher', 'heron', 'turtle', 'fish',
  'firefly', 'firefly', 'firefly', 'firefly', 'firefly',
]
const GLOW_VERT = /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uLit;
varying vec2 vAt;
void main() {
  float r = length(vAt);
  float a = exp(-r * r * 90.0) + 0.42 * exp(-r * r * 9.0) * (1.0 - smoothstep(0.6, 1.0, r));
  gl_FragColor = vec4(uColor, a * uLit);
  #include <colorspace_fragment>
}
`

/** The light of a firefly, and what it lights of the air about it: a unit across either way. */
export function fireglow(): { mesh: THREE.Mesh; lit: (n: number) => void; color: THREE.Color } {
  const uniforms = { uColor: { value: new THREE.Color(1, 1, 1) }, uLit: { value: 0 } }
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ uniforms, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false }),
  )
  return { mesh, lit: (n) => (uniforms.uLit.value = n), color: uniforms.uColor.value }
}

/** px to a unit where the frog sits (`hopview.ts`). */
const UNIT = 172
const LEAVES = 5
const BIRDS = 3
/** How big each is beside the frog: here it is the banks they are to look right on. */
const SIZE: Partial<Record<GuestKind, number>> = { butterfly: 1.7, dragonfly: 1.5, firefly: 1.6, kingfisher: 1.5, heron: 2.3, turtle: 1.3, fish: 1.5 }

/** The stake a kingfisher sits on: off the bank, and up from the water. */
const STAKE = { in: 0.55, high: 0.8 } as const

const R = Math.random
const pick = <T,>(of: readonly T[]) => of[Math.floor(R() * of.length)]

export function createCanalLife(paints: LotusPaints, ripple: (x: number, y: number, s: number) => void, calm: boolean): CanalLife {
  const root = new THREE.Group()
  const all: One[] = CAST.map((kind, i) => {
    const px = guestPx(kind)
    const beast = new Beast(kind, paints.album, px, { seen: px * 1.2, mirror: kind === 'heron' || kind === 'turtle', seat: kind === 'turtle' }, i * 3.1)
    const g = new THREE.Group()
    g.add(beast.root)
    root.add(g)
    const glow = kind === 'firefly' ? fireglow() : null
    if (glow) {
      glow.mesh.scale.setScalar(42)
      glow.mesh.position.z = 1
      g.add(glow.mesh)
    }
    return { kind, beast, glow, g, x: 0, z: 0, h: 0, goal: { x: 0, z: 0, h: 0 }, side: i % 2 ? 1 : -1, wait: 0, doing: 'rest', u: 0, face: 1, show: 0, phase: i * 1.7 }
  })

  // An old stake in the water by the bank, for the kingfisher: nothing sits on the air. And what the water shows of it.
  const stakeGeo = new THREE.BufferGeometry()
  {
    const [at, light, face]: number[][] = [[], [], []]
    for (const [y, k] of [[-0.02, 0.45], [0.16, 0.7], [0.5, 1], [STAKE.high, 1.05]])
      for (const [x, l] of [[-1, 0.62], [-0.35, 1.35], [0.4, 0.9], [1, 0.4]]) {
        at.push(x * (0.05 - 0.009 * y) + 0.025 * Math.sin(y * 2.6), y + (y === STAKE.high ? 0.02 * x : 0), 0)
        light.push(l * k, l * k, l * k)
      }
    for (let j = 0; j < 3; j += 1) for (let i = 0; i < 3; i += 1) face.push(j * 4 + i, j * 4 + i + 1, j * 4 + i + 4, j * 4 + i + 4, j * 4 + i + 1, j * 4 + i + 5)
    stakeGeo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
    stakeGeo.setAttribute('color', new THREE.Float32BufferAttribute(light, 3))
    stakeGeo.setIndex(face)
  }
  const stakeMat = [1, 0.28].map(() => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, fog: false, depthWrite: false }))
  const stake = stakeMat.map((m, i) => {
    const mesh = new THREE.Mesh(stakeGeo, m)
    mesh.scale.y = i ? -0.8 : 1
    return mesh
  })
  const post = new THREE.Group()
  post.add(...stake)
  post.visible = false
  root.add(post)
  let stood = 0

  // Leaves on their way down, and for a while on the water.
  const shape = new THREE.Shape()
  shape.moveTo(-1, 0)
  shape.quadraticCurveTo(-0.1, 0.62, 1, 0)
  shape.quadraticCurveTo(-0.1, -0.62, -1, 0)
  const leafGeo = new THREE.ShapeGeometry(shape, 6)
  const leafMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, side: THREE.DoubleSide, fog: false, depthWrite: false })
  const leaves = Array.from({ length: LEAVES }, () => {
    const mesh = new THREE.Mesh(leafGeo, leafMat)
    root.add(mesh)
    return { mesh, x: 0, z: 0, h: -1, spin: R() * 6, turn: R() * 6, afloat: 0, v: 0.3 + 0.2 * R() }
  })

  // Swallows: now and then a few come down the canal, low over the water, and up and away.
  const wings = new Float32Array(BIRDS * 4 * 9)
  const wingAt = new THREE.BufferAttribute(wings, 3).setUsage(THREE.DynamicDrawUsage)
  const birdGeo = new THREE.BufferGeometry()
  birdGeo.setAttribute('position', wingAt)
  const birdMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: false, transparent: true })
  const birds = new THREE.Mesh(birdGeo, birdMat)
  birds.frustumCulled = false
  birds.visible = false
  root.add(birds)
  let flock = { u: 2, in: 10 + 15 * R(), side: 1, way: 1 }

  function swallows(dt: number, a: Around, t: number, splash: (x: number, z: number, s: number) => void) {
    if (flock.u >= 2) {
      birds.visible = false
      flock.in -= dt
      if (flock.in > 0 || calm || a.night > 0.4 || a.wet > 0.4) return
      flock = { u: 0, in: 25 + 35 * R(), side: R() < 0.5 ? -1 : 1, way: R() < 0.5 ? -1 : 1 }
    }
    flock.u += dt / 4.6
    birds.visible = true
    for (let i = 0; i < BIRDS; i += 1) {
      const place3 = (late: number) => {
        const u = Math.min(1, Math.max(0, flock.u - i * 0.075 - late))
        const v = flock.way > 0 ? u : 1 - u
        const z = a.from + 8 - 8.6 * v
        const x = flock.side * (2.2 * Math.sin(u * 5.2 + i * 0.5) + 0.5 * i - 1)
        const h = 0.28 + 0.12 * i + 3.4 * (1 - Math.sin(Math.PI * Math.min(1, 0.08 + 0.92 * u))) ** 1.6
        const p = a.at(a.course(z) + x, z)
        return { x: p.x, y: p.y + h * p.px, px: p.px, u, h, z, wx: x }
      }
      const [p, q] = [place3(0), place3(0.012)]
      const on = p.u > 0 && p.u < 1
      if (on && p.h < 0.3 && i === 0 && R() < dt * 2) splash(p.wx, p.z, 0.3)
      const s = on ? 0.27 * p.px : 0
      const turn = Math.atan2(p.y - q.y, Math.abs(p.x - q.x) + 0.35 * s)
      const face = p.x >= q.x ? 1 : -1
      // A few quick beats, and a glide.
      const beat = Math.sin(t * 25 + i * 2) * Math.max(0.12, Math.sin(t * 2.4 + i * 1.7))
      const z = -800 + 0.8 * (a.horizon - (p.y - p.h * p.px)) + 2
      const put = (k: number, x: number, y: number) => {
        const [c, n] = [Math.cos(turn), Math.sin(turn)]
        wings.set([p.x + face * (x * c - y * n) * s, p.y + (x * n + y * c) * s, z], (i * 12 + k) * 3)
      }
      // Its body, and a forked tail; then the far wing and the near one, sickles both.
      ;[[0.5, 0.03], [-0.12, 0.13], [-0.12, -0.1], [-0.1, 0.06], [-0.75, 0.16], [-0.1, -0.05]].forEach(([x, y], k) => put(k, x, y))
      ;[[0.2, 0.05], [-0.12, 0.05], [-0.55, 0.35 + 0.75 * beat], [0.22, 0.02], [-0.14, 0], [-0.42, -0.1 + 0.95 * beat]].forEach(([x, y], k) => put(6 + k, x, y))
    }
    wingAt.needsUpdate = true
  }

  /** Somewhere for this one to be, `z` away. */
  function place(o: One, z: number) {
    o.z = z
    o.show = 0
    o.doing = 'rest'
    o.u = 0
    o.side = R() < 0.5 ? -1 : 1
    o.wait = 0.5 + 2 * R()
    switch (o.kind) {
      case 'butterfly':
        o.x = o.side * (HALF + 0.2 + R())
        o.h = 0.7 + 0.5 * R()
        break
      case 'dragonfly':
        o.x = (R() - 0.5) * 2 * (HALF - 0.4)
        o.h = 0.35 + 0.5 * R()
        break
      case 'firefly':
        o.x = o.side * (HALF - 0.8 + 2.2 * R())
        o.h = 0.4 + 1.3 * R()
        break
      case 'kingfisher':
        o.x = o.side * (HALF - STAKE.in)
        o.h = STAKE.high
        stood = 0
        o.wait = 2 + 4 * R()
        break
      case 'heron':
        o.x = o.side * (HALF - 0.28)
        o.h = 0
        break
      case 'turtle':
        o.x = o.side * (HALF - 0.5)
        o.h = 0
        break
      case 'fish':
        o.x = (R() - 0.5) * 2 * (HALF - 0.5)
        o.h = -1
        o.wait = 1 + 5 * R()
        break
    }
    o.goal = { x: o.x, z: o.z, h: o.h }
    o.face = o.kind === 'heron' || o.kind === 'turtle' ? -o.side : 1
  }

  /** What it does next; and how it holds itself while it does. */
  function live(o: One, dt: number, t: number, splash: (x: number, z: number, s: number) => void, clear: (x: number, z: number) => boolean): Mood {
    const toward = (rate: number) => {
      const k = 1 - Math.exp(-rate * dt)
      if (Math.abs(o.goal.x - o.x) > 0.05) o.face = Math.sign(o.goal.x - o.x)
      o.x += (o.goal.x - o.x) * k
      o.z += (o.goal.z - o.z) * k
      o.h += (o.goal.h - o.h) * k
      return Math.hypot(o.goal.x - o.x, o.goal.z - o.z, o.goal.h - o.h)
    }
    o.wait -= dt
    switch (o.kind) {
      case 'butterfly': {
        if (o.wait <= 0) {
          if (o.doing === 'go' && R() < 0.6) {
            // Down on a flower for a while, its wings opening and shutting.
            o.doing = 'rest'
            o.wait = 3 + 5 * R()
            o.goal = { x: o.side * (HALF + 0.35 + 0.6 * R()), z: o.goal.z, h: 0.72 }
          } else {
            o.doing = 'go'
            o.wait = 0.7 + 1.1 * R()
            // Now and then over to the other bank.
            if (R() < 0.12) o.side = o.side > 0 ? -1 : 1
            o.goal = { x: o.side * (HALF - 0.3 + 1.5 * R()), z: o.z + (R() - 0.45) * 1.3, h: 0.75 + 0.75 * R() }
          }
        }
        const left = toward(o.doing === 'go' ? 1.1 : 1.8)
        if (o.doing === 'go') o.h += 0.55 * Math.sin(t * 9 + o.phase) * dt
        const down = o.doing === 'rest' && left < 0.12
        return down ? { open: 0.5 + 0.5 * Math.sin(t * 2.2 + o.phase) } : { up: 1, go: 1 }
      }
      case 'dragonfly':
        if (o.wait <= 0) {
          o.wait = 1.4 + 2.6 * R()
          o.goal = { x: Math.max(-HALF, Math.min(HALF, o.x + (R() - 0.5) * 3.6)), z: o.z + (R() - 0.45) * 1.8, h: 0.3 + 0.7 * R() }
          // It touches the water in passing.
          if (R() < 0.25) splash(o.x, o.z, 0.25)
        }
        toward(4)
        return { up: 1 }
      case 'firefly':
        o.x += 0.16 * Math.sin(t * 0.5 + o.phase * 2) * dt
        o.h += 0.13 * Math.sin(t * 0.7 + o.phase * 3) * dt
        return { up: 1, lit: Math.max(0, Math.sin(t * (0.9 + 0.1 * (o.phase % 3)) + o.phase * 2)) ** 0.7 }
      case 'kingfisher': {
        if (o.doing === 'rest') {
          if (o.wait <= 0) {
            o.doing = 'dive'
            o.u = 0
            o.goal = { x: o.side * (HALF - 1.1 - 0.7 * R()), z: o.z + (R() - 0.5) * 0.8, h: 0 }
            o.face = -o.side
          }
          return {}
        }
        o.u += dt / (o.doing === 'dive' ? 0.42 : 0.95)
        const perch = { x: o.side * (HALF - STAKE.in), h: STAKE.high }
        const v = Math.min(1, o.u)
        if (o.doing === 'dive') {
          o.x = perch.x + (o.goal.x - perch.x) * v
          o.h = perch.h * (1 - v * v)
          if (v >= 1) {
            splash(o.goal.x, o.z, 0.9)
            o.doing = 'rise'
            o.u = 0
          }
          return { dive: 1 }
        }
        // Up again with what it caught.
        const e = v * v * (3 - 2 * v)
        o.face = o.side
        o.x = o.goal.x + (perch.x - o.goal.x) * e
        o.h = perch.h * Math.sin((Math.PI / 2) * e) + 0.25 * Math.sin(Math.PI * e)
        if (v >= 1) {
          o.doing = 'rest'
          o.wait = 9 + 12 * R()
          o.face = -o.side
        }
        return { up: 1, go: 1 }
      }
      case 'heron':
        if (o.wait <= 0) {
          o.wait = 4 + 5 * R()
          o.u = o.u ? 0 : 1
          if (R() < 0.3) o.face = -o.face
        }
        return { swap: o.u }
      case 'turtle':
        if (o.wait <= 0) {
          o.wait = 3 + 5 * R()
          o.u = R() < 0.25 ? 1 : 0
        }
        return { hide: o.u }
      case 'fish': {
        if (o.doing === 'rest') {
          if (o.wait <= 0) {
            o.face = pick([-1, 1])
            if (![0, 0.4, 0.75].every((k) => clear(o.x + o.face * k, o.z))) {
              o.x = (R() - 0.5) * 2 * (HALF - 0.8)
              o.wait = 0.4
              return { go: 1 }
            }
            o.doing = 'go'
            o.u = 0
            o.goal.x = o.x
            splash(o.x, o.z, 0.6)
          }
          return { go: 1 }
        }
        o.u += dt / 0.72
        o.x = o.goal.x + o.face * 0.75 * Math.min(1, o.u)
        o.h = 1.9 * o.u * (1 - o.u)
        if (o.u >= 1) {
          splash(o.x, o.z, 1)
          o.doing = 'rest'
          o.h = -1
          o.wait = 9 + 12 * R()
          o.x = (R() - 0.5) * 2 * (HALF - 0.5)
        }
        return { go: 1 }
      }
      default:
        return {}
    }
  }

  function settle(from: number) {
    all.forEach((o, i) => place(o, from + 0.5 + ((i * 0.618) % 1) ** 1.4 * 7))
    for (const l of leaves) l.h = -1
  }

  return {
    root,
    settle,
    step(dt, { from, at, course, horizon, night, wet, clear }) {
      const t = performance.now() / 1000
      const splash = (x: number, z: number, s: number) => {
        const p = at(course(z) + x, z)
        ripple(p.x, p.y, s * Math.min(1, 0.3 + p.px / UNIT))
      }
      for (const o of all) {
        if (o.z < from - 0.8 || o.z > from + 13) place(o, from + 3 + 5 * R())
        const mood: Mood = calm ? (o.kind === 'firefly' ? { up: 1, lit: 0.8 } : o.kind === 'dragonfly' ? { up: 1 } : {}) : live(o, dt, t, splash, (x, z) => clear(course(z) + x, z))
        const dark = night > 0.5
        // The bank is drawn a stretch at a time, as near as the nearest of it. What is over the
        // water beside it stands before all of that stretch, or it is lost among the leaves.
        const beside = o.kind === 'kingfisher' ? 0.8 * (at(course(o.z), o.z).y - at(course(o.z), Math.max(from - 0.5, o.z - 2.5)).y) : 0
        if (o.kind === 'kingfisher') {
          const foot = at(course(o.z) + o.side * (HALF - STAKE.in), o.z)
          stood = Math.min(1, stood + dt)
          post.visible = foot.px > 4
          post.position.set(foot.x, foot.y, -800 + 0.8 * (horizon - foot.y) + beside + 1.2)
          post.scale.set(foot.px, foot.px, 1)
          stakeMat.forEach((m, i) => (m.opacity = stood * (i ? 0.28 : 1)))
        }
        const flies = o.kind !== 'heron' && o.kind !== 'turtle' && o.kind !== 'fish'
        const about = (o.kind === 'firefly' ? dark : !dark || !flies) && !(flies && wet > 0.4) && !(calm && o.kind === 'fish')
        o.show += ((about ? 1 : 0) - o.show) * (1 - Math.exp(-2.5 * dt))
        o.g.visible = o.show > 0.03 && o.h > -0.5
        if (!o.g.visible) continue
        const p = at(course(o.z) + o.x, o.z)
        const out = Math.abs(o.x) - HALF
        const flying = o.h > 0.05
        o.g.position.set(p.x, p.y + (o.h + (flying ? 0 : rise(out))) * p.px, -800 + 0.8 * (horizon - p.y) + beside + 1.5)
        const s = Math.max(0.1, p.px / UNIT) * o.show * SIZE[o.kind]!
        o.g.scale.set(s * o.face * FACING[o.kind], s, 1)
        // A fish goes up nose first, and down.
        o.g.rotation.z = o.kind === 'fish' ? o.face * 0.95 * (1 - 2 * o.u) : 0
        o.beast.step(dt, mood, calm)
        o.glow?.lit(mood.lit ?? 0)
      }
      swallows(dt, { from, at, course, horizon, night, wet, clear }, t, splash)
      for (const l of leaves) {
        if (l.z < from - 0.8 || l.h < 0) {
          if (calm || (l.h < 0 && R() > dt * 0.12)) {
            l.mesh.visible = false
            continue
          }
          l.z = from + 0.3 + 8 * R() ** 1.5
          l.x = (R() < 0.5 ? -1 : 1) * (HALF - 1.6 + 2 * R())
          l.h = 2.6 + 1.6 * R()
          l.afloat = 0
        }
        const wet2 = Math.abs(l.x) < HALF
        if (l.h > 0) {
          l.h = Math.max(0, l.h - l.v * dt)
          l.x += (0.42 * Math.sin(t * 1.7 + l.turn) - 0.08) * dt
          l.spin += dt * 1.6 * Math.cos(t * 1.7 + l.turn)
          if (l.h === 0 && wet2) splash(l.x, l.z, 0.18)
        } else {
          l.afloat += dt
          if (l.afloat > (wet2 ? 7 : 0.4)) {
            l.h = -1
            continue
          }
        }
        const p = at(course(l.z) + l.x, l.z)
        const size = 0.05 * p.px * Math.min(1, 7 - l.afloat)
        l.mesh.visible = size > 0.4
        l.mesh.position.set(p.x, p.y + l.h * p.px, -800 + 0.8 * (horizon - p.y) + 1)
        l.mesh.rotation.z = l.h > 0 ? l.spin : 0.2
        l.mesh.scale.set(size, size * (l.h > 0 ? 0.35 + 0.65 * Math.abs(Math.sin(t * 2.1 + l.turn)) : 0.42), 1)
      }
    },
    setColors(leaf, lamp) {
      for (const o of all) o.glow?.color.set(lamp)
      leafMat.color.set(leaf)
      for (const m of stakeMat) m.color.set(leaf)
      birdMat.color.set(leaf)
    },
    where: () => all.filter((o) => o.g.visible).map((o) => ({ kind: o.kind, x: Math.round(o.g.position.x), y: Math.round(o.g.position.y), s: +Math.abs(o.g.scale.x).toFixed(2), h: +o.h.toFixed(2) })),
    dispose() {
      for (const o of all) o.beast.dispose()
      leafGeo.dispose()
      leafMat.dispose()
      stakeGeo.dispose()
      for (const m of stakeMat) m.dispose()
      birdGeo.dispose()
      birdMat.dispose()
    },
  }
}
