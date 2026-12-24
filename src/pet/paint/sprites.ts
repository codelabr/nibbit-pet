import * as THREE from 'three'
import type { PetColors } from '../model.ts'
import { Shelves } from './atlas.ts'
import { fitting, frame, type SpriteName, subject, texels } from './catalog.ts'
import { INK_GLSL, inks, setInks } from './light.ts'
import { createPainter } from './painter.ts'

/**
 * The painted things of a pond, as something three can draw: one page of
 * pictures (more, in the big pond), and flat pieces of it standing in the
 * scene.
 *
 * Their edges are soft, so they do not write depth: they are drawn after
 * everything solid and from far to near, which three does by itself for what
 * is transparent. And they are **premultiplied all the way**, page, shader and
 * window: the overlay is a transparent window, and a soft edge that forgets
 * how transparent it is shows as a white or a black fringe on the desktop.
 */

export interface Sprite {
  page: number
  /** Texture coordinates of the picture with its room: left, bottom, right, top. */
  uv: [number, number, number, number]
  /** What that covers, units, y down, about the picture's own point. */
  frame: [number, number, number, number]
  /** The painted part of it. */
  box: [number, number, number, number]
}

export interface StemMaterial {
  material: THREE.ShaderMaterial
  bend: { value: number }
  height: { value: number }
  foot: { value: number }
}

/** What lies in the water: `line` is how high the water comes on it, px of the mesh, and how much higher each px to its right. */
export interface AfloatMaterial {
  over: THREE.ShaderMaterial
  mirror: THREE.ShaderMaterial
  line: { value: THREE.Vector2 }
}

/** The same three for a whole picture that bends, `foot` being the ground it grows from. */
export type StandMaterial = StemMaterial

export interface Album {
  /** The picture seen at `px` CSS pixels a unit. It is empty until it is painted, some ms later. */
  sprite: (name: SpriteName, variant: number, px: number) => Sprite
  /** What draws the pictures of a page. */
  material: (page: number) => THREE.ShaderMaterial
  /** The same for a stem, which bends: a material a plant, one program for all. Give it back with `dispose`. */
  stem: (page: number) => StemMaterial
  /** The same for a picture of something that grows: still up to its ground, and bending from there. */
  stand: (page: number) => StandMaterial
  /** For what floats: under its waterline it is dim, and what the water shows of it begins there. Give both back. */
  afloat: (page: number) => AfloatMaterial
  /** The same for a sheet that bends, with how much lighter each point of it is (`aLit`). One for all; the album's own. */
  sheet: (page: number) => THREE.ShaderMaterial
  /** The same for a creature's parts, each with how much of it is there, how much lighter it is, and how far each point is out of the water (`aPart`). One for all. */
  parts: (page: number) => THREE.ShaderMaterial
  /**
   * The same upside down in the water, broken up by it: for pictures laid out
   * by `mirrored`, whose z is how high above the water a point stands.
   */
  mirror: (page: number) => THREE.ShaderMaterial
  setColors: (colors: PetColors) => void
  /** `through` 0..1, how much of a low sun shines through petals and leaves; `t` the water's clock, seconds. */
  setLight: (through: number, t: number) => void
  /** Painted, all that was asked for. */
  readonly ready: boolean
  readonly pages: { texture: THREE.Texture; used: number }[]
  dispose: () => void
}

export interface AlbumOptions {
  /** A page's side, texels. */
  size?: number
  most?: number
  halo?: number
  fog?: boolean
}

