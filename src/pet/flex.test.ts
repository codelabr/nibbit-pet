// node --test src/pet/flex.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from './flex.ts'
import { FLAT, floatOn, riseAt } from './swell.ts'

const R = 86
const DT = 1 / 60
const ROUND = Array.from({ length: 48 }, (_, i) => (i / 48) * Math.PI * 2)
const rim = (f: Flex) => ROUND.map((a) => f.at(R * Math.cos(a), R * Math.sin(a)))
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length

test('the middle stays where the frog stands', () => {
  const f = new Flex(R, false)
  f.hit(1)
  for (let t = 0; t < 5; t += DT) {
    f.step(DT, t, floatOn(R, t), -3.4, -20)
    assert.equal(f.at(0, 0), 0)
    assert.ok(Math.abs(f.at(4, 0)) < 0.5)
  }
})

test('the rim lies on the water better than a board would', () => {
  const f = new Flex(R, false)
  let soft = 0
  let board = 0
  for (let t = 0; t < 60; t += 0.1) {
    const p = floatOn(R, t)
    f.step(0.1, t, p, 0, 0)
    for (const a of ROUND) {
      const u = R * Math.cos(a)
      const v = R * Math.sin(a)
      const plane = p.bob + p.roll * u + p.pitch * v
      // The rim's own unevenness, which is not the water's doing.
      const own = 1.3 * Math.sin(3 * a + 0.7 + 0.5 * Math.sin(t * 0.5)) + 0.5 * Math.sin(5 * a - 1.1 + 0.5 * Math.sin(t * 0.37 + 1))
      soft += (plane + f.at(u, v) - own - riseAt(u, v, t)) ** 2
      board += (plane - riseAt(u, v, t)) ** 2
    }
  }
  assert.ok(soft < 0.05 * board, `${(soft / board).toFixed(3)} of a board's gap`)
})

test('it dishes under the frog: the rim stays up', () => {
  const f = new Flex(R, true)
  f.step(DT, 0, FLAT, 0, 0)
  const bare = mean(rim(f))
  f.step(DT, 0, FLAT, -3.4, 0)
  const lifted = mean(rim(f)) - bare
  assert.ok(lifted > 2.5 && lifted < 3.4, `${lifted.toFixed(1)}px`)
})

test('a landing runs out through it and dies', () => {
  const f = new Flex(R, false)
  const bare = new Flex(R, false)
  f.hit(1)
  const heights: number[] = []
  for (let t = 0; t < 3; t += DT) {
    for (const x of [f, bare]) x.step(DT, t, floatOn(R, t), 0, 0)
    heights.push(f.at(R, 0) - bare.at(R, 0))
  }
  assert.ok(Math.max(...heights.map(Math.abs)) > 1.5)
  assert.ok(Math.abs(heights[4]) < 0.01, 'the rim is not there yet')
  assert.ok(heights.slice(120).every((h) => Math.abs(h) < 0.05))
  for (let i = 1; i < heights.length; i += 1) assert.ok(Math.abs(heights[i] - heights[i - 1]) < 0.8, 'no jump')
})

test('it never bends far enough to stop being a leaf, and calm is still', () => {
  const f = new Flex(R, false)
  let most = 0
  for (let t = 0; t < 120; t += 0.05) {
    if (Math.abs(t % 10) < 0.03) f.hit(1)
    f.step(0.05, t, floatOn(R, t), -3.4, 0)
    most = Math.max(most, ...rim(f).map(Math.abs))
  }
  assert.ok(most > 3 && most < 11, `${most.toFixed(1)}px`)
  const calm = new Flex(R, true)
  calm.hit(1)
  calm.step(DT, 1, FLAT, 0, 0)
  const a = rim(calm)
  calm.step(DT, 9, FLAT, 0, 0)
  assert.deepEqual(rim(calm), a)
})
