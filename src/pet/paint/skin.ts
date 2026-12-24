import * as THREE from 'three'
import { HALO_PX } from './light.ts'

/**
 * The frog's own stuff: wet, mottled skin with no line round it.
 *
 * It is still built of balls and tubes (`model.ts`). What stops it looking so
 * is here:
 *
 * - **The balls run into each other.** Where two of them meet, the surface is
 *   lit as if there were one skin stretched over both: every point asks how
 *   near it is to each big ball, and turns its face to the light as a blend of
 *   theirs. A crease is left, shaded, where a frog has one.
 * - **The throat is not a ball on a belly**: the pale of it spreads out over
 *   the skin round it.
 * - The mottling goes with the frog and not with the screen, and fades at the
 *   size it would shimmer at.
 *
 * On the desktop there is a soft dark halo in place of the outline (`shell`).
 */

/** The balls that run together, at most. */
export const BLOBS = 9

export interface SkinUniforms {
  /** World to the ball's own unit sphere, one each. */
  uBlob: { value: THREE.Matrix4[] }
  /** The size of each, px, to turn a distance in its own units into one on screen. */
  uReach: { value: number[] }
  uBlobs: { value: number }
  /** The frog's height, px. */
  uSize: { value: number }
  uBelly: { value: THREE.Color }
  /** How much of the snout shows, 0 (facing you) to 1 (side-on). */
  uSnout: { value: number }
}

export function skinUniforms(): SkinUniforms {
  return {
    uBlob: { value: Array.from({ length: BLOBS }, () => new THREE.Matrix4()) },
    uReach: { value: Array.from({ length: BLOBS }, () => 1) },
    uBlobs: { value: 0 },
    uSize: { value: 72 },
    uBelly: { value: new THREE.Color() },
    uSnout: { value: 0 },
  }
}

const place = new THREE.Matrix4()
/** Tells the skin where the balls are now: each a sphere geometry of radius `r` under its mesh's own scale. */
export function followBlobs(u: SkinUniforms, blobs: { mesh: THREE.Object3D; r: number }[], size: number) {
  u.uBlobs.value = Math.min(BLOBS, blobs.length)
  u.uSize.value = size
  blobs.slice(0, BLOBS).forEach(({ mesh, r }, i) => {
    place.makeScale(r, r, r).premultiply(mesh.matrixWorld)
    u.uReach.value[i] = Math.cbrt(Math.abs(place.determinant()))
    u.uBlob.value[i].copy(place).invert()
  })
}

/** Which ball is the throat, and which the snout: the torso is first. */
export const THROAT = 1
export const SNOUT = 2

export type SkinPart =
  /** Limbs, lids and the like: lit by their own shape, joining on to the balls near them. */
  | 'limb'
  /** One of the balls. */
  | 'blob'
  /** One of the balls, with the throat's pale spreading over it. */
  | 'trunk'
  /** A patch in the skin: no edge of its own. */
  | 'spot'
  /** The white of an eye. */
  | 'eye'

const ROUGH: Record<SkinPart, number> = { limb: 0.5, blob: 0.5, trunk: 0.5, spot: 0.6, eye: 0.22 }

/** The light's own spot in anything wet and dark, up and to the left of its middle. */
const GLINT = 'normalize(vec3(-0.42, 0.55, 0.72))'

const NOISE = `
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`

export function skinMaterial(part: SkinPart, u: SkinUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: ROUGH[part], metalness: 0 })
  if (part === 'spot') {
    m.transparent = true
    m.depthWrite = false
  }
  m.defines = { ...m.defines, [part.toUpperCase()]: '' }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSize;\nvarying vec3 vWorld;\nvarying vec3 vOwn;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
