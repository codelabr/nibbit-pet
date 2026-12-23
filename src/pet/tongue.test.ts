// node --test src/pet/tongue.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AIM, BACK, OUT, type Ring, RINGS, STICK, STRIKE, tongueAt, tonguePoint, tongueRings } from './tongue.ts'

const from = { x: 0.4, y: 0.52 }
const rings = (): Ring[] => Array.from({ length: RINGS }, () => ({ x: 0, y: 0, r: 0, lean: 0 }))

test('the mouth is open before any tongue is out, and shut behind it', () => {
  assert.equal(tongueAt(0).gape, 0)
  assert.equal(tongueAt(AIM * 0.99).out, 0)
  assert.ok(tongueAt(AIM).gape > 0.7)
  for (let t = AIM; t < STRIKE - 0.05; t += 0.01) assert.ok(tongueAt(t).gape > 0.4, `open at ${t}`)
  const end = tongueAt(STRIKE)
  assert.ok(end.out < 1e-6 && end.gape < 0.35)
})

test('nothing about a strike jumps from one frame to the next', () => {
  for (let t = 0; t < STRIKE; t += 0.001) {
    const a = tongueAt(t)
    const b = tongueAt(t + 0.001)
    for (const k of ['out', 'slack', 'gape'] as const) assert.ok(Math.abs(a[k] - b[k]) < 0.03, `${k} at ${t}`)
  }
})

test('it reaches what it was thrown at, and starts in the mouth', () => {
  for (const to of [{ x: 1.8, y: 1.3 }, { x: 0.5, y: 1.9 }, { x: 1.9, y: 0.2 }]) {
    const { out, slack } = tongueAt(AIM + OUT + STICK / 2)
    const tip = tonguePoint(from, to, 1, slack, 0, out)
    assert.ok(Math.hypot(tip.x - to.x, tip.y - to.y) < 1e-6)
    const root = tonguePoint(from, to, 1, 0.8, 3, 0)
    assert.ok(Math.hypot(root.x - from.x, root.y - from.y) < 1e-6)
  }
})

test('it leaves over the lip, whichever way the target is', () => {
  for (const forward of [1, -1])
    for (const angle of [-0.3, 0.2, 0.8, 1.5]) {
      const to = { x: from.x + forward * Math.cos(angle) * 1.4, y: from.y + Math.sin(angle) * 1.4 }
      const near = tonguePoint(from, to, forward, 0, 0, 0.08)
      const dx = (near.x - from.x) * forward
      assert.ok(dx > 0 && Math.abs(near.y - from.y) < dx, `${forward} ${angle}`)
    }
})

test('it bends: out in an arc, home hanging', () => {
  const to = { x: 1.8, y: 1.4 }
  const chord = (u: number) => from.y + ((to.y - from.y) * (u - from.x)) / (to.x - from.x)
  const mid = tonguePoint(from, to, 1, 0, 0, 0.5)
  assert.ok(chord(mid.x) - mid.y > 0.08, 'thrown, it curves up to the fly')
  const slack = tonguePoint(from, to, 1, 1, 0, 0.5)
  assert.ok(mid.y - slack.y > 0.2, 'coming home, it sags')
})

test('the skin has no holes in it, at any length', () => {
  const r = rings()
  for (let t = AIM + 0.005; t < STRIKE - 0.005; t += 0.005) {
    tongueRings(r, from, { x: 1.7, y: 1.3 }, 1, tongueAt(t), t * 20)
    for (const ring of r) for (const v of Object.values(ring)) assert.ok(Number.isFinite(v))
    assert.ok(r[RINGS - 1].r < 1e-6, 'closed at the tip')
    assert.ok(r[0].r <= 0.07 && Math.max(...r.map((o) => o.r)) <= 0.083)
    for (let i = 1; i < RINGS; i += 1)
      assert.ok(Math.hypot(r[i].x - r[i - 1].x, r[i].y - r[i - 1].y) < 0.2, `gap at ring ${i}, t ${t}`)
  }
  assert.ok(BACK > OUT, 'home slower than out')
})
