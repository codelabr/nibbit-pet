import * as THREE from 'three'
import { BEYOND, slantAt } from './depth'
import type { PondColors } from './palette'
import { heightAt, type Sky } from './sky'
import { heave, TRAINS } from './swell'
import { Water } from './water'
import type { Sea } from './rock'
import { dice } from './weather.ts'

/**
 * Everything behind the pond's life: the sky, the sun or the moon and the
 * stars, and the water itself (the far bank is `shore.ts`), which carries the
 * ripples — from a touch, a sowing, a fish, the rain.
 *
 * The water is one shader on one plane. Flat greys with a faint grain of
 * light, because this is an e-ink drawing of a pond and not a photograph of
 * one. What moves on it is a sheet of heights that a hand pushes and a drop
 * dents, and that goes on by itself (`water.ts`): it comes to the shader as a
 * small texture and is only lit here. One sheet for all of it, so a ring from
 * a fish runs through a hand's wake as it would on a pond.
 *
 * Near and far are told apart by the water before anything else on it
 * (`depth.ts`): the same swell lies in broad soft bands at your feet and in
 * hairlines under the far bank, and the light on it goes from a few long
 * strokes to a shimmer.
 *
 * That light is not laid on the water either. It is the backs of the small
 * waves that happen to be tilted to the sky, so it goes where they go: a
 * stroke bends, slides along, joins the next one and is gone, and a hand's
 * wake running through it pushes it out of line.
 */

