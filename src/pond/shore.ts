import * as THREE from 'three'
import { Angler } from './angler'
import { Boat, inTheWay, newPlace } from './boat'
import { drawBoat as paintBoat, onWater } from './boatArt'
import { drawBeast } from './cattleArt'
import { sizeAt, slantAt } from './depth'
import { drawEgret } from './egretArt'
import { Egrets, outside } from './egrets'
import { ashore, bar, downAt, METRE, metreAt, outAt, PASTURE, type Put, Tris } from './far'
import { type Body, Folk, PATH } from './folk'
import { drawFisher, drawKite, drawPerson } from './folkArt'
import { Herd } from './herd'
import type { PondColors } from './palette'
import { paintShore, STRIP } from './shoreArt'

/**
 * The far bank and what goes on there: the painting of it (`shoreArt.ts`)
 * coloured by the hour, with mist along its foot and itself in the water; the
 * cattle on the meadow (`herd.ts`), the egrets that come to them (`egrets.ts`),
 * the people who pass and who stay a while (`folk.ts`), and somebody fishing
 * (`angler.ts`) who now and then paddles over to another place (`boat.ts`).
 *
 * All of it is flat shapes that are only light or dark, coloured in one place
 * here, so that a cow and the tree behind it are in the same air.
 */

/** Where the boat may lie: across, as shares of the width, and down the water. Late at night it is by the bank. */
const BOAT = { x: [0.13, 0.7], d: [0.06, 0.19], home: 0.014 } as const
/** How long somebody has to have been looking before it sets off, seconds; and how long it stays anywhere after that. */
const FIRST = [35, 70] as const
const STAY = [80, 190] as const
/** How long its wake can be seen, seconds, and how far apart it is remembered, metres. */
const WAKE = 9
const EVERY = 0.35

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
  layout: (width: number, horizon: number, height: number) => void
  setColors: (c: PondColors, night: number) => void
  /** The sun's height and the hour, for who is out; and how damp it is, 0..1. */
  setTime: (sun: number, hour: number, damp: number, day?: { sunday: boolean; breeze: 1 | -1 }) => void
  step: (dt: number, t: number, wind: number) => void
  /** Where things are, for checking from a console; and the boat, told to go. */
  debug: () => unknown
  setOff: () => void
  /** The egrets, told to come, or to go. */
  callEgrets: () => void
  dispose: () => void
}

export interface Surface {
  ripple: (x: number, y: number, s: number) => void
  stir: (x: number, y: number, width: number, hard: number) => void
  /** Whether something stands there that a boat would have to go round. */
  taken: (x: number, y: number) => boolean
}

