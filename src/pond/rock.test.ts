// node --test src/pond/rock.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { sizeAt } from './depth.ts'
import { Rock, STILL_SEA } from './rock.ts'
import { Water } from './water.ts'

/** A leaf `off` px beside a click, `d` down the pond: how it goes for four seconds. */
function beside(off: number, d = 0.9, r = 32) {
  const w = new Water()
  w.resize(1511, 500)
  const y = 500 * (1 - d)
  w.drop(700, y, 0.8)
  const k = new Rock()
  const sea = { get moving() { return w.moving }, level: (x: number, at: number) => w.level(x, at) }
  const lift: number[] = []
  const across: number[] = []
  for (let i = 0; i < 240; i += 1) {
    w.step(1 / 60)
    k.step(1 / 60, sea, 700 + off, y, r * sizeAt(d), 0.32, sizeAt(d))
    lift.push(k.lift)
    across.push(k.across)
  }
  return { lift, across, k }
}
const most = (v: number[]) => Math.max(...v.map(Math.abs))
const when = (v: number[]) => v.findIndex((x) => Math.abs(x) > 0.25) / 60

test('a click near a leaf rocks it, when the wave gets there', () => {
  const [near, far] = [beside(60), beside(120)]
  assert.ok(most(near.lift) > 2 && most(near.lift) < 9, `${most(near.lift)} px`)
  assert.ok(most(near.across) > 2, `${most(near.across)} px`)
  assert.ok(most(far.lift) < most(near.lift))
  assert.ok(when(near.lift) > 0.1 && when(far.across) > when(near.across) + 0.3, `${when(near.across)} then ${when(far.across)}`)
  // First the side the wave comes from, and both ways.
  assert.ok(near.across.find((v) => Math.abs(v) > 0.5)! < 0)
  assert.ok(Math.max(...near.lift) > 1 && Math.min(...near.lift) < -0.5)
})

test('further out it is a smaller thing, and all of it comes to rest', () => {
  assert.ok(most(beside(40, 0.4, 32).lift) < most(beside(60).lift))
  const { k } = beside(60)
  for (let i = 0; i < 600; i += 1) k.step(1 / 60, STILL_SEA, 0, 0, 30, 0.32, 1)
  assert.deepEqual([k.lift, k.across, k.along, k.busy], [0, 0, 0, false])
})
