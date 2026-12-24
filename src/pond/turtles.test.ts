// node --test src/pond/turtles.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Kingfisher } from './kingfisher.ts'
import { Buoy, DRAUGHT, LOG_THICK, type Round } from './log.ts'
import { clearOf, steer } from './steer.ts'
import { type Seat, Turtles } from './turtles.ts'
import { dice } from './weather.ts'

const W = 1536
const H = 540
const SEAT: Seat = { x: 500, y: 240, lean: 0.05, s: 0.9, side: { x: 440, y: 212 }, water: 212 }
const ROUND: Round[] = [{ x: 300, y: 200, r: 60 }, { x: 760, y: 260, r: 55 }, { x: 1000, y: 160, r: 70 }]

test('a log lies a third under water, and deeper with a turtle on it, that end lowest', () => {
  const b = new Buoy()
  const still = b.deep
  assert.ok(Math.abs(still / LOG_THICK - 1 / 3) < 0.01)
  b.bear(1, -13)
  let deepest = 0
  for (let i = 0; i < 60 * 8; i += 1) {
    b.step(1 / 60)
    deepest = Math.max(deepest, b.deep)
  }
  assert.ok(Math.abs(b.deep / LOG_THICK - DRAUGHT.laden) < 0.01 && b.deep - still > 4)
  assert.ok(b.tip > 0.03, 'its left end is down')
  assert.ok(deepest > b.deep + 0.5, 'it bobs')
  b.bear(0, -13)
  for (let i = 0; i < 60 * 8; i += 1) b.step(1 / 60)
  assert.ok(Math.abs(b.deep - still) < 0.1 && Math.abs(b.tip) < 0.002)
})

test('one turtle on the log and never two; they take turns, and nobody jumps', () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    const t = new Turtles(dice(seed * 71))
    t.set([4, 9, 15], W, H, ROUND)
    assert.equal(t.all.filter((o) => o.on === 'log').length, 1)
    t.step(1 / 60, SEAT, W, H, ROUND)
    const been = new Set<number>()
    let bare = 0
    let hidden = 0
    for (let i = 0; i < 60 * 900; i += 1) {
      const was = t.all.map((o) => [o.x, o.y])
      t.step(1 / 60, SEAT, W, H, ROUND)
      assert.ok(t.all.filter((o) => o.on !== 'swim').length <= 1, 'two on the log')
      for (const [k, o] of t.all.entries()) {
        assert.ok(Math.hypot(o.x - was[k][0], o.y - was[k][1]) < 4, `${o.on} jumped`)
        if (o.on === 'log') been.add(o.id)
        if (o.on === 'swim' && clearOf(o.x, o.y, ROUND) < 0) hidden += 1
      }
      if (t.weight < 0.01) bare += 1
    }
    assert.equal(been.size, 3, 'they all had it')
    assert.ok(bare > 60 * 60 && bare < 60 * 600, `bare for ${bare / 60} s`)
    assert.ok(hidden < 60 * 5, `${hidden / 60} s in the lotus`)
  }
})

test('a turtle by itself has the log to itself, and gets off when it is bothered', () => {
  const t = new Turtles(dice(3))
  t.set([7], W, H, [])
  assert.equal(t.weight, 1)
  assert.equal(t.off(7), true)
  for (let i = 0; i < 120; i += 1) t.step(1 / 60, SEAT, W, H, [])
  assert.ok(t.all[0].swim > 0.9, 'in the water')
  assert.equal(t.off(7), false)
  let t0 = 0
  for (; t.all[0].on !== 'log' && t0 < 240; t0 += 1 / 60) t.step(1 / 60, SEAT, W, H, [])
  assert.ok(t0 < 240, 'it came back')
})

test('a kingfisher that is not on its perch is flying', () => {
  for (let seed = 1; seed <= 20; seed += 1) {
    const k = new Kingfisher(dice(seed * 13))
    const perch = { x: 1160 + seed, y: 400, d: 0.3 }
    k.sit(perch)
    let [sat, flown, trips] = [0, 0, 0]
    for (let i = 0; i < 60 * 600; i += 1) {
      const [x, y, was] = [k.x, k.y, k.flying]
      if (i % 9001 === 9000) k.off(1, W, H, true)
      k.step(1 / 60, perch, W, H)
      const speed = Math.hypot(k.x - x, k.y - y) * 60
      if (k.flying) {
        flown += 1
        if (was) assert.ok(speed > 25, `seed ${seed}: hanging in the air at ${speed.toFixed(0)} px/s`)
        assert.ok(k.x > -60 && k.x < W + 60 && k.y > 0 && k.y < H + 200, `${k.x}, ${k.y}: out of the pond`)
      } else {
        sat += 1
        assert.deepEqual([k.x, k.y], [perch.x, perch.y])
        if (was) {
          trips += 1
          assert.ok(speed < 60 * 8, 'it was put there')
        }
      }
    }
    assert.ok(trips > 8, `${trips} times out and back`)
    assert.ok(sat > flown, 'mostly it sits')
  }
})

test('the way round is round, and out of what one is in', () => {
  const o: Round[] = [{ x: 0, y: 0, r: 50 }]
  // Straight at it from the left: past it, and never in it.
  let [x, y] = [-300, 1]
  for (let i = 0; i < 60 * 30 && x < 200; i += 1) {
    const far = Math.hypot(400 - x, -y)
    const [vx, vy] = steer(x, y, ((400 - x) / far) * 40, (-y / far) * 40, 20, o)
    x += vx / 60
    y += vy / 60
    assert.ok(clearOf(x, y, o) > 14, `${clearOf(x, y, o)}`)
  }
  assert.ok(x >= 200, `stuck at ${x}, ${y}`)
  const [, up] = steer(0, 10, 0, 0, 20, o)
  assert.ok(up > 0)
})
