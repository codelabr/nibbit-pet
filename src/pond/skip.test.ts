// node --test src/pond/skip.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromFlick, MAX_SPEED, skip } from './skip.ts'

test('each skip is shorter than the one before, and the stone always sinks', () => {
  for (let speed = 0; speed <= 3000; speed += 25) {
    for (const down of [0, 0.05, 0.1, 0.2, 0.4, 0.8]) {
      const { bounces, sink } = skip(speed, down)
      assert.ok(bounces.length < 60, 'it sinks')
      const points = [...bounces, sink]
      for (let i = 2; i < points.length; i++) {
        const a = points[i - 1].s - points[i - 2].s
        const b = points[i].s - points[i - 1].s
        assert.ok(b < a, `${speed} ${down}: hop ${i} ${b} after ${a}`)
      }
      assert.ok(points.every((p, i) => i === 0 || p.t > points[i - 1].t))
    }
  }
})

test('a harder, flatter throw skips more; a steep one sinks at once', () => {
  let last = 0
  for (let speed = 200; speed <= MAX_SPEED; speed += 50) {
    const n = skip(speed, 0.04).bounces.length
    assert.ok(n >= last, `${speed}`)
    last = n
  }
  assert.ok(last >= 5, `a good throw skips a fair few: ${last}`)
  assert.equal(skip(1200, 0.8).bounces.length, 0)
  assert.equal(skip(60, 0).bounces.length, 0)
})

test('a flick up the screen is flat, a flick down it goes straight in', () => {
  assert.ok(fromFlick(0, -900).down < 0.2)
  assert.ok(skip(fromFlick(200, -900).speed, fromFlick(200, -900).down).bounces.length > 2)
  assert.equal(skip(fromFlick(0, 900).speed, fromFlick(0, 900).down).bounces.length, 0)
})