const VERTEX = `
varying vec2 vUv;
#include <fog_pars_vertex>
#ifdef STEM
uniform float uBend;
uniform float uHeight;
uniform float uFoot;
varying float vUp;
#endif
#ifdef STAND
uniform float uBend;
uniform float uHeight;
uniform float uFoot;
#endif
#ifdef SHEET
attribute float aLit;
varying float vLit;
#endif
#ifdef MIRROR
varying float vUp;
varying float vSize;
#endif
#ifdef PARTS
attribute vec3 aPart;
varying vec3 vPart;
#endif
#ifdef FLOAT
uniform vec2 uLine;
varying float vOver;
#endif
void main() {
  vUv = uv;
#ifdef PARTS
  vPart = aPart;
#endif
#ifdef SHEET
  vLit = aLit;
#endif
  vec3 transformed = position;
#ifdef MIRROR
  vUp = position.z;
  vSize = length(modelMatrix[1].xyz);
  transformed.z = 0.0;
#endif
#ifdef FLOAT
  float line = uLine.x + uLine.y * position.x;
  vOver = position.y - line;
#ifdef MIRROR
  // Turned over about the waterline it has now.
  vUp = vOver;
  transformed.y = line - 0.8 * vOver;
#endif
#endif
#ifdef STEM
  // See lotus.ts: the foot goes to the waterline, and it bends from the root up.
  transformed.y = transformed.y < 0.01 ? transformed.y + uFoot : max(transformed.y, uFoot);
  vUp = transformed.y - uFoot;
  float s = clamp(transformed.y / uHeight, 0.0, 1.0);
  transformed.x += 0.5 * uBend * uHeight * s * s;
  transformed.y -= 0.1667 * uBend * uBend * uHeight * s * s * s;
#endif
#ifdef STAND
  float g = clamp((transformed.y - uFoot) / uHeight, 0.0, 1.3);
  transformed.x += 0.5 * uBend * uHeight * g * g;
  transformed.y -= 0.1667 * uBend * uBend * uHeight * g * g * g;
#endif
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`

const FRAGMENT = `
uniform sampler2D uMap;
uniform float uHalo;
uniform float uHaloPx;
uniform float uThrough;
uniform float uTime;
varying vec2 vUv;
#ifdef STEM
varying float vUp;
#endif
#ifdef SHEET
varying float vLit;
#endif
#ifdef MIRROR
varying float vUp;
varying float vSize;
#endif
#ifdef PARTS
varying vec3 vPart;
#endif
#ifdef FLOAT
varying float vOver;
#endif
#include <fog_pars_fragment>
${INK_GLSL}
// How much of the picture lies round about a point, a half on its edge and all of it further in;
// and how sharp an edge that is: a wing you see through has one, a glow has none.
vec2 about() {
  vec2 u = dFdx(vUv) * uHaloPx;
  vec2 v = dFdy(vUv) * uHaloPx;
  vec2 p = 0.7071 * (u + v);
  vec2 q = 0.7071 * (u - v);
  vec4 s = vec4(texture2D(uMap, vUv + u).a, texture2D(uMap, vUv - u).a, texture2D(uMap, vUv + v).a, texture2D(uMap, vUv - v).a);
  vec4 t = vec4(texture2D(uMap, vUv + p).a, texture2D(uMap, vUv - p).a, texture2D(uMap, vUv + q).a, texture2D(uMap, vUv - q).a);
  vec4 hi = max(s, t);
  vec4 lo = min(s, t);
  float range = max(max(hi.x, hi.y), max(hi.z, hi.w)) - min(min(lo.x, lo.y), min(lo.z, lo.w));
  return vec2(dot(s + t, vec4(0.125)), smoothstep(0.12, 0.4, range));
}
void main() {
#ifdef MIRROR
  // The water shows it in slices, each slid a little to its own side, further
  // the higher up the thing it shows is; and never as sharp as the thing.
  float row = gl_FragCoord.y / max(vSize, 0.2);
  float slide = (sin(row * 0.62 + uTime * 2.1) + 0.7 * sin(row * 0.27 - uTime * 1.3)) * min(0.5 + 0.045 * vUp, 3.2) * vSize;
  vec4 t = texture2D(uMap, vUv + dFdx(vUv) * slide, 0.7);
#else
  // A little sharper than its size asks for: a painting this small needs its strokes.
  vec4 t = texture2D(uMap, vUv, -0.5);
#endif
  float a = t.a;
  float l = t.r / max(a, 0.004);
  // With the sun low behind it, what is thin lights up from inside.
  l += uThrough * 0.3 * t.g / max(a, 0.004) * (1.0 - 0.6 * l);
  float h = 0.0;
  if (uHalo > 0.0) {
    vec2 n = about();
    h = uHalo * 0.5 * n.y * smoothstep(0.0, 0.6, n.x);
    // The lighter it is, the more it needs: a white petal on a white page has nothing else.
    l *= 1.0 - 1.3 * uHalo * clamp(l, 0.0, 1.0) * n.y * (1.0 - smoothstep(0.45, 1.0, n.x));
  }
#ifdef STEM
  // Wet and in the shade of everything above it, down where it goes in.
  l *= 0.62 + 0.38 * smoothstep(0.0, 9.0, vUp);
  float dry = smoothstep(0.0, 1.2, vUp);
  a *= dry;
  h *= dry;
#endif
#ifdef SHEET
  l += vLit;
#endif
#ifdef PARTS
  l += vPart.y;
  a *= vPart.x;
  h *= vPart.x;
  float over = vPart.z;
#endif
#ifdef FLOAT
  float over = vOver;
#endif
#if defined(MIRROR) && defined(FLOAT)
  a *= smoothstep(0.0, 1.0, over);
#elif defined(PARTS) || defined(FLOAT)
  // Wet for a little above the water, a thread of light where the two meet, and dim below.
  float dryer = smoothstep(-0.6, 0.6, over);
  l *= 0.6 + 0.4 * smoothstep(0.0, 6.0, over);
  l += 0.3 * (1.0 - smoothstep(0.3, 1.2, abs(over)));
  float seen = mix(0.5 * exp(0.14 * min(over, 0.0)), 1.0, dryer);
  a *= seen;
  h *= seen;
#endif
  vec3 c = inked(l);
#ifdef USE_FOG
  c = mix(c, fogColor, smoothstep(fogNear, fogFar, vFogDepth));
#endif
#ifdef MIRROR
  a *= 0.42 * (1.0 - smoothstep(10.0, 105.0, vUp)) * (0.78 + 0.22 * sin(row * 0.9 - uTime * 1.7));
  h = 0.0;
#endif
  h *= 1.0 - a;
  gl_FragColor = vec4(c * a + uInk[0] * h, a + h);
}`

