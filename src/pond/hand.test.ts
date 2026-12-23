// node --test src/pond/hand.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { ENOUGH, Hand, type Neighbour, Patience, Trail, WAKE_LIFE, WAKE_POINTS, whoComes } from './hand.ts'

test('a stroke has a speed, and a pointer coming back after a gap is not one', () => {
  const h = new Hand()
  assert.equal(h.move(0, 0, 0), null)
  const s = h.move(30, 40, 0.05)!
  assert.ok(Math.abs(s.speed - 1000) < 1e-6)
  assert.equal(h.move(500, 0, 3), null)
  assert.ok(h.move(510, 0, 3.02))
})

test('resting is measured from where it stopped, and a tremble is still resting', () => {
  const h = new Hand()
  assert.equal(h.rest(0), null)
  h.move(100, 100, 1)
  h.move(102, 101, 2)
  h.move(99, 102, 3.5)
  assert.deepEqual(h.rest(4), { x: 100, y: 100, for: 3 })
  h.move(110, 100, 4.1)
  assert.ok(h.rest(4.2)!.for < 0.2)
  h.lift()
  assert.equal(h.rest(9), null)
})

const sweep = (trail: Trail, from: number, seconds: number, v: number, hz = 60) => {
  const h = new Hand()
  for (let i = 0; i <= seconds * hz; i += 1) {
    const s = h.move((v * i) / hz, 50, from + i / hz)
    if (s) trail.add(s)
  }
}

test('a quick hand leaves a wake that is one unbroken path, at any mouse rate', () => {
  for (const hz of [30, 60, 125, 1000]) {
    const t = new Trail()
    sweep(t, 0, 1, 900, hz)
    assert.ok(t.points.length <= WAKE_POINTS)
    assert.equal(t.points.filter((p) => p.w === 0).length, 1, `${hz}Hz: only the first joins nothing`)
    assert.ok(Math.abs(t.points.at(-1)!.x - 900) < 1e-6, 'its tip is at the hand')
    assert.ok(t.points[0].x < 100, `${hz}Hz: it reaches back ${t.points[0].x}`)
  }
})

test('a slow hand leaves none, a slower one a fainter one, and two strokes are not joined', () => {
  const none = new Trail()
  sweep(none, 0, 1, 100)
  assert.equal(none.points.length, 0)
  const slow = new Trail()
  sweep(slow, 0, 0.5, 300)
  const fast = new Trail()
  sweep(fast, 0, 0.5, 1200)
  assert.ok(slow.points.at(-1)!.w < fast.points.at(-1)!.w)
  const two = new Trail()
  sweep(two, 0, 0.3, 900)
  two.cut()
  sweep(two, 0.6, 0.3, 900)
  assert.equal(two.points.filter((p) => p.w === 0).length, 2)
})

test('a wake dies away', () => {
  const t = new Trail()
  sweep(t, 0, 1, 900)
  t.age(1 + WAKE_LIFE + 0.2)
  assert.ok(t.points.length <= 1)
  // And a hand that goes on after a rest without ever slowing below a stroke starts a new one.
  t.points.length = 0
  sweep(t, 5, 0.3, 900)
  assert.equal(t.points[0].w, 0)
  assert.ok(t.points.length > 2)
})

test('bothered four times in six seconds is once too often; now and then never is', () => {
  const p = new Patience()
  const quick = Array.from({ length: ENOUGH }, (_, i) => p.bother(i))
  assert.deepEqual(quick, [false, false, false, true])
  const q = new Patience()
  for (let i = 0; i < 20; i += 1) assert.equal(q.bother(i * 2.5), false)
})

test('one guest comes to a still hand, the nearest, and never one with no curiosity', () => {
  const g = (id: number, kind: Neighbour['kind'], x: number, free = true): Neighbour => ({ id, kind, x, y: 0, free })
  const all = [g(1, 'turtle', 1), g(2, 'heron', 2), g(3, 'kingfisher', 3), g(4, 'snail', 4), g(5, 'fish', 90), g(6, 'butterfly', 60), g(7, 'dragonfly', 20, false)]
  assert.equal(whoComes(all, 0, 0, 0), 6)
  assert.equal(whoComes(all.slice(0, 4), 0, 0, 0), null)
  assert.equal(whoComes([g(8, 'firefly', 5)], 0, 0, 0.2), null, 'not by day')
  assert.equal(whoComes([g(8, 'firefly', 5)], 0, 0, 0.9), 8)
})
