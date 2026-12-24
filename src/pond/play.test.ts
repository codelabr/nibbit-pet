// node --test src/pond/play.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moundTop, WILLOW_MOUND } from '../pet/paint/land.ts'
import { landOf, onMound } from './mound.ts'
import { Play } from './play.ts'
import { APART, gap, PASS } from './walk.ts'
import { dice } from './weather.ts'

const far = (a: number, b: number) => (a === b ? 0 : 1.1)
/** The hump of a pond some years old, and of a new one. */
const OLD = landOf(1.81, 62, 21)
const NEW = landOf(1.23, 62, 31)
const make = (seed: number, ages: number[], o: { stones?: number; there?: boolean; lasts?: number; land?: typeof OLD } = {}) =>
  new Play({ r: dice(seed), ages, stones: o.stones ?? 9, far, land: () => o.land ?? OLD, there: o.there, lasts: o.lasts })

const PAIRS = (p: Play) => p.kids.flatMap((a, i) => p.kids.slice(i + 1).map((b) => [a, b] as const))

/** What is true of any moment of it. */
function sound(p: Play, land: typeof OLD) {
  for (const k of p.kids) {
    assert.ok(k.u >= 0 && k.u <= 1)
    if (!p.ashore(k)) continue
    assert.ok(Math.hypot(k.x / land.rx, k.z / land.rz) < 1.001, 'off the edge')
    assert.ok(Math.hypot(k.x - land.tree.x, k.z - land.tree.z) > land.tree.r + 0.1, 'in the tree')
  }
  for (const [a, b] of PAIRS(p)) {
    if (p.ashore(a) && p.ashore(b)) assert.ok(gap(a, b) > PASS * 0.93 && (a.path || b.path || gap(a, b) > APART * 0.9), `${gap(a, b)} m from each other`)
    else if (a.at !== 0 && a.at === a.to && b.at === b.to) assert.notEqual(a.at, b.at, 'two on one stone')
  }
}

/** A whole visit: everything checked on the way. */
function visit(seed: number, ages: number[], land = OLD) {
  const p = make(seed, ages, { land })
  const seen = new Set<string>()
  let reached = 0
  let splashes = 0
  let t = 0
  let longest = 0
  const idleFor = ages.map(() => 0)
  for (; p.mood !== 'gone' && t < 900; t += 1 / 30) {
    const was = p.kids.map((k) => ({ at: k.at, to: k.to, x: k.x, z: k.z }))
    p.step(1 / 30, () => (splashes += 1))
    sound(p, land)
    p.kids.forEach((k, i) => {
      seen.add(k.act)
      if (p.ashore(k)) reached |= 1 << i
      // From one place to the next, and never a jump over one; and no leaps on the grass either.
      if (k.at !== was[i].at) assert.ok(k.at === was[i].to, `${was[i].at} -> ${k.at}`)
      else if (p.ashore(k)) assert.ok(Math.hypot(k.x - was[i].x, k.z - was[i].z) < 0.2, 'jerked')
      idleFor[i] = k.at === k.to && !k.path && k.act === 'stand' ? idleFor[i] + 1 / 30 : 0
      if (p.mood === 'play') longest = Math.max(longest, idleFor[i])
      assert.ok(k.still < 70 || p.mood !== 'play', `${k.still} s in one place`)
    })
  }
  return { p, t, seen, reached, splashes, longest }
}

test('the hump is ground: nobody on it is over its skyline, or down in the water', () => {
  for (const land of [OLD, NEW])
    for (let a = 0; a < 6.3; a += 0.1)
      for (const d of [0.4, 1]) {
        const { x, y } = onMound(land, land.rx * d * Math.cos(a), land.rz * d * Math.sin(a))
        assert.ok(y < -moundTop(x, WILLOW_MOUND.w, WILLOW_MOUND.h) - 2, `${x} ${y}: over the skyline`)
        assert.ok(y > -5, `${x} ${y}: in the water`)
      }
})

test('they come, all get to the tree, play, and all go home', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const n = 1 + (seed % 5)
    const ages = Array.from({ length: n }, (_, i) => 5 + ((seed + i * 2) % 9))
    const { p, t, reached } = visit(seed * 131, ages, seed % 3 ? OLD : NEW)
    assert.equal(p.mood, 'gone', `seed ${seed}: still ${p.mood} ${JSON.stringify(p.kids.map((k) => [k.at, k.to, k.goal, k.act]))}`)
    assert.equal(reached, (1 << n) - 1)
    assert.ok(t > 60 && t < 330, `${t}`)
  }
})