const WATER_VERT = /* glsl */ `
varying vec2 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xy;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

/** The small waves that carry the light, px from one to the next: at the far bank and at the front. */
const PITCH = [3, 21] as const
/** How fast they go: px a second for a wave one px long, and as the root of its length for the rest. */
const PACE = 3.2

const WATER_FRAG = /* glsl */ `
#define BEYOND ${BEYOND.toFixed(4)}
#define SLANT ${slantAt(1).toFixed(4)}
#define PITCH0 ${PITCH[0].toFixed(2)}
#define PITCH1 ${PITCH[1].toFixed(2)}
uniform vec3 uFar;
uniform vec3 uNear;
uniform vec3 uLight;
uniform float uHorizon;
uniform float uTime;
/** The sheet of heights, 128 of 255 being flat; one over its cells across and up, and columns to a px; and its rows, which close up. */
uniform sampler2D uSheet;
uniform vec3 uSheetSize;
uniform vec2 uSheetBend;
uniform float uMoving;
uniform float uGleam;
/** How much lighter the swell's backs are than the water: the same step is hard to see on a dark pond. */
uniform float uSwell;
/** Half way across, which is where the pond is looked at from. */
uniform float uMiddle;
/** How far the whole of it has gone by, px at the front: further off it goes by more slowly. */
uniform float uPan;
/** The sun's or the moon's light on it: where across, how far down from the horizon, and how much. */
uniform vec3 uGlint;
varying vec2 vWorld;
/** Between the cells by a cubic: straight lines from cell to cell show as facets on a wave this wide. */
float level(vec2 world) {
  vec2 at = vec2(world.x * uSheetSize.z, -log(1.0 - min(world.y * uSheetBend.y, 0.95)) / uSheetBend.x);
  vec2 i = floor(at);
  vec2 f = at - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = 1.0 - g0;
  vec2 lo = (i - 0.5 + w1 / g0) * uSheetSize.xy;
  vec2 hi = (i + 1.5 + w3 / g1) * uSheetSize.xy;
  float a = texture2D(uSheet, lo).r * g0.x + texture2D(uSheet, vec2(hi.x, lo.y)).r * g1.x;
  float b = texture2D(uSheet, vec2(lo.x, hi.y)).r * g0.x + texture2D(uSheet, hi).r * g1.x;
  return (a * g0.y + b * g1.y - 128.0 / 255.0) * 2.0;
}
/** One train of the swell on the water, its waves "len" apart: flattened out where they would be closer than the screen can show. */
float train(vec2 at, vec2 way, float len, float pace, float lie) {
  float seen = smoothstep(2.5, 9.0, len * lie * max(abs(way.y), 0.35));
  return seen * sin((dot(at, way) - uTime * pace) * 6.28318 / len);
}
/** The small waves about "len" long, four trains of them that cross at a slant: -2 or so in the hollows, 2 or so on the crests. */
float chop(vec2 at, float len) {
  // Each its own length and its own speed, as waves have: the long ones overtake the short.
  vec4 k = 6.28318 / (len * vec4(1.0, 0.77, 0.61, 1.31));
  vec4 along = vec4(dot(at, vec2(0.17, 0.985)), dot(at, vec2(-0.24, 0.971)), dot(at, vec2(0.34, 0.94)), dot(at, vec2(-0.07, 0.998)));
  return dot(sin(along * k - uTime * ${PACE.toFixed(2)} * 2.5066 * sqrt(k)), vec4(0.8, 0.72, 0.5, 0.62));
}
void main() {
  float down = max(uHorizon - vWorld.y, 0.0);
  // The water goes on a little below the edge of the pond: held at 1 there, everything on it would run straight down.
  float depth = min(down / uHorizon, 1.2);
  // How big things are here, how flat the water lies, and where on the pond this is.
  float size = (depth + BEYOND) / (1.0 + BEYOND);
  vec2 at = vec2((vWorld.x - uMiddle) / size + uPan, uHorizon * (1.0 + BEYOND) / (SLANT * size));
  vec3 c = mix(uFar, uNear, smoothstep(0.0, 1.0, depth));
  float lie = SLANT * size * size;
  // What has been thrown or dragged through it. Far off it is seen edge on,
  // through the haze: there is less of it.
  float plain = mix(0.3, 1.0, smoothstep(0.2, 0.8, size));
  float up = uMoving > 0.5 ? level(vWorld) : 0.0;
  float swell = ${TRAINS.map(([x, y, len, pace, much]) => `${much.toFixed(2)} * train(at, vec2(${x.toFixed(2)}, ${y.toFixed(2)}), ${len.toFixed(1)}, ${pace.toFixed(1)}, lie)`).join(' + ')};
  c *= 1.0 + uSwell * swell;
  // The light on the small waves. They are as far apart as the eye can still
  // tell them: a stride at the front, and further out only the longer ones,
  // so one length gives way to the next.
  float pitch = mix(PITCH0, PITCH1, (size - 0.2) / 0.8);
  float octave = max(log2(pitch / lie / 60.0), 0.0);
  float one = floor(octave);
  float two = smoothstep(0.15, 0.85, octave - one);
  // None of them is straight, and what runs through the water takes them along.
  vec2 on = at + vec2(0.0, 13.0 * sin(at.x / 71.0 + 0.0021 * at.y + uTime * 0.31) + 7.0 * sin(at.x / 29.0 - uTime * 0.47) + 60.0 * up);
  float len = 60.0 * exp2(one);
  float waves = (chop(on, len) * (1.0 - two) + chop(on, 2.0 * len) * two) / sqrt(1.0 - 2.0 * two * (1.0 - two));
  // A breath of wind roughens the water here and leaves it smooth there, and it moves on.
  vec2 gust = at / vec2(520.0, 900.0) + uTime * vec2(0.017, 0.011);
  float rough = sin(gust.x + 1.7 * sin(gust.y)) * sin(gust.y * 1.3 - 0.6 * gust.x + 2.0) + 0.5 * sin(gust.x * 2.7 + gust.y * 1.9);
  // Where the sun or the moon stands, more of it catches the light, in a path
  // that widens as it comes towards you.
  float aside = (vWorld.x - uGlint.x) / (12.0 + 90.0 * size);
  float path = uGlint.z * exp(-aside * aside) * exp(-pow((down - uGlint.y) / (0.45 * uHorizon), 2.0));
  float from = 1.62 - 0.32 * rough - 0.85 * path - 0.1 * swell;
  float edge = max(fwidth(waves), 0.02);
  float lit = waves - from;
  // Bright along the crest and thinning out to either end of it.
  float glow = clamp(lit / edge + 0.5, 0.0, 1.0) * (0.35 + 0.65 * smoothstep(0.0, 0.55, lit)) * mix(0.22, 0.36, size) * (1.0 + 1.7 * path);
  // Close by, a wave has a dark side as well.
  c *= 1.0 - 0.05 * smoothstep(0.4, 0.9, size) * smoothstep(from - 0.5, from + 0.5, -waves);
  float shade = 0.0;
  if (uMoving > 0.5) {
    // A wave's crest catches the sky and the trough behind it does not.
    // Both come in from nothing without a corner: lit in proportion, the line
    // where a crest turns into a trough is an edge, and at night a hard one.
    float crest = max(up, 0.0);
    float trough = max(-up, 0.0);
    glow += plain * uGleam * (1.0 - exp(-crest * crest * 5.0 / (crest + 0.16)));
    shade = plain * 0.17 * (1.0 - exp(-trough * trough * 5.0 / (trough + 0.16)));
  }
  c = mix(c * (1.0 - shade), uLight, clamp(glow, 0.0, 0.8));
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
  // So little changes over so much of the screen that its steps would show as bands.
  gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
}
`

/** How far out the light about the sun is drawn, in its own radii. */
const GLOW = 6
/** How long clouds take to come over, seconds. */
const CLOUD_S = 25

/** The sun, or the light round the moon: a disc, soft at the edge, in a glow that fades out. */
const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
/** How much of the disc there is, and of the light round it. */
uniform vec2 uShine;
uniform float uFrom;
varying vec2 vAt;
varying float vY;
void main() {
  float r = length(vAt);
  float disc = uShine.x * (1.0 - smoothstep(0.96, 1.04, r));
  float glow = uShine.y * exp(-1.1 * max(r - 0.9, 0.0)) * (1.0 - smoothstep(3.0, ${GLOW.toFixed(1)}, r));
  // The far bank is where the sky ends.
  if (vY < uFrom) discard;
  gl_FragColor = vec4(uColor, max(disc, glow));
  #include <colorspace_fragment>
}
`
const GLOW_VERT = /* glsl */ `
varying vec2 vAt;
varying float vY;
void main() {
  vAt = position.xy;
  vY = (modelMatrix * vec4(position, 1.0)).y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

/** Rain: a streak is thin, brightest at its lower end, and gone at both. */
const RAIN_VERT = /* glsl */ `
attribute vec3 aStreak;
varying vec3 vStreak;
void main() {
  vStreak = aStreak;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
const RAIN_FRAG = /* glsl */ `
uniform vec3 uDark;
uniform vec3 uLit;
uniform float uWet;
varying vec3 vStreak;
void main() {
  float across = 1.0 - abs(vStreak.x);
  float along = smoothstep(0.0, 0.75, vStreak.y) * (1.0 - smoothstep(0.88, 1.0, vStreak.y));
  // One side of it holds the dark of the ground, the other the sky's light.
  gl_FragColor = vec4(mix(uDark, uLit, smoothstep(-0.2, 0.5, vStreak.x)), across * along * vStreak.z * uWet);
  #include <colorspace_fragment>
}
`

export interface Backdrop {
  root: THREE.Group
  /** The water's top edge, in world px from the bottom. */
  readonly horizon: number
  layout: (width: number, height: number, horizon: number) => void
  setColors: (c: PondColors, night: number) => void
  /** Puts the sun and the moon where they are now (`sky.ts`). */
  setSky: (sky: Sky, night: number) => void
  /** Turned to the right: the sky has gone by `far` px, and the water at the front `near`. */
  pan: (far: number, near: number) => void
  ripple: (x: number, y: number, strength?: number) => void
  /** A hand went through the water from a to b in `seconds`. */
  push: (a: { x: number; y: number }, b: { x: number; y: number }, seconds: number) => void
  /** Something `width` px wide, were it at the front, leans on the water there (`water.ts`). */
  stir: (x: number, y: number, width: number, hard: number) => void
  /** The water itself, for whatever lies on it. */
  readonly sea: Sea
  setRain: (on: boolean) => void
  /** 0..1, how rainy it is now: it comes over and it clears. */
  readonly wet: number
  step: (dt: number, now: number) => void
  dispose: () => void
}

export function createBackdrop(seed: number, calm: boolean): Backdrop {
  const root = new THREE.Group()
  let width = 1
  let height = 1
  let horizon = 1
  let raining = false
  let wet = 0
  let known = false
  /** How far the sky has gone by, px. */
  let gone = 0
  /** What the sky was last told, for when the clouds move. */
  let told: { sky: Sky; night: number } | null = null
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
  const starMat = new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false })
  const stars = new THREE.Points(starGeo, starMat)
  stars.position.z = -985
  root.add(stars)

  // ── The sun, and the moon: its whole disc in the sky's own colour, so that no
  // star shows through the dark of it, and the lit part on top ──
  /** How high the far bank's trees and hills stand in front of them, px. */
  const WOODS = 34
  const MOON_R = 15
  const SUN_R = 19
  const shining = () => {
    const uniforms = { uColor: { value: new THREE.Color() }, uShine: { value: new THREE.Vector2() }, uFrom: { value: 0 } }
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false })
    return { uniforms, mesh: new THREE.Mesh(new THREE.PlaneGeometry(2 * GLOW, 2 * GLOW), material) }
  }
  const { uniforms: sunUniforms, mesh: sun } = shining()
  const { uniforms: haloUniforms, mesh: halo } = shining()
  sun.scale.setScalar(SUN_R)
  halo.scale.setScalar(MOON_R)
  const dark = new THREE.Mesh(new THREE.CircleGeometry(MOON_R + 0.6, 48), new THREE.MeshBasicMaterial({ fog: false }))
  const EDGE = 32
  const litPos = new THREE.BufferAttribute(new Float32Array((EDGE + 1) * 6), 3)
  const litGeo = new THREE.BufferGeometry()
  litGeo.setAttribute('position', litPos)
  litGeo.setIndex(Array.from({ length: EDGE }, (_, i) => [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2]).flat())
  const lit = new THREE.Mesh(litGeo, new THREE.MeshBasicMaterial({ fog: false, side: THREE.DoubleSide }))
  lit.frustumCulled = false
  sun.position.z = -982
  halo.position.z = -981
  dark.position.z = -980
  lit.position.z = -979
  root.add(sun, halo, dark, lit)
  const moonlight = new THREE.Color()
  const skyTop = new THREE.Color()
  const skyLow = new THREE.Color()
  /** The lit part, facing right: half its rim, and the shadow's edge, which is that rim seen turned. */
  function shapeMoon(share: number) {
    const c = 1 - 2 * share
    for (let i = 0; i <= EDGE; i += 1) {
      const a = (Math.PI * i) / EDGE
      const x = MOON_R * Math.sin(a)
      const y = MOON_R * Math.cos(a)
      litPos.setXYZ(2 * i, x, y, 0)
      litPos.setXYZ(2 * i + 1, c * x, y, 0)
    }
    litPos.needsUpdate = true
  }

  // ── Water ──
  const sheet = new Water()
  let sheetBytes = new Uint8Array(1)
  let sheetMap = new THREE.DataTexture(sheetBytes, 1, 1, THREE.RedFormat)
  const waterUniforms = {
    uFar: { value: new THREE.Color() },
    uNear: { value: new THREE.Color() },
    uLight: { value: new THREE.Color() },
    uHorizon: { value: 1 },
    uTime: { value: 0 },
    uSheet: { value: sheetMap },
    uSheetSize: { value: new THREE.Vector3(1, 1, 1) },
    uSheetBend: { value: new THREE.Vector2(1, 1) },
    uMoving: { value: 0 },
    uGleam: { value: 0.66 },
    uSwell: { value: 0.026 },
    uMiddle: { value: 0.5 },
    uPan: { value: 0 },
    uGlint: { value: new THREE.Vector3(0, 0, 0) },
  }
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({ uniforms: waterUniforms, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, depthWrite: false }),
  )
  water.position.z = -960
  root.add(water)
  // The shoreline: one hairline where the water meets the bank.
  const shoreMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.16, fog: false })
  const shore = new THREE.Line(new THREE.BufferGeometry(), shoreMat)
  shore.position.z = -959
  root.add(shore)

  // ── Rain: thin streaks falling at a slant. Most of it is a way off, short
  // and faint and slow across the eye; a few drops are close. ──
  const DROPS = 720
  const rainPos = new Float32Array(DROPS * 12)
  const drops = Array.from({ length: DROPS }, (_, i) => ({ x: rand(), y: rand(), near: (i / DROPS) ** 2.2, v: 0.92 + 0.16 * rand() }))
  const rainGeo = new THREE.BufferGeometry()
  const rainAt = new THREE.BufferAttribute(rainPos, 3).setUsage(THREE.DynamicDrawUsage)
  rainGeo.setAttribute('position', rainAt)
  rainGeo.setAttribute(
    'aStreak',
    new THREE.Float32BufferAttribute(drops.flatMap(({ near }) => [[-1, 0], [1, 0], [1, 1], [-1, 1]].flatMap(([u, v]) => [u, v, 0.26 + 0.4 * near])), 3),
  )
  rainGeo.setIndex(drops.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)))
  const rainUniforms = { uDark: { value: new THREE.Color() }, uLit: { value: new THREE.Color() }, uWet: { value: 0 } }
  const rainMat = new THREE.ShaderMaterial({ uniforms: rainUniforms, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide })
  const rain = new THREE.Mesh(rainGeo, rainMat)
  rain.position.z = 400
  rain.visible = false
  rain.frustumCulled = false
  root.add(rain)

  /** A new sheet for a new size of pond. Its texture is made again too: a texture's size is for life. */
  function lay() {
    sheet.resize(width, horizon)
    sheetBytes = new Uint8Array(sheet.cols * sheet.rows).fill(128)
    sheetMap.dispose()
    sheetMap = new THREE.DataTexture(sheetBytes, sheet.cols, sheet.rows, THREE.RedFormat)
    sheetMap.minFilter = THREE.LinearFilter
    sheetMap.magFilter = THREE.LinearFilter
    sheetMap.needsUpdate = true
    waterUniforms.uSheet.value = sheetMap
    waterUniforms.uSheetSize.value.set(1 / sheet.cols, 1 / sheet.rows, 1 / sheet.cell)
    waterUniforms.uSheetBend.value.set(...sheet.bend)
  }

  function ripple(x: number, y: number, strength = 1) {
    sheet.drop(x, y, strength)
  }

  function light({ sky, night }: { sky: Sky; night: number }) {
    const room = height - 70 - horizon
    const at = (b: { alt: number; across: number }, r: number) => ({ x: width * (0.12 + 0.76 * b.across) - gone, y: heightAt(b.alt, r, room) })
    const s = at(sky.sun, SUN_R)
    const m = at(sky.moon, MOON_R)
    // Rain comes out of a grey sky: the same all over, and no sun in it but a lighter place.
    const clear = 1 - wet
    sunUniforms.uFrom.value = haloUniforms.uFrom.value = horizon
    skyUniforms.uTop.value.copy(skyTop).lerp(skyLow, 0.55 * wet).multiplyScalar(1 - 0.09 * wet)
    skyUniforms.uLow.value.copy(skyLow).multiplyScalar(1 - 0.025 * wet)
    sun.visible = s.y > -SUN_R
    sun.position.set(s.x, horizon + s.y, -982)
    // The lower it stands the more air it shines through, and the wider the light about it.
    const low = 1 - Math.min(1, Math.max(0, sky.sun.alt / 25))
    sunUniforms.uShine.value.set(clear ** 2, (0.3 + 0.3 * low) * (1 - 0.65 * wet))
    // Within a day of new there is no moon to see.
    dark.visible = lit.visible = halo.visible = m.y > -MOON_R && sky.moon.lit > 0.01 && wet < 0.6
    if (lit.visible) {
      halo.position.set(m.x, horizon + m.y, -981)
      haloUniforms.uShine.value.set(0, 0.26 * night * sky.moon.lit * clear)
      dark.position.set(m.x, horizon + m.y, -980)
      lit.position.set(m.x, horizon + m.y, -979)
      lit.rotation.z = sky.moon.towards
      shapeMoon(sky.moon.lit)
      const st = Math.sqrt(Math.min(1, Math.max(0, m.y / Math.max(1, height - horizon))))
      dark.material.color.copy(skyUniforms.uLow.value).lerp(skyUniforms.uTop.value, st)
      // By day it is a pale thing, hardly more than the sky behind it.
      lit.material.color.copy(dark.material.color).lerp(moonlight, (0.45 + 0.55 * Math.min(1, Math.max(0, 2 * night - 0.6))) * clear)
    }
    starMat.opacity = Math.max(0, (night - 0.45) / 0.55) * 0.9 * clear
    // Whichever lights the pond lies on it too, as far below the horizon as it stands above.
    const day = Math.min(1, Math.max(0, (sky.sun.alt + 1) / 4))
    const glow = Math.min(1, Math.max(0, (sky.moon.alt + 1) / 4)) * sky.moon.lit * night
    const by = day > 0 ? s : m
    // Behind the hills and the trees over there it lights the sky, and not yet the water.
    const r = day > 0 ? SUN_R : MOON_R
    const over = Math.min(1, Math.max(0, (by.y + r - WOODS) / (2 * r)))
    waterUniforms.uGlint.value.set(by.x, Math.min(by.y, horizon * 0.8), (day > 0 ? 0.75 * day : 0.9 * glow) * clear * over)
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
      waterUniforms.uMiddle.value = w / 2
      lay()
      for (let i = 0; i < STARS; i += 1) {
        const [u, v] = starSeeds[i]
        starPos[i * 3] = u * w
        // Fewer near the horizon, where the haze is.
        starPos[i * 3 + 1] = hz + 30 + Math.sqrt(v) * (h - hz - 30)
        starPos[i * 3 + 2] = 0
      }
      starGeo.attributes.position.needsUpdate = true
      shore.geometry.setFromPoints([new THREE.Vector3(0, hz, 0), new THREE.Vector3(w, hz, 0)])
    },
    setColors(c, night) {
      skyTop.set(c.sky)
      skyLow.set(c.skyLow)
      waterUniforms.uFar.value.set(c.far)
      waterUniforms.uNear.value.set(c.near)
      waterUniforms.uLight.value.set(c.skyLow).lerp(new THREE.Color(c.moon), 0.35)
      // The same light on dark water is a far bigger step: a ring would glow.
      waterUniforms.uGleam.value = 0.66 - 0.28 * night
      waterUniforms.uSwell.value = 0.026 + 0.04 * night
      starMat.color.set(c.moon)
      stars.visible = night > 0.45
      sunUniforms.uColor.value.set(c.moon)
      haloUniforms.uColor.value.set(c.moon)
      moonlight.set(c.moon)
      shoreMat.color.set(c.line)
      rainUniforms.uDark.value.set(c.line).lerp(skyLow, 0.35)
      rainUniforms.uLit.value.set(c.moon)
    },
    setSky(sky, night) {
      told = { sky, night }
      light(told)
    },
    pan(far, near) {
      waterUniforms.uPan.value = near
      if (far === gone) return
      gone = far
      stars.position.x = -far
      if (told) light(told)
    },
    ripple,
    push(a, b, seconds) {
      sheet.push(a.x, a.y, b.x, b.y, seconds)
    },
    stir(x, y, wide, hard) {
      sheet.stir(x, y, wide, hard)
    },
    sea: {
      get moving() {
        return sheet.moving
      },
      level: (x, y) => sheet.level(x, y),
      swell: (x, y) => (calm ? 0 : heave(x, y, waterUniforms.uTime.value, width, horizon)),
    },
    setRain(on) {
      raining = on
      // As it is when the pond is opened; from then on it comes and goes.
      if (!known) wet = on ? 1 : 0
      known = true
      if (told) light(told)
    },
    get wet() {
      return wet
    },
    step(dt, now) {
      const over = raining ? 1 : 0
      if (wet !== over) {
        wet = over > wet ? Math.min(1, wet + dt / CLOUD_S) : Math.max(0, wet - dt / CLOUD_S)
        if (told) light(told)
      }
      if (!calm) waterUniforms.uTime.value = now % 7200
      if (sheet.step(dt)) {
        sheet.bytes(sheetBytes)
        sheetMap.needsUpdate = true
      }
      waterUniforms.uMoving.value = sheet.moving ? 1 : 0
      rain.visible = wet > 0.05 && !calm
      if (!rain.visible) return
      rainUniforms.uWet.value = wet
      const slant = 0.16
      drops.forEach((d, i) => {
        const len = (7 + 30 * d.near) * d.v
        const thick = 0.45 + 0.75 * d.near
        // As far as it falls between two frames of the eye: a near drop crosses the screen in half a second.
        d.y -= (dt * (0.75 + 1.1 * d.near) * d.v * 900) / height
        if (d.y < -0.05) {
          d.y += 1.08
          d.x = rand()
        }
        const x = d.x * (width + 200) - 60
        const y = d.y * height
        const o = i * 12
        for (const [k, u, v] of [[0, -1, 1], [3, 1, 1], [6, 1, 0], [9, -1, 0]]) {
          rainPos[o + k] = x + u * thick + v * len * slant
          rainPos[o + k + 1] = y + v * len
        }
      })
      rainAt.needsUpdate = true
      nextDrop -= dt * wet
      while (nextDrop < 0) {
        nextDrop += 0.045
        // It falls evenly on the pond, and most of the pond is far away.
        const d = rand() ** 1.5
        ripple(rand() * width, horizon * (1 - d), 0.24 + 0.16 * rand())
      }
    },
    dispose() {
      for (const m of [sky, water, sun, halo, dark, lit]) {
        m.geometry.dispose()
        ;(m.material as THREE.Material).dispose()
      }
      for (const m of [shoreMat, rainMat, starMat]) m.dispose()
      shore.geometry.dispose()
      starGeo.dispose()
      sheetMap.dispose()
      rainGeo.dispose()
    },
  }
}
