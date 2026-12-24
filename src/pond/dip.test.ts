import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DIP, DIP_S, dipAt } from './dip.ts'

test('off the leaf, under, and back where it sat, without a jump anywhere', () => {
  let was = dipAt(0)
  assert.deepEqual([was.over, was.up, was.tip, was.face], [0, 0, 0, 0])
  let low = 0
  for (let t = 0; t <= DIP_S + 0.2; t += 1 / 120) {
    const now = dipAt(t)
    for (const k of ['over', 'up', 'tip', 'face'] as const) assert.ok(Math.abs(now[k] - was[k]) < 0.1, `${k} at ${t}: ${was[k]} to ${now[k]}`)
    // In the water only where there is water.
    if (now.up < 0 && now.over < 0.5) assert.fail(`under its leaf at ${t}`)
    low = Math.min(low, now.up)
    was = now
  }
  assert.ok(low < -1.2, 'all of it is gone for a moment')
  assert.deepEqual([was.phase, was.over, was.up, was.tip, was.face].map((n) => n || 0), ['done', 0, 0, 0, 0])
})

test('it looks out with its head only, long enough to be seen', () => {
  const t = DIP.start + DIP.leap + DIP.under + DIP.peep / 2
  assert.equal(dipAt(t).phase, 'peep')
  assert.ok(dipAt(t).up < -0.3 && dipAt(t).up > -0.6)
  assert.ok(DIP.peep > 1)
})
