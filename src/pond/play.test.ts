// node --test src/pond/play.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Play } from './play.ts'
import { dice } from './weather.ts'

const far = (a: number, b: number) => (a === b ? 0 : 1.1)

/** A whole visit: everything checked on the way. */
function visit(seed: number, ages: number[], stones = 9, lasts?: number) {
  const p = new Play(dice(seed), ages, stones, far, false, lasts)
  const seen = new Set<string>()
  let reached = 0
  let splashes = 0
  let t = 0
  let longest = 0
  const idleFor = ages.map(() => 0)
  for (; p.mood !== 'gone' && t < 900; t += 1 / 30) {
    const was = p.kids.map((k) => ({ at: k.at, to: k.to }))
    p.step(1 / 30, () => (splashes += 1))
    p.kids.forEach((k, i) => {
      seen.add(k.act)
      if (p.onRing(k.at)) reached |= 1 << i
      assert.ok(k.u >= 0 && k.u <= 1)
      // From one place to the next, and never a jump over one.
      if (k.at !== was[i].at) assert.ok(k.at === was[i].to, `${was[i].at} -> ${k.at}`)
      idleFor[i] = k.at === k.to && k.act === 'stand' ? idleFor[i] + 1 / 30 : 0
      if (p.mood === 'play') longest = Math.max(longest, idleFor[i])
      assert.ok(k.still < 60 || p.mood !== 'play', `${k.still} s in one place`)
    })
    for (const a of p.kids) for (const b of p.kids) if (a !== b && a.at !== 0 && a.at === a.to && b.at === b.to) assert.notEqual(a.at, b.at, 'two on one stone')
  }
  return { p, t, seen, reached, splashes, longest }
}

test('they come, all get to the tree, play, and all go home', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const n = 1 + (seed % 5)
    const ages = Array.from({ length: n }, (_, i) => 5 + ((seed + i * 2) % 9))
    const { p, t, reached } = visit(seed * 131, ages)
    assert.equal(p.mood, 'gone', `seed ${seed}: still ${p.mood} ${JSON.stringify(p.kids.map((k) => [k.at, k.to, k.goal, k.act]))}`)
    assert.equal(reached, (1 << n) - 1)
    assert.ok(t > 60 && t < 330, `${t}`)
  }
})

test('small ones do not stand about for long, and do all sorts of things', () => {
  const all = new Set<string>()
  let splashes = 0
  for (let seed = 1; seed <= 20; seed += 1) {
    const v = visit(seed * 977, [6, 7, 8, 9])
    v.seen.forEach((a) => all.add(a))
    splashes += v.splashes
    assert.ok(v.longest < 4, `${v.longest} s with nothing to do`)
  }
  for (const act of ['run', 'splash', 'wave', 'balance', 'jump', 'laugh', 'point']) assert.ok(all.has(act), act)
  assert.ok(splashes > 20)
})

test('a quarter of an hour of it is not all running in and out over the stones', () => {
  for (let seed = 1; seed <= 8; seed += 1) {
    const p = new Play(dice(seed * 31), [5, 6, 7, 8, 9], 9, far, true, 900)
    let trips = 0
    let moving = 0
    let all = 0
    for (let t = 0; p.mood === 'play'; t += 1 / 30) {
      const was = p.kids.map((k) => k.at)
      p.step(1 / 30, () => {})
      p.kids.forEach((k, i) => {
        if (p.onRing(was[i]) && !p.onRing(k.at)) trips += 1
        if (k.at !== k.to) moving += 1
        all += 1
      })
    }
    assert.ok(trips > 2 && trips < 60, `${trips} times out over the stones`)
    assert.ok(moving / all < 0.45, `on the move ${moving / all}`)
  }
})

test('called home, they are gone inside half a minute, whatever they were doing', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    const p = new Play(dice(seed), [6, 8, 9, 7, 5], 9, far, true)
    for (let i = 0; i < 30 * (5 + seed); i += 1) p.step(1 / 30, () => {})
    p.leave()
    let t = 0
    for (; p.mood !== 'gone' && t < 60; t += 1 / 30) p.step(1 / 30, () => {})
    assert.ok(t < 30, `${t}`)
  }
})
