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

test('it is never in anything: not a stone, a clump, or a boat that comes at it', () => {
  // As the pond has them: the path, the hump, clumps far and near, the frog's leaf.
  const path = Array.from({ length: 10 }, (_, i) => ({ x: 272 - 12 * i, y: 12 + 20 * i, r: 33 - 1.4 * i }))
  const things = [...path, { x: 120, y: 256, r: 105 }, { x: 420, y: 150, r: 82 }, { x: 640, y: 230, r: 66 }, { x: 760, y: 90, r: 104 }, { x: 980, y: 210, r: 70 }, { x: 1080, y: 110, r: 90 }, { x: 1330, y: 60, r: 96 }, { x: 1250, y: 260, r: 40 }]
  let knocks = 0
  let deepest = 0
  let leaned = 0
  let steps = 0
  for (let seed = 1; seed <= 10; seed += 1) {
    const log = new Log(dice(seed * 41))
    const boat = { x: -100, y: 170, r: 90 }
    const all = [...things, boat]
    log.place(W, H, all)
    let was = log.at(W, H)
    let turned = log.yaw
    let here = 0
    for (let k = 0; k < 60 * 600; k += 1) {
      // It rows by, slowly, there and back.
      boat.x = W / 2 + (W / 2 + 120) * Math.sin(k / 60 / 95 + seed)
      if (k % 1500 === 0) log.shove(0.5 * Math.cos(k + seed), 0.5 * Math.sin(k + seed), 0.6)
      log.step(1 / 60, seed % 2 ? 0.8 : -0.8, W, H, all, () => (knocks += 1))
      const p = log.at(W, H)
      if (log.away > 0) {
        here = 0
        continue
      }
      here += 1
      if (here > 1) {
        assert.ok(Math.hypot(p.x - was.x, p.y - was.y) < 3, `a jump ${Math.hypot(p.x - was.x, p.y - was.y)}`)
        assert.ok(Math.abs(log.yaw - turned) < 0.02, `a twist ${log.yaw - turned}`)
      }
      was = p
      turned = log.yaw
      if (p.x < 0 || p.x > W || here < 240) continue
      steps += 1
      const lack = -log.clear(W, H, all)
      deepest = Math.max(deepest, lack)
      if (lack > 4) leaned += 1
    }
  }
  assert.ok(knocks > 4, `${knocks} knocks`)
  assert.ok(leaned / steps < 0.01, `in something ${((100 * leaned) / steps).toFixed(2)} % of the time, ${deepest.toFixed(1)} px at most`)
})
