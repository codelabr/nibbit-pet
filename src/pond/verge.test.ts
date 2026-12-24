// node --test src/pond/verge.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { grassBy, TUFTS } from './verge.ts'

const all = (years: number) => [...Array.from({ length: 10 }, (_, i) => grassBy('stone', i, years)), grassBy('hump', 0, years), ...Array.from({ length: 9 }, (_, i) => grassBy('near', i, years))]
const much = (years: number) => all(years).flat().reduce((a, t) => a + t.size, 0)

test('none on the first day, and more every year, never less', () => {
  assert.equal(all(0).flat().length, 0)
  let was = 0
  for (const y of [0.5, 1, 2, 3, 5, 8, 12]) {
    const now = much(y)
    assert.ok(now > was, `${y}: ${now}`)
    was = now
  }
  assert.ok(all(1).flat().length < all(10).flat().length / 3)
})

test('the same tufts stand in the same places from one day to the next', () => {
  for (let y = 0.3; y < 12; y += 0.31) {
    const [a, b] = [all(y), all(y + 0.31)]
    a.forEach((g, i) => g.forEach((t) => assert.ok(b[i].some((u) => u.x === t.x && u.y === t.y && u.size >= t.size - 1e-9), `${y}`)))
  }
})

test('beside a stone and not on it, and only pictures there are', () => {
  for (let i = 0; i < 12; i += 1)
    for (const t of grassBy('stone', i, 20)) {
      assert.ok(Math.hypot(t.x / 16, (t.y - 3) / 6.4) > 0.98)
      assert.ok(t.variant >= 0 && t.variant < TUFTS)
    }
})
