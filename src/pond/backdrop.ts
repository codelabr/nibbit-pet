import * as THREE from 'three'
import type { PondColors } from './palette'
import { SLANT, WAKE_LIFE, WAKE_POINTS, type WakePoint } from './hand'
import { dice } from './weather.ts'

/**
 * Everything behind the pond's life: the sky, the sun or the moon and the
 * stars, the far bank's tree line, and the water itself, which carries the
 * ripples — from a touch, a sowing, a fish, the rain.
 *
 * The water is one shader on one plane, so a ripple costs a uniform and not a
 * mesh: sixteen at a time, the oldest overwritten. Flat greys with a faint
 * grain of light, because this is an e-ink drawing of a pond and not a
 * photograph of one.
 *
 * A hand's wake is not a chain of those rings: it would take sixty of them to
 * add up to a V, and the rain would wash them out of the sixteen. The path
 * goes in as it is, and the V is worked out: across from any point of the
 * path, the wave is as far out as it has had time to go.
 */

const RIPPLES = 16
/** How fast a ring spreads, px a second, and how long it lasts. */
const RING_SPEED = 46
const RING_LIFE = 2.6
/** How fast the two arms of a wake open, px a second. */
const WAKE_SPREAD = 72

const WATER_VERT = /* glsl */ `
varying vec2 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xy;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

const WATER_FRAG = /* glsl */ `
uniform vec3 uFar;
uniform vec3 uNear;
uniform vec3 uLight;
uniform float uHorizon;
uniform float uTime;
uniform vec4 uRipples[${RIPPLES}];
uniform vec4 uWake[${WAKE_POINTS}];
uniform int uWakes;
/** Left, bottom, right, top of everywhere the wake can be. */
uniform vec4 uWakeBox;
varying vec2 vWorld;
void main() {
  float depth = clamp((uHorizon - vWorld.y) / uHorizon, 0.0, 1.0);
  vec3 c = mix(uFar, uNear, smoothstep(0.0, 1.0, depth));
  // Glints lying along the water: short dashes, shorter, fainter and closer
  // together towards the horizon (Appendix A's pond), drifting slowly. Each
  // row has its own dashes, so the water is not ruled like a page.
  float rowPitch = mix(5.0, 17.0, depth);
  float row = floor(vWorld.y / rowPitch);
  float inRow = fract(vWorld.y / rowPitch);
  float line = smoothstep(0.42, 0.5, inRow) * (1.0 - smoothstep(0.5, 0.58, inRow));
  float k = fract(sin(row * 12.9898) * 43758.5453);
  float along = vWorld.x * mix(0.05, 0.018, depth) + k * 40.0 + uTime * (0.1 + 0.15 * k);
  float dash = smoothstep(0.78, 0.95, sin(along) * sin(along * 0.37 + k * 6.0));
  float glow = line * dash * mix(0.35, 0.2, depth);
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > ${RING_LIFE.toFixed(1)}) continue;
    // Seen at a slant: a ring on the water is an ellipse a third as tall.
    vec2 d = vWorld - r.xy;
    float dist = length(vec2(d.x, d.y / ${SLANT}));
    float radius = age * ${RING_SPEED.toFixed(1)} * (0.6 + 0.4 * r.w);
    float fade = 1.0 - age / ${RING_LIFE.toFixed(1)};
    glow += exp(-pow((dist - radius) / 2.2, 2.0)) * fade * r.w * 0.55;
    glow += exp(-pow((dist - radius * 0.62) / 1.8, 2.0)) * fade * r.w * 0.3;
  }
  if (uWakes > 1 && vWorld.x > uWakeBox.x && vWorld.x < uWakeBox.z && vWorld.y > uWakeBox.y && vWorld.y < uWakeBox.w) {
    float arm = 0.0;
    for (int i = 1; i < ${WAKE_POINTS}; i++) {
      if (i >= uWakes) break;
      vec4 b = uWake[i];
      if (b.w <= 0.0) continue;
      vec4 a = uWake[i - 1];
      vec2 ab = vec2(b.x - a.x, (b.y - a.y) / ${SLANT});
      vec2 ap = vec2(vWorld.x - a.x, (vWorld.y - a.y) / ${SLANT});
      float f = dot(ap, ab) / max(dot(ab, ab), 0.001);
      // A little past either end, or a bend in the path is a gap in the arm.
      if (f < -0.08 || f > 1.08) continue;
      float age = uTime - mix(a.z, b.z, clamp(f, 0.0, 1.0));
      if (age < 0.0 || age > ${WAKE_LIFE.toFixed(1)}) continue;
      float dist = length(ap - ab * f);
      float fade = 1.0 - age / ${WAKE_LIFE.toFixed(1)};
      float edge = (dist - 3.0 - age * ${WAKE_SPREAD.toFixed(1)}) / (1.6 + age * 1.2);
      // The segments share their ends: the strongest, not the sum.
      arm = max(arm, exp(-edge * edge) * fade * b.w);
    }
    glow += arm * 0.7;
  }
  c = mix(c, uLight, clamp(glow, 0.0, 0.8));
  gl_FragColor = vec4(c, 1.0);
  // The colours came in as tokens and were made linear on the way; without
  // this they go out linear too, and the night water is drawn near black.
  #include <colorspace_fragment>
}
`

const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uLow;
uniform float uHorizon;
uniform float uHeight;
varying vec2 vWorld;
void main() {
  float t = clamp((vWorld.y - uHorizon) / max(1.0, uHeight - uHorizon), 0.0, 1.0);
  gl_FragColor = vec4(mix(uLow, uTop, sqrt(t)), 1.0);
  #include <colorspace_fragment>
}
`

