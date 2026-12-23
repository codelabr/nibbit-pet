import assert from 'node:assert/strict'
import test from 'node:test'
import { sizeAt } from './depth.ts'
import { clearOfLeaf, bandAt, MIN_BAND, placeIn, tiers } from './tiers.ts'

// 1366x768 with the horizon at 30%: the water is the rest.
const WATER = 768 * 0.7

const years = (n: number, now = 2030) => Array.from({ length: n }, (_, i) => now - i)

test('1, 2, 3, 10 and 30 years: every band at least a pixel and a half, none overlapping', () => {
  for (const n of [1, 2, 3, 10, 30]) {
    const bands = tiers(years(n), 2030, WATER)
    assert.equal(bands.length, n, `${n} years`)
    for (const b of bands) assert.ok(b.bottom - b.top >= MIN_BAND - 1e-9, `${n} years: ${b.year} is ${b.bottom - b.top}px`)
    // Back to front, touching, from the horizon to the bottom edge.
    const sorted = [...bands].sort((a, b) => a.top - b.top)
    assert.ok(Math.abs(sorted[0].top) < 1e-6 || n < 3, `${n}: the oldest touches the horizon`)
    for (let i = 1; i < sorted.length; i += 1) assert.ok(Math.abs(sorted[i].top - sorted[i - 1].bottom) < 1e-6)
    assert.equal(sorted.at(-1)!.bottom, WATER)
    // Older is smaller and fainter.
    const byAge = [...bands].sort((a, b) => b.year - a.year)
    for (let i = 1; i < byAge.length; i += 1) {
      assert.ok(byAge[i].scale <= byAge[i - 1].scale)
      assert.ok(byAge[i].alpha <= byAge[i - 1].alpha)
    }
  }
})

test('adding a year leaves this year and last year where they were', () => {
  const ten = tiers(years(10), 2030, WATER)
  const eleven = tiers(years(11), 2030, WATER)
  for (const year of [2030, 2029]) {
    const a = ten.find((b) => b.year === year)!
    const b = eleven.find((b) => b.year === year)!
    assert.deepEqual([a.top, a.bottom, a.scale], [b.top, b.bottom, b.scale])
  }
  assert.equal(ten[0].tier, 'near')
  assert.equal(ten[1].tier, 'mid')
  assert.equal(ten[0].scale, 1)
  assert.ok(ten.at(-1)!.scale >= sizeAt(0) && ten.at(-1)!.scale < 0.25)
})

test('a year with no clump takes no band; this year always has the near water', () => {
  const bands = tiers([2027, 2025], 2030, WATER)
  assert.deepEqual(
    bands.map((b) => [b.year, b.tier]),
    [
      [2030, 'near'],
      [2027, 'mid'],
      [2025, 'far'],
    ],
  )
  assert.deepEqual(tiers([], 2030, WATER).map((b) => b.year), [2030])
  // A clump dated in the future (a clock that ran ahead) is not a past year.
  assert.equal(tiers([2031], 2030, WATER).length, 1)
})

test('a point finds its band, and a clump stands inside it', () => {
  const bands = tiers(years(6), 2030, WATER)
  for (const b of bands) {
    assert.equal(bandAt(bands, (b.top + b.bottom) / 2)?.year, b.year)
    for (const y of [0, 0.5, 1]) {
      const p = placeIn(b, 0.5, y, 1366, WATER)
      assert.ok(p.y >= b.top && p.y <= b.bottom, `${b.year}: ${p.y} in ${b.top}..${b.bottom}`)
      assert.ok(p.scale <= b.scale + 1e-9 && p.scale > 0)
    }
    assert.ok(placeIn(b, 0, 0, 1366, WATER).x > 0 && placeIn(b, 1, 0, 1366, WATER).x < 1366)
  }
  assert.equal(bandAt(bands, -1), null)
})

test('clumps on either side of the line between two years are much the same size', () => {
  const [near, mid, far] = tiers(years(3), 2030, WATER)
  const front = (b: typeof near) => placeIn(b, 0.5, 1, 1366, WATER)
  const back = (b: typeof near) => placeIn(b, 0.5, 0, 1366, WATER)
  assert.ok(back(near).scale - front(mid).scale < 0.12 && back(near).scale > front(mid).scale)
  assert.ok(back(mid).scale - front(far).scale < 0.12 && back(mid).scale > front(far).scale)
})

test('a clump the frog sowed keeps off the home leaf, wherever the leaf was left', () => {
  const leaf = { x: 1060, y: 420 }
  assert.equal(clearOfLeaf({ x: 1000, y: 430 }, leaf, 1536), 850)
  assert.equal(clearOfLeaf({ x: 1100, y: 430 }, leaf, 1536), 1270)
  // No water to the right: over to the left.
  assert.equal(clearOfLeaf({ x: 1480, y: 430 }, { x: 1440, y: 420 }, 1536), 1230)
  // Already clear, across or behind.
  assert.equal(clearOfLeaf({ x: 700, y: 430 }, leaf, 1536), 700)
  assert.equal(clearOfLeaf({ x: 1060, y: 200 }, leaf, 1536), 1060)
})
