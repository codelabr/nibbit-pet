// node --test src/pet/wake.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lateBy, ride, waterFlow } from './swell.ts'
import { Wake } from './wake.ts'

const DT = 1 / 60

/** A minute of rings round a plant standing in the corner's water. */
function minute(u: number, jitter: number) {
  const wake = new Wake(jitter)
  const seen: ReturnType<Wake['rings']>[] = []
  for (let t = 0; t < 60; t += DT) {
    wake.step(DT, ride(waterFlow(u, 14, t - lateBy(jitter)).current).x, 0)
    seen.push(wake.rings())
  }
  return seen
}

test('the water round a swaying stem is never the same for long', () => {
  const seen = minute(-96, 0.5).slice(300)
  const spread = seen.filter((r) => r.length > 1).length / seen.length
  assert.ok(spread > 0.9, `a bare rim ${Math.round(100 - spread * 100)}% of the time`)
  assert.ok(seen.every((r) => r.length <= 6))
})

test('the rim stays with the stem, a shed ring stays where it was shed', () => {
  const wake = new Wake(0)
  wake.step(DT, 0, 0)
  for (let x = 0; x < 2.5; x += 0.1) wake.step(DT, x, 0)
  for (let i = 0; i < 10; i += 1) wake.step(DT, 2.6, 0)
  const born = wake.rings()[1].x
  for (let i = 0; i < 20; i += 1) wake.step(DT, 2.6 - i * 0.05, 0)
  const [rim, ring] = wake.rings()
  assert.ok(Math.abs(rim.x - 1.65) < 1e-9)
  assert.equal(ring.x, born)
})

test('a ring only spreads, and comes and goes without a jump', () => {
  const seen = minute(86, 0.2)
  for (let i = 1; i < seen.length; i += 1) {
    for (const ring of seen[i].slice(1)) {
      const was = seen[i - 1].slice(1).find((r) => r.spin === ring.spin)
      if (!was) assert.ok(ring.alpha < 0.1, 'it starts faint')
      else {
        assert.ok(ring.r > was.r)
        assert.ok(Math.abs(ring.alpha - was.alpha) < 0.07)
      }
    }
    for (const was of seen[i - 1].slice(1))
      if (!seen[i].some((r) => r.spin === was.spin)) assert.ok(was.alpha < 0.05, `it goes at ${was.alpha.toFixed(2)}`)
  }
})

test('still water has only the rim, and a shaken plant is not a drum', () => {
  const still = new Wake(0.9)
  for (let i = 0; i < 600; i += 1) still.step(DT, 0, 0)
  assert.equal(still.rings().length, 1)
  const shaken = new Wake(0)
  const spins = new Set<number>()
  for (let i = 0; i < 60; i += 1) {
    shaken.step(DT, 0, 20 * Math.sin(i))
    for (const r of shaken.rings().slice(1)) spins.add(r.spin)
  }
  assert.ok(spins.size >= 2 && spins.size <= 3, `${spins.size} rings in a second`)
})
