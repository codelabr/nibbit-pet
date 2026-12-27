import assert from 'node:assert/strict'
import { test } from 'node:test'
import { holeOf } from './hole.ts'

const S = 0.32

test('a ball with its middle on the water makes a hole as wide as it is', () => {
  const h = holeOf(5, 0, 0, 10, S)
  assert.equal(h.x, 5)
  assert.ok(Math.abs(h.wide - 10) < 1e-9)
  assert.ok(Math.abs(h.z) < 1e-9)
})

test('the edge of the hole is on the ball and on the water', () => {
  for (const [up, z, r] of [[4, 3, 10], [-6, 0, 9], [2, -8, 12]]) {
    const h = holeOf(0, up, z, r, S)
    assert.ok(h.wide > 0)
    // A step to the side from its middle: on the water it is `-slant * z` up.
    const d = Math.hypot(h.wide, up + S * h.z, z - h.z)
    assert.ok(Math.abs(d - r) < 1e-9, `${d} against ${r}`)
  }
})

test('clear of the water, over it or under it, there is none', () => {
  assert.equal(holeOf(0, 20, 0, 10, S).wide, 0)
  assert.equal(holeOf(0, -20, 0, 10, S).wide, 0)
})

test('its twin is as far under the water as it is over it, and what is under water has its twin over it', () => {
  assert.equal(holeOf(0, 7, 0, 10, S).under, 7)
  assert.equal(holeOf(0, -7, 0, 10, S).under, -7)
  // Nearer to us the water it stands on is lower on the screen: twice that, and its height.
  assert.ok(Math.abs(holeOf(0, 0, 10, 10, S).under - 2 * S * 10) < 1e-9)
})
