// node --test src/pond/duckweed.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { CLOSE_S, FAR, LANE, part, RING, scatter, speck, step } from './duckweed.ts'

const bed = () => Array.from({ length: 200 }, (_, i) => speck((i % 20) * 6 - 57, Math.floor(i / 20) * 9 - 40))
const run = (b: ReturnType<typeof bed>, s: number) => {
  for (let i = 0; i < s * 60; i += 1) step(b, 1 / 60)
}
/** Specks within `r` of the lane y = 0. */
const inLane = (b: ReturnType<typeof bed>, r: number) => b.filter((s) => Math.abs(s.y + s.dy) < r).length

test('a hand clears a lane, and it closes slowly', () => {
  const b = bed()
  const before = inLane(b, LANE * 0.6)
  assert.ok(before > 10)
  for (let x = -70; x < 70; x += 10) {
    assert.equal(typeof part(b, x, 0, x + 10, 0), 'boolean')
    step(b, 1 / 60)
  }
  run(b, 0.4)
  assert.ok(inLane(b, LANE * 0.6) < before * 0.15, `${inLane(b, LANE * 0.6)} of ${before} left in the lane`)
  run(b, 2)
  const half = inLane(b, LANE * 0.6)
  assert.ok(half < before, 'still open after two seconds')
  run(b, CLOSE_S + 6)
  assert.ok(b.every((s) => s.dx === 0 && s.dy === 0), 'every speck is back exactly where it was')
})

test('a tap opens a ring', () => {
  const b = bed()
  assert.ok(scatter(b, 0, 0))
  run(b, 0.5)
  const near = b.filter((s) => Math.hypot(s.x + s.dx, s.y + s.dy) < RING * 0.5)
  assert.ok(near.length <= 1, String(near.length))
  assert.equal(scatter(b, 500, 500), false)
})

test('scrubbing back and forth never throws them out of the patch', () => {
  const b = bed()
  for (let i = 0; i < 300; i += 1) {
    const y = 40 * Math.sin(i / 7)
    part(b, -80, y, 80, y + 5)
    step(b, 1 / 60)
    assert.ok(b.every((s) => Math.hypot(s.dx, s.dy) <= FAR + 1e-6))
  }
})
