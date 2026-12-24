import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DIP, DIP_S, dipAt, OUT } from './dip.ts'

test('off the leaf, under, and back where it sat, without a jump anywhere', () => {
  let was = dipAt(0)
  assert.deepEqual([was.over, was.up, was.tip, was.face, was.squash], [0, 0, 0, 0, 0])
  let low = 0
  for (let t = 0; t <= DIP_S + 0.2; t += 1 / 120) {
    const now = dipAt(t)
    for (const k of ['over', 'up', 'tip', 'face', 'squash'] as const)
      assert.ok(Math.abs(now[k] - was[k]) < 0.1, `${k} at ${t}: ${was[k]} to ${now[k]}`)
    // In the water only where there is water.
    if (now.up < 0 && now.over < 0.8) assert.fail(`under its leaf at ${t}`)
    low = Math.min(low, now.up)
    was = now
  }
  assert.ok(low < -1.6, 'all of it is gone for a moment, feet and all')
  assert.deepEqual([was.phase, was.over, was.up, was.tip, was.face].map((n) => n || 0), ['done', 0, 0, 0, 0])
  assert.ok(Math.abs(was.squash) < 0.01)
})

test('it comes up further out than it went in, and stays there until it leaps', () => {
  const up = DIP.start + DIP.leap + DIP.under
  for (let t = up; t < up + DIP.peep + DIP.gather; t += 0.05) assert.equal(dipAt(t).over, OUT)
  assert.ok(OUT > 1.2)
})

test('its eyes come first, then its head, long enough to be seen', () => {
  const at = DIP.start + DIP.leap + DIP.under
  const eyes = dipAt(at + DIP.peep * 0.25)
  const head = dipAt(at + DIP.peep * 0.75)
  assert.equal(eyes.phase, 'peep')
  assert.ok(eyes.up < -0.7 && eyes.up > -0.85)
  assert.ok(head.up < -0.3 && head.up > -0.5)
})

test('it goes in nose down, and comes out nose up and turned to its leaf', () => {
  assert.ok(dipAt(DIP.start + DIP.leap - 0.01).tip > 1)
  const out = dipAt(DIP.start + DIP.leap + DIP.under + DIP.peep + DIP.gather + DIP.climb * 0.2)
  assert.ok(out.tip > 0.6 && out.face === -1)
})
