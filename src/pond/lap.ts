import * as THREE from 'three'
import { BEYOND } from './depth'
import type { PondColors } from './palette'
import type { Sea } from './rock'

/**
 * The water's edge on what stands in it: the stones of the path, the willow's
 * hump, the boulder, the pebbles, and round the log. The pond stands still at
 * them, as it does on a stone in any quiet water: the light runs broken along
 * the line, and small rings go out from it all the time. The water used to
 * climb a stone with the swell and sink again, and a pond whose edge goes up
 * and down is a tide (27/12/2026). Only a wave that a hand has sent still
 * lifts it, by a hair.
 *
 * Two squares to each of them, and all the drawing of it here: one in front of
 * it, and one behind with the far half of the rings, for the thing itself to
 * hide what is behind it. The pebbles lie in a heap, and have one line round
 * the whole of it, and one square, behind them.
 */

export interface Shore {
  /** The middle of its top, px on the screen, and how deep in the scene. */
  x: number
  y: number
  z: number
  /** Px to a unit of its own drawing. */
  px: number
  /** Units: half as wide and half as deep as its top, and how far down from there its foot is painted. */
  rx: number
  ry: number
  deep: number
  /** How much of its side can be under water, units: half of it is; 0: it goes up and down with it. */
  climb: number
  /** How square it stands in the water: 2, or nothing, is an oval. */
  square?: number
}

/** Stones in a heap: where it is, as a `Shore`, and each of them at the water, units from there, y up. */
export interface Heap {
  x: number
  y: number
  z: number
  px: number
  /** Half its width and half its depth, for the room it takes. */
  rx: number
  ry: number
  /** Across, up, half as wide, half as deep. */
  stones: [number, number, number, number][]
}
/** As many as one can have. */
const MOST = 26

const VERT = /* glsl */ `
attribute vec2 aAt;
attribute vec4 aBody;
attribute vec4 aLap;
varying vec2 vAt;
varying vec4 vBody;
varying vec4 vLap;
varying float vY;
attribute float aSquare;
varying float vSquare;
void main() {
  vAt = aAt;
  vSquare = aSquare;
  vBody = aBody;
  vLap = aLap;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vY = w.y;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`
