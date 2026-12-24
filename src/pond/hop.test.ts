// node --test src/pond/hop.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aim, distance, HOLD_MAX, holdFor, judge, landOn, strength, streak } from './hop.ts'
import { HopCam } from './hopcam.ts'
import { D_MAX, type Leaf, longestGap, river, WIND_MAX } from './river.ts'
import { project, type View } from './tiers.ts'

const leaf = (x: number, z: number, r = 0.5, kind: Leaf['kind'] = 'pad'): Leaf => ({
  n: 1, x, z, r, kind, sway: 0, rate: 0, phase: 0, spin: 0, pond: false,
})

test('holding longer never hops shorter, and past 1.2 s it is the same as 1.2 s', () => {
  let last = -1
  for (let t = 0; t <= 3; t += 0.01) {
    const d = distance(strength(t), 0)
    assert.ok(d >= last, `${t}`)
    last = d
  }
  assert.equal(strength(HOLD_MAX), 1)
  assert.equal(strength(HOLD_MAX + 0.4), strength(HOLD_MAX))
  assert.equal(distance(strength(5), 0), D_MAX)
})

test('a full hop into the strongest headwind still clears the longest gap', () => {
  assert.ok(distance(1, -WIND_MAX) > longestGap())
  assert.ok(distance(1, WIND_MAX) > distance(1, 0))
  assert.equal(distance(1, 1), distance(1, WIND_MAX), 'wind is capped')
})

test('there is always a hold that lands on the next leaf', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const leaves = river({ seed, bank: ['waterLily', 'driftwood', 'steppingStones'] })
    for (let i = 1; i < 60; i++) {
      const from = leaves[i - 1]
      const to = leaves[i]
      const need = Math.hypot(to.x - from.x, to.z - from.z)
      let hit = false
      for (let held = 0; held <= HOLD_MAX && !hit; held += 0.005) {
        const p = aim(from, to, distance(strength(held), -WIND_MAX))
        hit = judge(p, to, 0) !== 'miss'
      }
      assert.ok(hit, `seed ${seed} leaf ${i}: gap ${need.toFixed(2)}`)
    }
  }
})

test('the middle third is perfect, the rest of the leaf a landing, outside a miss', () => {
  const l = leaf(0, 2)
  assert.equal(judge({ x: 0, z: 2 }, l, 0), 'perfect')
  assert.equal(judge({ x: 0, z: 2.15 }, l, 0), 'perfect')
  assert.equal(judge({ x: 0, z: 2.3 }, l, 0), 'land')
  assert.equal(judge({ x: 0, z: 2.6 }, l, 0), 'miss')
  assert.equal(judge({ x: 0.6, z: 2 }, l, 0), 'miss')
  // A long log takes a landing well off its centre along its length.
  const log = leaf(0, 2, 0.5, 'log')
  assert.notEqual(judge({ x: 0.9, z: 2 }, log, 0), 'miss')
})

test('landing on another leaf than the one aimed at still counts', () => {
  const ls = [leaf(0, 0), { ...leaf(0, 2), n: 1 }, { ...leaf(0, 3.6), n: 2 }]
  assert.deepEqual(landOn({ x: 0, z: 3.6 }, ls, 1, 0), { n: 2, verdict: 'perfect' })
  assert.equal(landOn({ x: 3, z: 3 }, ls, 1, 0).verdict, 'miss')
})

test('three perfect landings make a streak; anything else breaks it', () => {
  let s = 0
  for (const v of ['perfect', 'perfect', 'perfect'] as const) s = streak(s, v)
  assert.equal(s, 3)
  assert.equal(streak(s, 'land'), 0)
})

const view: View = { cx: 640, row: 300, unit: 120 }

test('the same hold and wind look the same length on screen at every depth, once the camera has caught up', () => {
  const d = distance(strength(0.7), 0.05)
  const cam = new HopCam()
  let lengths: number[] = []
  let z = 0
  for (let hop = 0; hop < 40; hop++) {
    const from = project(0.3, z, cam.z, view)
    const to = project(0.3, z + d, cam.z, view)
    lengths.push(Math.hypot(to.x - from.x, to.y - from.y))
    z += d
    cam.land(z)
    for (let i = 0; i < 30; i++) cam.step(1 / 60)
  }
  const spread = Math.max(...lengths) - Math.min(...lengths)
  assert.ok(spread < 1, `${spread}px`)
  lengths = []
})

test('the camera stands still in the air and puts the frog back after a landing', () => {
  const cam = new HopCam()
  cam.set(4)
  // In the air: nothing moves it.
  for (let i = 0; i < 20; i++) cam.step(1 / 60)
  assert.equal(cam.z, 4)
  cam.land(6.2)
  cam.step(0.2)
  assert.ok(cam.z > 4 && cam.z < 6.2)
  cam.step(0.25)
  assert.equal(cam.z, 6.2)
  const frog = project(0.5, 6.2, cam.z, view)
  const before = project(0.5, 4, 4, view)
  assert.ok(Math.abs(frog.y - before.y) < 1e-9 && Math.abs(frog.scale - before.scale) < 1e-9)
})

test('reduced motion fades rather than slides, and a new round fades home', () => {
  const cam = new HopCam(true)
  cam.set(3)
  cam.land(5)
  cam.step(0.05)
  assert.equal(cam.z, 3, 'still hidden behind the fade, not sliding')
  assert.ok(cam.veil > 0)
  cam.step(0.2)
  assert.equal(cam.z, 5)
  assert.equal(cam.veil, 0)
  const c2 = new HopCam()
  c2.set(30)
  c2.home()
  c2.step(0.31)
  assert.equal(c2.z, 0)
})

test('the first gaps want a deliberate hold, not a twitch', () => {
  // Without wind, the hold that lands dead centre on each of the first ten leaves.
  for (let seed = 1; seed <= 200; seed++) {
    const leaves = river({ seed })
    for (let i = 1; i <= 10; i++) {
      const need = Math.hypot(leaves[i].x - leaves[i - 1].x, leaves[i].z - leaves[i - 1].z)
      let held = 0
      while (distance(strength(held), 0) < need) held += 0.005
      assert.ok(held >= 0.25 && held <= 0.75, `seed ${seed} leaf ${i}: ${held.toFixed(2)}s for ${need.toFixed(2)}`)
    }
  }
})

test('the hold it is shown with is the one that gets there', () => {
  for (const wind of [-0.1, 0, 0.1]) for (const d of [1.2, 1.7, 2.1]) if (distance(1, wind) > d && distance(0, wind) < d) assert.ok(Math.abs(distance(strength(holdFor(d, wind)), wind) - d) < 1e-9)
})
