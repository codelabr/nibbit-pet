import * as THREE from 'three'
import { Angler } from './angler'
import { drawBeast } from './cattleArt'
import { sizeAt } from './depth'
import { ashore, METRE, metreAt, PASTURE, type Put, Tris } from './far'
import { Herd } from './herd'
import type { PondColors } from './palette'
import { paintShore, STRIP } from './shoreArt'

/**
 * The far bank and what goes on there: the painting of it (`shoreArt.ts`)
 * coloured by the hour, with mist along its foot and itself in the water; the
 * cattle on the meadow (`herd.ts`), and somebody fishing (`angler.ts`).
 *
 * All of it is flat shapes that are only light or dark, coloured in one place
 * here, so that a cow and the tree behind it are in the same air.
 */

/** Where the boat lies: across, and down the water. Late at night it is by the bank. */
const BOAT = { x: 0.4, d: 0.1, home: 0.012 }

const COLOUR = /* glsl */ `
uniform vec3 uDark;
uniform vec3 uLight;
uniform vec3 uAir;
uniform vec3 uLamp;
vec3 colourOf(float light, float far) {
  vec3 c = mix(uDark, uLight, min(light, 1.0));
  c = mix(c, uAir, far * 0.92);
  return mix(c, uLamp, clamp(light - 1.0, 0.0, 1.0));
}
`

