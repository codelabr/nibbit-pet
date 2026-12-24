// node --test src/pond/egrets.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { CRUISE, Egrets, outside } from './egrets.ts'
import { drawEgret } from './egretArt.ts'
import { Tris } from './far.ts'
import { Herd } from './herd.ts'

const FIELD = { from: -40, to: 32, deep: 14, edge: 108 }
const DT = 1 / 60
function meadow(seed: number, sun = 40) {
  const herd = new Herd(seed)
  herd.layout(FIELD)
  herd.hours(sun, 0)
  const flock = new Egrets(seed, herd.beasts)
  flock.layout(FIELD)
  flock.hours(sun, false)
  const step = () => {
    herd.step(DT)
    flock.step(DT)
  }
  return { herd, flock, step }
}
const down = (d: string) => d === 'stand' || d === 'walk'

test('they come, stay and go, one at a time and all together, and never jump', () => {
  let onBacks = 0
  let alone = 0
  let visits = 0
  for (const seed of [1, 2, 3, 4]) {
    const { flock, step } = meadow(seed)
    let mode = flock.mode
    for (let i = 0; i < 900 / DT; i += 1) {
      const was = flock.birds.map((b) => ({ x: b.x, back: b.back, up: b.up, doing: b.doing }))
      step()
      flock.birds.forEach((b, n) => {
        const w = was[n]
        // Nobody is there, or gone, in the middle of the sky.
        if ((w.doing === 'away') !== (b.doing === 'away')) assert.ok(Math.abs(b.x) > outside(FIELD, b.back) - 8, `${w.doing} to ${b.doing} at ${b.x}, ${b.back} back`)
        if (b.doing === 'away' && w.doing !== 'away') assert.ok(Math.abs(b.x) > outside(FIELD, b.back))
        if (w.doing === 'away' || b.doing === 'away') return
        const v = Math.hypot(b.x - w.x, b.back - w.back, b.up - w.up) / DT
        assert.ok(v < CRUISE * 1.75, `${seed} ${i} ${w.doing} to ${b.doing}: ${v} m/s`)
        assert.ok(b.up >= -0.01, `under the grass: ${b.up}`)
        if (b.doing === 'leave' && flock.mode === 'here' && w.doing !== 'leave') alone += 1
        if (down(b.doing) && b.spot.on) onBacks += DT
      })
      if (flock.mode !== mode && flock.mode === 'here') visits += 1
      mode = flock.mode
    }
  }
  assert.ok(visits >= 8, `${visits} visits`)
  assert.ok(onBacks > 60, `${onBacks} s on somebody's back`)
  assert.ok(alone > 3, `${alone} left by themselves`)
})

test('each lands within half a minute of coming over, at its own spot, slowly', () => {
  for (const seed of [5, 6, 7]) {
    const { flock, step } = meadow(seed)
    for (let i = 0; i < 400 / DT && flock.mode !== 'coming'; i += 1) step()
    assert.equal(flock.mode, 'coming')
    let t = 0
    const speed = flock.birds.map(() => 0)
    const doing = flock.birds.map((b) => b.doing)
    while (flock.mode === 'coming' && t < 90) {
      flock.birds.forEach((b, n) => {
        if (!down(b.doing)) speed[n] = Math.hypot(...b.v)
        doing[n] = b.doing
      })
      step()
      t += DT
    }
    assert.ok(t < 60, `${seed}: still up after ${t} s: ${doing}`)
    assert.ok(Math.max(...speed) < 3.2, `touched down at ${speed.map((v) => v.toFixed(1))}`)
    const spots = flock.birds.map((b) => (b.spot.on ? b.spot.on.x + b.spot.along : b.spot.x))
    assert.ok(new Set(spots.map((x) => x.toFixed(2))).size >= spots.length - 1)
  }
})

test('they fly the way they face', () => {
  const { flock, step } = meadow(8)
  let wrong = 0
  let all = 0
  for (let i = 0; i < 600 / DT; i += 1) {
    step()
    for (const b of flock.birds) {
      if (b.doing === 'away' || down(b.doing) || Math.hypot(b.v[0], b.v[1]) < 2.5) continue
      all += 1
      if (b.v[0] * Math.cos(b.way) + b.v[1] * Math.sin(b.way) < 0) wrong += 1
    }
  }
  assert.ok(all > 1000 && wrong < all * 0.01, `${wrong} of ${all}`)
})

test('at dusk they leave, and at night or in the rain none come', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { flock, step } = meadow(seed)
    for (let i = 0; i < 300 / DT && flock.mode !== 'here'; i += 1) step()
    flock.hours(0, false)
    for (let i = 0; i < 80 / DT; i += 1) step()
    assert.ok(flock.birds.every((b) => b.doing === 'away'), `${seed}: ${flock.mode} ${flock.birds.map((b) => b.doing)}`)
    for (let i = 0; i < 400 / DT; i += 1) step()
    assert.equal(flock.mode, 'gone')
  }
})

test('one is as big as an egret is, standing and flying', () => {
  const { flock } = meadow(3)
  const b = flock.birds[0]
  const box = () => {
    const t = new Tris(600)
    drawEgret(t, b, [0, 0], 1, 0.12, 1)
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
    // Lines keep a least width in px, which at a metre to a px is a wide one.
    for (let i = 0; i < t.n; i += 1) {
      x0 = Math.min(x0, t.data[i * 4] / 1)
      x1 = Math.max(x1, t.data[i * 4])
      y0 = Math.min(y0, t.data[i * 4 + 1])
      y1 = Math.max(y1, t.data[i * 4 + 1])
    }
    assert.ok(t.n > 40 && t.n < 200, `${t.n} corners`)
    return { w: x1 - x0, h: y1 - y0 }
  }
  Object.assign(b, { way: 0, fold: 1, peck: 0, rear: 0, doing: 'stand' })
  const up = box()
  assert.ok(up.h > 0.7 && up.h < 2.1, `${up.h}`)
  Object.assign(b, { way: Math.PI / 2, fold: 0, deep: 0, doing: 'travel' })
  const flying = box()
  assert.ok(flying.w > 1.2 && flying.w < 2.6, `${flying.w}`)
})
