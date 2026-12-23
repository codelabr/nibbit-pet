// node --test src/pet/dew.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { add, awake, type Bead, FEET, kick, lay, MAX_BEADS, padSurface, radius, remaining, step } from './dew.ts'

const R = 86
const flat = padSurface({ r: R, cup: 0, roll: 0, frog: true })
const landed = padSurface({ r: R, cup: 3.4, roll: 0, frog: true })
const total = (beads: Bead[]) => beads.reduce((s, b) => s + b.vol, 0)

test('the same morning lays the same dew, and no two drops touch', () => {
  const a = lay(20271225, flat, R)
  const b = lay(20271225, flat, R)
  const c = lay(20271226, flat, R)
  assert.deepEqual(a, b)
  assert.notDeepEqual(a, c)
  assert.ok(a.length >= 12, String(a.length))
  for (const [i, p] of a.entries()) {
    assert.ok(flat.inside(p.u, p.v))
    assert.ok(Math.hypot(p.u, p.v) > FEET + 4, 'on the frog')
    for (const q of a.slice(i + 1)) assert.ok(Math.hypot(p.u - q.u, p.v - q.v) > radius(p) + radius(q))
  }
  // Mostly small, a few big.
  const sizes = a.map(radius).sort((x, y) => x - y)
  assert.ok(sizes[Math.floor(sizes.length / 2)] < 2.2 && sizes[sizes.length - 1] > 2.2, String(sizes))
})

test('on a flat, still leaf nothing moves for ten seconds', () => {
  const beads = lay(7, flat, R)
  const before = JSON.stringify(beads)
  for (let i = 0; i < 600; i += 1) step(beads, flat, 1 / 60)
  assert.equal(JSON.stringify(beads), before)
  assert.equal(awake(beads), false)
})

test('a gentle roll does not set the dew wandering', () => {
  const rocking = padSurface({ r: R, cup: 0, roll: 0.012, frog: true })
  const beads = lay(7, rocking, R)
  for (let i = 0; i < 600; i += 1) step(beads, rocking, 1 / 60)
  assert.equal(awake(beads), false)
  assert.ok(beads.every((b) => b.vu === 0 && b.vv === 0))
})

test('a landing sends every drop that moves towards the frog, and none through its feet', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const beads = lay(seed, flat, R, 30)
    const start = new Map(beads.map((b) => [b, Math.hypot(b.u, b.v)]))
    const vol = total(beads)
    let moved = 0
    step(beads, landed, 1 / 60, 0.6)
    for (let i = 0; i < 180; i += 1) {
      step(beads, landed, 1 / 60)
      for (const b of beads) assert.ok(Math.hypot(b.u, b.v) >= FEET - 1e-9, `seed ${seed}: in the frog`)
    }
    for (const b of beads) {
      const was = start.get(b)
      if (was === undefined || b.z !== undefined) continue
      if (Math.abs(Math.hypot(b.u, b.v) - was) > 0.5) {
        moved += 1
        assert.ok(Math.hypot(b.u, b.v) < was, `seed ${seed}: ran away from the frog`)
      }
    }
    assert.ok(moved > 0, `seed ${seed}: nothing ran`)
    // Nothing left the leaf in a landing this soft, so nothing was lost either.
    assert.ok(Math.abs(total(beads) - vol) < 1e-6 * vol, `seed ${seed}: ${total(beads)} vs ${vol}`)
  }
})

test('merging keeps the volume and the momentum', () => {
  const beads: Bead[] = [
    { u: 30, v: 0, vu: -40, vv: 0, vol: 8, stuck: false },
    { u: 26.5, v: 0, vu: 0, vv: 0, vol: 1, stuck: true },
  ]
  const events = step(beads, flat, 1 / 60)
  assert.equal(beads.length, 1)
  assert.ok(events.some((e) => e.kind === 'merge'))
  assert.equal(beads[0].vol, 9)
  // Momentum: 8 × u-speed before (after one step of drag) = 9 × u-speed after.
  assert.ok(beads[0].vu < 0 && beads[0].vu > -40 * (8 / 9))
  assert.ok(radius(beads[0]) > radius({ ...beads[0], vol: 8 }))
})

test('a hard kick flings small drops at the rim first, and they land in the water', () => {
  const beads: Bead[] = [
    { u: 78, v: 10, vu: 0, vv: 0, vol: 1.2, stuck: true },
    { u: 40, v: 10, vu: 0, vv: 0, vol: 27, stuck: true },
  ]
  const vol = total(beads)
  const kinds: string[] = []
  let splashed = 0
  kick(beads, 1)
  for (let i = 0; i < 120; i += 1)
    for (const e of step(beads, flat, 1 / 60)) {
      kinds.push(e.kind)
      if (e.kind === 'splash') splashed += 1
    }
  assert.ok(kinds.includes('fling'), String(kinds))
  assert.equal(splashed, 1)
  assert.equal(beads.length, 1)
  assert.ok(Math.abs(beads[0].vol - 27) < 1e-9, 'the big one stayed')
  assert.ok(total(beads) < vol)
})

test('rain adds drops, and a full leaf grows the nearest instead', () => {
  const beads: Bead[] = []
  for (let i = 0; i < MAX_BEADS + 5; i += 1) add(beads, (i % 10) * 7 - 30, Math.floor(i / 10) * 7 - 20, 1)
  assert.equal(beads.length, MAX_BEADS)
  assert.equal(total(beads), MAX_BEADS + 5)
})

test('the dew is gone by eleven', () => {
  assert.equal(remaining(7), 1)
  assert.equal(remaining(9), 1)
  assert.equal(remaining(10), 0.5)
  assert.equal(remaining(11.5), 0)
})

test('a drop that will not hold runs off a tipped leaf', () => {
  const tipped = padSurface({ r: R, cup: 0, roll: 0.35, frog: false })
  const beads: Bead[] = [{ u: 0, v: 30, vu: 0, vv: 0, vol: 27, stuck: true }]
  let off = false
  for (let i = 0; i < 300 && !off; i += 1) off = step(beads, tipped, 1 / 60).some((e) => e.kind !== 'merge')
  assert.ok(off)
})
