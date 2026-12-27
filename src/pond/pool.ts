import * as THREE from 'three'
import type { FrogRig } from '../pet/model'
import type { PondColors } from './palette'
import { SLANT } from './hand.ts'
import { HOLES, type Hole, holeOf } from './hole.ts'

/**
 * The water round a frog that is in it, on the pond (`home.ts`) and on the
 * river (`hopview.ts`).
 *
 * It used to be cut off along a straight line, by a sheet in the depth buffer
 * that stood upright before it: a paper frog behind a paper edge. The water
 * lies down, though. It comes towards us, so it runs round the front of
 * whatever stands in it, and goes behind that at the back. So the sheet lies as
 * the pond does (`SLANT`), with waves on it, and everything follows from that:
 *
 * the frog's own skin knows how far over or under the sheet it is, and is wet
 * and dark just over it, with light along the edge, and under it goes dim, and
 * then is lost. And the sheet, drawn after the frog and hidden by what is out
 * of the water, has its shade in it, and it itself upside down, broken by the
 * waves, and the rings it sends out. Where they go out from is worked out from
 * the balls it is made of (`hole.ts`).
 */

/** How far out the sheet goes, in frogs. */
const REACH = 1.55

/** The small waves of the sheet, px high, at (across, towards us) from the middle of the frog. For both of the shaders. */
const WAVES = /* glsl */ `
uniform vec4 uPool;
uniform float uPoolTime;
uniform float uPoolStir;
float poolWave(vec2 p) {
  p /= uPool.w;
  float r = length(p * vec2(1.0, 0.8));
  float ring = sin(r * 21.0 - uPoolTime * 6.2) * exp(-1.1 * r);
  float cross = sin(p.x * 9.0 + 1.7 * sin(p.y * 4.0) + uPoolTime * 2.1) + 0.7 * sin(p.y * 13.0 - p.x * 5.0 + uPoolTime * 2.9);
  return uPool.w * (0.004 + 0.011 * uPoolStir) * (ring + 0.55 * cross);
}
`

/** What the skin does at the end of its own shader. */
const SOAK = /* glsl */ `
if (uSoaked > 0.5) {
  vec2 at = vec2(vPool.x - uPool.x, vPool.z - uPool.z);
  float over = vPool.y - (uPool.y - ${SLANT.toFixed(3)} * at.y + poolWave(at));
  float deep = max(-over, 0.0) / uPool.w;
  float edge = max(fwidth(over), 0.5);
  float under = clamp(0.5 - over / edge, 0.0, 1.0);
  // Just over the water it is wet, and has the shade of it.
  float damp = exp(-max(over, 0.0) / (0.045 * uPool.w));
  gl_FragColor.rgb *= 1.0 - 0.34 * damp;
  // Light on the lip of the water, where it stands up against the skin: broken, and never still.
  float some = 0.5 + 0.3 * sin(at.x / uPool.w * 23.0 + uPoolTime * 1.7) + 0.3 * sin(at.x / uPool.w * 11.0 - uPoolTime * 1.1);
  float lip = exp(-pow((over - 0.6) / (0.75 + 0.006 * uPool.w), 2.0)) * smoothstep(0.1, 0.8, some);
  vec4 light = linearToOutputTexel(vec4(uPoolLight, 1.0));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, light.rgb, 0.62 * uPoolGleam * lip);
  // Under it, first of the water's own colour and then not there.
  vec4 water = linearToOutputTexel(vec4(uPoolWater, 1.0));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, water.rgb * 0.86, under * (0.35 + 0.6 * (1.0 - exp(-deep / 0.12))));
  gl_FragColor.a *= mix(1.0, 0.72 * exp(-deep / 0.17), under);
}
`

const SHEET_VERT = /* glsl */ `
${WAVES}
varying vec2 vAt;
varying float vUp;
void main() {
  vAt = position.xy * ${REACH.toFixed(2)} * uPool.w;
  vUp = poolWave(vAt);
  vec4 w = vec4(uPool.x + vAt.x, uPool.y - ${SLANT.toFixed(3)} * vAt.y + vUp, uPool.z + vAt.y, 1.0);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`
