// node --test src/pond/lives.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ageOf, couples, dayOf, GROWN, LET_OUT, outingsOf, people, tall } from './lives.ts'

const BORN = '2026-12-24'
const onDay = (years: number, day = 0) => new Date(Date.parse(BORN) + (years * 365.25 + day) * 864e5).toISOString().slice(0, 10)
const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 3)
const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length

test('the same pond on the same day has the same people', () => {
  assert.deepEqual(dayOf(77, BORN, '2030-05-05'), dayOf(77, BORN, '2030-05-05'))
  for (const p of people(77, BORN, BORN)) {
    const age = ageOf(p, Date.parse(BORN))
    assert.ok(age >= 5 && age < 10)
  }
})

test('they come most days at first, and less every few years', () => {
  const many = (years: number) => mean(SEEDS.flatMap((s) => Array.from({ length: 60 }, (_, d) => dayOf(s, BORN, onDay(years, d)).children.length)))
  const by = [0, 3, 6, 9, 12].map(many)
  assert.ok(by[0] > 3, `${by}`)
  by.slice(1).forEach((n, i) => assert.ok(n < by[i], `${by}`))
  assert.ok(by[3] < 1.2, `${by}`)
})

test('nobody is in love before they are both grown, and in every pond somebody is, some day', () => {
  for (const s of SEEDS) {
    const all = couples(s, BORN)
    assert.ok(all.length >= 1)
    const seen = new Set<number>()
    for (const c of all) {
      assert.notEqual(c.who[0].girl, c.who[1].girl)
      for (const p of c.who) {
        assert.ok(ageOf(p, c.since) >= GROWN)
        assert.ok(!seen.has(p.id))
        seen.add(p.id)
      }
    }
    for (const years of [0, 4, 8]) for (let d = 0; d < 40; d += 1) assert.equal(dayOf(s, BORN, onDay(years, d)).couple, null)
    const evenings = Array.from({ length: 120 }, (_, d) => dayOf(s, BORN, onDay(17, d)).couple).filter(Boolean).length
    assert.ok(evenings > 8 && evenings < 115, `${evenings}`)
  }
})

test('one day there are small ones again', () => {
  assert.ok(SEEDS.some((s) => dayOf(s, BORN, onDay(26, 3)).children.some((p) => p.of !== undefined)))
})

test('they are out once or twice a day, by daylight, and at another time every day', () => {
  const n = [0, 0, 0]
  const starts = new Set<string>()
  for (const s of SEEDS) for (let d = 0; d < 60; d += 1) {
    const all = outingsOf(s, onDay(0, d))
    assert.deepEqual(all, outingsOf(s, onDay(0, d)))
    n[all.length] += 1
    for (const o of all) {
      assert.ok(o.from >= LET_OUT.morning[0] && o.to < 17.5 && !(o.to > 11.2 && o.from < 14.5), `${o.from}`)
      assert.ok(o.to - o.from >= 1 / 6 - 1e-9 && o.to - o.from <= 1 / 3 + 1e-9)
      starts.add(o.from.toFixed(1))
    }
  }
  assert.ok(n[0] === 0 && n[1] > 800 && n[2] > 800, `${n}`)
  assert.ok(starts.size > 50)
})

test('some days nobody is fishing, some days one, some days two', () => {
  const n = [0, 0, 0]
  for (let d = 0; d < 400; d += 1) n[dayOf(77, BORN, onDay(0, d)).boats] += 1
  assert.ok(n.every((k) => k > 60), `${n}`)
})

test('they grow, and stop', () => {
  for (const girl of [true, false]) {
    for (let a = 4; a < 19; a += 0.5) assert.ok(tall(a + 0.5, girl) >= tall(a, girl))
    assert.equal(tall(40, girl), tall(18, girl))
  }
})
