import assert from 'node:assert/strict'
import test from 'node:test'
import { bounds } from '../pet/ink.ts'
import { BANK_AT, BANK_KINDS, drawBank, perchOn } from './bankArt.ts'
import { willowStrands } from './willowArt.ts'

test('all twelve things on the bank draw, about the size Appendix A draws them, standing on the water', () => {
  assert.equal(BANK_KINDS.length, 12)
  for (const kind of BANK_KINDS) {
    for (const stage of [0, 1, 2]) {
      const d = drawBank(kind, stage)
      assert.ok(d.marks.length >= 3, `${kind} ${stage}: ${d.marks.length} marks`)
      const b = bounds(d.marks)
      assert.ok(b.x0 > -66 && b.x1 < 66, `${kind}: ${b.x0}..${b.x1}`)
      assert.ok(b.y0 > -110 && b.y1 < 26, `${kind}: ${b.y0}..${b.y1}`)
    }
  }
})

test('a stage thickens what grows, and leaves the rest as it was', () => {
  for (const kind of ['reeds', 'cattail', 'fern', 'bamboo', 'pebbles', 'duckweed', 'steppingStones', 'willow'] as const) {
    assert.ok(drawBank(kind, 2).marks.length > drawBank(kind, 0).marks.length, kind)
  }
  assert.equal(drawBank('bridge', 2).marks.length, drawBank('bridge', 0).marks.length)
})

test('the bank keeps clear of the frog: nothing stands in the bottom-right corner', () => {
  for (const kind of BANK_KINDS) {
    const at = BANK_AT[kind]
    assert.ok(!(at.x > 0.8 && at.y > 0.7), kind)
  }
})

test('what grows on land stands on earth, and the earth does not sway', () => {
  for (const kind of ['willow', 'fern', 'bamboo'] as const) {
    const d = drawBank(kind, 2, false)
    const ground = d.marks.find((m) => m.part === 'base')!
    const b = bounds([ground])
    assert.ok(b.x1 - b.x0 > 60 && b.y1 >= 4 && b.y0 < 0, `${kind}: ${b.x0}..${b.x1}, ${b.y0}..${b.y1}`)
    assert.ok(d.marks.some((m) => m.part === 'stem'), `${kind} has something that sways`)
  }
})

test('the willow hangs down: every strand from a bough, none into the water, a stage only adding', () => {
  const at = (n: number) => new Set(willowStrands(n).map((q) => `${q.x.toFixed(2)} ${q.len.toFixed(2)}`))
  for (const n of [0, 1]) for (const q of at(n)) assert.ok(at(n + 1).has(q))
  assert.ok(willowStrands(2).length > willowStrands(0).length)
  for (const q of willowStrands(2)) {
    assert.ok(q.y < -50 && q.len > 25, `${q.x}: from ${q.y}, ${q.len} long`)
    assert.ok(q.y + q.len < 4, `${q.x}: down to ${q.y + q.len}`)
  }
  for (const i of [0, 1, 2]) assert.ok(perchOn('willow', i)[1] < -70)
})
