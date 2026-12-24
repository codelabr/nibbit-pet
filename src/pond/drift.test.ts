// node --test src/pond/drift.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sizeAt } from './depth.ts'
import { Drift, PATH } from './drift.ts'
import { SLANT } from './hand.ts'
import type { Round } from './log.ts'
import { clearOf } from './steer.ts'
import { dice } from './weather.ts'

const [W, H] = [1536, 540]
const RX = 86 * 0.62
const MOUTH = { x: 0.88 * W, y: H - 8 }

/** Clumps thrown over the right of the pond, some of them right on the way. */
function pond(seed: number, many: number): Round[] {
  const r = dice(seed * 977)
  return Array.from({ length: many }, () => {
    const d = 0.12 + 0.8 * r()
    return { x: W * (0.7 + 0.28 * r()), y: H * (1 - d), r: 70 * sizeAt(d) }
  })
}
const between = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, (a.y - b.y) / SLANT)

test('they come out between the clumps, through none of them and not through each other', () => {
  let touched = 0
  for (let seed = 1; seed <= 30; seed += 1) {
    const round = pond(seed, 9)
    const d = new Drift(RX)
    d.layout(W, H, MOUTH, round)
    let t = 0
    let fast = 0
    for (; t < 60 && !d.all.every((f) => f.on === 'there'); t += 1 / 60) {
      const was = d.all.map((f) => ({ x: f.x, y: f.y, on: f.on }))
      d.step(1 / 60, true, round, (_f, x, y, hard) => {
        touched += 1
        assert.ok(Number.isFinite(x + y) && hard > 0)
      })
      for (const [i, f] of d.all.entries()) {
        if (f.on === 'in' || was[i].on === 'in') continue
        fast = Math.max(fast, between(f, was[i]) * 60)
        if (f.show < 1) continue
        assert.ok(clearOf(f.x, f.y, round) - f.r > -5, `seed ${seed}: leaf ${i} is ${(f.r - clearOf(f.x, f.y, round)).toFixed(1)} px into something at ${t.toFixed(1)} s`)
        for (const g of d.all.slice(i + 1)) if (g.on !== 'in' && g.show === 1) assert.ok(between(f, g) - f.r - g.r > -2, `seed ${seed}: two leaves in one place`)
      }
    }
    assert.ok(t < 45, `seed ${seed}: ${d.all.map((f) => f.on)} after ${t.toFixed(0)} s`)
    assert.ok(t > 9, `all there in ${t.toFixed(1)} s`)
    assert.ok(fast < 190, `${fast.toFixed(0)} px/s`)
  }
  assert.ok(touched > 5, `${touched} knocks`)
})

test('one that lies there is pushed aside by what comes by, and goes back after', () => {
  const d = new Drift(RX)
  d.layout(W, H, MOUTH, [])
  d.set(true, [])
  const f = d.all[3]
  const home = { ...f.home }
  assert.ok(between(home, { x: W * PATH[3][0], y: H * (1 - PATH[3][1]) }) < 1)
  const log = { x: home.x - 200, y: home.y + 4, r: 45 }
  let aside = 0
  for (let t = 0; t < 40; t += 1 / 60) {
    log.x += 12 / 60
    d.step(1 / 60, true, [log])
    aside = Math.max(aside, between(f, home))
    assert.ok(clearOf(f.x, f.y, [log]) - f.r > -4)
  }
  assert.ok(aside > 20, `${aside}`)
  for (let t = 0; t < 40; t += 1 / 60) d.step(1 / 60, true, [])
  assert.ok(between(f, f.home) < 6)
})

test('with no game left they go back into the reeds, every one, and may be called out again', () => {
  const round = pond(4, 8)
  const d = new Drift(RX)
  d.layout(W, H, MOUTH, round)
  d.set(true, round)
  let t = 0
  for (; t < 60 && !d.all.every((f) => f.on === 'in'); t += 1 / 60) d.step(1 / 60, false, round)
  assert.ok(t < 45, `${d.all.map((f) => f.on)}`)
  for (let i = 0; i < 60 * 6; i += 1) d.step(1 / 60, true, round)
  for (t = 0; t < 60 && !d.all.every((f) => f.on === 'in'); t += 1 / 60) d.step(1 / 60, false, round)
  assert.ok(t < 45, 'turned back half way')
})
