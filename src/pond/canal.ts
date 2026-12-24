import * as THREE from 'three'
import { CELL, paintCanal, type Plant } from './canalArt'
import type { PondColors } from './palette'
import { type Build, BUILDS, Gale, KEPT, RATE } from './gale'
import { MOUTH } from './turn'
import { dice } from './weather'

/**
 * The canal off the right shore of the pond, where Leaf Hop is played: two low
 * banks with the water between them, going away from you and out of sight round
 * a bend. Everything on them is one of `canalArt.ts`'s pictures, standing where
 * `river.ts` measures from, and drawn through the same `project()` as the
 * leaves are: a flower beside a leaf is as far away as the leaf is.
 *
 * Nothing here is moved by hand from frame to frame but what the eye moving
 * past it moves: the wind is in the shader, so that it is as smooth from the
 * pond, where all this stands still, as it is in the canal.
 *
 * It is drawn from the back to the front, in one go for each stretch of it:
 * what the water shows of the banks, the banks, and what grows on them.
 */

/** How far the land goes on, out from the foot of a bank: on the left the pond is behind it, on the right there is no end of it. */
const LEFT = 6
const RIGHT = 60

/** From the middle of the canal to the foot of its banks, in the river's units. */
export const HALF = 3.1
/** How far off the banks close on it, and how far apart what grows there is sown. */
const FAR = 34
const STEP = 0.46
const WOOD: Plant[] = ['broad', 'palm', 'oak', 'bamboo', 'broad', 'willow', 'oak']
/** Stretches of it that are meshes of their own, so that the leaves lie between them. */
const STRETCH = 7

const COLOUR = /* glsl */ `
uniform vec3 uDark;
uniform vec3 uLight;
uniform vec3 uAir;
vec3 colourOf(float light, float far) {
  // More is dark than light among leaves.
  float l = clamp(light, 0.0, 1.0);
  return mix(mix(uDark, uLight, l * mix(l, 1.0, 0.45)), uAir, far);
}
`
/** How much later the wind is there, seconds a unit of the way. */
const LATER = 0.11

const PLANT_VERT = /* glsl */ `
attribute vec4 aMap;
/** Its height in px, nought for what does not move; how far down the canal; its own beat; and which bank, with how many px it bobs. */
attribute vec4 aSway;
/** How far up it this is, 0 to 1; its build (gale.ts); and how far off its middle, -1 to 1. */
attribute vec3 aBend;
uniform sampler2D uPast;
uniform vec2 uHead;
uniform float uFrom;
uniform float uTime;
uniform float uRain;
varying vec4 vMap;
varying float vY;
varying float vStir;
vec4 moment(float back) {
  return texelFetch(uPast, ivec2(int(mod(uHead.x - back, ${KEPT}.0)), 0), 0);
}
void main() {
  vMap = aMap;
  vY = position.y;
  float t = uTime;
  // What the wind did to its kind when it came by here, and no two get it in the same moment.
  float ago = max(0.0, (aSway.y - uFrom) * ${LATER.toFixed(2)}) + 0.3 + 0.3 * sin(aSway.z * 3.0);
  float back = clamp(ago * ${RATE}.0 - uHead.y + 1.0, 1.0, ${KEPT - 3}.0);
  vec4 lean = mix(moment(floor(back)), moment(floor(back) + 1.0), fract(back));
  float build = aBend.y;
  float over = build < 0.5 ? lean.x : build < 1.5 ? lean.y : build < 2.5 ? lean.z : lean.w;
  // How hard it blows here, 0 to 1, by the grass.
  float hard = clamp(abs(lean.x) / 0.13, 0.0, 1.0);
  float h = aBend.x;
  // It is held at the foot: bent like a rod, and a trunk not at all before its crown.
  float rod = build > 2.5 ? smoothstep(0.2, 1.0, h) * h : h * h;
  float x = over * rod * (0.85 + 0.3 * fract(aSway.z * 7.3));
  // Within that the boughs go each at a time of its own, the more the harder it blows; blades quicker than boughs.
  float bough = build > 2.5 ? 0.0065 : build > 1.5 ? 0.011 : 0.012;
  float beat = build > 2.5 ? 2.6 : build > 1.5 ? 3.0 : 5.2;
  x += bough * (0.12 + hard) * rod * sin(t * beat * (0.9 + 0.2 * fract(aSway.z * 3.7)) + aSway.z + aBend.z * 1.7 + h * 2.4);
  // A drop on it, now and then.
  float drop = fract(t * 0.9 + aSway.z * 5.1);
  x += uRain * (build > 1.5 ? 0.0015 : 0.012) * rod * exp(-7.0 * drop) * sin(drop * 34.0);
  vec3 p = position;
  p.x += aSway.x * x;
  #ifndef MIRROR
  // Over to the side is also down.
  p.y -= aSway.x * 0.6 * x * x / max(h, 0.2);
  p.y += (abs(aSway.w) - 1.0) * sin(t * 1.4 + aSway.z);
  #endif
  vStir = 0.35 + 2.2 * hard + uRain;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`