const SHEET_FRAG = /* glsl */ `
${WAVES}
/** Where each ball goes through the water, across and towards us, and how wide there; and how it is mirrored: how far under, how big, and whether it is an eye. */
uniform vec3 uHole[${HOLES}];
uniform vec4 uTwin[${HOLES}];
uniform int uHoles;
uniform vec3 uPoolLight;
uniform vec3 uPoolDark;
uniform vec3 uPoolSkin;
uniform vec3 uPoolEye;
uniform float uPoolGleam;
varying vec2 vAt;
varying float vUp;
vec4 over(vec4 top, vec4 on) {
  float a = top.a + on.a * (1.0 - top.a);
  return vec4((top.rgb * top.a + on.rgb * on.a * (1.0 - top.a)) / max(a, 1e-4), a);
}
void main() {
  float size = uPool.w;
  // How far off the nearest of it is, all of it run together, and which way.
  float sum = 0.0;
  vec2 mid = vec2(0.0);
  for (int i = 0; i < ${HOLES}; i++) {
    if (i >= uHoles) break;
    if (uHole[i].z <= 0.0) continue;
    float w = exp(-(length(vAt - uHole[i].xy) - uHole[i].z) / (0.05 * size));
    sum += w;
    mid += w * uHole[i].xy;
  }
  if (sum <= 0.0) discard;
  mid /= sum;
  float d = -log(sum) * 0.05;
  vec2 from = vAt - mid;
  float a = atan(from.y, from.x);
  float front = smoothstep(-0.12, 0.1, from.y / size);
  float out_ = max(d, 0.0);
  // The frog itself, upside down: each ball the other way up, shaken by the waves that run over it.
  float down = ${SLANT.toFixed(3)} * vAt.y;
  float shake = (sin(down / size * 62.0 - uPoolTime * 4.3) + 0.6 * sin(down / size * 37.0 + uPoolTime * 2.7)) * (0.008 + 0.055 * down / size) * size;
  vec4 c = vec4(uPoolDark, 0.0);
  float skin = 0.0;
  float white = 0.0;
  float pupil = 0.0;
  for (int i = 0; i < ${HOLES}; i++) {
    if (i >= uHoles) break;
    vec2 q = (vec2(vAt.x + shake, down) - uTwin[i].xy) / uTwin[i].z;
    float r = length(q);
    float in_ = 1.0 - smoothstep(0.86, 1.06, r);
    if (uTwin[i].w > 0.5) {
      white = max(white, in_);
      pupil = max(pupil, in_ * (1.0 - smoothstep(0.34, 0.5, r)));
    } else skin = max(skin, in_);
  }
  float seen = front * smoothstep(-0.01, 0.03, d) * exp(-out_ / 1.5);
  c = over(vec4(uPoolSkin, 0.36 * skin * seen), c);
  c = over(vec4(uPoolEye, 0.42 * white * seen), c);
  c = over(vec4(uPoolDark, 0.42 * pupil * seen), c);
  // Its shade, close round it.
  c = over(vec4(uPoolDark, (0.1 + 0.26 * front) * exp(-out_ / 0.075)), c);
  // Rings going out, stronger the more it stirs; no two the same all the way round.
  float some = 0.5 + 0.5 * sin(a * 2.0 + 0.5 * uPoolTime) * sin(a * 5.0 - 0.8 * uPoolTime + 1.3);
  float ring = sin((d / 0.2 - uPoolTime * 0.85) * 6.28318 + 0.6 * sin(3.0 * a + 0.4 * uPoolTime));
  float much = (0.3 + 0.7 * some) * (0.5 + 0.5 * uPoolStir) * exp(-out_ / 0.34) * smoothstep(0.0, 0.05, d);
  c = over(vec4(uPoolDark, 0.24 * smoothstep(0.0, 0.95, -ring) * much), c);
  c = over(vec4(uPoolLight, 0.7 * uPoolGleam * smoothstep(0.3, 0.97, ring) * much), c);
  // And the lip of it against the skin.
  float broken = smoothstep(0.0, 0.8, 0.5 + 0.3 * sin(a * 7.0 + uPoolTime * 1.3) + 0.3 * sin(a * 3.0 - uPoolTime * 0.8));
  c = over(vec4(uPoolLight, uPoolGleam * (0.12 + 0.55 * broken) * mix(0.5, 1.0, front) * exp(-pow((d - 0.022) / 0.02, 2.0))), c);
  c.a *= 1.0 - smoothstep(0.75, 1.0, length(vAt) / (${REACH.toFixed(2)} * size));
  if (c.a < 0.004) discard;
  gl_FragColor = c;
  #include <colorspace_fragment>
}
`

