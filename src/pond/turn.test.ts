import assert from 'node:assert/strict'
import { test } from 'node:test'
import { REST, Turn, TURN_S } from './turn.ts'

test('the turn starts at the pond and ends in the canal, and never jumps', () => {
  const turn = new Turn()
  assert.deepEqual([turn.pan, turn.ride, Math.round(turn.back)], [0, 0, REST.back])
  turn.go(1)
  let last = [turn.pan, turn.ride, turn.back / REST.back]
  let speed = [0, 0, 0]
  let s = 0
  while (turn.moving) {
    turn.step(1 / 60)
    s += 1 / 60
    const now = [turn.pan, turn.ride, turn.back / REST.back]
    const v = now.map((x, i) => x - last[i])
    v.forEach((x, i) => {
      assert.ok(Math.abs(x) < 0.04, `part ${i} moves ${x} in one frame at ${s}`)
      assert.ok(Math.abs(x - speed[i]) < 0.004, `part ${i} jerks at ${s}`)
      assert.ok(i === 2 ? x <= 1e-9 : x >= -1e-9)
    })
    last = now
    speed = v
  }
  assert.ok(Math.abs(s - TURN_S) < 0.1)
  assert.deepEqual([turn.pan, turn.ride, turn.back], [1, 1, 0])
})

test('turned back half way, it goes back from where it is', () => {
  const turn = new Turn()
  turn.go(1)
  for (let i = 0; i < 100; i += 1) turn.step(1 / 60)
  const at = turn.pan
  turn.go(0)
  turn.step(1 / 60)
  assert.ok(Math.abs(turn.pan - at) < 0.04)
})

test('with reduced motion nothing travels: it is one place or the other, changed unseen', () => {
  const turn = new Turn(true)
  turn.go(1)
  let veiled = 0
  while (turn.moving) {
    const was = turn.pan
    turn.step(1 / 60)
    veiled = Math.max(veiled, turn.veil)
    if (turn.pan !== was) assert.ok(turn.veil > 0.9)
    assert.ok(turn.pan === 0 || turn.pan === 1)
  }
  assert.ok(veiled > 0.9)
})
