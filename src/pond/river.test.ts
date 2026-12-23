// node --test src/pond/river.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { D_MAX, LEAVES, leafAt, longestGap, radiusAt, river, WALKABLE, WIND_MAX, worstGap } from './river.ts'

const ALL = ['waterLily', 'driftwood', 'steppingStones', 'reeds', 'willow']

test('10,000 rivers: every gap can be crossed, even into the strongest headwind', () => {
  const room = WALKABLE * D_MAX * (1 - WIND_MAX)
  for (let seed = 1; seed <= 10_000; seed++) {
    const leaves = river({ seed, bank: seed % 3 ? ALL : [], calm: seed % 7 === 0 })
    assert.equal(leaves.length, LEAVES)
    for (let i = 1; i < leaves.length; i++) {
      const gap = worstGap(leaves[i - 1], leaves[i])
      assert.ok(gap <= room + 1e-9, `seed ${seed} leaf ${i}: ${gap.toFixed(3)} > ${room.toFixed(3)}`)
      assert.ok(leaves[i].z > leaves[i - 1].z, `seed ${seed} leaf ${i} goes away from you`)
    }
  }
})

test('and the sway never takes a leaf further than the rule allowed for', () => {
  const leaves = river({ seed: 42, bank: ALL })
  for (let i = 1; i < leaves.length; i++) {
    let worst = 0
    for (let t = 0; t < 60; t += 0.05) {
      const a = leafAt(leaves[i - 1], t)
      const b = leafAt(leaves[i], t)
      worst = Math.max(worst, Math.hypot(b.x - a.x, b.z - a.z))
    }
    assert.ok(worst <= longestGap() + 1e-9, `leaf ${i}: ${worst}`)
  }
})

test('only what the bank has floats on the river', () => {
  const kinds = (bank: string[]) => new Set(river({ seed: 9, bank }).map((l) => l.kind))
  assert.deepEqual([...kinds([])], ['pad'])
  assert.deepEqual([...kinds(['reeds', 'willow', 'bamboo'])], ['pad'])
  assert.ok(!kinds(['waterLily']).has('log'))
  assert.ok(!kinds(['waterLily']).has('stone'))
  const lily = river({ seed: 9, bank: ['waterLily'] })
  assert.ok(lily.some((l) => l.kind === 'bounce'))
})

test('a newcomer with only lotus leaves still has sixty leaves and more', () => {
  const leaves = river({ seed: 5 })
  assert.ok(leaves.length >= 60)
  assert.ok(leaves.every((l) => l.kind === 'pad'))
})

test('the first leaves are wide and near; they narrow by leaf 25', () => {
  assert.equal(radiusAt(1), radiusAt(10))
  assert.ok(Math.abs(radiusAt(25) / radiusAt(1) - 0.55) < 1e-9)
  assert.equal(radiusAt(40), radiusAt(25))
  const leaves = river({ seed: 77 })
  const early = leaves.slice(1, 10).map((l, i) => Math.hypot(l.x - leaves[i].x, l.z - leaves[i].z))
  assert.ok(Math.max(...early) <= 1.8 + 1e-9)
})

test('no special leaf in the pond, at the river mouth or twice in a row', () => {
  for (let seed = 1; seed < 500; seed++) {
    const leaves = river({ seed, bank: ALL, pondSteps: 3 })
    for (const l of leaves.slice(0, 5)) assert.equal(l.kind, 'pad', `seed ${seed} leaf ${l.n}`)
    for (let i = 1; i < leaves.length; i++)
      assert.ok(leaves[i].kind === 'pad' || leaves[i - 1].kind === 'pad', `seed ${seed} leaf ${i}`)
    assert.ok(leaves.slice(0, 4).every((l) => l.pond) && !leaves[4].pond)
  }
})

test('the same seed, the same river; another seed, another', () => {
  assert.deepEqual(river({ seed: 3, bank: ALL }), river({ seed: 3, bank: ALL }))
  assert.notDeepEqual(river({ seed: 3 }), river({ seed: 4 }))
})