export function createAlbum(colors: PetColors, o: AlbumOptions = {}): Album {
  const { size = 512, most = 1, halo = 0, fog = true } = o
  const dpr = Math.min(window.devicePixelRatio, 2)
  const painter = createPainter()
  const light = inks(colors, halo, dpr)
  const pages: {
    shelves: Shelves
    c: CanvasRenderingContext2D
    texture: THREE.CanvasTexture
    material: THREE.ShaderMaterial
    sheet?: THREE.ShaderMaterial
    parts?: THREE.ShaderMaterial
    mirror?: THREE.ShaderMaterial
  }[] = []
  const made = new Map<string, Sprite>()

  function build(texture: THREE.Texture, extra: Record<string, THREE.IUniform> = {}, defines: Record<string, string> = {}) {
    return new THREE.ShaderMaterial({
      uniforms: { ...light, ...(fog ? THREE.UniformsUtils.clone(THREE.UniformsLib.fog) : {}), uMap: { value: texture }, ...extra },
      defines,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog,
    })
  }

  function open() {
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const texture = new THREE.CanvasTexture(canvas)
    texture.premultiplyAlpha = true
    texture.colorSpace = THREE.NoColorSpace
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.anisotropy = 4
    const page: (typeof pages)[number] = { shelves: new Shelves(size, size), c: canvas.getContext('2d')!, texture, material: build(texture) }
    pages.push(page)
    return page
  }

  function room(w: number, h: number): { page: number; x: number; y: number } | null {
    for (const [i, p] of pages.entries()) {
      const at = p.shelves.place(w, h)
      if (at) return { page: i, ...at }
    }
    if (pages.length >= most) return null
    const at = open().shelves.place(w, h)
    return at && { page: pages.length - 1, ...at }
  }

  function bending(page: number, define: string): StemMaterial {
    const bend = { value: 0 }
    const height = { value: 1 }
    const foot = { value: 0 }
    const { texture } = pages[page] ?? open()
    return { material: build(texture, { uBend: bend, uHeight: height, uFoot: foot }, { [define]: '' }), bend, height, foot }
  }

  function afloat(page: number): AfloatMaterial {
    const line = { value: new THREE.Vector2() }
    const { texture } = pages[page] ?? open()
    return { over: build(texture, { uLine: line }, { FLOAT: '' }), mirror: build(texture, { uLine: line }, { FLOAT: '', MIRROR: '' }), line }
  }

  return {
    sprite(name, variant, px) {
      const s = subject(name)
      const v = ((variant % s.variants) + s.variants) % s.variants
      const scale = fitting(name, px * dpr, size)
      const key = `${name}|${v}|${scale.toFixed(2)}`
      const hit = made.get(key)
      if (hit) return hit
      const { w, h } = texels(name, scale)
      const at = room(w, h)
      if (!at) {
        // Full. One of the same thing will do, the variant and the size aside.
        for (const [k, other] of made) if (k.startsWith(`${name}|`)) return other
        console.warn('[paint] no room for', key)
        return { page: 0, uv: [0, 0, 0, 0], frame: frame(name), box: s.box }
      }
      const { x, y } = at
      const page = pages[at.page]
      const f = frame(name)
      // To the units it covers, not to the whole texels it was rounded up to.
      const tw = (f[2] - f[0]) * scale
      const th = (f[3] - f[1]) * scale
      const sprite: Sprite = {
        page: at.page,
        uv: [x / size, 1 - (y + th) / size, (x + tw) / size, 1 - y / size],
        frame: f,
        box: s.box,
      }
      made.set(key, sprite)
      painter.order({ name, variant: v, scale }, (image) => {
        page.c.drawImage(image, x, y)
        // However many come back before the next frame, the page goes up once.
        page.texture.needsUpdate = true
      })
      return sprite
    },
    material: (page) => (pages[page] ?? open()).material,
    stem: (page) => bending(page, 'STEM'),
    stand: (page) => bending(page, 'STAND'),
    afloat,
    sheet(page) {
      const p = pages[page] ?? open()
      p.sheet ??= build(p.texture, {}, { SHEET: '' })
      return p.sheet
    },
    parts(page) {
      const p = pages[page] ?? open()
      p.parts ??= build(p.texture, {}, { PARTS: '' })
      return p.parts
    },
    mirror(page) {
      const p = pages[page] ?? open()
      p.mirror ??= build(p.texture, {}, { MIRROR: '' })
      return p.mirror
    },
    setColors(next) {
      setInks(light, next)
    },
    setLight(through, t) {
      light.uThrough.value = through
      // Kept small: a phone's idea of a float runs out of places after an hour or two.
      light.uTime.value = t % 3600
    },
    get ready() {
      return painter.waiting === 0
    },
    get pages() {
      return pages.map((p) => ({ texture: p.texture, used: p.shelves.used() }))
    },
    dispose() {
      painter.dispose()
      for (const p of pages) {
        p.texture.dispose()
        p.material.dispose()
        p.sheet?.dispose()
        p.parts?.dispose()
        p.mirror?.dispose()
      }
      pages.length = 0
      made.clear()
    },
  }
}