export interface Pool {
  root: THREE.Object3D
  /** It goes in, and it is out again. */
  soak: (on: boolean) => void
  /** Something is up in the water: 1 a splash, and it goes back to a bobbing by itself. */
  stir: (hard: number) => void
  /** Where the water is: under `x`, `y` up the screen, before the camera at `z`; how big the frog is there, and how far down the pond that is, 0..1. After the frog has been put where it is. */
  step: (dt: number, x: number, y: number, z: number, size: number, depth: number) => void
  setColors: (c: PondColors, night: number) => void
  dispose: () => void
}

/** With `calm`, the water stands. */
export function createPool(rig: FrogRig, colors: PondColors, calm: boolean): Pool {
  const holes = Array.from({ length: HOLES }, () => new THREE.Vector3())
  const twins = Array.from({ length: HOLES }, () => new THREE.Vector4())
  const far = new THREE.Color()
  const near = new THREE.Color()
  const uniforms = {
    /** The frog's middle on the water: across, up, towards us; and how big it is, px. */
    uPool: { value: new THREE.Vector4(0, 0, 0, 1) },
    uPoolTime: { value: 0 },
    uPoolStir: { value: 0 },
    uPoolWater: { value: new THREE.Color() },
    uPoolLight: { value: new THREE.Color() },
    uPoolDark: { value: new THREE.Color() },
    uPoolSkin: { value: new THREE.Color() },
    uPoolEye: { value: new THREE.Color() },
    uPoolGleam: { value: 1 },
    uSoaked: { value: 0 },
    uHole: { value: holes },
    uTwin: { value: twins },
    uHoles: { value: 0 },
  }

  const parts: { o: THREE.Object3D; m: THREE.Material; clear: boolean }[] = []
  const skins = new Set<THREE.Material>()
  rig.root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined
    if (!m) return
    parts.push({ o, m, clear: m.transparent })
    if (!m.premultipliedAlpha) skins.add(m)
  })
  for (const m of skins) {
    const paint = m.onBeforeCompile
    const key = m.customProgramCacheKey()
    m.onBeforeCompile = (s, r) => {
      paint.call(m, s, r)
      Object.assign(s.uniforms, uniforms)
      s.vertexShader = `varying vec3 vPool;\n${atEnd(s.vertexShader, 'vPool = (modelMatrix * vec4(position, 1.0)).xyz;')}`
      s.fragmentShader = `varying vec3 vPool;\nuniform float uSoaked;\nuniform float uPoolGleam;\nuniform vec3 uPoolWater;\nuniform vec3 uPoolLight;\n${WAVES}${atEnd(s.fragmentShader, SOAK)}`
    }
    m.customProgramCacheKey = () => `${key}-pool`
  }

  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2, 40, 40),
    new THREE.ShaderMaterial({ uniforms, vertexShader: SHEET_VERT, fragmentShader: SHEET_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
  )
  sheet.frustumCulled = false
  sheet.visible = false
  // After the frog and whatever is see-through on it (its spots).
  sheet.renderOrder = 4

  /** What it is made of that is round enough to go by, and what is long: that is three balls in a row. */
  const balls: { mesh: THREE.Mesh; at: number; r: number; eye: boolean }[] = []
  rig.root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.SphereGeometry | undefined
    if (!g || g.type !== 'SphereGeometry' || g.parameters.thetaLength < 3 || o === rig.throat) return
    const eye = rig.eyes.some((e) => e === o || e === o.parent)
    if (g.parameters.radius < 0.12) return
    balls.push({ mesh: o as THREE.Mesh, at: 0, r: g.parameters.radius, eye })
  })
  const p = new THREE.Vector3()
  const [ax, ay, az] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]

  function measure(x: number, y: number, z: number, size: number) {
    const found: Hole[] = []
    for (const { mesh, r, eye } of balls) {
      let shown = true
      for (let o: THREE.Object3D | null = mesh; o && o !== rig.root; o = o.parent) shown &&= o.visible
      if (!shown) continue
      mesh.matrixWorld.extractBasis(ax, ay, az)
      const long = [ax, ay, az].sort((a, b) => a.length() - b.length())
      const [least, middle, most] = long.map((v) => v.length() * r)
      // Too small to break the water by itself.
      if (middle < 0.05 * size) continue
      p.setFromMatrixPosition(mesh.matrixWorld)
      if (most < middle * 1.6) {
        found.push(holeOf(p.x - x, p.y - y, p.z - z, (least + middle + most) / 3, SLANT, eye))
        continue
      }
      for (const u of [-0.6, 0, 0.6]) found.push(holeOf(p.x - x + long[2].x * r * u, p.y - y + long[2].y * r * u, p.z - z + long[2].z * r * u, middle * (u ? 0.85 : 1), SLANT, eye))
    }
    // The biggest first, and what there is no room for is small.
    found.sort((a, b) => b.r - a.r)
    uniforms.uHoles.value = Math.min(HOLES, found.length)
    found.slice(0, HOLES).forEach((h, i) => {
      holes[i].set(h.x, h.z, h.wide)
      twins[i].set(h.x, h.under, h.r, h.eye ? 1 : 0)
    })
  }

  const self: Pool = {
    root: sheet,
    soak(on) {
      sheet.visible = on
      uniforms.uSoaked.value = on ? 1 : 0
      // What is under water is seen through it, so the frog goes after all that is see-through on the pond. Only then.
      for (const { o, m, clear } of parts) {
        o.renderOrder = on ? (clear ? 3 : 2) : 0
        m.transparent = on || clear
      }
    },
    stir(hard) {
      if (!calm) uniforms.uPoolStir.value = Math.max(uniforms.uPoolStir.value, hard)
    },
    step(dt, x, y, z, size, depth) {
      if (!sheet.visible) return
      if (!calm) uniforms.uPoolTime.value = (uniforms.uPoolTime.value + dt) % 600
      uniforms.uPoolStir.value += ((calm ? 0 : 0.35) - uniforms.uPoolStir.value) * Math.min(1, dt * 1.6)
      uniforms.uPool.value.set(x, y, z, size)
      const d = Math.min(1, Math.max(0, depth))
      uniforms.uPoolWater.value.copy(far).lerp(near, d * d * (3 - 2 * d))
      rig.root.updateWorldMatrix(true, true)
      measure(x, y, z, size)
    },
    setColors(c, night) {
      far.set(c.far)
      near.set(c.near)
      uniforms.uPoolLight.value.set(c.skyLow).lerp(new THREE.Color(c.moon), 0.5)
      uniforms.uPoolDark.value.set(c.line)
      uniforms.uPoolSkin.value.set(c.skin).lerp(new THREE.Color(c.line), 0.3)
      uniforms.uPoolEye.value.set(c.eye)
      uniforms.uPoolGleam.value = 1 - 0.5 * night
    },
    dispose() {
      sheet.geometry.dispose()
      sheet.material.dispose()
    },
  }
  self.setColors(colors, 0)
  return self
}

/** A shader with something more at the end of its `main`. */
function atEnd(shader: string, more: string): string {
  const i = shader.lastIndexOf('}')
  return `${shader.slice(0, i)}\n${more}\n}`
}
