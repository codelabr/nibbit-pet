import assert from 'node:assert/strict'
import test from 'node:test'
import { bounds } from '../pet/ink.ts'
import { BANK_AT, BANK_KINDS, drawBank } from './bankArt.ts'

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
