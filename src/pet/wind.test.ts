// node --test src/pet/wind.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CORNER_COOLDOWN, GUST_SPEED, Wind, type WindOptions } from './wind.ts'
import { type Body, lean, MAX_DT, step, still, swayOf } from './sway.ts'

const DEG = Math.PI / 180
const corner = (seed = 7, extra: Partial<WindOptions> = {}) =>
  new Wind({ seed, kind: 'breezy', dir: 1, mode: 'corner', span: [0, 220], ...extra })

/** The plants a corner can hold, at the heights the corner draws them. */
const PLANTS: [Body, number][] = [
  ['bud', 20],
  ['bud', 62],
  ['bloom', 46],
  ['pod', 38],
  ['dry', 36],
  ['leaf', 42],
  ['leaf', 70],
]

test('the corner never leans more than 2° over ten minutes when nobody is looking', () => {
  for (const seed of [1, 2, 3, 99, 12345]) {
    const wind = corner(seed)
    const plants = PLANTS.map(([body, h], i) => ({ s: swayOf(body, h, i / PLANTS.length), x: 20 + i * 28 }))
    let most = 0
    const dt = 1 / 60
    for (let t = 0; t < 600; t += dt) {
      wind.advance(t)
      for (const p of plants) {
        step(p.s, wind.at(p.x, t), dt)
        most = Math.max(most, Math.abs(lean(p.s)))
      }
    }
    assert.ok(most < 2 * DEG, `seed ${seed}: ${(most / DEG).toFixed(2)}°`)
    // And it is alive: something in the corner reaches over half a degree.
    assert.ok(most > 0.5 * DEG, `seed ${seed}: only ${(most / DEG).toFixed(2)}°`)
  }
})

test('the breeze sways once every four to six seconds', () => {
  const wind = corner(4)
  let ups = 0
  let was = wind.breezeAt(100, 0)
  const dt = 0.05
  for (let t = dt; t < 600; t += dt) {
    const now = wind.breezeAt(100, t)
    if (was < 0 && now >= 0) ups += 1
    was = now
  }
  const period = 600 / ups
  assert.ok(period >= 4 && period <= 6, `${period.toFixed(2)}s`)
})

test('the breeze never falls into a rhythm', () => {
  // The same wave a period later is not the same wave: the swell under it moved.
  const wind = corner(11)
  let differ = 0
  for (let t = 0; t < 300; t += 1) {
    const a = wind.breezeAt(80, t)
    const b = wind.breezeAt(80, t + 5.0)
    if (Math.abs(a - b) > 0.1 * Math.abs(a) + 1e-4) differ += 1
  }
  assert.ok(differ > 200, String(differ))
})

test('two clumps a little apart are never in step', () => {
  const wind = corner(5)
  let sa = 0
  let sb = 0
  let sab = 0
  for (let t = 0; t < 300; t += 0.1) {
    const a = wind.breezeAt(20, t)
    const b = wind.breezeAt(200, t)
    sa += a * a
    sb += b * b
    sab += a * b
  }
  assert.ok(sab / Math.sqrt(sa * sb) < 0.97, String(sab / Math.sqrt(sa * sb)))
})

test('a gust reaches the windward clump first and the far one later', () => {
  for (const dir of [1, -1] as const) {
    const wind = new Wind({ seed: 3, kind: 'gusty', dir, mode: 'pond', span: [0, 1000], reduced: false })
    assert.ok(wind.gust(10))
    const arrival = (x: number) => {
      for (let t = 10; t < 30; t += 0.01) if (Math.abs(wind.gustAt(x, t)) > 0.01) return t
      return Infinity
    }
    const near = arrival(dir > 0 ? 100 : 900)
    const far = arrival(dir > 0 ? 900 : 100)
    assert.ok(Math.abs(far - near - 800 / GUST_SPEED) < 0.1, `${dir}: ${near} ${far}`)
    assert.equal(Math.sign(wind.gustAt(500, 15)), dir)
  }
})

test('the corner blows a gust only when asked, once in twenty seconds, never in quiet', () => {
  const wind = corner(9)
  for (let t = 0; t < 120; t += 0.5) wind.advance(t)
  assert.equal(wind.gusting(120), false, 'it blew one on its own')
  assert.equal(wind.gust(120, true), false, 'it blew during a meeting')
  assert.equal(wind.gust(121), true)
  assert.equal(wind.gust(121 + CORNER_COOLDOWN - 1), false)
  assert.equal(wind.gust(121 + CORNER_COOLDOWN + 0.1), true)
  // A gust in the corner is plain to see: well past the 2° of the breeze.
  const s = swayOf('bloom', 46)
  let most = 0
  assert.equal(wind.gust(200), true)
  for (let t = 200; t < 220; t += 1 / 60) {
    wind.advance(t)
    step(s, wind.at(110, t), 1 / 60)
    most = Math.max(most, Math.abs(lean(s)))
  }
  assert.ok(most > 3 * DEG, `${(most / DEG).toFixed(2)}°`)
})