export function createShore(seed: number, calm: boolean, surface: Surface): Shore {
  const root = new THREE.Group()
  const herd = new Herd(seed)
  const angler = new Angler(seed)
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
  // Where it is found is a matter of luck; where everything on the bank stands is not.
  const luck = Math.random
  const between = ([a, b]: readonly [number, number]) => a + (b - a) * luck()
  const craft = new Boat()
  let placed = false
  let stay = between(FIRST)
  /** 0..1: how much of the angler is there. They come and go at the bank. */
  let who = 1
  /** 0..1: how quietly it lies, and so how much it drifts about on its line. */
  let still = 1
  let wake: { x: number; out: number; way: number; t: number; v: number }[] = []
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
  const cattle = lively(26000, 0.2)
  // In the water at the bank's foot: who wades there, and who passes, upside down.
  const edge = lively(12000, 0.12)
  const boat = lively(4200, 0.1)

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
    edge.mesh.visible = boat.mesh.visible
  }
  /** Where a place on the water is on the screen, and what a metre is there. */
  const seen = (x: number, out: number) => {
    const d = downAt(out, horizon)
    const metre = metreAt(d)
    return { x: middle() + x * metre, y: horizon * (1 - d), d, metre }
  }
  function drawBoat() {
    const { tris } = boat
    tris.clear()
    const at = seen(craft.x, craft.out)
    const slant = slantAt(at.d)
    // It lies to its line, and goes a little to and fro on it.
    const sway = calm ? 0 : still * (0.8 * Math.sin(time * 0.06) + 0.3 * Math.sin(time * 0.19))
    const y = at.y + (calm ? 0 : 0.6 * Math.sin(time * 1.25) + 0.3 * Math.sin(time * 0.7))
    // It rocks, leans away from the stroke, and out of a turn.
    const heel = calm ? 0 : 0.028 * Math.sin(time * 1.1) + 0.016 * Math.sin(time * 1.73) + Math.cos(craft.way) * (0.02 * craft.drive * craft.side + 0.05 * craft.turn)
    const lie = { x: at.x + sway * at.metre, y, metre: at.metre, slant, way: craft.way, heel }
    // The wake: two low waves that open behind it, bent where it turned.
    for (const k of [-1, 1])
      for (let i = 1; i < wake.length; i += 1) {
        const [p, q] = [wake[i - 1], wake[i]].map((w) => {
          const age = time - w.t
          const aside = k * (0.3 + 0.2 * age)
          return { ...seen(w.x - Math.sin(w.way) * aside, w.out + Math.cos(w.way) * aside), left: Math.max(0, 1 - age / WAKE), v: w.v }
        })
        const strong = Math.min(1, q.v / 0.8) * q.left * Math.min(1, (time - wake[i].t) * 2 + 0.3)
        if (strong > 0.02) bar(tris, [p.x, p.y], [q.x, q.y], 1.3, 1.3, 1.6, 0.75 * strong)
      }
    paintBoat(tris, craft, angler, lie, { who, lamp, mirror: time * 1.7 })
    paintBoat(tris, craft, angler, lie, { who, lamp })
    boat.mesh.position.z = -800 + horizon * at.d * 0.8
    boat.send()
  }

  const room = () => {
    // By the narrowest of it: a boat at either end is still on the screen.
    const wide = width / metreAt(BOAT.d[1])
    return { x: [(BOAT.x[0] - 0.5) * wide, (BOAT.x[1] - 0.5) * wide] as const, out: [outAt(BOAT.d[1], horizon), outAt(BOAT.d[0], horizon)] as const }
  }
  const taken = (x: number, out: number) => {
    const at = seen(x, out)
    return surface.taken(at.x, at.y)
  }
  /** Anywhere it could be fishing. */
  function anywhere() {
    const { x, out } = room()
    let at = { x: between(x), out: between(out) }
    for (let i = 0; i < 80 && taken(at.x, at.out); i += 1) at = { x: between(x), out: between(out) }
    return at
  }
  /** The one of a few such places with the least in the way to it. */
  const clearest = (pick: () => { x: number; out: number }) =>
    Array.from({ length: 10 }, () => {
      const to = pick()
      return { to, hits: inTheWay(craft, to, taken) }
    }).sort((a, b) => a.hits - b.hits)[0].to
  /** Where it is when the pond is opened: fishing somewhere, or by the bank. */
  function putBoat() {
    placed = true
    Object.assign(craft, anywhere())
    if (!there) craft.out = outAt(BOAT.home, horizon)
    craft.way = (luck() < 0.5 ? 0 : Math.PI) + 0.5 * (luck() - 0.5)
    who = there ? 1 : 0
  }
  function moor(dt: number) {
    const home = outAt(BOAT.home, horizon)
    const atBank = craft.out > home - 3
    if (!craft.going) {
      if (!there && atBank) who = Math.max(0, who - dt / 2.5)
      else if (there && atBank && who < 1) {
        if (!who) angler.board()
        who = Math.min(1, who + dt / 2.5)
        stay = 0
      } else if (who === 1) stay -= dt
      if (who === 1 && (stay <= 0 || (!there && !atBank))) {
        if (angler.act !== 'row') angler.leave()
        else {
          // From the bank it is further out to the fish than from one place to the next.
          const goal = !there ? clearest(() => ({ x: craft.x + 50 * (luck() - 0.5), out: home })) : atBank ? clearest(anywhere) : newPlace(luck, craft, room(), taken)
          if (goal) craft.go(goal)
          else angler.arrive()
          stay = between(STAY)
        }
      }
    }
    still += ((craft.going || angler.act === 'row' ? 0 : 1) - still) * Math.min(1, dt * 0.8)
    const working = craft.drive
    if (craft.step(dt) && (there || !atBank)) angler.arrive()
    if (craft.going) {
      const blade = onWater(craft, -0.7, 0.85 * craft.side)
      const at = seen(blade.x, blade.out)
      // The blade goes in, pulls, and comes out dripping.
      if (craft.drive > 0) surface.stir(at.x, at.y, 14, 7 * craft.drive)
      if (!working && craft.drive > 0) surface.ripple(at.x, at.y, 0.5)
      if (working > 0 && !craft.drive) surface.ripple(at.x, at.y, 0.65)
      const bow = seen(craft.x + 2 * Math.cos(craft.way), craft.out + 2 * Math.sin(craft.way))
      surface.stir(bow.x, bow.y, 16, 3 * craft.v)
    }
    const last = wake[wake.length - 1]
    const stern = onWater(craft, -1.7, 0)
    if (craft.v > 0.08 && (!last || Math.hypot(stern.x - last.x, stern.out - last.out) > EVERY)) wake.push({ ...stern, way: craft.way, t: time, v: craft.v })
    wake = wake.filter((w) => time - w.t < WAKE)
  }

  return {
    root,
    boat: boat.mesh,
    layout(w, hz, high) {
      // The same place on another size of screen.
      if (placed) {
        const was = seen(craft.x, craft.out)
        craft.x *= w / Math.max(1, width)
        craft.out = outAt(was.d, hz)
        wake = []
      }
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
      const field = { from: (PASTURE.from - 0.5) * (w / m), to: (PASTURE.to - 0.5) * (w / m), deep: PASTURE.deep, edge: w / m / 2 + 3 }
      herd.layout({ ...field, edge: outside(field, field.deep) })
      egrets.layout(field)
      folk.layout({ edge: (back) => outside({ edge: w / m / 2 }, back), from: field.from, to: field.to, sky: (high - hz) / m })
      drawHerd()
      drawBoat()
    },
    setColors(c, night) {
      const line = new THREE.Color(c.line)
      shared.uDark.value.set(c.bank).lerp(line, 0.62)
      shared.uLight.value.set(c.bank).lerp(new THREE.Color(c.skyLow), 0.5 - 0.2 * night)
      shared.uAir.value.set(c.skyLow)
      shared.uLamp.value.set(c.moon)
      dim = night
    },
    setTime(sun, hour, damp, day) {
      folk.hours(hour, { ...day, wet: damp > 0.5 })
      herd.hours(sun, sun > 15 && hour >= 10.5 && hour < 15 ? 1 : 0)
      egrets.hours(sun, damp > 0.5)
      there = sun > -5 || (hour > 12 && hour < 22) || (hour >= 4 && hour < 12)
      lamp = Math.min(1, Math.max(0, (1 - sun) / 6))
      if (!placed) putBoat()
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
      egrets.step(dt)
      folk.step(dt)
      drawHerd()
      if (!boat.mesh.visible) return
      if (who > 0)
        angler.step(dt, (ahead, s) => {
          const at = onWater(craft, ahead, 0)
          const { x, y } = seen(at.x, at.out)
          surface.ripple(x, y, s)
        })
      moor(dt)
      drawBoat()
    },
    debug: () => ({
      herd: herd.beasts.map((b) => ({ kind: b.kind, size: b.size, doing: b.doing, x: +b.x.toFixed(1), back: +b.back.toFixed(1), speed: +b.speed.toFixed(2), away: b.away })),
      angler: { act: angler.act, t: +angler.t.toFixed(1), long: +angler.long.toFixed(1), there, lamp, lean: +angler.lean.toFixed(2) },
      boat: { ...seen(craft.x, craft.out), way: +craft.way.toFixed(2), v: +craft.v.toFixed(2), doing: craft.doing, going: craft.going, who, stay: +stay.toFixed(0), corners: boat.tris.n },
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
      stay = 0
    },
    dispose() {
      map?.dispose()
      plane.dispose()
      for (const m of [bank, mirror, cattle.mesh, edge.mesh, boat.mesh]) (m.material as THREE.Material).dispose()
      cattle.mesh.geometry.dispose()
      edge.mesh.geometry.dispose()
      boat.mesh.geometry.dispose()
    },
  }
}
