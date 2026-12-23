// node --test src/pet/touch.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brush, drift, near, REACH, SLACK, tether, toSegment, wake, WAKE_EVERY } from './touch.ts'
import { lean, step, swayOf } from './sway.ts'

const s = (x: number, y: number, t: number) => ({ x, y, t })

test('distance to a stroke', () => {
  assert.equal(toSegment(5, 3, 0, 0, 10, 0), 3)
  assert.equal(toSegment(-4, 3, 0, 0, 10, 0), 5)
  assert.equal(toSegment(1, 1, 1, 1, 1, 1), 0)
})

test('a hand passing brushes a plant the way it went, harder when faster and closer', () => {
  const right = brush(s(0, 100, 0), s(60, 100, 0.033), 30, 100)
  const left = brush(s(60, 100, 0), s(0, 100, 0.033), 30, 100)
  assert.ok(right > 0 && left < 0 && Math.abs(right + left) < 1e-9)
  const slow = brush(s(0, 100, 0), s(10, 100, 0.033), 5, 100)
  assert.ok(slow < right)
  const off = brush(s(0, 100, 0), s(60, 100, 0.033), 30, 100 + REACH * 0.7)
  assert.ok(off > 0 && off < right)
  assert.equal(brush(s(0, 100, 0), s(60, 100, 0.033), 30, 100 + REACH + 1), 0)
})

test('a resting hand and a pointer coming back after a gap do nothing', () => {
  assert.equal(brush(s(30, 100, 0), s(30, 100, 0.033), 30, 100), 0)
  assert.equal(brush(s(0, 100, 0), s(60, 100, 2), 30, 100), 0)
})

test('a flick pushes no harder than a quick stroke', () => {
  const quick = brush(s(0, 100, 0), s(50, 100, 0.033), 25, 100)
  const flick = brush(s(0, 100, 0), s(500, 100, 0.033), 25, 100)
  assert.ok(Math.abs(flick - quick) < 1e-9, `${quick} ${flick}`)
})

test('brushing a bloom moves it plainly and it settles, also in the wind', () => {
  const plant = swayOf('bloom', 46)
  plant.bendV += brush(s(0, 100, 0), s(50, 100, 0.033), 25, 100)
  let most = 0
  for (let i = 0; i < 300; i += 1) {
    step(plant, 0.01, 1 / 60)
    most = Math.max(most, Math.abs(lean(plant) - 0.01))
  }
  assert.ok(most > 0.05, String(most))
  for (let i = 0; i < 600; i += 1) step(plant, 0.01, 1 / 60)
  // It comes back to where the wind holds it, not to upright.
  assert.ok(Math.abs(lean(plant) - 0.01) < 0.002, String(lean(plant)))
})

test('near the corner pond', () => {
  const box = { left: 0, top: 800, right: 220, bottom: 900 }
  assert.ok(near(100, 850, box))
  assert.ok(near(300, 700, box))
  assert.ok(!near(400, 850, box))
  assert.ok(!near(100, 640, box))
})

test('a floating leaf is dragged on its tether and comes back', () => {
  const leaf = tether()
  for (let i = 0; i < 20; i += 1) drift(leaf, 1 / 60, { vx: 1200, vy: 0, reach: 1 })
  assert.ok(leaf.dx > 2 && leaf.dx <= SLACK + 1e-9, String(leaf.dx))
  for (let i = 0; i < 60; i += 1) drift(leaf, 1 / 60, { vx: 4000, vy: 0, reach: 1 })
  assert.ok(Math.hypot(leaf.dx, leaf.dy) <= SLACK + 1e-9)
  for (let i = 0; i < 600; i += 1) drift(leaf, 1 / 60)
  assert.ok(Math.hypot(leaf.dx, leaf.dy) < 0.05, String(leaf.dx))
})

test('a quick stroke over the water leaves a wake, but not every frame', () => {
  const a = s(0, 900, 1)
  const b = s(30, 900, 1.033)
  assert.deepEqual(wake(a, b, 850, 0), { x: 30, y: 900 })
  assert.equal(wake(a, b, 850, 1.033 - WAKE_EVERY / 2), null)
  assert.equal(wake(a, s(30, 800, 1.033), 850, 0), null, 'above the water')
  assert.equal(wake(a, s(5, 900, 1.033), 850, 0), null, 'too slow')
})
