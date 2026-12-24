import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sizeAtAge, stageAt, WILLOW_STAGES, yearsOld } from './age.ts'
import { BANK_AT, BANK_KINDS } from './bankArt.ts'
import { pathX, rightOfPath, steppingStones } from './stepping.ts'

test('a pond is as old as its days, and never younger than new', () => {
  assert.equal(yearsOld('2026-12-23', '2026-12-23'), 0)
  assert.ok(Math.abs(yearsOld('2026-12-23', '2027-12-23') - 1) < 0.01)
  // A frame of the rewind has a time on it; a clock can be put back; a file can hold nonsense.
  assert.ok(yearsOld('2026-12-23', '2026-12-30T18:00:00') > 0)
  assert.equal(yearsOld('2026-12-23', '2026-01-01'), 0)
  assert.equal(yearsOld('', '2026-01-01'), 0)
})

test('everything on the bank is there on the first day, and only ever grows', () => {
  for (const kind of BANK_KINDS) {
    assert.equal(stageAt(kind, 0), 0, kind)
    let [stage, size] = [0, 0]
    for (let y = 0; y <= 12; y += 1 / 52) {
      assert.ok(stageAt(kind, y) >= stage && sizeAtAge(kind, y) >= size, `${kind} at ${y}`)
      ;[stage, size] = [stageAt(kind, y), sizeAtAge(kind, y)]
    }
    assert.equal(stage, kind === 'willow' ? WILLOW_STAGES - 1 : 2, kind)
    assert.ok(size > 0.99 && size <= 1, kind)
  }
  assert.ok(sizeAtAge('willow', 0) < 0.7)
  for (const kind of ['stone', 'bridge', 'pebbles', 'driftwood', 'steppingStones'] as const) assert.equal(sizeAtAge(kind, 0), 1)
})

test('one thing a month grows a stage, for two years', () => {
  const all = (m: number) => BANK_KINDS.reduce((n, k) => n + stageAt(k, (m + 0.5) / 12), 0)
  for (let m = 0; m <= 24; m += 1) assert.equal(all(m), m)
  assert.equal(all(40), 24)
})

test('the path goes from the near bank to the willow in strides, clear of the basket and the rock', () => {
  for (const [width, water] of [[1280, 450], [1536, 600], [1920, 700], [2560, 925], [3440, 925]]) {
    const path = steppingStones(width, water)
    // A stride is a stride on every screen: a bigger one has more stones.
    assert.ok(path.length >= 5 && path.length <= 16, `${path.length}`)
    const gap = (path[0].d - path[1].d) * water
    assert.ok(gap > 32 && gap < 50, `${width}: ${gap}`)
    assert.ok(path[0].d > 0.97 && path[0].x > 250)
    const end = path[path.length - 1]
    // At the foot of the tree's hump, whichever side of it.
    assert.ok(end.d > BANK_AT.willow.y && end.d < 0.58, `${end.d}`)
    assert.ok(Math.abs(end.x - BANK_AT.willow.x * width) < 60, `${width}: ${end.x}`)
    for (let i = 1; i < path.length; i += 1) assert.ok(path[i].d < path[i - 1].d - 0.01)
    // Further off, closer together on the screen.
    assert.ok(path[0].d - path[1].d > path[path.length - 2].d - end.d)
    // And no clump of this year's on it.
    for (const { d } of path) for (const x of [90, width / 2, width - 90]) {
      const at = rightOfPath(x, d, width, 90)
      assert.ok(at > pathX(d, width) + 50 && at <= width - 90 + 1e-6, `${width} ${d} ${x}: ${at}`)
    }
  }
})
