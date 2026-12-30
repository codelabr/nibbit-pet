import assert from 'node:assert/strict'
import test from 'node:test'
import { boxOf } from '../pet/lotus.ts'
import { growClump, OLD_STAGES } from './clumpArt.ts'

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
        const b = boxOf(p.drawing)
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
  const double = (all: typeof parts) => all.filter((p) => p.drawing.art.head?.[0].name === 'double').length
  assert.equal(double(parts), 1)
  assert.equal(double(growClump(5)), 0)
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
  assert.equal(one.art.base!.length, floats.length)
})

test('their own flowers are the clump\'s flowers, clear of the leaves and of each other, and stay where they are', () => {
  const own = [1, 3, 4, 6, 6, 6].map((stage, place) => ({ stage: stage as 1 | 3 | 4 | 6, place }))
  let tight = 0
  let touching = 0
  for (let shape = 1; shape < 200; shape += 1) {
    const parts = growClump(shape, { seeds: 2, grown: 0.4, own, season: 'winter' })
    const mine = parts.filter((p) => p.kind === 'flower' || p.kind === 'pod')
    assert.deepEqual(mine.map((p) => p.own).sort(), [0, 1, 2, 3, 4, 5])
    // Where each head is, not its foot: a dry pod hangs well to one side.
    const headAt = (p: (typeof mine)[number]) => {
      const b = boxOf(p.drawing)
      return p.x + ((b.x0 + b.x1) / 2) * p.scale
    }
    const xs = mine.map(headAt).sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i += 1) if (xs[i] - xs[i - 1] < 7) tight += 1
    // The three that open are wide: an open one is some 28 across.
    const open = mine.filter((p) => p.own! < 3).map((p) => p.x).sort((a, b) => a - b)
    if (open[1] - open[0] < 22 || open[2] - open[1] < 22) touching += 1
    // One flower fewer, a month older, a seed more: the others have not moved.
    const later = growClump(shape, { seeds: 3, own: own.slice(1), season: 'winter' })
    for (const p of mine) if (p.own) assert.equal(later.find((q) => q.own === p.own! - 1)?.x, p.x)
  }
  assert.ok(tight < 20, `${tight} pairs too close`)
  assert.ok(touching < 20, `${touching} clumps with flowers touching`)
  // None grown by them yet: leaves only, while the month is going on.
  assert.ok(growClump(5, { grown: 0.9 }).every((p) => p.kind === 'float' || p.kind === 'stand'))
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

test('old pods stand round the outside, bowed away, and leave the flowers where they were', () => {
  const fresh = [1, 3, 4, 6, 6, 6].map((stage, place) => ({ stage: stage as 1 | 3 | 4 | 6, place }))
  const old = OLD_STAGES.map((stage, place) => ({ stage, place }))
  for (let shape = 1; shape < 200; shape += 1) {
    const parts = growClump(shape, { seeds: 5, grown: 0.9, own: [...fresh, ...old] })
    const without = growClump(shape, { seeds: 5, grown: 0.9, own: fresh })
    for (const p of without) assert.ok(parts.some((q) => q.kind === p.kind && q.x === p.x && q.dy === p.dy))
    const aged = parts.filter((p) => p.own !== undefined && p.own >= fresh.length)
    assert.equal(aged.length, OLD_STAGES.length)
    for (const p of aged) {
      assert.ok(Math.abs(p.x) > 32 && Math.abs(p.x) < 68, `shape ${shape}: ${p.x}`)
      const b = boxOf(p.drawing)
      // The pod hangs on the far side of its stalk from the clump.
      if (old[p.own! - fresh.length].stage < 9) assert.ok(Math.sign(b.x0 + b.x1) === Math.sign(p.x), `shape ${shape}: ${p.x} leans in`)
      assert.ok(Math.abs(p.x) + Math.max(-b.x0, b.x1) * p.scale < 100)
    }
  }
  // A month that is over with nothing but old pods left in it still flowers with the season.
  const over = growClump(5, { season: 'summer', own: old })
  assert.ok(over.some((p) => p.kind === 'flower' && p.own === undefined))
  assert.equal(growClump(5, { season: 'summer', own: fresh }).filter((p) => p.own === undefined && p.kind === 'flower').length, 0)
})
