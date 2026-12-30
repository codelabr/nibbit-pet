import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clumpsOf, cornerOf, ownKey, type Pond } from './data.ts'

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
  guests: [],
  ...over,
})

test('a first-day pond, with no clump sown, has its flowers in the corner', () => {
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

test('what grows by the leaf stands in its month\'s clump, once each, and nowhere else', () => {
  const clump = (month: string, shape: number) => ({ month, seeds: 1, x: 0.5, y: 0.5, shape })
  const plant = (id: number, slot: number, stage: number, born: string) => ({ id, slot, stage, born, log: [[born, stage]] as [string, number][] })
  const p = pond({
    clumps: [clump('2026-12', 2), clump('2027-01', 3), { tet: 2027, seeds: 1, x: 0.1, y: 0.1, shape: 9 }],
    plants: [plant(7, 0, 4, '2026-12-30T10:00:00'), plant(9, 2, 1, '2027-01-02T10:00:00')],
    pods: [{ id: 5, at: '2026-12-29T09:00:00', seeds: 2 }, { id: 8, at: '2027-01-02T09:00:00', seeds: 1 }],
    pouch: { month: '2027-01', seeds: 1, breaks: 3 },
  })
  const [dec, jan, tet] = clumpsOf(p)
  assert.equal(ownKey(dec), 'plant7:4@0 pod5:6@4')
  assert.equal(ownKey(jan), 'plant9:1@2 pod8:6@3')
  assert.equal(tet.own, undefined)
  // A new month with no break in it has no clump yet: the newest one keeps them.
  const [only] = clumpsOf({ ...p, clumps: [clump('2026-12', 2)] })
  assert.equal(only.own?.length, 4)
  // How long the break was is the corner's to know, and it comes along.
  const corner = { ...cornerOf(p), plants: [{ ...cornerOf(p).plants[0], minutes: 8 }] }
  const own = clumpsOf(p, corner)[0].own![0]
  assert.equal(own.kind === 'plant' && own.plant.minutes, 8)
})

test('a pod that has left the corner grows old in its clump, in one place, and in the end is gone', () => {
  const clump = (month: string, shape: number) => ({ month, seeds: 1, x: 0.5, y: 0.5, shape })
  const pods = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, at: `2026-12-${String(i + 1).padStart(2, '0')}T09:00:00`, seeds: 1 }))
  const on = (n: number) => clumpsOf(pond({ clumps: [clump('2026-12', 2)], pods: pods.slice(0, n), pouch: { month: '2026-12', seeds: n, breaks: n * 3 } }))[0].own ?? []
  const of = (n: number, id: number) => on(n).find((o) => o.kind === 'pod' && o.pod.id === id)
  assert.equal(on(3).length, 3)
  for (let n = 1; n <= 20; n += 1) {
    const own = on(n)
    assert.equal(own.length, Math.min(n, 9))
    // No two old ones in one place.
    const old = own.filter((o) => o.stage > 6).map((o) => o.place)
    assert.equal(new Set(old).size, old.length)
  }
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9].map((n) => of(n, 1)?.stage), [6, 7, 7, 8, 9, 9, 9])
  assert.equal(of(10, 1), undefined)
  for (const id of [1, 5, 9]) assert.equal(new Set([1, 2, 3, 4, 5, 6].map((k) => of(id + 2 + k, id)!.place)).size, 1)
  // An old one is still in the month it was picked in.
  const [dec, jan] = clumpsOf(
    pond({
      clumps: [clump('2026-12', 2), clump('2027-01', 3)],
      pods: [...pods.slice(0, 4), ...[1, 2, 3].map((d) => ({ id: 30 + d, at: `2027-01-0${d}T09:00:00`, seeds: 1 }))],
      pouch: { month: '2027-01', seeds: 1, breaks: 3 },
    }),
  )
  assert.deepEqual(dec.own!.map((o) => o.stage), [7, 7, 8, 9])
  assert.deepEqual(jan.own!.map((o) => o.stage), [6, 6, 6])
})