const FRAG = /* glsl */ `
#define BEYOND ${BEYOND.toFixed(4)}
uniform vec3 uFar;
uniform vec3 uNear;
uniform vec3 uLight;
uniform vec3 uDark;
uniform float uHorizon;
uniform float uTime;
uniform float uGleam;
/** Units from the middle of its top, y up. */
varying vec2 vAt;
/** Half across and half deep, how far down its foot is, and which one it is. */
varying vec4 vBody;
/** How high the water stands on it, how high it was wet, px to a unit, and how hard it is going down. */
varying vec4 vLap;
varying float vY;
varying float vSquare;
vec4 over(vec4 top, vec4 on) {
  float a = top.a + on.a * (1.0 - top.a);
  return vec4((top.rgb * top.a + on.rgb * on.a * (1.0 - top.a)) / max(a, 1e-4), a);
}
/** How far outside that edge, px: the rim of it "high" over its foot. */
#ifdef HEAP
uniform vec4 uStones[HEAP];
uniform int uStoneCount;
float past(vec2 p, float high, float wobble) {
  float sum = 0.0;
  for (int i = 0; i < HEAP; i++) {
    if (i >= uStoneCount) break;
    vec4 s = uStones[i];
    vec2 q = (p - s.xy) / s.zw;
    float r = max(length(q), 1e-3);
    float d = (r - 1.0 - wobble) / max(length(q / r / s.zw), 1e-4) * vLap.z;
    // Run together where they lie close.
    sum += exp(-d / 1.8);
  }
  return -1.8 * log(max(sum, 1e-12));
}
#else
float past(vec2 p, float high, float wobble) {
  vec2 q = max(abs(vec2(p.x / vBody.x, (p.y + vBody.z - high) / vBody.y)), 1e-4);
  float r = pow(pow(q.x, vSquare) + pow(q.y, vSquare), 1.0 / vSquare);
  // Its slope, for a distance on the screen out of a share of the way.
  vec2 s = pow(q / max(r, 1e-3), vec2(vSquare - 1.0));
  float g = length(s / vBody.xy);
  return (r - 1.0 - wobble) / max(g, 1e-4) * vLap.z;
}
#endif
void main() {
  float seed = vBody.w * 2.37;
  float a = atan((vAt.y + vBody.z) / vBody.y, vAt.x / vBody.x);
  float wobble = 0.02 * sin(3.0 * a + seed) + 0.014 * sin(7.0 * a - seed + uTime * 0.6);
  float line = past(vAt, vLap.x, wobble);
  float wet = past(vAt, vLap.y, wobble);
  float foot = past(vAt, 0.0, 0.0);
  float top = past(vAt, vBody.z, 0.0);
  bool side = vAt.y < 0.0 && vAt.y > -vBody.z && abs(vAt.x) < vBody.x;
  float inside = max(1.0 - smoothstep(-0.7, 0.7, min(foot, top)), side ? 1.0 : 0.0);
  float dry = 1.0 - smoothstep(-0.7, 0.7, top);
  // Only the side turned to us shows an edge; behind it the stone is in the way.
#ifdef HEAP
  // The stones lie over this square and hide what is behind them.
  float front = 1.0;
#else
  float front = smoothstep(0.25, -0.1, (vAt.y + vBody.z - vLap.x) / vBody.y);
#endif
  float depth = clamp((uHorizon - vY) / uHorizon, 0.0, 1.0);
  vec3 water = mix(uFar, uNear, smoothstep(0.0, 1.0, depth));
  vec4 c = vec4(uDark, 0.0);
#ifdef HEAP
  // Their shade on the water, close round them.
  c.a = 0.34 * exp(-max(line, 0.0) / 1.9);
#elif !defined(BEHIND)
  if (vLap.y > 0.0) {
    // Where it was wet just now, and a little under water what is still to be seen of it.
    c = vec4(uDark, 0.42 * inside * (1.0 - dry) * smoothstep(-0.6, 0.6, wet) * (1.0 - smoothstep(-0.6, 0.6, line)));
    // The shade it is painted with at its foot is under water as well; it has one at the water's edge instead, that goes with it.
    float drowned = smoothstep(-0.5, 0.5, line) * front * (1.0 - smoothstep(3.0, 6.5, foot)) * (1.0 - dry);
    c = over(vec4(water * 0.97, 0.9 * drowned), c);
    c = over(vec4(uDark, 0.3 * smoothstep(-0.2, 0.6, line) * front * (1.0 - smoothstep(0.6, 4.5, line)) * (1.0 - dry)), c);
  }
#endif
  // Small rings going out from it, that the water sends each time it sinks back.
  float out_ = max(line, 0.0) / vLap.z;
  float along = 0.5 + 0.5 * sin(a * 2.0 + seed + 0.35 * uTime) * sin(a * 5.0 - 0.6 * uTime + seed * 3.0);
  float ring = sin((out_ / 5.2 - uTime * 0.42) * 6.28318 + seed + 0.5 * sin(3.0 * a + seed));
  float room = exp(-out_ / 6.5) * smoothstep(0.4, 2.2, out_) * smoothstep(-0.5, 0.5, line) * (1.0 - inside);
  float much = (0.35 + 0.65 * along) * vLap.w * room;
  // Its far half is the other square's.
#ifdef HEAP
#elif defined(BEHIND)
  much *= step(0.0, vAt.y + vBody.z);
#else
  much *= 1.0 - step(0.0, vAt.y + vBody.z);
#endif
  c = over(vec4(uDark, 0.17 * smoothstep(0.1, 0.9, -ring) * much), c);
  c = over(vec4(uLight, 0.62 * uGleam * smoothstep(0.35, 0.95, ring) * much), c);
#ifndef BEHIND
  // The line itself: light on the lip of the water, broken, and brightest as it climbs.
  float lip = (1.0 - smoothstep(0.45, 1.35, abs(line - 0.5))) * front * (1.0 - dry);
  float broken = smoothstep(0.05, 0.75, 0.5 + 0.3 * sin(a * 9.0 + seed + uTime * 0.9) + 0.3 * sin(a * 4.0 - uTime * 0.53 + seed));
  c = over(vec4(uLight, lip * uGleam * (0.08 + 0.42 * broken)), c);
#endif
  // Nothing at the edge of the square.
  vec2 rim = abs(vAt + vec2(0.0, vBody.z)) / (vBody.xy + vec2(18.0, 9.0));
  c.a *= 1.0 - smoothstep(0.8, 1.0, max(rim.x, rim.y));
  if (c.a < 0.004) discard;
  gl_FragColor = c;
  #include <colorspace_fragment>
}
`

export interface Lap {
  root: THREE.Group
  /** Everything the water has an edge on. */
  set: (all: Shore[], heap: Heap | null) => void
  /** One of them has gone somewhere else. */
  move: (i: number, to: Shore) => void
  step: (dt: number, t: number, sea: Sea) => void
  setHorizon: (y: number) => void
  setColors: (c: PondColors, night: number) => void
  dispose: () => void
}

