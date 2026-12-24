import assert from 'node:assert/strict'
import { test } from 'node:test'
import { places, treesAt } from './grove.ts'

const SEEDS = [1, 77, 4211, 90210, 31337]

test('the same pond has the same trees, whenever it is looked back at', () => {
  assert.deepEqual(treesAt(places(9, 1511), 3), treesAt(places(9, 1511), 3))
  assert.notDeepEqual(treesAt(places(9, 1511), 3), treesAt(places(10, 1511), 3))
})

test('a tree only grows, taller and thicker, until it is cut down', () => {
  for (const seed of SEEDS)
    for (const p of places(seed, 1511)) {
      let last = { tall: 0, lush: 0 }
      for (let y = Math.max(0, p.planted); y < Math.min(p.felled, 20); y += 0.25) {
        const [t] = treesAt([p], y)
        assert.ok(t.tall >= last.tall && t.lush >= last.lush && t.tall <= p.tall && t.lush < 1)
        last = t
      }
      if (p.felled < 30) {
        assert.deepEqual(treesAt([p], p.felled + 0.1).map((t) => t.kind), ['stump'])
        const later = treesAt([p], p.again + 0.1)
        assert.equal(later.length, 2)
        assert.ok(later[1].tall < last.tall * 0.5, 'the next one is young')
      }
    }
})

test('over the years there are more of them and more leaves, though some go', () => {
  for (const seed of SEEDS) {
    const all = places(seed, 1511)
    const green = (y: number) => treesAt(all, y).reduce((n, t) => n + t.tall ** 2 * t.lush, 0)
    assert.ok(treesAt(all, 0).length > 25, 'a bank with trees on it from the first day')
    let was = green(0)
    for (const y of [2, 5, 10]) {
      assert.ok(green(y) > was * 1.1, `${seed}, ${y} years: ${was} to ${green(y)}`)
      was = green(y)
    }
    const cut = all.filter((p) => p.felled < 10).length
    assert.ok(cut >= 2 && cut < all.length * 0.3, `${cut} of ${all.length}`)
  }
})