const VERT = /* glsl */ `
varying vec2 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xy;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

const BANK_FRAG = /* glsl */ `
${COLOUR}
uniform sampler2D uMap;
uniform float uWidth;
uniform float uHorizon;
uniform float uTime;
uniform float uWind;
uniform float uMist;
varying vec2 vWorld;
// Banks of it, long and low, sliding past each other.
float cloud(vec2 p) {
  return 0.5 + 0.2 * (sin(p.x + 1.3 * sin(p.y + 0.6 * p.x)) + sin(p.x * 2.3 - p.y * 0.8 + 1.7) * 0.8 + sin(p.x * 0.41 + 2.0 * sin(p.y * 0.7)));
}
void main() {
  float h = vWorld.y - uHorizon;
  // The tops of the trees go a little with the wind, one after another.
  float give = pow(clamp((h - 13.0) / 30.0, 0.0, 1.0), 1.4) * uWind;
  float x = vWorld.x + give * (sin(uTime * 1.3 - vWorld.x * 0.045) + 0.5 * sin(uTime * 2.1 - vWorld.x * 0.11));
  vec4 s = texture2D(uMap, vec2(x / uWidth, h / ${STRIP.toFixed(1)}));
  // Nearly still hills: they are too far away to move.
  vec3 c = colourOf(s.r, s.g);
  // Mist lies along the foot of the trees and drifts.
  float puff = 0.6 * cloud(vec2(vWorld.x / 90.0 + uTime * 0.02, h / 12.0)) + 0.4 * cloud(vec2(vWorld.x / 31.0 - uTime * 0.03, h / 7.0 + 7.0));
  float low = exp(-pow((h - 15.0) / 13.0, 2.0));
  float m = clamp(uMist * low * smoothstep(0.2, 0.85, puff) * 1.25, 0.0, 0.9);
  float a = s.a + m * (1.0 - s.a);
  gl_FragColor = vec4((c * s.a * (1.0 - m) + uAir * m) / max(a, 0.001), a);
  #include <colorspace_fragment>
}
`

const MIRROR_FRAG = /* glsl */ `
${COLOUR}
uniform sampler2D uMap;
uniform float uWidth;
uniform float uHorizon;
uniform float uTime;
varying vec2 vWorld;
void main() {
  float d = uHorizon - vWorld.y;
  // Broken up by the water, more the nearer it comes.
  float shake = (0.5 + 0.09 * d) * (sin(d * 1.7 - uTime * 1.5 + 2.0 * sin(vWorld.x * 0.013)) + 0.6 * sin(d * 0.8 + uTime * 0.9 + vWorld.x * 0.05));
  vec4 s = texture2D(uMap, vec2((vWorld.x + shake) / uWidth, d * 1.15 / ${STRIP.toFixed(1)}));
  float a = s.a * 0.5 * exp(-d / 24.0) * smoothstep(0.0, 1.5, d) * (1.0 - 0.75 * s.g);
  gl_FragColor = vec4(colourOf(s.r * 0.8, s.g), a);
  #include <colorspace_fragment>
}
`

const LIFE_VERT = /* glsl */ `
attribute vec4 aAt;
varying vec2 vLight;
void main() {
  vLight = aAt.zw;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(aAt.xy, 0.0, 1.0);
}
`
const LIFE_FRAG = /* glsl */ `
${COLOUR}
uniform float uFar;
varying vec2 vLight;
void main() {
  gl_FragColor = vec4(colourOf(vLight.x, vLight.x > 1.5 ? 0.0 : uFar), vLight.y);
  #include <colorspace_fragment>
}
`

export interface Shore {
  root: THREE.Group
  /** The boat, which is on the pond and so not on the river. */
  boat: THREE.Object3D
  layout: (width: number, horizon: number) => void
  setColors: (c: PondColors, night: number) => void
  /** The sun's height and the hour, for who is out; and how damp it is, 0..1. */
  setTime: (sun: number, hour: number, damp: number) => void
  step: (dt: number, t: number, wind: number) => void
  /** Where things are, for checking from a console. */
  debug: () => unknown
  dispose: () => void
}

export function createShore(seed: number, calm: boolean, ripple: (x: number, y: number, s: number) => void): Shore {
  const root = new THREE.Group()
  const herd = new Herd(seed)
  const angler = new Angler(seed)
  let width = 1
  let horizon = 1
  let there = true
  let lamp = 0
  let boatD = BOAT.d
  let time = 0
  let map: THREE.Texture | null = null

  const shared = {
    uDark: { value: new THREE.Color() },
    uLight: { value: new THREE.Color() },
    uAir: { value: new THREE.Color() },
    uLamp: { value: new THREE.Color() },
    uMap: { value: null as THREE.Texture | null },
    uWidth: { value: 1 },
    uHorizon: { value: 1 },
    uTime: { value: 0 },
    uWind: { value: 0 },
    uMist: { value: 0.3 },
  }
  // All see-through, so that they are laid on each other from the back: edges
  // blended with what is really behind them, not with the water.
  const flat = { transparent: true, depthWrite: false } as const
  const plane = new THREE.PlaneGeometry(1, 1)
  const bank = new THREE.Mesh(plane, new THREE.ShaderMaterial({ uniforms: shared, vertexShader: VERT, fragmentShader: BANK_FRAG, ...flat }))
  const mirror = new THREE.Mesh(plane, new THREE.ShaderMaterial({ uniforms: shared, vertexShader: VERT, fragmentShader: MIRROR_FRAG, ...flat }))
  root.add(bank, mirror)

  function lively(corners: number, far: number) {
    const tris = new Tris(corners)
    const geometry = new THREE.BufferGeometry()
    const attr = new THREE.BufferAttribute(tris.data, 4)
    attr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aAt', attr)
    const material = new THREE.ShaderMaterial({ uniforms: { ...shared, uFar: { value: far } }, vertexShader: LIFE_VERT, fragmentShader: LIFE_FRAG, side: THREE.DoubleSide, ...flat })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    root.add(mesh)
    return {
      tris,
      mesh,
      send() {
        geometry.setDrawRange(0, tris.n)
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, tris.n * 4)
        attr.needsUpdate = true
      },
    }
  }
  const cattle = lively(9000, 0.2)
  const boat = lively(1800, 0.1)

  const middle = () => width / 2
  function drawHerd() {
    const { tris } = cattle
    tris.clear()
    for (const b of [...herd.beasts].sort((p, q) => q.back - p.back)) {
      if (b.away) continue
      const { up, metre } = ashore(b.back, horizon)
      const k = metre / (METRE * sizeAt(0))
      const x = middle() + b.x * METRE * sizeAt(0) * k
      const y = horizon + up
      if (x < -40 || x > width + 40) continue
      const put: Put = (px, py) => [x + px * metre, y + py * metre]
      drawBeast(tris, b, put, metre)
    }
    cattle.send()
  }
  function drawBoat() {
    const { tris } = boat
    tris.clear()
    const metre = metreAt(boatD)
    // It lies to its line, and goes a little to and fro on it.
    const x = width * BOAT.x + (calm ? 0 : 9 * Math.sin(time * 0.06) + 3 * Math.sin(time * 0.19))
    const y = horizon * (1 - boatD) + (calm ? 0 : 0.6 * Math.sin(time * 1.25) + 0.3 * Math.sin(time * 0.7))
    const heel = calm ? 0 : 0.028 * Math.sin(time * 1.1) + 0.016 * Math.sin(time * 1.73)
    const put: Put = (px, py) => [x + (px - py * heel) * metre, y + (py + px * heel) * metre]
    angler.draw(tris, put, metre, { there, lamp, mirror: time * 1.7 })
    angler.draw(tris, put, metre, { there, lamp })
    boat.send()
  }

  return {
    root,
    boat: boat.mesh,
    layout(w, hz) {
      width = w
      horizon = hz
      map?.dispose()
      map = new THREE.CanvasTexture(paintShore(w, hz, seed, Math.min(2, window.devicePixelRatio)))
      map.generateMipmaps = false
      map.minFilter = THREE.LinearFilter
      shared.uMap.value = map
      shared.uWidth.value = w
      shared.uHorizon.value = hz
      bank.scale.set(w, STRIP, 1)
      bank.position.set(w / 2, hz + STRIP / 2, -970)
      mirror.scale.set(w, 70, 1)
      mirror.position.set(w / 2, hz - 35, -958)
      cattle.mesh.position.z = -966
      const m = METRE * sizeAt(0)
      herd.layout({ from: (PASTURE.from - 0.5) * (w / m), to: (PASTURE.to - 0.5) * (w / m), deep: PASTURE.deep, edge: w / m / 2 + 3 })
      boat.mesh.position.z = -800 + hz * boatD * 0.8
      drawHerd()
      drawBoat()
    },
    setColors(c, night) {
      const line = new THREE.Color(c.line)
      shared.uDark.value.set(c.bank).lerp(line, 0.62)
      shared.uLight.value.set(c.bank).lerp(new THREE.Color(c.skyLow), 0.5 - 0.2 * night)
      shared.uAir.value.set(c.skyLow)
      shared.uLamp.value.set(c.moon)
    },
    setTime(sun, hour, damp) {
      herd.hours(sun, sun > 15 && hour >= 10.5 && hour < 15 ? 1 : 0)
      there = sun > -5 || (hour > 12 && hour < 22) || (hour >= 4 && hour < 12)
      lamp = Math.min(1, Math.max(0, (1 - sun) / 6))
      const d = there ? BOAT.d : BOAT.home
      if (d !== boatD) {
        boatD = d
        boat.mesh.position.z = -800 + horizon * boatD * 0.8
      }
      // Thickest about sunrise, gone by the middle of the morning, back a little at night.
      const early = hour < 12 ? Math.exp(-(((sun - 4) / 14) ** 2)) : 0.35 * Math.exp(-((sun / 10) ** 2))
      shared.uMist.value = Math.min(1, 0.3 + 0.6 * early + 0.4 * damp)
      if (calm) {
        drawHerd()
        drawBoat()
      }
    },
    step(dt, t, wind) {
      if (calm) return
      time = t
      shared.uTime.value = t % 7200
      shared.uWind.value = Math.min(1.4, 0.3 + 14 * Math.abs(wind))
      herd.step(dt)
      drawHerd()
      if (!boat.mesh.visible) return
      if (there) {
        const m = metreAt(boatD)
        angler.step(dt, (x, s) => ripple(width * BOAT.x + x * m, horizon * (1 - boatD), s))
      }
      drawBoat()
    },
    debug: () => ({
      herd: herd.beasts.map((b) => ({ kind: b.kind, size: b.size, doing: b.doing, x: +b.x.toFixed(1), back: +b.back.toFixed(1), speed: +b.speed.toFixed(2), away: b.away })),
      angler: { act: angler.act, t: +angler.t.toFixed(1), long: +angler.long.toFixed(1), there, lamp, lean: +angler.lean.toFixed(2) },
      metre: METRE * sizeAt(0),
    }),
    dispose() {
      map?.dispose()
      plane.dispose()
      for (const m of [bank, mirror, cattle.mesh, boat.mesh]) (m.material as THREE.Material).dispose()
      cattle.mesh.geometry.dispose()
      boat.mesh.geometry.dispose()
    },
  }
}
