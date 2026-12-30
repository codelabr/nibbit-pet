// node --test src/pet/corner.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyStep, type Corner, CORNER_PODS, EMPTY, POD_AT, podAt, PULL, pullAt, SLOT_AT } from './corner.ts'
const PAD_R = 86 // pad.ts; that module needs three

test('a break plays out on the corner the way Rust did it', () => {
  let c: Corner = EMPTY
  c = applyStep(c, { step: 'sprout', plant: 1, slot: 0, stage: 2 }, '2027-03-01T00:00:00')
  c = applyStep(c, { step: 'grow', plant: 1, to: 3 }, '2027-03-01T09:00:00')
  c = applyStep(c, { step: 'grow', plant: 1, to: 4 }, '2027-03-01T11:00:00')
  assert.equal(c.plants[0].stage, 4)
  assert.equal(c.plants[0].bloomed, '2027-03-01T11:00:00')
  c = applyStep(c, { step: 'sprout', plant: 2, slot: 1, stage: 1 }, '2027-03-01T12:00:00')
  assert.equal(c.plants.length, 2)
  c = applyStep(c, { step: 'harvest', plant: 1, pod: 3, seeds: 2 }, '2027-03-02T09:00:00')
  assert.deepEqual(c.plants.map((p) => p.id), [2])
  assert.deepEqual(c.pods, [{ id: 3, at: '2027-03-02T09:00:00', seeds: 2 }])
  // The fourth pod goes to the pouch.
  for (let i = 0; i < 4; i += 1) {
    c = applyStep(c, { step: 'sprout', plant: 10 + i, slot: 2, stage: 4 }, 't')
    c = applyStep(c, { step: 'harvest', plant: 10 + i, pod: 20 + i, seeds: 1 }, `t${i}`)
  }
  assert.equal(c.pods.length, CORNER_PODS)
  assert.deepEqual(c.pods.map((p) => p.id), [23, 22, 21])
  // Nothing it was given is changed in place.
  assert.equal(EMPTY.plants.length, 0)
})

test('three places around the leaf, none over the frog in the middle', () => {
  assert.equal(SLOT_AT.length, 3)
  for (const s of SLOT_AT) {
    // Off the leaf: a plant growing through a lily pad is not a plant.
    assert.ok(Math.hypot(s.u, s.v) > PAD_R, JSON.stringify(s))
    // Not straight behind the frog (it is about 36px either side of the middle).
    assert.ok(Math.abs(s.u) > 30 || s.v < 0, JSON.stringify(s))
  }
  // Left, behind, right.
  assert.ok(SLOT_AT[0].u < SLOT_AT[1].u && SLOT_AT[1].u < SLOT_AT[2].u)
  // The right place stays clear of the right wall: the leaf is 112px in.
  assert.ok(SLOT_AT[2].u < 112 - 20)
  for (const p of POD_AT) assert.ok(Math.hypot(p.u, p.v) > PAD_R - 6, JSON.stringify(p))
})

test('a place is kept at the head of the row for a pod still in the hand', () => {
  assert.deepEqual([0, 1, 2].map((i) => podAt(i, false)), [...POD_AT])
  assert.deepEqual([0, 1].map((i) => podAt(i, true)), [POD_AT[1], POD_AT[2]])
  // Never past the end of the row.
  assert.equal(podAt(2, true), POD_AT[2])
})

test('the oldest pod comes up out of the mud and goes to the pouch, and nothing jumps', () => {
  const start = pullAt(0)
  assert.ok(Math.abs(start.rise) < 1e-9 && start.hand === 0 && start.pouch === 0 && start.size === 1)
  // It is loose before it leaves, and in the hand before it goes in the pouch.
  assert.equal(pullAt(PULL.loose).hand, 0)
  assert.equal(pullAt(PULL.hand).hand, 1)
  assert.equal(pullAt(PULL.hold).pouch, 0)
  const end = pullAt(PULL.end)
  assert.ok(end.pouch === 1 && end.size < 0.2)
  for (let t = 0; t < PULL.end; t += 1 / 60) {
    const [a, b] = [pullAt(t), pullAt(t + 1 / 60)]
    assert.ok(b.rise > -1 && Math.abs(b.rise - a.rise) < 1.2 && b.hand - a.hand < 0.1 && b.pouch - a.pouch < 0.08, `${t}`)
  }
})
