// node --test src/pond/folk.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { AWAY, Tris } from './far.ts'
import { type Body, Folk, GOING, KITES, LAMPS } from './folk.ts'
import { drawFisher, drawKite, drawPerson, footAt } from './folkArt.ts'
import { dice } from './weather.ts'

const DT = 1 / 30
const edge = (back: number) => (105 * (AWAY + Math.max(0, back))) / AWAY
const at = (hour: number, o: { sunday?: boolean; wet?: boolean; breeze?: 1 | -1 } = {}, seed = 5, splash?: (x: number) => void) => {
  const f = new Folk(seed, dice(seed * 77 + 1), splash)
  f.layout({ edge, from: -45, to: 34, sky: 34 })
  f.hours(hour, o)
  return f
}
const seeds = Array.from({ length: 24 }, (_, i) => i + 1)
const count = (hour: number, o = {}) => seeds.map((s) => at(hour, o, s))

test('out in the morning and after noon, home at noon and in the evening, and nobody between', () => {
  for (const w of GOING) {
    const days = count((w.from + w.to) / 2)
    const parties = days.flatMap((f) => f.groups.map((g) => g.way * -f.home))
    assert.ok(parties.length > seeds.length * 1.2, `${parties.length} parties at ${w.from}`)
    assert.ok(parties.length < seeds.length * 4.1)
    assert.ok(parties.every((way) => way === w.way), `the way at ${w.from}`)
  }
  for (const hour of [5, 9.5, 12.25, 15, 20, 23.5]) for (const f of count(hour)) assert.equal(f.groups.length, 0)
})

test('children go to school, and not on a Sunday', () => {
  const kids = (o: object) => count(7.75, o).flatMap((f) => f.groups.flatMap((g) => g.who)).filter((b) => b.load === 'pack' || b.child || b.dress).length
  assert.ok(kids({}) > 15, `${kids({})}`)
  assert.equal(kids({ sunday: true }), 0)
})

test('kites from four till seven when it is dry, wound in one after another', () => {
  const up = (hour: number, o = {}) => count(hour, o).flatMap((f) => f.fliers)
  assert.equal(up(15.9).length, 0)
  const five = up(17)
  assert.ok(five.length > seeds.length && five.length <= 3 * seeds.length, `${five.length}`)
  assert.ok(five.filter((f) => f.doing === 'fly').length > five.length * 0.6)
  for (const f of five.filter((k) => k.doing === 'fly' && k.kite.line > k.long - 1)) {
    assert.ok(f.kite.y > 8 && f.kite.y < 33, `${f.kite.y} m up`)
    assert.ok(Math.abs(f.kite.x) < 104, 'on the screen')
  }
  assert.equal(up(17, { wet: true }).length, 0)
  const f = at(17)
  const last = Math.max(...f.fliers.map((k) => k.until))
  assert.ok(last <= KITES.to)
  // Let go home, they wind it in first.
  f.hours(17.2)
  const seen = new Set<string>()
  const wet = { wet: true }
  f.hours(17.3, wet)
  for (let i = 0; i < 200 / DT; i += 1) {
    f.step(DT)
    for (const k of f.fliers) seen.add(k.doing)
  }
  assert.ok(seen.has('wind') && seen.has('go'))
  assert.equal(f.fliers.length, 0)
})

test('lamps after dark, at the edge of the water, and home before midnight', () => {
  const at9 = count(21).flatMap((f) => f.fishers)
  assert.ok(at9.length >= seeds.length)
  for (const f of at9.filter((k) => k.doing === 'wade')) assert.ok(f.back < 1 && f.back > -4)
  assert.equal(count(18.5).flatMap((f) => f.fishers).length, 0)
  assert.equal(count(LAMPS.to + 0.1).flatMap((f) => f.fishers).length, 0)
  let splashes = 0
  const one = at(21, {}, 3, () => (splashes += 1))
  assert.equal(splashes, 0, 'nothing is heard of what went before')
  const seen = new Set<string>()
  for (let i = 0; i < 90 / DT; i += 1) {
    one.step(DT)
    seen.add(one.fishers[0].doing)
  }
  assert.ok(splashes > 5)
  for (const d of ['wade', 'look']) assert.ok(seen.has(d), d)
})

test('nobody appears, jumps or is gone inside the screen', () => {
  for (const [hour, seed] of [[7.6, 1], [11, 2], [16.9, 3], [17.6, 4], [20, 5]]) {
    const f = at(hour, {}, seed)
    let was = new Map<Body, { x: number; v: number }>(f.all.map((b) => [b, { x: b.x, v: b.v }]))
    for (let i = 0; i < 240 / DT; i += 1) {
      f.step(DT)
      const now = new Map(f.all.map((b) => [b, { x: b.x, v: b.v }]))
      for (const [b, p] of now) {
        const before = was.get(b)
        if (!before) assert.ok(Math.abs(p.x) > edge(b.back), `came at ${p.x}`)
        else assert.ok(Math.abs(p.x - before.x) < 4.7 * DT, `${b.load} goes ${(p.x - before.x) / DT} m/s`)
      }
      for (const [b, p] of was) if (!now.has(b)) assert.ok(Math.abs(p.x) > edge(b.back), `went at ${p.x}`)
      was = now
    }
  }
})

test('a foot on the ground stays there, and a person is as tall as people are', () => {
  const [a, b] = [footAt(0.1, 1.2), footAt(0.3, 1.2)]
  assert.ok(Math.abs(a[0] - b[0] - 0.2 * 1.2) < 1e-9 && a[1] === 0 && b[1] === 0)
  const everybody = [...count(7.75), ...count(17)].flatMap((f) => f.all)
  for (const p of everybody) {
    const t = new Tris(4000)
    drawPerson(t, { ...p, hop: 0, brolly: 0 }, (x, y) => [x, y], 1, {})
    assert.ok(t.n * 4 < t.data.length)
    let [low, high] = [Infinity, -Infinity]
    for (let i = 0; i < t.n; i += 1) {
      low = Math.min(low, t.data[i * 4 + 1])
      high = Math.max(high, t.data[i * 4 + 1])
      assert.ok(Number.isFinite(t.data[i * 4]) && Number.isFinite(t.data[i * 4 + 1]))
    }
    // The least a line is wide is a pixel, and here a pixel is a metre.
    assert.ok(low > -0.6 && high < 2.7 && high > 1, `${p.load} ${low}..${high}`)
  }
})

test('the most there can be of them fits', () => {
  let most = 0
  for (const f of [...count(17.2), ...count(16.8)]) {
    const t = new Tris(30000)
    for (const b of f.all) drawPerson(t, b, (x, y) => [x, y], 7, { dark: 1 })
    for (const k of f.fliers) drawKite(t, k, (x, y) => [x, y], 7, 0)
    most = Math.max(most, t.n)
  }
  assert.ok(most < 13000, `${most}`)
  const t = new Tris(30000)
  for (const f of at(21).fishers) drawFisher(t, f, (x, y) => [x, y], 7, 0.1, 0)
  assert.ok(t.n < 3000, `${t.n}`)
})
