// node --test src/pond/log.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { KEEPS, Log } from './log.ts'
import { dice } from './weather.ts'

const W = 1536
const H = 512

test('it is somewhere else every time, and never stays where it is', () => {
  const at = Array.from({ length: 30 }, (_, i) => {
    const log = new Log(dice(i + 1))
    log.step(1 / 60, 0.3, W, H, [])
    const a = log.at(W, H)
    for (let k = 0; k < 60 * 60; k += 1) log.step(1 / 60, 0.3, W, H, [])
    const b = log.at(W, H)
    assert.ok(Math.hypot(b.x - a.x, b.y - a.y) > 10, `${i}: ${Math.hypot(b.x - a.x, b.y - a.y)}`)
    return a.x
  })
  assert.ok(Math.max(...at) - Math.min(...at) > W * 0.5)
})

test('it drifts without a jerk, keeps to the water, goes round things, and comes back', () => {
  const things = [[300, 200, 90], [700, 120, 110], [900, 260, 80], [1200, 170, 86]].map(([x, y, r]) => ({ x, y, r }))
  let gone = 0
  let inside = 0
  let steps = 0
  for (let seed = 1; seed <= 12; seed += 1) {
    const log = new Log(dice(seed * 97))
    let was: { x: number; y: number } | null = null
    for (let k = 0; k < 60 * 900; k += 1) {
      const before = log.away
      log.step(1 / 60, seed % 2 ? 1 : -0.4, W, H, things)
      if (log.away > 0 || before > 0) {
        if (!before) gone += 1
        was = null
        continue
      }
      const p = log.at(W, H)
      assert.ok(p.d > KEEPS[0] - 0.12 && p.d < KEEPS[1] + 0.1, `d ${p.d}`)
      if (was) assert.ok(Math.hypot(p.x - was.x, p.y - was.y) < 0.6)
      was = p
      steps += 1
      if (things.some((o) => Math.hypot(p.x - o.x, (p.y - o.y) / 0.32) < o.r * 0.7)) inside += 1
    }
  }
  assert.ok(gone > 5, `leaves and comes back: ${gone}`)
  assert.ok(inside / steps < 0.02, `in the middle of things ${inside / steps}`)
})

test('a shove sends it off, and the water stops it', () => {
  const log = new Log(dice(5))
  log.place(W, H, [])
  log.shove(9, 0)
  assert.ok(Math.hypot(log.vx, log.vo) <= 1.31)
  for (let k = 0; k < 60 * 12; k += 1) log.step(1 / 60, 0, W, H, [])
  assert.ok(Math.hypot(log.vx, log.vo) < 0.3)
})
