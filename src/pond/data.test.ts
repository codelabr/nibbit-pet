import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clumpsOf, cornerOf, type Pond } from './data.ts'

const pond = (over: Partial<Pond>): Pond => ({
  seed: 1,
  born: '2026-12-23',
  breaks: 3,
  plants: [],
  pods: [],
  clumps: [],
  pouch: { month: '2026-12', seeds: 0, breaks: 3 },
  pendingTet: null,
  heronBack: 0,
  bank: [],
  guests: [],
  ...over,
})

test('a first-day pond, with no clump sown, still has its flowers by the leaf', () => {
  // The pond this was found on: three breaks in, one flower open, December not over.
  const c = cornerOf(
    pond({
      plants: [
        { id: 1, slot: 1, stage: 4, born: '2026-12-23T08:21:09', log: [['2026-12-23T08:21:09', 2], ['2026-12-23T10:32:45', 3], ['2026-12-23T10:32:45', 4]] },
        { id: 2, slot: 0, stage: 3, born: '2026-12-23T10:49:24', log: [['2026-12-23T10:49:24', 1], ['2026-12-23T11:35:49', 3]] },
      ],
    }),
  )
  assert.deepEqual(c.plants.map((p) => [p.slot, p.stage]), [[1, 4], [0, 3]])
  assert.equal(c.plants[0].bloomed, '2026-12-23T10:32:45')
  assert.equal(c.plants[1].bloomed, undefined)
})

test('the leaf keeps its three newest pods, the newest first, and the pond is left as it was', () => {
  const pods = [1, 2, 3, 4, 5].map((id) => ({ id, at: `2026-12-0${id < 4 ? id : 4}T10:00:00`, seeds: 2 }))
  const p = pond({ pods })
  assert.deepEqual(cornerOf(p).pods.map((q) => q.id), [5, 4, 3])
  assert.deepEqual(p.pods.map((q) => q.id), [1, 2, 3, 4, 5])
})

test('only the month going on is still growing, a little with every break and never past whole', () => {
  const nov = { month: '2026-11', seeds: 4, x: 0.2, y: 0.5, shape: 1 }
  const dec = { month: '2026-12', seeds: 0, x: 0.6, y: 0.5, shape: 2 }
  const at = (breaks: number) => clumpsOf(pond({ clumps: [nov, dec], pouch: { month: '2026-12', seeds: 0, breaks } }))
  assert.equal(at(5)[0].grown, undefined)
  let was = 0
  for (let n = 1; n <= 200; n += 1) {
    const g = at(n)[1].grown!
    assert.ok(g > was && g < 1, `${n}: ${g}`)
    was = g
  }
  // The month over, it is whole.
  assert.equal(clumpsOf(pond({ clumps: [dec], pouch: { month: '2027-01', seeds: 0, breaks: 1 } }))[0].grown, undefined)
})