export function createLap(): Lap {
  const uniforms = {
    uFar: { value: new THREE.Color() },
    uNear: { value: new THREE.Color() },
    uLight: { value: new THREE.Color() },
    uDark: { value: new THREE.Color() },
    uHorizon: { value: 1 },
    uTime: { value: 0 },
    uGleam: { value: 1 },
  }
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false })
  const behind = material.clone()
  behind.uniforms = uniforms
  behind.defines = { BEHIND: '' }
  const stones = Array.from({ length: MOST }, () => new THREE.Vector4(0, 0, 1, 1))
  const heaped = material.clone()
  heaped.uniforms = { ...uniforms, uStones: { value: stones }, uStoneCount: { value: 0 } }
  heaped.defines = { HEAP: MOST }
  const root = new THREE.Group()
  interface One {
    at: Shore
    mesh: THREE.Mesh
    back: THREE.Mesh | null
    level: number
    wet: number
    stir: number
  }
  let all: One[] = []
  let lying: One | null = null
  const CORNERS = [[-1, 1], [1, 1], [1, -1], [-1, -1]]
  /** How far up what it can cover the water stands, how far over that it is wet, and how strong its rings are. */
  const STANDS = 0.5
  const DAMP = 0.12
  const STIRS = 0.72
  /** Room round it for the rings, units. */
  const ROOM = [18, 9]

  function put({ at: { x, y, z, px }, mesh, back }: One) {
    mesh.position.set(x, y, z)
    // It lies half a step in front of what it is on, and this one half a step behind that.
    back?.position.set(x, y, z - 1)
    for (const m of [mesh, back]) m?.scale.set(px, px, 1)
  }
  function show({ at, mesh, level, wet, stir }: One) {
    const lap = mesh.geometry.getAttribute('aLap') as THREE.BufferAttribute
    for (let k = 0; k < 4; k += 1) lap.setXYZW(k, level, at.climb ? wet : 0, at.px, stir)
    lap.needsUpdate = true
  }
  function clear() {
    for (const { mesh, back } of lying ? [...all, lying] : all) {
      mesh.geometry.dispose()
      root.remove(mesh)
      if (back) root.remove(back)
    }
    lying = null
  }
  /** Each a sheet of its own, at its own depth: what lies nearer is drawn over it. */
  function sheet(at: Shore, i: number, ...of: THREE.Material[]): One {
    const g = new THREE.BufferGeometry()
    const corners = CORNERS.map(([u, v]) => [u * (at.rx + ROOM[0]), v * (at.ry + ROOM[1]) - at.deep])
    g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([x, y]) => [x, y, 0]), 3))
    g.setAttribute('aAt', new THREE.Float32BufferAttribute(corners.flat(), 2))
    g.setAttribute('aBody', new THREE.Float32BufferAttribute(CORNERS.flatMap(() => [at.rx, at.ry, at.deep, i]), 4))
    g.setAttribute('aSquare', new THREE.Float32BufferAttribute(CORNERS.map(() => at.square ?? 2), 1))
    g.setAttribute('aLap', new THREE.BufferAttribute(new Float32Array(16), 4).setUsage(THREE.DynamicDrawUsage))
    g.setIndex([0, 3, 1, 1, 3, 2])
    const [mesh, back] = of.map((m) => new THREE.Mesh(g, m))
    root.add(mesh)
    if (back) root.add(back)
    const one = { at, mesh, back: back ?? null, level: at.climb * STANDS, wet: at.climb * (STANDS + DAMP), stir: STIRS }
    put(one)
    show(one)
    return one
  }

  return {
    root,
    set(next, heap) {
      clear()
      all = next.map((at, i) => sheet(at, i, material, behind))
      if (!heap) return
      heap.stones.slice(0, MOST).forEach((q, i) => stones[i].set(...q))
      heaped.uniforms.uStoneCount.value = Math.min(MOST, heap.stones.length)
      lying = sheet({ ...heap, deep: 0, climb: 0 }, all.length, heaped)
    },
    move(i, to) {
      if (!all[i]) return
      all[i].at = to
      put(all[i])
    },
    step(dt, t, sea) {
      uniforms.uTime.value = t % 3600
      for (const n of all) {
        const s = n.at
        // The water in front of it, which is the edge there is to see. The swell goes by too slowly and too low to be seen on it; a hand's wave is another thing, and still a small one.
        const wave = sea.moving ? sea.level(s.x, s.y - (s.deep + s.ry) * s.px) : 0
        const to = s.climb * (STANDS + 0.1 * Math.min(1, Math.max(-1, wave * 1.6)))
        n.level += (to - n.level) * Math.min(1, dt * 5)
        n.wet = n.level + DAMP * s.climb
        n.stir += (STIRS + 0.28 * Math.min(1, Math.abs(wave) * 2) - n.stir) * Math.min(1, dt * 1.4)
        show(n)
      }
    },
    setHorizon(y) {
      uniforms.uHorizon.value = y
    },
    setColors(c, night) {
      uniforms.uFar.value.set(c.far)
      uniforms.uNear.value.set(c.near)
      uniforms.uLight.value.set(c.skyLow).lerp(new THREE.Color(c.moon), 0.5)
      uniforms.uDark.value.set(c.line)
      uniforms.uGleam.value = 1 - 0.5 * night
    },
    dispose() {
      clear()
      material.dispose()
      behind.dispose()
      heaped.dispose()
    },
  }
}
