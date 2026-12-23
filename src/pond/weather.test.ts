import assert from 'node:assert/strict'
import test from 'node:test'
import { daylight, mix, moonPhase, nightness, raining, seasonOf, weatherOf } from './weather.ts'

const at = (y: number, m: number, d: number, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi)

test('the same day is the same sky; another day is another', () => {
  const a = weatherOf(77, at(2027, 6, 10, 9), 'north')
  const b = weatherOf(77, at(2027, 6, 10, 9), 'north')
  assert.deepEqual(a, b)
  const days = Array.from({ length: 120 }, (_, i) => weatherOf(77, at(2027, 1, 1 + i, 3), 'north'))
  const rainy = days.filter((w) => w.rain).length
  assert.ok(rainy > 8 && rainy < 60, `rain on ${rainy} of 120 days`)
  assert.ok(new Set(days.map((w) => w.wind)).size === 3, 'calm, breezy and gusty days')
  for (const w of days) if (w.rain) assert.ok(w.rain.from >= 5 && w.rain.to <= 24 && w.rain.to > w.rain.from)
  assert.ok(days.every((w) => !w.frost || seasonOf(at(2027, 1, 1), 'north') === 'winter'))
})

test('the wind gets up before rain and drops after it', () => {
  for (let i = 0; i < 400; i += 1) {
    const day = at(2027, 7, 1 + (i % 28))
    const w = weatherOf(i, day, 'north')
    if (!w.rain) continue
    const before = weatherOf(i, at(2027, 7, 1 + (i % 28), w.rain.from - 1), 'north')
    assert.equal(before.wind, 'gusty')
    assert.ok(raining(w, at(2027, 7, 1 + (i % 28), w.rain.from)))
    assert.ok(!raining(w, at(2027, 7, 1 + (i % 28), w.rain.to)))
    if (w.rain.to < 23) assert.equal(weatherOf(i, at(2027, 7, 1 + (i % 28), w.rain.to), 'north').wind, 'calm')
    return
  }
  assert.fail('no rainy day in 400 seeds')
})

test('night is night, noon is Paper, and a Night-theme user never gets more than the middle', () => {
  const d = (h: number) => at(2027, 3, 21, h)
  assert.equal(nightness(d(12), 'north', false), 0)
  assert.equal(nightness(d(0), 'north', false), 1)
  const dusk = nightness(at(2027, 3, 21, 18), 'north', false)
  assert.ok(dusk > 0.3 && dusk < 0.7, `dusk ${dusk}`)
  assert.equal(nightness(d(12), 'north', true), 0.5)
  assert.equal(nightness(d(0), 'north', true), 1)
  // Midsummer days are long in the north and short in the south.
  assert.ok(daylight(at(2027, 6, 21), 'north').set > 18.9)
  assert.ok(daylight(at(2027, 6, 21), 'south').set < 17.1)
  assert.equal(seasonOf(at(2027, 7, 1), 'south'), 'winter')
})

test('the moon keeps time: known full and new moons', () => {
  // Full moon 25 Dec 2015 11:11 UTC; new moon 11 Jan 2024 11:57 UTC.
  const full = moonPhase(new Date(Date.UTC(2015, 11, 25, 11, 11)))
  assert.ok(Math.abs(full - 0.5) < 0.03, `full ${full}`)
  const fresh = moonPhase(new Date(Date.UTC(2024, 0, 11, 11, 57)))
  assert.ok(fresh < 0.03 || fresh > 0.97, `new ${fresh}`)
})

test('colours mix', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080')
  assert.equal(mix('#102030', '#102030', 0.7), '#102030')
  assert.equal(mix('oops', '#ffffff', 0.2), 'oops')
})

test('the hemisphere comes from the time zone', async () => {
  const { hemisphereOf } = await import('./weather.ts')
  assert.equal(hemisphereOf('Asia/Ho_Chi_Minh'), 'north')
  assert.equal(hemisphereOf('Australia/Sydney'), 'south')
  assert.equal(hemisphereOf('America/Argentina/Buenos_Aires'), 'south')
  assert.equal(hemisphereOf('America/New_York'), 'north')
  assert.equal(hemisphereOf('Pacific/Auckland'), 'south')
})
