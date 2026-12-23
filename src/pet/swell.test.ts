// node --test src/pet/swell.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SLOT_AT } from './corner.ts'
import { type Body, lean, step, swayOf } from './sway.ts'
import { CREST, floatOn, lateBy, ride, waterFlow } from './swell.ts'
import { Wind } from './wind.ts'

const DEG = Math.PI / 180
const DT = 1 / 60

const LEAF = 86

/** Five minutes of one plant: its lean to the right all told, how far its foot and its head have shifted, and the water there. */
function watch(body: Body, height: number, u: number, v: number, jitter: number, blow = true) {
  const wind = new Wind({ seed: 7, kind: 'breezy', dir: 1, mode: 'corner', span: [-160, 160] })
  const s = swayOf(body, height, jitter)
  const rows: { lean: number; foot: number; head: number; rise: number }[] = []
  for (let t = 0; t < 300; t += DT) {
    wind.advance(t)
    const w = ride(waterFlow(u, v, t - lateBy(jitter)).current)
    step(s, blow ? wind.at(u, t) : 0, DT, 0, w.lean)
    const head = w.x - Math.sin(w.turn) * height + 0.5 * s.bend * height
    if (t > 3) rows.push({ lean: lean(s) - w.turn, foot: w.x, head, rise: waterFlow(u, v, t).rise })
  }
  return rows
}

/** How alike two motions are, -1..1. */
function alike(a: number[], b: number[]) {
  const mean = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length
  const ma = mean(a)
  const mb = mean(b)
  let ab = 0
  let aa = 0
  let bb = 0
  for (let i = 0; i < a.length; i += 1) {
    ab += (a[i] - ma) * (b[i] - mb)
    aa += (a[i] - ma) ** 2
    bb += (b[i] - mb) ** 2
  }
  return ab / Math.sqrt(aa * bb)
}

const most = (v: number[]) => Math.max(...v.map(Math.abs))

const PLANTS: [Body, number][] = [
  ['bud', 20],
  ['bud', 40],
  ['bloom', 46],
]

/** The plane that fits the water under the leaf best, found the long way. */
function fit(t: number) {
  let n = 0
  let bob = 0
  let roll = 0
  let pitch = 0
  let uu = 0
  let vv = 0
  for (let u = -LEAF; u <= LEAF; u += 4)
    for (let v = -LEAF; v <= LEAF; v += 4) {
      if (u * u + v * v > LEAF * LEAF) continue
      const h = waterFlow(u, v, t).rise
      n += 1
      bob += h
      roll += h * u
      pitch += h * v
      uu += u * u
      vv += v * v
    }
  return { bob: bob / n, roll: roll / uu, pitch: pitch / vv }
}

test('the leaf lies on the water: its height and its tilt are the water under it', () => {
  for (let t = 0; t < 40; t += 0.37) {
    const leaf = floatOn(LEAF, t)
    const water = fit(t)
    assert.ok(Math.abs(leaf.bob - water.bob) < 0.05, `${t}s: ${leaf.bob} high on ${water.bob}`)
    assert.ok(Math.abs(leaf.roll - water.roll) < 0.0015, `${t}s: rolled ${leaf.roll} on ${water.roll}`)
    assert.ok(Math.abs(leaf.pitch - water.pitch) < 0.0015, `${t}s: pitched ${leaf.pitch} on ${water.pitch}`)
  }
})

test('it tips a little, and never by more than its own rise could', () => {
  const rows = Array.from({ length: 6000 }, (_, i) => floatOn(LEAF, i / 20))
  const tilt = most(rows.map((r) => r.roll)) / DEG
  assert.ok(tilt > 1.5 && tilt < 3.5, `${tilt.toFixed(1)}°`)
  // Its rim goes no higher than the crest it is lying on, give or take the curve.
  assert.ok(most(rows.map((r) => r.bob + r.roll * LEAF)) < CREST * 1.35)
})

test('the current pushes a lotus over on its stem, and the head goes further than the foot', () => {
  for (const { u, v } of SLOT_AT) {
    for (const [body, height] of PLANTS) {
      const what = `${body} ${height}px at ${u}`
      const rows = watch(body, height, u, v, 0.5, false)
      const leans = most(rows.map((r) => r.lean)) / DEG
      assert.ok(leans > 2.5 && leans < 5, `${what} leans ${leans.toFixed(1)}°`)
      assert.ok(most(watch(body, height, u, v, 0.5).map((r) => r.lean)) / DEG < leans + 2.5, `${what} in the wind`)
      assert.ok(most(rows.map((r) => r.head)) > 1.3 * most(rows.map((r) => r.foot)), `${what} slides instead of tipping`)
      // Over with the crest, back with the trough, and a moment behind it.
      assert.ok(alike(rows.map((r) => r.lean), rows.map((r) => r.rise)) > 0.7, `${what} does not go with the water`)
    }
  }
})

test('a lotus is rooted: the push has no up or down in it', () => {
  for (const current of [-1, 0, 1]) assert.deepEqual(Object.keys(ride(current)).sort(), ['lean', 'turn', 'x'])
})

test('the swell crosses the corner from the left', () => {
  const at = (u: number, late: number) => Array.from({ length: 3000 }, (_, i) => waterFlow(u, 0, i / 20 - late).rise)
  const leaf = at(0, 0)
  const from = alike(at(-60, 0.6), leaf)
  const towards = alike(at(-60, -0.6), leaf)
  assert.ok(from > 0.75, `the leaf has now what the left had: ${from.toFixed(2)}`)
  assert.ok(from > towards + 0.5, `and not the other way: ${towards.toFixed(2)}`)
})