test('nobody stands in the doorway: five of them are in within half a minute of the first', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const p = make(seed * 17, [5, 6, 7, 8, 9], { land: seed % 2 ? OLD : NEW, lasts: 300 })
    let first = 0
    let t = 0
    for (; !p.kids.every((k) => p.ashore(k)) && t < 90; t += 1 / 30) {
      p.step(1 / 30, () => {})
      if (!first && p.kids.some((k) => p.ashore(k))) first = t
    }
    assert.ok(t - first < 30, `seed ${seed}: ${(t - first).toFixed(1)} s`)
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
  for (const act of ['run', 'splash', 'wave', 'balance', 'jump', 'laugh', 'point', 'rest', 'poke', 'talk']) assert.ok(all.has(act), act)
  assert.ok(splashes > 20)
})

test('a quarter of an hour of it is not all running in and out over the stones', () => {
  for (let seed = 1; seed <= 8; seed += 1) {
    const p = make(seed * 31, [5, 6, 7, 8, 9], { there: true, lasts: 900 })
    let trips = 0
    let moving = 0
    let all = 0
    for (let t = 0; p.mood === 'play'; t += 1 / 30) {
      const was = p.kids.map((k) => k.at)
      p.step(1 / 30, () => {})
      sound(p, OLD)
      p.kids.forEach((k, i) => {
        if (was[i] === p.hump && k.at !== p.hump) trips += 1
        if (k.at !== k.to || k.path) moving += 1
        all += 1
      })
    }
    assert.ok(trips > 2 && trips < 60, `${trips} times out over the stones`)
    assert.ok(moving / all < 0.45, `on the move ${moving / all}`)
  }
})

test('called home, they are gone inside half a minute, whatever they were doing', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    const p = make(seed, [6, 8, 9, 7, 5], { there: true, lasts: 300, land: seed % 2 ? OLD : NEW })
    for (let i = 0; i < 30 * (5 + seed); i += 1) p.step(1 / 30, () => {})
    p.leave()
    let t = 0
    for (; p.mood !== 'gone' && t < 60; t += 1 / 30) p.step(1 / 30, () => {})
    assert.ok(t < 32, `seed ${seed}: ${t} ${JSON.stringify(p.kids.map((k) => [k.at, k.to, k.goal, k.act, k.t, k.lasts]))}`)
  }
})

test('nobody treads on the spot, shakes, or turns to and fro: whoever sets out gets there', () => {
  let walks = 0
  for (const land of [OLD, NEW])
    for (let seed = 1; seed <= 14; seed += 1) {
      const n = 3 + (seed % 3)
      const p = make(seed * 53, Array.from({ length: n }, (_, i) => 5 + ((seed + 3 * i) % 10)), { land, there: seed % 2 > 0, lasts: 400 })
      const since = p.kids.map(() => 0)
      const last = p.kids.map(() => ({ x: 0, z: 0, on: false }))
      const turns = p.kids.map(() => 0)
      for (let t = 0; p.mood !== 'gone' && t < 700; t += 1 / 60) {
        // Called at any moment of it, and stones flying by.
        if (Math.abs(t - 200 - seed * 7) < 0.005) p.notice()
        const was = p.kids.map((k) => ({ x: k.x, z: k.z, path: k.path, shore: p.ashore(k) }))
        p.step(1 / 60, () => {})
        p.kids.forEach((k, i) => {
          const [dx, dz] = [k.x - was[i].x, k.z - was[i].z]
          const moved = Math.hypot(dx, dz)
          if (!p.ashore(k) || !was[i].shore) return (last[i].on = false)
          // Only whoever is on their way anywhere moves at all.
          if (!was[i].path && !k.path) assert.ok(moved < 1e-9, 'pushed about')
          if (was[i].path && was[i].path === k.path) {
            since[i] += 1 / 60
            assert.ok(since[i] < 0.35 || k.v > 0.04, 'treading on the spot')
            assert.ok(since[i] < 7, `${since[i]} s on one way`)
            if (last[i].on && moved > 1e-5 && dx * last[i].x + dz * last[i].z < 0) turns[i] += 1
            if (moved > 1e-5) last[i] = { x: dx, z: dz, on: true }
          } else {
            if (k.path && k.path !== was[i].path) walks += 1
            since[i] = 0
            last[i].on = false
          }
        })
      }
      assert.equal(p.mood, 'gone')
      assert.deepEqual(turns, p.kids.map(() => 0), 'turned about on their way')
    }
  assert.ok(walks > 300, `${walks} ways walked`)
})

test('one after the other: nobody comes up while the one before is still on the way to the first stone', () => {
  for (let seed = 1; seed <= 20; seed += 1) {
    const p = make(seed, [5, 6, 7, 8, 9])
    for (let t = 0; t < 40; t += 1 / 30) {
      p.step(1 / 30, () => {})
      assert.ok(p.kids.filter((k) => k.at === 0 && k.to === 1).length <= 1)
    }
  }
})
