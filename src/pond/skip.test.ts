// node --test src/pond/skip.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromFlick, type Happening, MAX_SPEED, onScreen, onWater, type Solid, Stone, wayFrom } from './skip.ts'

const V = { middle: 755, horizon: 483 }

/** A throw from the basket, all the way: what happened, and how far it got. */
function thrown(vx: number, vy: number, solids: Solid[] = [], from = { x: 230, y: 60 }) {
  const { speed, down } = fromFlick(vx, vy)
  const a = onWater(V, from.x, from.y)
  const s = new Stone(a, wayFrom(V, from.x, from.y, vx, -vy), speed, down)
  const all: Happening[] = []
  const at: { x: number; y: number }[] = []
  for (let i = 0; i < 60 * 30 && !s.sunk; i += 1) {
    s.step(1 / 60, V, solids, (h) => all.push(h))
    at.push(onScreen(V, s))
  }
  assert.ok(s.sunk, 'it always goes under')
  return { s, all, at, metres: Math.hypot(s.x - a.x, s.out - a.out), end: onScreen(V, s) }
}

const solid = (s: Partial<Solid> & { x: number; y: number }): Solid => ({ id: s, rx: 30, ry: 10, top: 40, kind: 'hard', sound: 'stone', keep: 0.45, ...s })

test('it goes as far as an arm throws, and never to the far bank', () => {
  for (let f = 0; f <= 9000; f += 150)
    for (const [x, y] of [[0, -1], [1, -1], [-1, -0.7], [1, -0.1]]) {
      const n = Math.hypot(x, y)
      const { metres, end } = thrown((f * x) / n, (f * y) / n)
      assert.ok(metres < 45, `${metres} m`)
      assert.ok(end.d > 0.4, `${end.d} down the water`)
    }
  assert.ok(thrown(0, -5000).metres > 22)
})

test('each skip is shorter than the last, and closer together the further off', () => {
  for (const f of [700, 1500, 4000]) {
    const { all } = thrown(f * 0.3, -f)
    const down = all.filter((h) => h.what === 'skip').map((h) => h.y)
    assert.ok(down.length > 3)
    const gaps = down.slice(1).map((y, i) => y - down[i])
    gaps.slice(1).forEach((g, i) => assert.ok(g < gaps[i], `${gaps}`))
  }
})

test('a harder and a flatter throw skips more; a poke of a stone does not at all', () => {
  assert.ok(thrown(500, -1700).s.bounces > thrown(180, -600).s.bounces)
  assert.ok(thrown(700, -2400).s.bounces >= 8)
  assert.equal(thrown(20, -60).s.bounces, 0)
  assert.equal(thrown(0, 1200).s.bounces, 0, 'down into the water, it goes in')
  assert.ok(fromFlick(0, -1e6).speed <= MAX_SPEED)
})

test('a straight flick is a straight line over the water, whichever way', () => {
  const { at } = thrown(900, -900)
  const [a, b] = [at[0], at[at.length - 1]]
  for (const p of at) {
    const off = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y)
    assert.ok(Math.abs(off) < 1.5, `${off} px off the line`)
  }
})

test('off a stone in its way it comes back or goes off to one side, slower, and goes under', () => {
  for (const x of [215, 222, 230, 238, 246]) {
    const { all, at, s } = thrown(0, -2500, [solid({ x, y: 130 })])
    const hit = all.find((h) => h.what === 'knock')
    assert.ok(hit, `at ${x}`)
    assert.ok(all.filter((h) => h.what === 'knock').length < 8)
    // Never through it.
    for (const p of at) assert.ok(((p.x - x) / 30) ** 2 + ((p.y - 130) / 10) ** 2 > 0.8 || s.h > 0, `inside at ${p.x} ${p.y}`)
    assert.ok(s.speed < 14)
  }
  // Square on, it does not skip away again.
  const { end } = thrown(0, -2500, [solid({ x: 230, y: 130 })])
  assert.ok(end.y < 130)
})

test('what it is high enough for it goes over', () => {
  const low = solid({ x: 230, y: 74, top: 2, ry: 3 })
  assert.equal(thrown(0, -2500, [low]).all.filter((h) => h.what === 'knock').length, 0)
})

test('stalks slow it, once each; a leaf gives and lets it go on; earth keeps it', () => {
  const free = thrown(0, -2500)
  let bent = 0
  const reeds = thrown(0, -2500, [solid({ x: 230, y: 130, kind: 'stalks', keep: 0.5, top: 90, hit: () => (bent += 1) })])
  assert.equal(bent, 1)
  assert.ok(reeds.metres < free.metres * 0.8 && reeds.metres > 3)

  let dips = 0
  const leaf = thrown(0, -2500, [solid({ x: 230, y: 130, ry: 24, kind: 'leaf', keep: 0.6, top: 2, hit: () => (dips += 1) })])
  assert.ok(dips >= 1)
  assert.ok(leaf.metres < free.metres && leaf.s.bounces > 0)

  const land = thrown(0, -2500, [solid({ x: 230, y: 160, rx: 90, ry: 14, kind: 'land', top: 20 })])
  assert.equal(land.all.at(-1)?.what, 'stop')
})
