import assert from 'node:assert/strict'
import test from 'node:test'
import { bounds } from '../pet/ink.ts'
import { drawFarYear, growClump } from './clumpArt.ts'

test('a clump is the same clump every time it is grown, and its seeds decide its size', () => {
  assert.deepEqual(
    growClump(42, { seeds: 2 }).map((p) => [p.kind, p.x, p.dy]),
    growClump(42, { seeds: 2 }).map((p) => [p.kind, p.x, p.dy]),
  )
  for (let shape = 1; shape < 60; shape += 1) {
    for (const seeds of [0, 1, 3, 9]) {
      const parts = growClump(shape, { seeds })
      const floats = parts.filter((p) => p.kind === 'float').length
      assert.ok(floats >= 3 && floats <= 9, `${floats} leaves`)
      assert.ok(parts.some((p) => p.kind === 'stand'))
      assert.ok(parts.some((p) => p.kind === 'flower' || p.kind === 'pod'))
      // Back to front.
      for (let i = 1; i < parts.length; i += 1) assert.ok(parts[i].dy >= parts[i - 1].dy)
      for (const p of parts) {
        assert.ok(Math.abs(p.x) < 90, `x ${p.x}`)
        const b = bounds(p.drawing.marks)
        assert.ok(Number.isFinite(b.x0 + b.x1 + b.y0 + b.y1))
      }
    }
  }
  const few = growClump(7, { seeds: 0 }).filter((p) => p.kind === 'float').length
  const many = growClump(7, { seeds: 9 }).filter((p) => p.kind === 'float').length
  assert.ok(many > few)
})

test('a lunar new year clump flowers with a double lotus', () => {
  const parts = growClump(5, { tet: true })
  const flowers = parts.filter((p) => p.kind === 'flower')
  assert.equal(flowers.length, 2)
  assert.equal(parts.filter((p) => p.kind === 'stand').length, 2)
  // The double lotus has more petals than any single stage.
  const most = Math.max(...flowers.map((f) => f.drawing.marks.length))
  const single = Math.max(...growClump(5).filter((p) => p.kind === 'flower').map((f) => f.drawing.marks.length), 0)
  assert.ok(most > single)
})

test('far off a clump has no outline and stays near where it was put', () => {
  const year = drawFarYear([
    { x: 100, y: 20, s: 1, shape: 3 },
    { x: 300, y: 24, s: 0.5, shape: 4 },
  ])
  assert.ok(year.marks.length > 6)
  assert.ok(year.marks.every((m) => !m.outline))
  const b = bounds(year.marks)
  assert.ok(b.x0 > 60 && b.x1 < 340 && b.y0 > 0 && b.y1 < 40, JSON.stringify(b))
})

test('the season decides what flowers, and the leaves merge into one drawing', async () => {
  const { drawFloats } = await import('./clumpArt.ts')
  const stages = (season: 'spring' | 'summer' | 'autumn' | 'winter') =>
    Array.from({ length: 30 }, (_, i) => growClump(i + 1, { season }))
      .flat()
      .filter((p) => p.kind === 'flower' || p.kind === 'pod')
      .map((p) => p.body)
  assert.ok(!stages('winter').includes('bloom'), 'no open flower in winter')
  assert.ok(stages('summer').filter((b) => b === 'bloom').length > stages('summer').length / 2)
  assert.ok(stages('winter').includes('dry'))
  const parts = growClump(11, { seeds: 5 })
  const floats = parts.filter((p) => p.kind === 'float')
  const one = drawFloats(parts)
  assert.equal(one.marks.length, floats.reduce((n, p) => n + p.drawing.marks.length, 0))
})

test('a growing clump is the finished one coming up: a leaf at the first break, nothing ever smaller or gone', () => {
  for (let shape = 1; shape < 40; shape += 1) {
    let was = new Map<string, number>()
    let seeds = 0
    for (let breaks = 1; breaks <= 120; breaks += 1) {
      // A seed pod every dozen breaks: more leaves, and the rest left alone.
      if (breaks % 12 === 0) seeds += 1
      const parts = growClump(shape, { seeds, grown: 1 - Math.exp(-breaks / 20), season: 'winter' })
      if (breaks === 1) assert.ok(parts.length >= 1 && parts.every((p) => p.kind === 'float'))
      assert.ok(parts.every((p) => p.kind !== 'pod'), 'no pod before the month is over')
      const now = new Map(parts.map((p) => [`${p.kind} ${p.x.toFixed(3)}`, p.leaf ? p.leaf.rx : p.scale]))
      for (const [k, size] of was) assert.ok((now.get(k) ?? 0) >= size - 1e-9, `shape ${shape}, break ${breaks}: ${k}`)
      was = now
    }
    // The same places as the whole clump.
    const whole = new Set(growClump(shape, { seeds, season: 'winter' }).map((p) => p.x.toFixed(3)))
    for (const k of was.keys()) assert.ok(whole.has(k.split(' ')[1]))
  }
})