/** Where a picture is put: its own point at (x, y), units, y down. */
export interface Placed {
  name: SpriteName
  variant: number
  x: number
  y: number
  scale?: number
  /** Degrees, clockwise as in the drawings. */
  turn?: number
  /** CSS pixels a unit it is really seen at, for one in a group with a scale of its own. */
  seen?: number
}

/**
 * Pictures as one flat mesh, each four corners, first to last from back to
 * front. `(ox, oy)` is the point the mesh hangs from. All must be on a page
 * together, which on a page of their own size they are; the few that are not
 * get a mesh of their own.
 */
export function placeSprites(list: Placed[], album: Album, px: number, ox = 0, oy = 0): THREE.Mesh[] {
  const runs: Run[] = []
  for (const p of list) putSprite(runs, p, album, px, ox, oy)
  return meshRuns(runs, album)
}

/** Pictures of one page that follow each other, as numbers. */
export interface Run {
  page: number
  xyz: number[]
  uv: number[]
  index: number[]
}

function runOn(runs: Run[], page: number): Run {
  let run = runs.at(-1)
  if (!run || run.page !== page) {
    run = { page, xyz: [], uv: [], index: [] }
    runs.push(run)
  }
  return run
}

export function meshRuns(runs: Run[], album: Album, how: 'material' | 'mirror' = 'material'): THREE.Mesh[] {
  return runs.map((run, i) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(run.xyz, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(run.uv, 2))
    geometry.setIndex(run.index)
    const mesh = new THREE.Mesh(geometry, album[how](run.page))
    mesh.position.z = i * 0.01
    return mesh
  })
}