// Where it is on its own piece of frog, in frogs: turned or thrown, a mark stays where it is.
vOwn = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)) / uSize;`,
      )
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform mat4 uBlob[${BLOBS}];
uniform float uReach[${BLOBS}];
uniform int uBlobs;
uniform float uSize;
uniform vec3 uBelly;
uniform float uSnout;
varying vec3 vWorld;
varying vec3 vOwn;
float crease = 0.0;
float pale = 0.0;
${NOISE}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
#ifndef SPOT
{
  vec3 sum = vec3(0.0);
  float near = 0.0;
  float touch = 0.0;
  for (int i = 0; i < ${BLOBS}; i++) {
    if (i >= uBlobs) break;
    vec3 q = (uBlob[i] * vec4(vWorld, 1.0)).xyz;
    float r = length(q);
    float d = (r - 1.0) * uReach[i] / uSize;
    vec3 n = normalize((viewMatrix * vec4(q * mat3(uBlob[i]), 0.0)).xyz);
#ifdef EYE
    // It sits in its socket.
    near += exp(-abs(d) / 0.05);
#else
    float w = exp(-abs(d) / 0.042);
    // Pointing at you a snout is a lump under a smile: the skin goes straight over it.
    if (i == ${SNOUT}) w *= uSnout;
    sum += n * w;
    near += w;
    touch = max(touch, w);
#endif
  }
#ifdef EYE
  crease = min(1.0, near);
#else
#ifdef LIMB
  // Its own shape as far as the ball it grows out of, and there the ball's: no seam.
  sum += normal * (1.0 - touch);
  near += 1.0 - touch;
#endif
  crease = clamp(near - 1.0, 0.0, 1.0);
  if (near > 1e-4) normal = normalize(mix(normal, sum / near, 0.94));
#endif
}
#endif`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
#ifdef TRUNK
{
  vec3 q = (uBlob[${THROAT}] * vec4(vWorld, 1.0)).xyz;
  // Across the frog more than into it, or the snout in front of it stays dark.
  q.z *= 0.3;
  float d = max(0.0, (length(q) - 0.7) * uReach[${THROAT}] / uSize);
  pale = 0.9 * exp(-d * d / 0.022);
  diffuseColor.rgb = mix(diffuseColor.rgb, uBelly, pale);
}
#endif
#ifndef EYE
{
  // Blotches first, then grain, which goes when there is no pixel to hold it.
#ifdef TRUNK
  // One skin over the torso and the snout: marked in the torso's own space.
  vec3 own = (uBlob[0] * vec4(vWorld, 1.0)).xyz * 0.46;
#else
  vec3 own = vOwn;
#endif
  float grain = n3(own * 11.0 + 3.7) - 0.5;
  float fine = (n3(own * 34.0) - 0.5) * smoothstep(60.0, 130.0, uSize);
  diffuseColor.rgb *= 1.0 + (0.24 * grain + 0.18 * fine) * (1.0 - 0.7 * pale);
}
#endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  float face = clamp(normal.z, 0.0, 1.0);
#ifdef EYE
  outgoingLight *= (1.0 - 0.5 * pow(1.0 - face, 2.6)) * (1.0 - 0.34 * crease);
#else
  // Turned away it is darker, and under itself darker still.
  outgoingLight *= 1.16 * (1.0 - 0.46 * pow(1.0 - face, 2.4));
  outgoingLight *= 1.0 - 0.2 * smoothstep(0.1, -0.75, normal.y);
  outgoingLight *= 1.0 - 0.26 * crease;
  // Wet: a soft shine up and to the left, broken by the skin it lies on.
  float wet = smoothstep(0.86, 1.0, dot(normal, ${GLINT}));
  outgoingLight += (uBelly * 0.34) * wet * wet * (0.7 + 0.6 * n3(vOwn * 40.0));
#endif
#ifdef SPOT
  diffuseColor.a *= smoothstep(0.25, 0.95, face) * 0.8;
#endif
}
#include <opaque_fragment>`,
      )
  }
  m.customProgramCacheKey = () => `skin-${part}`
  return m
}

/** The pupil: black, wet, with the sky in it. `shine` is the colour of that. */
export function pupilMaterial(color: THREE.Color, shine: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color }, uShine: { value: shine } },
    vertexShader: 'varying vec3 vN;\nvoid main() { vN = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
uniform vec3 uColor;
uniform vec3 uShine;
varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  float glint = smoothstep(0.915, 0.945, dot(n, ${GLINT}));
  // And a little light coming back up through it, low on the other side.
  float back = 0.22 * smoothstep(0.55, 1.0, dot(n, normalize(vec3(0.5, -0.6, 0.62))));
  gl_FragColor = vec4(mix(uColor, uShine, max(glint, back)), 1.0);
  #include <colorspace_fragment>
}`,
  })
}

/**
 * The halo: each part again, inside out and `HALO_PX` bigger, dark against the
 * part and gone at its own edge. How far a point is from that edge comes from
 * how fast the shell curves away there, so it is as wide round a toe as round
 * the whole frog.
 */
export function shellMaterial(color: THREE.Color, halo: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uThickness: { value: HALO_PX * 1.3 },
      uDpr: { value: Math.min(window.devicePixelRatio, 2) },
      uColor: { value: color },
      uHalo: halo,
    },
    vertexShader: `
uniform float uThickness;
varying vec3 vN;
void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  view.xyz += vN * uThickness;
  gl_Position = projectionMatrix * view;
}`,
    fragmentShader: `
uniform vec3 uColor;
uniform float uHalo;
uniform float uThickness;
uniform float uDpr;
varying vec3 vN;
void main() {
  float z = abs(normalize(vN).z);
  float px = length(vec2(dFdx(vN.z), dFdy(vN.z)));
  float d = 0.5 * z / max(px, 1e-4) / uDpr;
  float a = uHalo * smoothstep(0.0, uThickness * 1.4, d);
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a);
}`,
    side: THREE.BackSide,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  })
}
