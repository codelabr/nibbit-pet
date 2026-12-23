import assert from 'node:assert/strict'
import test from 'node:test'
import { bounds } from './ink.ts'
import { BRANCH_Y, createBlossom, drawBranch, drawEnvelope, drawPetal } from './blossom.ts'
import { lotusPaints } from './lotus.ts'

const grey = '#888888'
const paints = () =>
  lotusPaints({ skin: grey, belly: grey, line: grey, eye: grey, pupil: grey, spot: grey, puff: grey, shadow: grey, pad: grey, padVein: grey, water: grey })

test('the branch, the petal and the envelope are drawn where cast.py draws them', () => {
  const b = bounds(drawBranch().marks)
  // Wood from (-66,-50) to (48,-6) and flowers past both ends: the base is the left edge.
  assert.ok(b.x0 > -72 && b.x0 < -60, `branch left ${b.x0}`)
  assert.ok(b.x1 > 50 && b.x1 < 60, `branch right ${b.x1}`)
  assert.ok(b.y0 > -70 && b.y1 < 16, `branch height ${b.y0}..${b.y1}`)
  for (const opened of [false, true]) {
    const e = bounds(drawEnvelope(opened).marks)
    assert.ok(e.x0 > -14 && e.x1 < 14, `envelope width ${e.x0}..${e.x1}`)
    assert.ok(e.y1 < 18 && e.y0 > (opened ? -32 : -18), `envelope height ${e.y0}..${e.y1}`)
  }
  assert.ok(drawPetal().marks.length >= 2)
})

test('a petal leaves the branch now and then, drifts with the wind, and is gone on the ground', () => {
  const blossom = createBlossom(paints(), false)
  const petals = () => blossom.root.children.length - 1
  const step = (seconds: number, wind = 0.01) => {
    for (let t = 0; t < seconds; t += 1 / 30) blossom.step(1 / 30, wind)
  }
  step(10)
  assert.equal(petals(), 0, 'nothing happens while it is not shown')
  blossom.setShown(true)
  step(7)
  assert.equal(petals(), 1, 'the first petal comes after a few seconds')
  const petal = blossom.root.children[1]
  const x0 = petal.position.x
  assert.ok(petal.position.y < BRANCH_Y + 20 && petal.position.y > 0)
  step(2)
  assert.ok(petal.position.x > x0, 'a breeze to the right carries it right')
  step(14)
  assert.equal(petals(), 0, 'on the ground a moment, then gone')
  // The first fell at 6 s and the next waits 30 to 90 s after it, so at 35 s
  // there is still none. (Checked at 48 s this failed one run in five.)
  step(12)
  assert.equal(petals(), 0, 'and not another for half a minute')
  blossom.setShown(false)
  assert.equal(blossom.root.visible, false)
  blossom.dispose()
})

test('calm: the branch is there and holds still, and lets nothing fall', () => {
  const blossom = createBlossom(paints(), true)
  blossom.setShown(true)
  for (let t = 0; t < 60; t += 1 / 30) blossom.step(1 / 30, 0.02)
  assert.equal(blossom.root.children.length, 1)
  assert.equal(blossom.root.children[0].rotation.z, 0)
  blossom.dispose()
})