export function putSprite(runs: Run[], p: Placed, album: Album, px: number, ox = 0, oy = 0) {
  const k = p.scale ?? 1
  const s = album.sprite(p.name, p.variant, (p.seen ?? px) * k)
  const run = runOn(runs, s.page)
  const at = run.xyz.length / 3
  const a = ((p.turn ?? 0) * Math.PI) / 180
  const cos = Math.cos(a) * k
  const sin = Math.sin(a) * k
  const [x0, y0, x1, y1] = s.frame
  const [u0, v0, u1, v1] = s.uv
  for (const [x, y, u, v] of [
    [x0, y0, u0, v1],
    [x1, y0, u1, v1],
    [x1, y1, u1, v0],
    [x0, y1, u0, v0],
  ]) {
    run.xyz.push((p.x + x * cos - y * sin - ox) * px, -(p.y + x * sin + y * cos - oy) * px, 0)
    run.uv.push(u, v)
  }
  run.index.push(at, at + 2, at + 1, at, at + 3, at + 2)
}

/** How many pieces a stem bends in. */
const JOINTS = 8

/** A strip of `name` along the bowed line (0, 0) → `tip` through `mid`, units, y down; `wide` times as thick as it was painted. */
export function placeStem(
  name: SpriteName,
  variant: number,
  mid: [number, number],
  tip: [number, number],
  album: Album,
  px: number,
  wide = 1,
): { mesh: THREE.Mesh; stem: StemMaterial } {
  const s = album.sprite(name, variant, px)
  const run: Run = { page: s.page, xyz: [], uv: [], index: [] }
  putStem([run], s, mid, tip, px, wide)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(run.xyz, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(run.uv, 2))
  geometry.setIndex(run.index)
  const stem = album.stem(s.page)
  return { mesh: new THREE.Mesh(geometry, stem.material), stem }
}

/** The same strip as numbers, `s` being its picture. */
export function putStem(runs: Run[], s: Sprite, mid: [number, number], tip: [number, number], px: number, wide = 1) {
  const [x0, , x1] = s.frame
  const [u0, v0, u1, v1] = s.uv
  const { xyz, uv, index } = runOn(runs, s.page)
  const at = xyz.length / 3
  for (let i = 0; i <= JOINTS; i += 1) {
    const t = i / JOINTS
    const q = 1 - t
    const x = 2 * q * t * mid[0] + t * t * tip[0]
    const y = 2 * q * t * mid[1] + t * t * tip[1]
    const dx = 2 * q * mid[0] + 2 * t * (tip[0] - mid[0])
    const dy = 2 * q * mid[1] + 2 * t * (tip[1] - mid[1])
    const n = Math.hypot(dx, dy) || 1
    // Thinner as it goes up.
    const w = (1.08 - 0.24 * t) * wide
    for (const [side, u] of [
      [x0, u0],
      [x1, u1],
    ]) {
      // Level at the foot: that end lies on the water.
      const lift = i ? (dx / n) * side * w : 0
      xyz.push((x - (dy / n) * side * w) * px, -(y + lift) * px, 0)
      // Short of the picture's own ends, where it runs out into nothing.
      uv.push(u, v0 + (v1 - v0) * (0.06 + 0.88 * t))
    }
    const k = at + 2 * i
    if (i) index.push(k - 2, k - 1, k, k, k - 1, k + 1)
  }
}

/** How much shorter a thing is in the water than above it: the pond is seen from a little up. */
const SQUAT = 0.8

/** Lays pictures standing at `foot` (y up) upside down below it, their height kept in z for the water's shader. */
export function mirrored(run: Run, foot: number, from = 0) {
  for (let i = from; i < run.xyz.length; i += 3) {
    const up = run.xyz[i + 1] - foot
    run.xyz[i + 1] = foot - up * SQUAT
    run.xyz[i + 2] = Math.max(0, up)
  }
}