export interface Backdrop {
  root: THREE.Group
  /** The water's top edge, in world px from the bottom. */
  readonly horizon: number
  layout: (width: number, height: number, horizon: number) => void
  setColors: (c: PondColors, night: number) => void
  /** Where the sun or moon is: 0..1 across the sky's day. Null hides it. */
  setSky: (arc: number | null, moonPhase: number, night: number) => void
  ripple: (x: number, y: number, strength?: number) => void
  /** The path of a hand through the water (`hand.ts`), oldest first. */
  setWake: (points: readonly WakePoint[]) => void
  setRain: (on: boolean) => void
  step: (dt: number, now: number) => void
  dispose: () => void
}

export function createBackdrop(seed: number, calm: boolean): Backdrop {
  const root = new THREE.Group()
  let width = 1
  let height = 1
  let horizon = 1
  let time = 0
  let raining = false
  let nextDrop = 0
  const rand = dice(seed ^ 0x2545f491)

  // ── Sky ──
  const skyUniforms = {
    uTop: { value: new THREE.Color() },
    uLow: { value: new THREE.Color() },
    uHorizon: { value: 0 },
    uHeight: { value: 1 },
  }
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({ uniforms: skyUniforms, vertexShader: WATER_VERT, fragmentShader: SKY_FRAG, depthWrite: false }),
  )
  sky.position.z = -990
  root.add(sky)

  // ── Stars: a fixed scatter, as bright as it is dark ──
  const STARS = 70
  const starPos = new Float32Array(STARS * 3)
  const starSeeds: [number, number][] = Array.from({ length: STARS }, () => [rand(), rand()])
  const starGeo = new THREE.BufferGeometry()
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
  const starMat = new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, transparent: true, depthWrite: false })
  const stars = new THREE.Points(starGeo, starMat)
  stars.position.z = -985
  root.add(stars)

  // ── Sun and moon: one disc, and a shadow disc for the phase ──
  const R = 15
  const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 40), new THREE.MeshBasicMaterial({ depthWrite: false }))
  const shade = new THREE.Mesh(new THREE.CircleGeometry(R + 0.6, 40), new THREE.MeshBasicMaterial({ depthWrite: false }))
  disc.position.z = -980
  shade.position.z = -979
  root.add(disc, shade)

  // ── The far bank: a tree line with a hairline along its top ──
  const bankMat = new THREE.MeshBasicMaterial({ depthWrite: false })
  const bankLineMat = new THREE.LineBasicMaterial()
  let bankMesh: THREE.Mesh | null = null
  let bankLine: THREE.Line | null = null
  const phases = Array.from({ length: 5 }, () => rand() * Math.PI * 2)
  function ridge(x: number): number {
    const u = x / Math.max(1, width)
    return (
      9 +
      5 * Math.sin(u * 7.1 + phases[0]) +
      3 * Math.sin(u * 19.3 + phases[1]) +
      2.2 * Math.abs(Math.sin(u * 61 + phases[2])) +
      1.2 * Math.abs(Math.sin(u * 173 + phases[3])) +
      // Two rises where the trees are taller.
      14 * Math.exp(-(((u - 0.18 - 0.1 * Math.sin(phases[4])) / 0.07) ** 2)) +
      9 * Math.exp(-(((u - 0.71) / 0.05) ** 2))
    )
  }
  function buildBank() {
    bankMesh?.geometry.dispose()
    bankLine?.geometry.dispose()
    if (bankMesh) root.remove(bankMesh)
    if (bankLine) root.remove(bankLine)
    const shape = new THREE.Shape()
    const pts: THREE.Vector2[] = []
    shape.moveTo(0, horizon - 1)
    for (let x = 0; x <= width; x += 6) {
      const p = new THREE.Vector2(x, horizon + ridge(x))
      pts.push(p)
      shape.lineTo(p.x, p.y)
    }
    shape.lineTo(width, horizon - 1)
    shape.closePath()
    bankMesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), bankMat)
    bankMesh.position.z = -970
    bankLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, 0))), bankLineMat)
    bankLine.position.z = -969
    root.add(bankMesh, bankLine)
  }

  // ── Water ──
  const ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, -99, 0))
  let nextRipple = 0
  const wake = Array.from({ length: WAKE_POINTS }, () => new THREE.Vector4())
  const waterUniforms = {
    uFar: { value: new THREE.Color() },
    uNear: { value: new THREE.Color() },
    uLight: { value: new THREE.Color() },
    uHorizon: { value: 1 },
    uTime: { value: 0 },
    uRipples: { value: ripples },
    uWake: { value: wake },
    uWakes: { value: 0 },
    uWakeBox: { value: new THREE.Vector4() },
  }
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({ uniforms: waterUniforms, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, depthWrite: false }),
  )
  water.position.z = -960
  root.add(water)
  // The shoreline: one hairline where the water meets the bank.
  const shoreMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55 })
  const shore = new THREE.Line(new THREE.BufferGeometry(), shoreMat)
  shore.position.z = -959
  root.add(shore)

  // ── Rain: short strokes falling at a slant ──
  const DROPS = 220
  const rainPos = new Float32Array(DROPS * 6)
  const drops = Array.from({ length: DROPS }, () => ({ x: rand(), y: rand(), v: 0.8 + 0.4 * rand() }))
  const rainGeo = new THREE.BufferGeometry()
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3))
  const rainMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false })
  const rain = new THREE.LineSegments(rainGeo, rainMat)
  rain.position.z = 400
  rain.visible = false
  rain.frustumCulled = false
  root.add(rain)

  function ripple(x: number, y: number, strength = 1) {
    ripples[nextRipple].set(x, y, time, strength)
    nextRipple = (nextRipple + 1) % RIPPLES
  }

  return {
    root,
    get horizon() {
      return horizon
    },
    layout(w, h, hz) {
      width = w
      height = h
      horizon = hz
      sky.scale.set(w, h - hz + 40, 1)
      sky.position.set(w / 2, (h + hz) / 2 + 10, -990)
      skyUniforms.uHorizon.value = hz
      skyUniforms.uHeight.value = h
      water.scale.set(w, hz + 10, 1)
      water.position.set(w / 2, hz / 2 - 5, -960)
      waterUniforms.uHorizon.value = hz
      for (let i = 0; i < STARS; i += 1) {
        const [u, v] = starSeeds[i]
        starPos[i * 3] = u * w
        // Fewer near the horizon, where the haze is.
        starPos[i * 3 + 1] = hz + 30 + Math.sqrt(v) * (h - hz - 30)
        starPos[i * 3 + 2] = 0
      }
      starGeo.attributes.position.needsUpdate = true
      shore.geometry.setFromPoints([new THREE.Vector3(0, hz, 0), new THREE.Vector3(w, hz, 0)])
      buildBank()
    },
    setColors(c, night) {
      skyUniforms.uTop.value.set(c.sky)
      skyUniforms.uLow.value.set(c.skyLow)
      waterUniforms.uFar.value.set(c.far)
      waterUniforms.uNear.value.set(c.near)
      waterUniforms.uLight.value.set(c.skyLow).lerp(new THREE.Color(c.moon), 0.35)
      starMat.color.set(c.moon)
      starMat.opacity = Math.max(0, (night - 0.45) / 0.55) * 0.9
      stars.visible = night > 0.45
      disc.material.color.set(c.moon)
      bankMat.color.set(c.bank)
      bankLineMat.color.set(c.line)
      shoreMat.color.set(c.line)
      rainMat.color.set(c.line)
    },
    setSky(arc, phase, night) {
      if (arc === null) {
        disc.visible = false
        shade.visible = false
        return
      }
      disc.visible = true
      // Across the sky in an arch, low at both ends.
      const x = width * (0.12 + 0.76 * arc)
      const top = height - 70
      const y = horizon + 40 + (top - horizon - 40) * Math.sin(Math.PI * arc) * 0.85
      disc.position.set(x, y, -980)
      const moon = night > 0.5
      shade.visible = moon
      const st = Math.sqrt(Math.min(1, Math.max(0, (y - horizon) / Math.max(1, height - horizon))))
      shade.material.color.copy(skyUniforms.uLow.value).lerp(skyUniforms.uTop.value, st)
      if (moon) {
        // The lit share of the disc; the shadow disc slides off it as it fills.
        const lit = (1 - Math.cos(2 * Math.PI * phase)) / 2
        const side = phase < 0.5 ? -1 : 1
        shade.position.set(x + side * 2 * R * lit, y, -979)
        disc.scale.setScalar(1)
      } else {
        // The sun is a paler disc a little bigger, behind the day's haze.
        disc.scale.setScalar(1.25)
      }
    },
    ripple,
    setWake(points) {
      waterUniforms.uWakes.value = points.length
      if (points.length < 2) return
      const box = waterUniforms.uWakeBox.value.set(Infinity, Infinity, -Infinity, -Infinity)
      const out = WAKE_SPREAD * WAKE_LIFE + 12
      points.forEach((p, i) => {
        wake[i].set(p.x, p.y, p.t, p.w)
        box.x = Math.min(box.x, p.x - out)
        box.y = Math.min(box.y, p.y - out * SLANT)
        box.z = Math.max(box.z, p.x + out)
        box.w = Math.max(box.w, p.y + out * SLANT)
      })
    },
    setRain(on) {
      raining = on && !calm
      rain.visible = raining
    },
    step(dt, now) {
      time = now
      waterUniforms.uTime.value = now
      if (!raining) return
      const slant = 0.18
      for (let i = 0; i < DROPS; i += 1) {
        const d = drops[i]
        d.y -= dt * d.v * 1.1
        if (d.y < 0) {
          d.y += 1
          d.x = rand()
        }
        const x = d.x * (width + 200) - 100
        const y = d.y * height
        const len = 14 * d.v
        rainPos.set([x, y, 0, x - len * slant, y - len, 0], i * 6)
      }
      rainGeo.attributes.position.needsUpdate = true
      nextDrop -= dt
      while (nextDrop < 0) {
        nextDrop += 0.11
        ripple(rand() * width, rand() * horizon * 0.95, 0.35)
      }
    },
    dispose() {
      for (const m of [sky, water, disc, shade]) {
        m.geometry.dispose()
        ;(m.material as THREE.Material).dispose()
      }
      bankMesh?.geometry.dispose()
      bankLine?.geometry.dispose()
      for (const m of [bankMat, bankLineMat, shoreMat, rainMat, starMat]) m.dispose()
      shore.geometry.dispose()
      starGeo.dispose()
      rainGeo.dispose()
    },
  }
}
