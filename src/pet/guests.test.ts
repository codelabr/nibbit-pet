// node --test src/pet/guests.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bounds } from './ink.ts'
import { drawGuest, FACING, FLAT, GUEST_PX, GUESTS, posesOf } from './guestArt.ts'
import { dash, phaseAt, POKE_WINDOW, POKES, Shy, STAY } from './guests.ts'

test('every guest has every pose drawn, finite, and in its box', () => {
  for (const kind of GUESTS) {
    const poses = posesOf(kind)
    assert.ok(poses.length >= 1, kind)
    for (const pose of poses) {
      const d = drawGuest(kind, pose)
      assert.ok(d.marks.length >= 3, `${kind} ${pose}`)
      const b = bounds(d.marks)
      for (const v of [b.x0, b.y0, b.x1, b.y1]) assert.ok(Number.isFinite(v), `${kind} ${pose}`)
      assert.ok(b.x0 > -75 && b.x1 < 75 && b.y0 > -75 && b.y1 < 75, `${kind} ${pose}: ${JSON.stringify(b)}`)
    }
  }
})

test('guests are the size Appendix A says, beside a 72px frog', () => {
  const size = (kind: (typeof GUESTS)[number], pose: Parameters<typeof drawGuest>[1]) => {
    const b = bounds(drawGuest(kind, pose).marks)
    return Math.max(b.x1 - b.x0, b.y1 - b.y0) * GUEST_PX[kind]
  }
  // "Cỡ" in Appendix A, as a share of the frog, with room for how each is measured.
  const want: [(typeof GUESTS)[number], Parameters<typeof drawGuest>[1], number, number][] = [
    ['dragonfly', 'perch', 0.4, 0.75],
    ['butterfly', 'perch', 0.25, 0.5],
    ['fish', 'swim', 0.6, 0.9],
    ['snail', 'crawl', 0.2, 0.35],
    ['firefly', 'perch', 0.06, 0.15],
    ['tadpole', 'tail0', 0.2, 0.35],
    ['turtle', 'stand', 1.0, 1.4],
    ['kingfisher', 'sit', 0.6, 0.9],
  ]
  for (const [kind, pose, lo, hi] of want) {
    const share = size(kind, pose) / 72
    assert.ok(share >= lo && share <= hi, `${kind}: ${share.toFixed(2)} of the frog`)
  }
})

test('a small guest is drawn without outlines, and keeps its eyes', () => {
  for (const kind of FLAT) {
    const pose = posesOf(kind)[0]
    const full = drawGuest(kind, pose)
    const flat = drawGuest(kind, pose, true)
    assert.ok(flat.marks.length < full.marks.length, kind)
    assert.ok(flat.marks.every((m) => !m.outline))
    assert.ok(flat.marks.some((m) => m.width === undefined && m.paint === 'line'), `${kind} lost its eyes`)
  }
})

test('a visit comes, stays twenty seconds, and goes', () => {
  assert.equal(phaseAt(0), 'in')
  assert.equal(phaseAt(5), 'stay')
  assert.equal(phaseAt(3 + STAY - 0.1), 'stay')
  assert.equal(phaseAt(3 + STAY + 1), 'out')
  assert.equal(phaseAt(3 + STAY + 3), 'gone')
  // Startled at 8s: out at once, and gone soon after.
  assert.equal(phaseAt(8.5, 8), 'out')
  assert.equal(phaseAt(10, 8), 'gone')
})

test('a dragonfly dashes and stops dead three times on the way', () => {
  let prev = 0
  let still = 0
  for (let i = 1; i <= 300; i += 1) {
    const now = dash(i / 300)
    assert.ok(now >= prev - 1e-12, 'it went backwards')
    if (now - prev < 1e-6) still += 1
    prev = now
  }
  assert.ok(Math.abs(prev - 1) < 1e-6)
  // Close to half the time it hangs in the air.
  assert.ok(still > 100 && still < 170, String(still))
})

