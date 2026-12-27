import * as THREE from 'three'
import type { BankKind } from './bankArt'
import { type BerthKind, berthOf } from './berth'
import { drawBeast } from './cattleArt'
import { sizeAt, slantAt } from './depth'
import { drawEgret } from './egretArt'
import { Egrets, outside } from './egrets'
import { ashore, boatAt, downAt, METRE, metreAt, outAt, PASTURE, type Put, Tris } from './far'
import { CORNERS, fleet } from './boatArt'
import { createFisher, type Fisher } from './fisher'
import { type Body, Folk, PATH } from './folk'
import { drawFisher, drawKite, drawPerson } from './folkArt'
import { Herd } from './herd'
import type { Round } from './log'
import type { PondColors } from './palette'
import { seasonOf } from './grove'
import { paintShore, STRIP } from './shoreArt'
import type { Solid } from './skip'

/**
 * The far bank and what goes on there: the painting of it (`shoreArt.ts`)
 * coloured by the hour, with mist along its foot and itself in the water; the
 * cattle on the meadow (`herd.ts`), the egrets that come to them (`egrets.ts`),
 * the people who pass and who stay a while (`folk.ts`), and whoever is out
 * fishing: nobody some days, two of them on others (`fisher.ts`).
 *
 * All of it is flat shapes that are only light or dark, coloured in one place
 * here, so that a cow and the tree behind it are in the same air.
 */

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
uniform float uDeep;
varying vec2 vLight;
void main() {
  float light = vLight.x < 1.0 ? pow(max(vLight.x, 0.0), uDeep) : vLight.x;
  gl_FragColor = vec4(colourOf(light, light > 1.5 ? 0.0 : uFar), vLight.y);
  #include <colorspace_fragment>
}
`

export interface Shore {
  root: THREE.Group
  /** Where each boat is, px, and how long a metre is there. */
  afloat: () => { x: number; y: number; metre: number }[]
  /** The boats tied up near by, for a thrown stone to run into. */
  solids: () => Solid[]
  /** The boats, which are on the pond and so not on the river. */
  boat: THREE.Object3D
  /** The pond is this old, which its trees show. */
  age: (years: number) => void
  layout: (width: number, horizon: number, height: number) => void
  setColors: (c: PondColors, night: number) => void
  /** The sun's height and the hour, for who is out; and how damp it is, 0..1. */
  setTime: (sun: number, hour: number, damp: number, day?: { sunday: boolean; breeze: 1 | -1; boats?: number; on?: number }) => void
  step: (dt: number, t: number, wind: number) => void
  /** Where things are, for checking from a console; and the boats, told to go. */
  debug: () => unknown
  setOff: () => void
  /** The egrets, told to come, or to go. */
  callEgrets: () => void
  dispose: () => void
}

/** What of the bank a berth is by. */
const BY: Partial<Record<BerthKind, BankKind>> = { hump: 'willow' }

export interface Surface {
  ripple: (x: number, y: number, s: number) => void
  stir: (x: number, y: number, width: number, hard: number) => void
  /** Whether something stands there that a boat would have to go round. */
  taken: (x: number, y: number) => boolean
  /** Half the width of the willow's hump. */
  hump: () => number
  /** What stands or floats on the pond as far as a berth goes, and all of it that a boat goes round. */
  lying: () => Round[]
  round: () => readonly Round[]
  /** Whether there is one on the bank yet. */
  has: (kind: BankKind) => boolean
}

export function createShore(seed: number, calm: boolean, surface: Surface): Shore {
  const root = new THREE.Group()
  const herd = new Herd(seed)
  const egrets = new Egrets(Math.floor(Math.random() * 1e9), herd.beasts)
  const folk = new Folk(seed, Math.random, (x, back, s) => {
    const at = seen(x, outAt(0, horizon) + Math.min(0, back))
    surface.ripple(at.x, at.y, s)
  })
  let width = 1
  let horizon = 1
  /** How dark the sky is, 0..1, for what is seen against it. */
  let dim = 0
  let there = true
  let lamp = 0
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
  /** The darkest and the lightest of what is near by, as everything else on the water has them. */
  const near = { dark: new THREE.Color(), light: new THREE.Color() }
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
    const material = new THREE.ShaderMaterial({ uniforms: { ...shared, uDark: { value: new THREE.Color() }, uLight: { value: new THREE.Color() }, uFar: { value: far }, uDeep: { value: 1 } }, vertexShader: LIFE_VERT, fragmentShader: LIFE_FRAG, side: THREE.DoubleSide, ...flat })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    root.add(mesh)
    return {
      tris,
      mesh,
      /** `k`: how near by it is, 0..1: with less air before it, and as dark and as light as what grows there. */
      air(k: number) {
        const { uFar, uDeep, uDark, uLight } = material.uniforms
        uFar.value = far * (1 - k)
        // Half way between is half way to the eye, as on what is painted, and not half the light.
        uDeep.value = 1 + k
        uDark.value.copy(shared.uDark.value).lerp(near.dark, k)
        uLight.value.copy(shared.uLight.value).lerp(near.light, k)
      },
      send() {
        geometry.setDrawRange(0, tris.n)
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, tris.n * 4)
        attr.needsUpdate = true
      },
    }
  }
  const cattle = lively(26000, 0.2)
  // In the water at the bank's foot: who wades there, and who passes, upside down.
  const edge = lively(12000, 0.12)
  // Boats are on the pond, among what grows there.
  const boats = new THREE.Object3D()

  const middle = () => width / 2
  function drawHerd() {
    const { tris } = cattle
    tris.clear()
    const slant = 0.12
    const flock = egrets.birds.filter((b) => b.doing !== 'away')
    const grounded = flock.filter((b) => b.up < 1.5)
    const bird = (b: (typeof flock)[number]) => {
      const { up, metre } = ashore(b.back, horizon)
      const x = middle() + b.x * metre
      if (x < -20 || x > width + 20) return
      const high = up + b.up * metre
      // White against the meadow and the trees, and dark against the sky.
      const sky = Math.min(1, Math.max(0, (high - 38) / 26))
      drawEgret(tris, b, [x, horizon + high], metre, slant, 1.85 - 1.5 * sky * sky * (3 - 2 * sky))
    }
    const flying = folk.fliers.flatMap((f) => (f.friend ? [f, f.friend] : [f]))
    const all = [...herd.beasts, ...grounded, ...flying].sort((p, q) => q.back + ('kind' in q ? 0.05 : 0) - p.back - ('kind' in p ? 0.05 : 0))
    for (const b of all) {
      if ('hat' in b) {
        person(b)
        continue
      }
      if (!('kind' in b)) {
        bird(b)
        continue
      }
      if (b.away) continue
      const { up, metre } = ashore(b.back, horizon)
      const k = metre / (METRE * sizeAt(0))
      const x = middle() + b.x * METRE * sizeAt(0) * k
      const y = horizon + up
      if (x < -40 || x > width + 40) continue
      const put: Put = (px, py) => [x + px * metre, y + py * metre]
      drawBeast(tris, b, put, metre)
    }
    for (const b of flock) if (b.up >= 1.5) bird(b)
    drawFolk()
    cattle.send()
    edge.send()
  }
  /** Whoever is on the grass, their feet where they stand. */
  function person(b: Body) {
    const { up, metre } = ashore(b.back, horizon)
    const x = middle() + b.x * metre
    if (x < -30 || x > width + 30) return
    drawPerson(cattle.tris, b, (px, py) => [x + px * metre, horizon + up + py * metre], metre, { dark: lamp })
  }
  function drawFolk() {
    const low = edge.tris
    low.clear()
    const path = folk.groups.flatMap((g) => g.who).sort((p, q) => q.back - p.back)
    for (const b of [...path, ...folk.fishers.filter((f) => f.back > 0)]) {
      person(b)
      // And in the water, where it is near enough: paler, and broken.
      const { up, metre } = ashore(b.back, horizon)
      const x = middle() + b.x * metre
      if (b.back > PATH + 0.8 || x < -30 || x > width + 30) continue
      drawPerson(low, b, (px, py) => [x + px * metre + 0.6 * Math.sin(py * 5 + time * 1.7), horizon - up * 0.4 - py * metre * 0.9], metre, { alpha: 0.2 })
    }
    for (const f of folk.fliers) {
      const { up, metre } = ashore(f.back, horizon)
      // A shape against the sky by day, and what light there is on it by night.
      drawKite(cattle.tris, f, (x, y) => [middle() + x * metre, horizon + up + y * metre], metre, 0.12 + 0.75 * dim)
    }
    for (const f of folk.fishers) {
      if (f.back > 0) continue
      const at = seen(f.x, outAt(0, horizon) + f.back)
      drawFisher(low, f, (x, y) => [at.x + x * at.metre, at.y + y * at.metre], at.metre, slantAt(at.d), time)
    }
    edge.mesh.position.z = -796
    edge.mesh.visible = boats.visible
  }
  /** Where a place on the water is on the screen, and what a metre is there. */
  const seen = (x: number, out: number) => {
    const d = downAt(out, horizon)
    const metre = metreAt(d)
    return { x: middle() + x * metre, y: horizon * (1 - d), d, metre }
  }
  /** How many are out today; the first boat is somebody's who lives here, and lies at the bank when it is not. */
  let out = 1
  /** Which day it is, for where an empty boat lies: from the hour they go out to the next. */
  let today = 0
  let season = 0
  const fishers: Fisher[] = fleet(seed, Math.floor(Date.now() / 864e5), 2).map((style, i) => {
    const layer = lively(CORNERS, 0.1)
    root.remove(layer.mesh)
    boats.add(layer.mesh)
    return createFisher({
      seed: seed + i * 101,
      style,
      calm,
      layer,
      surface,
      seen,
      world: () => ({ width, horizon, time, lamp }),
      // Lines get crossed: they keep well off each other.
      near: (x, away) => fishers.some((f, j) => j !== i && f.shown && Math.abs(f.craft.x - x) < 16 && Math.abs(f.craft.out - away) < 40),
      berth: (half) => berthOf({ seed: seed + i * 131, day: today, half, pond: { width, water: horizon, hump: surface.hump() }, round: surface.lying(), has: (kind) => !BY[kind] || surface.has(BY[kind]), not: fishers.flatMap((f, j) => (j !== i && f.berth ? [f.berth] : [])) }),
      blocked(x, away) {
        const at = seen(x, away)
        return surface.round().some((o) => {
          // Half of itself to either side.
          const r = o.r + 1.4 * at.metre
          return ((o.x - at.x) / r) ** 2 + ((o.y - at.y) / (r * slantAt(at.d))) ** 2 < 1
        })
      },
    })
  })
  const others = () => fishers.filter((f) => f.shown)

  function paint() {
    map?.dispose()
    map = new THREE.CanvasTexture(paintShore(width, horizon, seed, Math.min(2, window.devicePixelRatio), season))
    map.generateMipmaps = false
    map.minFilter = THREE.LinearFilter
    shared.uMap.value = map
  }

  return {
    root,
    age(years) {
      const next = seasonOf(years)
      if (next === season) return
      season = next
      if (map) paint()
    },
    solids: () =>
      boats.visible
        ? others().filter((f) => f.berth && !f.craft.going).map((f) => {
            const at = seen(f.craft.x, f.craft.out)
            const metre = boatAt(at.d)
            return { id: f, x: at.x, y: at.y, rx: f.half * metre, ry: 0.62 * metre * slantAt(at.d) + 2, top: 0.45 * metre, kind: 'hard' as const, sound: 'wood' as const, keep: 0.3, hit: (blow) => f.knock(blow.hard, Math.sign(at.x - blow.x) || 1) }
          })
        : [],
    afloat: () => others().map((f) => seen(f.craft.x, f.craft.out)),
    boat: boats,
    layout(w, hz, high) {
      for (const f of fishers) f.resize(w, hz)
      width = w
      horizon = hz
      paint()
      shared.uWidth.value = w
      shared.uHorizon.value = hz
      bank.scale.set(w, STRIP, 1)
      bank.position.set(w / 2, hz + STRIP / 2, -970)
      mirror.scale.set(w, 70, 1)
      mirror.position.set(w / 2, hz - 35, -958)
      cattle.mesh.position.z = -966
      const m = METRE * sizeAt(0)
      const field = { from: (PASTURE.from - 0.5) * (w / m), to: (PASTURE.to - 0.5) * (w / m), deep: PASTURE.deep, edge: w / m / 2 + 3 }
      herd.layout({ ...field, edge: outside(field, field.deep) })
      egrets.layout(field)
      folk.layout({ edge: (back) => outside({ edge: w / m / 2 }, back), from: field.from, to: field.to, sky: (high - hz) / m })
      drawHerd()
      for (const f of fishers) f.draw()
    },
    setColors(c, night) {
      const line = new THREE.Color(c.line)
      shared.uDark.value.set(c.bank).lerp(line, 0.62)
      shared.uLight.value.set(c.bank).lerp(new THREE.Color(c.skyLow), 0.5 - 0.2 * night)
      shared.uAir.value.set(c.skyLow)
      shared.uLamp.value.set(c.moon)
      near.dark.copy(line)
      near.light.set(c.belly)
      dim = night
      cattle.air(0)
      edge.air(0)
    },
    setTime(sun, hour, damp, day) {
      folk.hours(hour, { ...day, wet: damp > 0.5 })
      herd.hours(sun, sun > 15 && hour >= 10.5 && hour < 15 ? 1 : 0)
      egrets.hours(sun, damp > 0.5)
      there = sun > -5 || (hour > 12 && hour < 22) || (hour >= 4 && hour < 12)
      lamp = Math.min(1, Math.max(0, (1 - sun) / 6))
      out = day?.boats ?? out
      today = Math.floor((day?.on ?? Date.now()) / 864e5 - 4 / 24)
      fishers.forEach((f, i) => f.want(i < Math.max(1, out), there && i < out))
      // Thickest about sunrise, gone by the middle of the morning, back a little at night.
      const early = hour < 12 ? Math.exp(-(((sun - 4) / 14) ** 2)) : 0.35 * Math.exp(-((sun / 10) ** 2))
      shared.uMist.value = Math.min(1, 0.3 + 0.6 * early + 0.4 * damp)
      if (calm) {
        drawHerd()
        for (const f of fishers) f.draw()
      }
    },
    step(dt, t, wind) {
      if (calm) return
      time = t
      shared.uTime.value = t % 7200
      shared.uWind.value = Math.min(1.4, 0.3 + 14 * Math.abs(wind))
      herd.step(dt)
      egrets.step(dt)
      folk.step(dt)
      drawHerd()
      if (boats.visible) for (const f of fishers) f.step(dt)
    },
    debug: () => ({
      herd: herd.beasts.map((b) => ({ kind: b.kind, size: b.size, doing: b.doing, x: +b.x.toFixed(1), back: +b.back.toFixed(1), speed: +b.speed.toFixed(2), away: b.away })),
      there,
      boats: fishers.map((f) => f.debug()),
      egrets: { mode: egrets.mode, wait: +egrets.wait.toFixed(0), corners: cattle.tris.n, birds: egrets.birds.map((b) => ({ doing: b.doing, x: Math.round(middle() + b.x * ashore(b.back, horizon).metre), up: +b.up.toFixed(1), on: !!b.spot.on })) },
      folk: {
        path: folk.groups.map((g) => g.who.map((b) => ({ x: Math.round(middle() + b.x * METRE * sizeAt(0)), v: +b.v.toFixed(2), load: b.load, bike: !!b.bike }))),
        kites: folk.fliers.map((f) => ({ doing: f.doing, x: Math.round(middle() + f.x * METRE * sizeAt(0)), kite: [Math.round(middle() + f.kite.x * METRE * sizeAt(0)), Math.round(f.kite.y * METRE * sizeAt(0))], shape: f.kite.shape })),
        lamps: folk.fishers.map((f) => ({ doing: f.doing, x: Math.round(middle() + f.x * METRE * sizeAt(0)), back: +f.back.toFixed(1) })),
        corners: [cattle.tris.n, edge.tris.n],
      },
      metre: METRE * sizeAt(0),
    }),
    callEgrets: () => egrets.call(),
    setOff() {
      for (const f of fishers) f.setOff()
    },
    dispose() {
      map?.dispose()
      plane.dispose()
      for (const m of [bank, mirror, cattle.mesh, edge.mesh, ...fishers.map((f) => f.mesh)]) (m.material as THREE.Material).dispose()
      cattle.mesh.geometry.dispose()
      edge.mesh.geometry.dispose()
      for (const f of fishers) f.mesh.geometry.dispose()
    },
  }
}
