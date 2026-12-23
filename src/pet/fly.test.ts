// node --test src/pet/fly.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildFly } from './fly.ts'

const BOX = { left: 50, right: 1230, top: 640 }
const FROG = { x: 1100, y: 40 }

/** Seconds until it is gone, and the longest it was drawn without moving at all. */
function visit(fly: ReturnType<typeof buildFly>) {
  let still = 0
  let longest = 0
  let t = 0
  for (; fly.active && t < 60; t += 1 / 60) {
    const { x, y } = fly.root.position
    fly.step(1 / 60, t * 1000)
    still = fly.root.position.x === x && fly.root.position.y === y ? still + 1 / 60 : 0
    longest = Math.max(longest, still)
  }
  return { t, longest }
}

test('a fly nobody eats keeps moving, and leaves by itself', () => {
  const fly = buildFly('#111', '#999')
  for (let i = 0; i < 40; i += 1) {
    fly.enter(BOX, FROG)
    const { t, longest } = visit(fly)
    assert.ok(t < 30, `gone after ${t}s`)
    assert.ok(longest < 0.1, `hung dead still for ${longest}s`)
  }
})

test('a fly on the tongue goes only where the tongue goes', () => {
  const fly = buildFly('#111', '#999')
  fly.enter(BOX, FROG)
  fly.carry(1120, 90)
  fly.step(1 / 60, 0)
  assert.equal(fly.carried, true)
  assert.deepEqual([fly.root.position.x, fly.root.position.y], [1120, 90])
})

test('the fly after one that was eaten flies like any other', () => {
  const fly = buildFly('#111', '#999')
  fly.enter(BOX, FROG)
  fly.carry(1120, 90)
  fly.eaten()
  assert.equal(fly.active, false)

  fly.enter(BOX, FROG)
  assert.equal(fly.carried, false)
  // Not drawn, even for one frame, where the last one was swallowed.
  assert.ok(fly.root.position.x < BOX.left || fly.root.position.x > BOX.right)
  const { t, longest } = visit(fly)
  assert.ok(t < 30, `gone after ${t}s`)
  assert.ok(longest < 0.1, `hung dead still for ${longest}s`)
})