test('clicks make it shy; four in six seconds send it away', () => {
  const shy = new Shy()
  assert.equal(shy.poke(0), false)
  assert.equal(shy.poke(1), false)
  assert.equal(shy.poke(2), false)
  assert.equal(shy.poke(3), true)
  const patient = new Shy()
  for (let i = 0; i < 10; i += 1) assert.equal(patient.poke(i * (POKE_WINDOW / (POKES - 1) + 0.1)), false)
})

test('a visit flies in to its perch, stays, and leaves the screen', async () => {
  const { Visit } = await import('./guests.ts')
  const { lotusPaints } = await import('./lotus.ts')
  const grey = '#888888'
  const paints = lotusPaints({ skin: grey, belly: grey, line: grey, eye: grey, pupil: grey, spot: grey, puff: grey, shadow: grey, pad: grey, padVein: grey, water: grey })
  for (const kind of ['dragonfly', 'butterfly', 'fish', 'turtle', 'snail'] as const) {
    const at = { x: 1100, y: 120 }
    const v = new Visit(paints, { kind, at, width: 1280, petPx: 72, seed: 5 })
    const xs: number[] = []
    let t = 0
    const run = (until: number) => {
      while (t < until) {
        v.step(1 / 60)
        t += 1 / 60
        xs.push(v.root.position.x)
      }
    }
    run(3 + 1)
    assert.equal(v.phase, 'stay', kind)
    assert.ok(Math.hypot(v.root.position.x - at.x, v.root.position.y - at.y) < 12, `${kind} at its spot`)
    assert.ok(v.bounds(), `${kind} can be pointed at`)
    run(3 + STAY + 3)
    assert.equal(v.phase, 'gone', kind)
    if (kind === 'dragonfly' || kind === 'butterfly') {
      assert.ok(xs[0] < 0 || xs[0] > 1280, `${kind} came from off the screen: ${xs[0]}`)
      const end = v.root.position.x
      assert.ok(end < 0 || end > 1280, `${kind} left the screen: ${end}`)
    }
    v.dispose()
  }
  // Startled: a dragonfly leaves at once, a turtle only hides.
  const fly = new Visit(paints, { kind: 'dragonfly', at: { x: 600, y: 100 }, width: 1280, petPx: 72 })
  for (let i = 0; i < 300; i += 1) fly.step(1 / 60)
  assert.equal(fly.startle(), true)
  for (let i = 0; i < 120; i += 1) fly.step(1 / 60)
  assert.equal(fly.phase, 'gone')
  const turtle = new Visit(paints, { kind: 'turtle', at: { x: 600, y: 40 }, width: 1280, petPx: 72 })
  for (let i = 0; i < 300; i += 1) turtle.step(1 / 60)
  assert.equal(turtle.startle(), false)
  assert.equal(turtle.phase, 'stay')
  assert.equal(turtle.startle(), false)
  assert.equal(turtle.startle(), false)
  assert.equal(turtle.startle(), true, 'four in six seconds and even the turtle goes')
})

test('what swims or flies goes head first: the tail and the light are behind', () => {
  const middle = (kind: (typeof GUESTS)[number], pose: Parameters<typeof drawGuest>[1], pick: (m: { x0: number; x1: number }, i: number) => boolean) => {
    const xs = drawGuest(kind, pose)
      .marks.map((m) => bounds([m]))
      .filter(pick)
      .map((b) => (b.x0 + b.x1) / 2)
    return xs.reduce((a, b) => a + b, 0) / xs.length
  }
  // The fish's first mark is its tail, the second its body.
  for (const pose of ['swim', 'sweep', 'swept'] as const) {
    const tail = middle('fish', pose, (_, i) => i === 0)
    const body = middle('fish', pose, (_, i) => i === 1)
    assert.ok((body - tail) * FACING.fish > 0, pose)
  }
  // The firefly's lamp is at its tail end.
  const lamp = middle('firefly', 'lit', (_, i) => i === 0)
  const all = bounds(drawGuest('firefly', 'perch').marks)
  assert.ok(((all.x0 + all.x1) / 2 - lamp) * FACING.firefly > 0)
  // A tadpole is head and then all tail: its head's side is the short one.
  const t = bounds(drawGuest('tadpole', 'tail0').marks)
  assert.ok(Math.sign(t.x0 + t.x1) === -FACING.tadpole)
})
