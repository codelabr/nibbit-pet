// node --test src/pond/river.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { besideLeaf, clearOf, courseOf, D_MAX, LEAVES, leafAt, LOG_LONG, longestGap, radiusAt, river, WALKABLE, WIND_MAX, worstGap } from './river.ts'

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

test('what grows by a leaf stands in the water: past its edge, clear of every other leaf, and off the banks', () => {
  let none = 0
  for (let seed = 1; seed < 300; seed++) {
    const leaves = river({ seed, bank: ALL, pondSteps: 2 })
    const course = courseOf(seed)
    for (const n of [1, 2, 5, 11, 24, 40, 80])
      for (const [wide, tall] of [[0.12, 1.4], [0.1, 0], [0.05, 1.4]]) {
        const at = besideLeaf(leaves, n, { wide, tall, course, half: 3.1 })
        if (!at.length) none += 1
        for (const p of at) {
          assert.ok(Math.hypot(p.x, p.z) >= leaves[n].r + wide, `seed ${seed} leaf ${n}: on the leaf`)
          assert.ok(Math.abs(leaves[n].x + p.x - course(leaves[n].z + p.z)) < 3.1)
          for (const t of [0, 3.3, 7.1]) {
            const l = leafAt(leaves[n], t)
            for (const q of leaves.slice(Math.max(0, n - 3), n + 4)) {
              if (q === leaves[n]) continue
              const o = leafAt(q, t)
              assert.ok(Math.hypot(l.x + p.x - o.x, l.z + p.z - o.z) > q.r * (q.kind === 'log' ? LOG_LONG : 1) + wide, `seed ${seed} leaf ${n}: through leaf ${q.n}`)
            }
          }
        }
      }
  }
  // And there is room for it as good as always.
  assert.ok(none < 5, `${none} of ${299 * 21} with nowhere to stand`)
})

test('a frog that has fallen in comes up in open water, close by', () => {
  let tight = 0
  for (let seed = 1; seed < 400; seed++) {
    const leaves = river({ seed, bank: ALL, pondSteps: 2 })
    for (const n of [1, 6, 15, 30]) {
      const l = leafAt(leaves[n], 2)
      // Just off its edge, on every side of it.
      const a = seed * 2.4
      const from = { x: l.x + (leaves[n].r + 0.03) * Math.cos(a), z: l.z + (leaves[n].r + 0.03) * Math.sin(a) }
      const to = clearOf(from, leaves, 2)
      assert.ok(Math.hypot(to.x - from.x, to.z - from.z) < 1.25)
      const room = Math.min(...leaves.map((q) => Math.hypot(leafAt(q, 2).x - to.x, leafAt(q, 2).z - to.z) - q.r * (q.kind === 'log' ? LOG_LONG : 1)))
      assert.ok(room > 0.15, `seed ${seed} leaf ${n}: ${room}`)
      if (room < 0.4) tight += 1
    }
  }
  assert.ok(tight < 16, `${tight} in a tight place`)
})

test('the same seed, the same river; another seed, another', () => {
  assert.deepEqual(river({ seed: 3, bank: ALL }), river({ seed: 3, bank: ALL }))
  assert.notDeepEqual(river({ seed: 3 }), river({ seed: 4 }))
})