test('the big pond blows its own gusts, and reduced motion keeps only the breeze', () => {
  const opts: WindOptions = { seed: 2, kind: 'breezy', dir: 1, mode: 'pond', span: [0, 1200] }
  const free = new Wind(opts)
  const calm = new Wind({ ...opts, reduced: true })
  let gusts = 0
  let calmGusts = 0
  let freeMost = 0
  let calmMost = 0
  for (let t = 0; t < 600; t += 0.1) {
    free.advance(t)
    calm.advance(t)
    if (free.gusting(t) && !free.gusting(t - 0.1)) gusts += 1
    if (calm.gusting(t)) calmGusts += 1
    freeMost = Math.max(freeMost, Math.abs(free.breezeAt(300, t)))
    calmMost = Math.max(calmMost, Math.abs(calm.breezeAt(300, t)))
  }
  assert.ok(gusts >= 10 && gusts <= 50, String(gusts))
  assert.equal(calmGusts, 0)
  assert.ok(Math.abs(calmMost / freeMost - 0.5) < 0.05, String(calmMost / freeMost))
})

test('no spring blows up at 33ms steps, and all of them settle', () => {
  for (const [body, h] of PLANTS) {
    const s = swayOf(body, h)
    // A storm and a hand swiping through it, at the coarsest step allowed and
    // beyond it (a backgrounded tab), then calm.
    for (let i = 0; i < 2000; i += 1) {
      const t = i * MAX_DT
      step(s, 0.25 * Math.sin(t * 9) + (i % 50 === 0 ? 0.3 : 0), i % 7 === 0 ? 1.5 : MAX_DT, i % 90 === 0 ? 3 : 0)
      assert.ok(Number.isFinite(s.bend) && Number.isFinite(s.head), `${body} ${i}`)
      assert.ok(Math.abs(lean(s)) < 1.2, `${body} ${h}: ${lean(s)} at ${i}`)
    }
    for (let i = 0; i < 600; i += 1) step(s, 0, MAX_DT)
    assert.ok(Math.abs(lean(s)) < 0.1 * DEG && Math.abs(s.bendV) < 0.01, `${body} did not settle: ${lean(s)}`)
  }
})

test('a bloom comes half a beat after its stem and overshoots when the stem stops', () => {
  const s = swayOf('bloom', 46)
  still(s)
  const dt = 1 / 120
  let headFirst = 0
  let stemPeak = 0
  let leanPeak = 0
  for (let t = 0; t < 3; t += dt) {
    step(s, 0.05, dt)
    if (t < 0.15) headFirst = Math.min(headFirst, s.head)
    stemPeak = Math.max(stemPeak, s.bend)
    leanPeak = Math.max(leanPeak, lean(s))
  }
  // At first the head is left behind (leans against the push)...
  assert.ok(headFirst < -0.002, String(headFirst))
  // ...and in the end it swings past where the stem stops.
  assert.ok(leanPeak > stemPeak, `${leanPeak} ${stemPeak}`)
})

test('the parts answer differently: a leaf leans most, a pod least, tall stems slower', () => {
  const settle = (body: Body) => {
    const s = swayOf(body, 46)
    for (let i = 0; i < 2000; i += 1) step(s, 0.04, 1 / 60)
    return Math.abs(lean(s))
  }
  assert.ok(settle('leaf') > settle('bloom') && settle('bloom') > settle('bud') && settle('bud') > settle('pod'))
  assert.ok(swayOf('bud', 80).w < swayOf('bud', 20).w)
})

test('a standing leaf flips in a strong gust and lies back down after', () => {
  const s = swayOf('leaf', 60)
  let most = 0
  for (let i = 0; i < 180; i += 1) {
    step(s, 0.09, 1 / 60)
    most = Math.max(most, s.flip)
  }
  assert.ok(most > 0.5, String(most))
  for (let i = 0; i < 600; i += 1) step(s, 0, 1 / 60)
  assert.ok(s.flip < 0.01, String(s.flip))
})