const PLANT_FRAG = /* glsl */ `
${COLOUR}
uniform sampler2D uMap;
uniform float uTime;
uniform float uStir;
varying vec4 vMap;
varying float vY;
varying float vStir;
void main() {
  vec2 at = vMap.xy;
  #ifdef MIRROR
  // Broken up by the water, more the further from the bank.
  at.x += 0.0016 * vMap.w * (sin(vY * 0.55 + uTime * 1.6) + 0.6 * sin(vY * 0.23 - uTime * 0.9));
  #endif
  #ifndef MIRROR
  // Every leaf of it stirs, a little and all the time.
  // The leaves of the trees, that is: the top row of the sheet, and not their stems.
  // Not where they are drawn small, though: there it is no leaf that moves, it is a flicker.
  float close = 1.0 - smoothstep(1.2, 3.0, 2048.0 * abs(dFdx(vMap.x)));
  at += close * uStir * vStir * step(at.y, 0.25) * (1.0 - smoothstep(0.42, 0.62, at.y * 4.0)) * vec2(sin(vY * 0.31 + uTime * 2.7 + at.x * 90.0) + 0.6 * sin(at.x * 260.0 - uTime * 3.9), 0.7 * sin(at.x * 210.0 + uTime * 3.1));
  #endif
  vec4 s = texture2D(uMap, at);
  float light = s.r / max(s.a, 0.004);
  #ifdef MIRROR
  float a = s.a * 0.34 * (1.0 - 0.75 * vMap.w);
  light *= 0.75;
  #else
  float a = s.a;
  // Darker towards the ground, among the rest of it.
  light *= vMap.w;
  #endif
  gl_FragColor = vec4(colourOf(light, vMap.z), a);
  #include <colorspace_fragment>
}
`
const LAND_VERT = /* glsl */ `
attribute vec4 aAt;
varying vec4 vAt;
void main() {
  vAt = aAt;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
/** Turf: short, in patches, worn at the lip; and the earth under it, wet at the foot. */
const LAND_FRAG = /* glsl */ `
${COLOUR}
varying vec4 vAt;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float fine = 1.0 - smoothstep(0.1, 0.55, vAt.w);
  float patchy = noise(vAt.xy * vec2(1.1, 0.7)) * 0.6 + noise(vAt.xy * vec2(3.1, 1.7) + 9.0) * 0.4;
  float blades = noise(vAt.xy * vec2(46.0, 9.0)) * 0.6 + noise(vAt.xy * vec2(90.0, 14.0) + 3.0) * 0.4;
  float turf = 0.34 + 0.22 * (patchy - 0.5) + 0.34 * (blades - 0.5) * fine;
  float earth = 0.08 + 0.2 * noise(vAt.xy * vec2(9.0, 5.0)) * vAt.z;
  gl_FragColor = vec4(colourOf(mix(earth, turf, smoothstep(0.55, 1.0, vAt.z)), vAt.w), 1.0);
  #include <colorspace_fragment>
}
`

interface Item {
  plant: Plant
  z: number
  /** Out from the foot of the bank, units; less than nothing is on the water. */
  out: number
  side: -1 | 1
  /** The picture's side, units. */
  size: number
  flip: boolean
  light: number
  /** Whether the wind takes it: a stone and what is miles off stand still. */
  give: number
  phase: number
}

/** What the wind has to do with. */
const BUILD: Partial<Record<Plant, Build>> = {
  broad: 'tree', oak: 'tree', willow: 'tree', bamboo: 'cane', palm: 'cane', banana: 'cane', shrub: 'herb', hibiscus: 'herb', fern: 'herb', taro: 'herb', iris: 'herb',
  plume: 'herb', cattail: 'herb', daisy: 'herb', spike: 'herb', clover: 'herb', hyacinth0: 'herb', hyacinth1: 'herb',
}
const buildOf = (p: Plant) => BUILDS.indexOf(BUILD[p] ?? 'grass')

/** How high the bank is, `out` from its foot. */
export const rise = (out: number) => (out <= 0 ? 0 : 0.2 * Math.min(1, out / 0.22) + 0.12 * Math.min(1, out / 1.6) + 0.03 * Math.min(7, Math.max(0, out - 1.6)))
/** How much the air is between here and there, `far` units off. */
const hazeAt = (far: number) => 0.78 * (1 - Math.exp(-Math.max(0, far) / 17))

/** What grows on a stretch `k`, from the back of it to the front; the same whenever it is asked. */
export function sown(seed: number, k: number): Item[] {
  const r = dice(seed ^ Math.imul(k + 4001, 0x9e3779b1))
  const items: Item[] = []
  const pick = <T,>(of: readonly T[]) => of[Math.floor(r() * of.length)]
  const add = (plant: Plant, side: -1 | 1, out: number, size: number, give: number, light = 1) =>
    items.push({ plant, side, out, size: size * (0.85 + 0.3 * r()), z: k * STEP + r() * STEP, flip: r() < 0.5, light: light * (0.88 + 0.24 * r()), give, phase: r() * 6.28 })
  for (const side of [-1, 1] as const) {
    // Big things stand back, by turns on the one side and the other.
    const turn = (((k + (side > 0 ? 3 : 0)) % 6) + 6) % 6
    if (turn === 0) add(pick(['broad', 'willow', 'bamboo', 'oak', 'willow', 'bamboo'] as const), side, 1.7 + 1.5 * r(), 4.6 + 1.4 * r(), 0.35)
    if (turn === 3) add(pick(['banana', 'palm', 'bamboo', 'broad', 'palm'] as const), side, 2.2 + 2.4 * r(), 4 + 1.4 * r(), 0.4)
    if (r() < 0.24) add(pick(['broad', 'oak', 'palm', 'willow'] as const), side, side < 0 ? 3.6 + 1.6 * r() : 5 + 6 * r(), 5.5, 0.3)
    // On the right there is country behind the bank, and not the pond.
    if (side > 0 && r() < 0.6) add(pick(['shrub', 'hibiscus', 'banana', 'shrub', 'fern'] as const), side, 4 + 9 * r(), 1.7 + 0.8 * r(), 0.3)
    if (side > 0 && r() < 0.4) add(pick(['broad', 'oak', 'bamboo', 'palm'] as const), side, 6 + 9 * r(), 5, 0.3)
    if (r() < 0.42) add(pick(['shrub', 'hibiscus', 'hibiscus', 'fern'] as const), side, 1.2 + 1.6 * r(), 1.5 + 0.5 * r(), 0.3)
    for (let i = 0; i < 2; i += 1) add(pick(['grass0', 'grass1', 'grass3', 'tuft0', 'tuft1', 'clover'] as const), side, 0.9 + 3.4 * r() * r(), 0.85, 0.8)
    // Flowers grow together: so many steps of one kind, and then another.
    const bed = dice(seed ^ Math.imul(Math.floor(k / 5) * 2 + (side > 0 ? 1 : 0) + 77, 0x85ebca6b))
    const kind = (['daisy', 'spike', 'iris', 'daisy', 'clover', 'spike'] as const)[Math.floor(bed() * 6)]
    if (r() < 0.7) add(kind, side, 0.3 + 0.75 * r(), kind === 'iris' ? 1.05 : 0.85, 0.7)
    if (r() < 0.36) add(pick(['taro', 'plume', 'fern', 'cattail', 'taro', 'iris'] as const), side, 0.12 + 0.3 * r(), 1.5 + 0.35 * r(), 0.6)
    add(pick(['long0', 'long1', 'grass1', 'grass0', 'long0'] as const), side, 0.08 + 0.12 * r(), 0.8, 0.8)
    if (r() < 0.6) add(pick(['long1', 'tuft0', 'grass2'] as const), side, 0.02 + 0.08 * r(), 0.62, 0.8)
    if (r() < 0.13) add(pick(['stone0', 'stone1'] as const), side, -0.02, 0.7, 0)
    if (r() < 0.24) add(pick(['hyacinth0', 'hyacinth1'] as const), side, -0.2 - 0.12 * r(), 0.62, 0.15)
  }
  return items.sort((a, b) => b.z - a.z)
}

/**
 * Where the canal comes out into the pond, seen from there: a shore with the
 * canal's mouth in it. Last in it, with `shut`, are the reeds that close over
 * the mouth while there is no game to be had.
 */
export function shore(seed: number): (Item & { shut?: boolean })[] {
  const r = dice(seed ^ 0x3c6ef372)
  const items: (Item & { shut?: boolean })[] = []
  const pick = <T,>(of: readonly T[]) => of[Math.floor(r() * of.length)]
  const add = (plant: Plant, side: -1 | 1, out: number, size: number, dz: number, shut?: boolean) =>
    items.push({ plant, side, out, size: size * (0.85 + 0.3 * r()), z: MOUTH + dz, flip: r() < 0.5, light: 0.88 + 0.24 * r(), give: 0.6, phase: r() * 6.28, shut })
  for (const side of [-1, 1] as const) {
    const wide = side < 0 ? LEFT - 1.1 : 26
    for (let out = 1.6; out < wide; out += 1.5 + 1.6 * r())
      if (r() < 0.75) add(pick(['shrub', 'hibiscus', 'banana', 'willow', 'broad', 'bamboo', 'palm'] as const), side, out, r() < 0.5 ? 2 : 4, 0.5)
    for (let out = 0.05; out < wide; out += 0.34) {
      add(pick(['long0', 'grass0', 'grass1', 'tuft0', 'long1'] as const), side, out, 0.9, 0.06)
      if (r() < 0.45) add(pick(['daisy', 'spike', 'iris', 'taro', 'plume', 'cattail', 'fern'] as const), side, out, 1.35, 0.1)
      if (r() < 0.3) add(pick(['hyacinth0', 'hyacinth1'] as const), side, out, 0.6, -0.1)
    }
  }
  for (let i = 0; i < 9; i += 1) {
    const x = (i / 8 - 0.5) * 1.9 * HALF + 0.2 * (r() - 0.5)
    add(pick(['plume', 'cattail', 'cattail'] as const), x < 0 ? -1 : 1, Math.abs(x) - HALF, 1.75, 0, true)
  }
  return items.sort((a, b) => b.z - a.z)
}

export interface Canal {
  root: THREE.Group
  /** A new stretch of country: which one, and how the canal goes, across by away. */
  plant: (seed: number, course: (z: number) => number) => void
  /**
   * As seen from `from`. `at` puts a place on the water on the screen, and
   * says how big a unit is there; `open` is how far the reeds have parted at
   * its mouth.
   */
  draw: (from: number, at: (x: number, z: number) => { x: number; y: number; px: number }, horizon: number, width: number, t: number, wind: number, open: number, rain: number) => void
  /** `night`: 0 noon, 1 midnight. */
  setColors: (c: PondColors, night: number) => void
  dispose: () => void
}

/** Corners there is room for in one mesh. */
class Quads {
  readonly geometry = new THREE.BufferGeometry()
  private readonly at: THREE.BufferAttribute
  private readonly map: THREE.BufferAttribute
  private readonly sway: THREE.BufferAttribute
  private readonly bend: THREE.BufferAttribute
  n = 0
  private readonly most: number
  constructor(most: number, kind = 'aMap') {
    this.most = most
    this.at = new THREE.BufferAttribute(new Float32Array(most * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this.map = new THREE.BufferAttribute(new Float32Array(most * 4 * 4), 4).setUsage(THREE.DynamicDrawUsage)
    this.geometry.setAttribute('position', this.at)
    this.geometry.setAttribute(kind, this.map)
    this.sway = new THREE.BufferAttribute(new Float32Array(most * 4 * 4), 4).setUsage(THREE.DynamicDrawUsage)
    this.bend = new THREE.BufferAttribute(new Float32Array(most * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage)
    if (kind === 'aMap') this.geometry.setAttribute('aSway', this.sway).setAttribute('aBend', this.bend)
    const index = new Uint32Array(most * 6)
    for (let i = 0; i < most; i += 1) index.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6)
    this.geometry.setIndex(new THREE.BufferAttribute(index, 1))
  }
  /** Four corners in turn, the upper two first: where, and what goes with it. */
  put(c: readonly (readonly [number, number, number, number, number, number])[]) {
    if (this.n >= this.most) return
    const i = this.n * 4
    for (let k = 0; k < 4; k += 1) {
      this.at.setXYZ(i + k, c[k][0], c[k][1], 0)
      this.map.setXYZW(i + k, c[k][2], c[k][3], c[k][4], c[k][5])
    }
    this.n += 1
  }
  /**
   * A whole picture, its foot at (x, y), `high` px up (or down, in the water),
   * in as many rows as it takes for it to bend and not to lean: `v` is its top
   * and foot in the sheet, `light` too.
   */
  stand(x: number, y: number, px: number, high: number, u: readonly [number, number], v: readonly [number, number], fog: number, light: readonly [number, number], sway: readonly [number, number, number, number], build: number, rows: number) {
    for (let r = 0; r < rows && this.n < this.most; r += 1) {
      const i = this.n * 4
      for (let k = 0; k < 4; k += 1) {
        const h = (k < 2 ? r + 1 : r) / rows
        const right = k === 1 || k === 2
        this.at.setXYZ(i + k, x + (right ? px / 2 : -px / 2), y + h * high, 0)
        this.map.setXYZW(i + k, u[right ? 1 : 0], v[1] + (v[0] - v[1]) * h, fog, light[1] + (light[0] - light[1]) * h)
        this.sway.setXYZW(i + k, sway[0], sway[1], sway[2], sway[3])
        this.bend.setXYZ(i + k, h, build, right ? 1 : -1)
      }
      this.n += 1
    }
  }
  send() {
    this.geometry.setDrawRange(0, this.n * 6)
    for (const a of [this.at, this.map, this.sway, this.bend]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, this.n * 4 * a.itemSize)
      a.needsUpdate = true
    }
  }
}

export function createCanal(seed: number, calm: boolean): Canal {
  const root = new THREE.Group()
  const gale = new Gale()
  const past = new THREE.DataTexture(gale.past, KEPT, 1, THREE.RGBAFormat, THREE.FloatType)
  let clock = -1
  const uniforms = {
    uDark: { value: new THREE.Color() },
    uLight: { value: new THREE.Color() },
    uAir: { value: new THREE.Color() },
    uMap: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uPast: { value: past },
    uHead: { value: new THREE.Vector2() },
    uFrom: { value: 0 },
    uRain: { value: 0 },
    uStir: { value: calm ? 0 : 0.0007 },
  }
  const flat = { transparent: true, depthWrite: false, side: THREE.DoubleSide } as const
  const mesh = (q: Quads, material: THREE.Material, z: number) => {
    const m = new THREE.Mesh(q.geometry, material)
    m.frustumCulled = false
    m.position.z = z
    root.add(m)
    return m
  }
  const plantMat = new THREE.ShaderMaterial({ uniforms, vertexShader: PLANT_VERT, fragmentShader: PLANT_FRAG, ...flat })
  const mirrorMat = new THREE.ShaderMaterial({ uniforms, vertexShader: PLANT_VERT, fragmentShader: PLANT_FRAG, defines: { MIRROR: '' }, ...flat })
  const landMat = new THREE.ShaderMaterial({ uniforms, vertexShader: LAND_VERT, fragmentShader: LAND_FRAG, ...flat })
  const below = new Quads(3200)
  const land = new Quads(1400, 'aAt')
  mesh(below, mirrorMat, -940)
  mesh(land, landMat, -930)
  const stretches = Array.from({ length: STRETCH }, () => new Quads(3000))
  const parts = stretches.map((q) => mesh(q, plantMat, -920))
  const slots = new Map<number, Item[]>()
  let grows = seed
  /** What it was last built for: until that changes there is nothing to build. */
  let built = ''
  let front = shore(seed)
  let course: (z: number) => number = () => 0

  function paint() {
    const map = new THREE.CanvasTexture(paintCanal(seed))
    map.premultiplyAlpha = true
    map.flipY = false
    map.anisotropy = 4
    uniforms.uMap.value = map
  }

  return {
    root,
    plant(next, way) {
      if (!uniforms.uMap.value) paint()
      grows = next
      front = shore(next)
      course = way
      slots.clear()
      built = ''
    },
    draw(from, at, horizon, width, t, wind, open, rain) {
      uniforms.uTime.value = t % 7200
      if (!calm) {
        gale.step(clock < 0 ? 0 : t - clock, wind)
        clock = t
        past.needsUpdate = true
        uniforms.uHead.value.set(gale.head % KEPT, gale.part)
        uniforms.uFrom.value = from
        uniforms.uRain.value = rain
      }
      const o = at(0, MOUTH)
      const now = [from, o.x, o.y, o.px, horizon, width, open].map((n) => n.toFixed(3)).join()
      if (now === built) return
      built = now
      const foot = (side: number, z: number) => course(z) + side * (HALF + 0.12 * Math.sin(z * 1.9 + side) + 0.07 * Math.sin(z * 4.7 + side * 2))
      // ── The land: a strip across it for each of a few steps away, closer together near by ──
      land.n = 0
      const near = from - 1.25
      const end = near + FAR + 1.25
      const marks: number[] = []
      for (let d = 0; d < FAR + 1.25; d += 0.09 + d * 0.035) if (near + d > MOUTH) marks.push(near + d)
      if (near <= MOUTH) marks.unshift(MOUTH)
      marks.push(end)
      const across = [-1, 1].map((side) => [0, 0.1, 0.24, 0.7, 1.6, 3.6, side < 0 ? 5 : 9, side < 0 ? LEFT : RIGHT])
      const lip = [0, 0.62, 1, 1, 1, 1, 1, 1]
      for (const side of [-1, 1]) {
        const ACROSS = across[side < 0 ? 0 : 1]
        for (let i = marks.length - 1; i > 0; i -= 1) {
          const [far, close] = [marks[i], marks[i - 1]].map((z) => {
            const p = at(foot(side, z), z)
            const haze = hazeAt(z - from)
            return ACROSS.map((out, k) => [p.x + side * out * p.px, p.y + (side < 0 && k === 7 ? 0 : rise(out)) * p.px, foot(side, z) + side * out, z, side < 0 && k === 7 ? 0 : lip[k], haze] as const)
          })
          for (let k = 0; k + 1 < ACROSS.length; k += 1) land.put([far[k], far[k + 1], close[k + 1], close[k]])
        }
        if (near > MOUTH) continue
        // Its face towards the pond.
        const haze = hazeAt(MOUTH - from)
        const foreshore = ACROSS.map((out) => {
          const x = foot(side, MOUTH) + side * out
          const p = at(foot(side, MOUTH), MOUTH)
          return [0, 1].map((up) => [p.x + side * out * p.px, p.y + (out === LEFT ? 0 : up * rise(out)) * p.px, x, MOUTH - 0.3 + 0.3 * up, up, haze] as const)
        })
        for (let k = 0; k + 1 < ACROSS.length; k += 1) land.put([foreshore[k][1], foreshore[k + 1][1], foreshore[k + 1][0], foreshore[k][0]])
      }
      // Where it goes out of sight: the land closes over it.
      const [l, r] = [at(foot(-1, end) - LEFT, end), at(foot(1, end) + RIGHT, end)]
      const shut = hazeAt(FAR)
      const m = at(foot(1, end), end)
      land.put([[l.x, l.y + 0.3 * l.px, -40, end + 2, 1, shut], [m.x, l.y + 0.3 * l.px, 0, end + 2, 1, shut], [m.x, m.y, 0, end, 1, shut], [l.x, l.y, -40, end, 1, shut]])
      land.put([[m.x, horizon + 1, 0, end + 9, 1, shut], [r.x, horizon + 1, 60, end + 9, 1, shut], [r.x, r.y, 60, end, 1, shut], [m.x, m.y, 0, end, 1, shut]])
      land.send()

      // ── What grows on it, and what the water shows of that ──
      below.n = 0
      for (const q of stretches) q.n = 0
      const first = Math.floor((from - 1.1) / STEP)
      const last = Math.floor((from + FAR) / STEP)
      for (const k of slots.keys()) if (k < first - 1 || k > last + 1) slots.delete(k)
      const levels = new Array<number>(STRETCH).fill(0)
      const one = (b: Item, x: number, up: number) => {
        const away = b.z - from
        // Halving: the far ones are close together on the screen.
        const s = away <= 0.6 ? 0 : Math.min(STRETCH - 1, 1 + Math.floor(Math.log2(away / 0.6)))
        const p = at(x, b.z)
        const px = b.size * p.px
        if (p.x + px / 2 < -8 || p.x - px / 2 > width + 8 || p.px < 0) return
        const high = up * p.px
        const bob = b.out < 0 && !calm ? 0.02 * p.px : 0
        const y = p.y + high
        const sway = [calm || !b.give ? 0 : px, b.z, b.phase, b.side * (1 + bob)] as const
        const [cx, cy, side] = CELL[b.plant]
        const inset = 1.5 / 2048
        const [u0, u1] = b.flip ? [cx + side - inset, cx + inset] : [cx + inset, cx + side - inset]
        const [v0, v1] = [cy + inset, cy + side - 4 / 2048]
        const fog = hazeAt(away)
        const build = buildOf(b.plant)
        const rows = calm || !b.give || px < 26 ? 1 : px < 70 ? 2 : px < 180 ? 4 : 6
        // What stands well back does not reach the water, unless it is tall.
        if (b.out < 1 || b.size > 2) {
          const foot2 = p.y - high
          below.stand(p.x, foot2, px, -px * 0.94, [u0, u1], [v0, v1], fog, [1, 0], sway, build, Math.min(3, rows))
        }
        const low = 0.72 * b.light
        stretches[s].stand(p.x, y, px, px, [u0, u1], [v0, v1], fog, [b.light, low], sway, build, rows)
        levels[s] = Math.max(levels[s], horizon - p.y)
      }
      // A wood at the end of it, too far off to come any nearer.
      for (let i = 0; i < 34; i += 1) {
        const plant = WOOD[(i * 5) % WOOD.length]
        const x = -HALF - LEFT + i * 1.9
        one({ plant, side: 1, z: end - 0.2 * (i % 3), out: 9, size: 3.4 + ((i * 7) % 5) * 0.6, flip: i % 2 > 0, light: 0.8, give: 0, phase: i }, course(end) + x, 0)
      }
      for (let k = last; k >= first; k -= 1) {
        if ((k + 1) * STEP <= MOUTH) break
        let items = slots.get(k)
        if (!items) slots.set(k, (items = sown(grows, k)))
        const thin = k * STEP - from > 13
        for (const [i, b] of items.entries()) {
          if (b.z < MOUTH + 0.1 || (thin && b.size < 1.2 && i % 2)) continue
          one(b, foot(b.side, b.z) + b.side * b.out, rise(b.out))
        }
      }
      if (from < MOUTH + 1.2)
        for (const b of front) {
          // Parted, the reeds stand along the foot of either bank.
          const out = b.shut ? b.out * (1 - open) - 0.12 * open : b.out
          one(b, foot(b.side, b.z) + b.side * out, rise(out))
        }
      below.send()
      stretches.forEach((q, i) => {
        q.send()
        parts[i].position.z = -800 + 0.8 * levels[i] - 0.5
      })
    },
    setColors(c, night) {
      const line = new THREE.Color(c.line)
      // By night there is only the moon to see it by: it is dark on dark, and the flowers the palest of it.
      const deep = new THREE.Color(c.near).multiplyScalar(0.32)
      const moonlit = new THREE.Color(c.near).lerp(new THREE.Color(c.eye), 0.3)
      uniforms.uDark.value.set(c.bank).lerp(line, 0.86).lerp(deep, night)
      uniforms.uLight.value.set(c.bank).lerp(new THREE.Color(c.eye), 0.8).lerp(moonlit, night)
      uniforms.uAir.value.set(c.skyLow).lerp(new THREE.Color(c.far), 0.62)
    },
    dispose() {
      uniforms.uMap.value?.dispose()
      past.dispose()
      for (const m of [plantMat, mirrorMat, landMat]) m.dispose()
      for (const q of [below, land, ...stretches]) q.geometry.dispose()
    },
  }
}
