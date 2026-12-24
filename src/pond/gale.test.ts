import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Wind } from '../pet/wind.ts'
import { BUILDS, Gale, SPRINGS } from './gale.ts'

const run = (g: Gale, s: number, wind: (t: number) => number, each?: (t: number) => void) => {
  for (let i = 0; i < s * 60; i += 1) {
    g.step(1 / 60, wind(i / 60))
    each?.(i / 60)
  }
}

test('a gust: grass is over first, a tree last and least, each swings back past where it stood', () => {
  const g = new Gale()
  const peak = BUILDS.map(() => ({ at: 0, x: 0, low: 0 }))
  run(g, 12, (t) => (t < 1.5 ? 0.12 : 0), (t) =>
    BUILDS.forEach((b, i) => {
      const x = g.at(b, 0)
      if (x > peak[i].x) peak[i] = { at: t, x, low: 0 }
      peak[i].low = Math.min(peak[i].low, x)
    }))
  for (let i = 1; i < 4; i += 1) assert.ok(peak[i].at > peak[i - 1].at && peak[i].x < peak[i - 1].x * 0.7, JSON.stringify(peak))
  for (const p of peak) assert.ok(p.low < 0, 'it swings')
  for (const b of BUILDS) assert.ok(Math.abs(g.at(b, 0)) < 0.002, `${b} is still again`)
})

test('in the worst of weather nothing is thrown about, and it moves smoothly', () => {
  for (const kind of ['calm', 'breezy', 'gusty'] as const) {
    const wind = new Wind({ seed: 5, kind, dir: 1, mode: 'pond', span: [0, 1511] })
    const g = new Gale()
    const was = BUILDS.map(() => 0)
    const most = BUILDS.map(() => 0)
    run(g, 240, (t) => (wind.advance(t), wind.along(700, t)), () =>
      BUILDS.forEach((b, i) => {
        const x = g.at(b, 0)
        // The highest grass is some hundred px: two of them in a frame, in a storm.
        assert.ok(Math.abs(x - was[i]) < [0.02, 0.01, 0.004, 0.001][i], `${kind} ${b}: ${x - was[i]}`)
        most[i] = Math.max(most[i], Math.abs(x))
        was[i] = x
      }))
    BUILDS.forEach((b, i) => assert.ok(most[i] < SPRINGS[b].lean * 1.35, `${kind} ${b} ${most[i]}`))
    assert.ok(most[3] < 0.02, 'a trunk is a trunk')
    if (kind === 'calm') assert.ok(most[0] < 0.07, `${most[0]}`)
  }
})
