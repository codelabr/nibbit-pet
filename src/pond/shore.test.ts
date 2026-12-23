import assert from 'node:assert/strict'
import test from 'node:test'
import { Angler } from './angler.ts'
import { drawBeast, foot, ON } from './cattleArt.ts'
import { ashore, METRE, Tris } from './far.ts'
import { type Beast, Herd, stride, WALK } from './herd.ts'
import { sizeAt } from './depth.ts'

const FIELD = { from: -40, to: 32, deep: 14, edge: 128 }
const DT = 1 / 30
const herdAt = (seed: number, sun = 40, heat = 0) => {
  const h = new Herd(seed)
  h.layout(FIELD)
  h.hours(sun, heat)
  return h
}
/** The box round one, metres, drawn where its feet are. */
const boxOf = (b: Beast) => {
  const t = new Tris(4000)
  drawBeast(t, b, (x, y) => [x, y], 1)
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (let i = 0; i < t.n; i += 1) {
    x0 = Math.min(x0, t.data[i * 4])
    x1 = Math.max(x1, t.data[i * 4])
    y0 = Math.min(y0, t.data[i * 4 + 1])
    y1 = Math.max(y1, t.data[i * 4 + 1])
  }
  assert.ok(t.n * 4 < t.data.length)
  return { x0, x1, y0, y1 }
}

test('one measure for all of it: a cow over there is a cow by the willow, and smaller further back', () => {
  const near = ashore(0, 560)
  assert.equal(near.up, 0)
  assert.ok(Math.abs(near.metre - METRE * sizeAt(0)) < 1e-9)
  const back = ashore(14, 560)
  assert.ok(back.metre < near.metre && back.metre > near.metre * 0.85 && back.up > 8 && back.up < 20)
})

test('cattle are the size of cattle, stand on the grass, and lie down on it', () => {
  for (const b of herdAt(5).beasts.filter((o) => o.size >= 0.94)) {
    Object.assign(b, { head: 0, down: 0, way: 0, wayTo: 0, speed: 0 })
    const up = boxOf(b)
    assert.ok(up.y0 > -0.12 && up.y0 < 0.1, `feet at ${up.y0}`)
    assert.ok(up.y1 > 1.2 && up.y1 < 2.1, `${b.kind} ${up.y1} m high`)
    assert.ok(up.x1 - up.x0 > 2 && up.x1 - up.x0 < 3.2, `${b.kind} ${up.x1 - up.x0} m long`)
    b.head = 1
    const down = boxOf(b)
    assert.ok(down.y1 < 1.6, 'its head is down')
    Object.assign(b, { head: 0, down: 1 })
    const lying = boxOf(b)
    assert.ok(lying.y1 < up.y1 - 0.35 && lying.y0 > -0.12, `lying ${lying.y0}..${lying.y1}`)
  }
})

test('a foot on the ground stays where it was put', () => {
  const b = herdAt(9).beasts[0]
  for (const speed of [0.28, WALK]) {
    b.speed = speed
    b.gait = 0.01
    let x = 0
    const at: number[] = []
    // One foot, through the time it is down.
    while (b.gait < ON - 0.01) {
      at.push(x + foot(b, 0)[0])
      x += speed * DT
      b.gait += (speed * DT) / stride(b)
    }
    assert.ok(Math.max(...at) - Math.min(...at) < 0.01, `${speed}: slid ${Math.max(...at) - Math.min(...at)}`)
  }
})

test('an hour on the meadow: no faster than a walk, head first, inside it, and a bit of everything', () => {
  for (const seed of [1, 2, 3]) {
    const h = herdAt(seed)
    const doing = new Map<string, number>()
    let walked = 0
    for (let i = 0; i < 3600 / DT; i += 1) {
      const was = h.beasts.map((b) => [b.x, b.back])
      h.step(DT)
      h.beasts.forEach((b, n) => {
        const vx = (b.x - was[n][0]) / DT
        const v = Math.hypot(vx, (b.back - was[n][1]) / DT)
        assert.ok(v < WALK * 1.2, `${v} m/s`)
        if (Math.abs(vx) > 0.02) assert.ok(vx * Math.cos(b.way) > 0, 'backwards')
        assert.ok(b.x > FIELD.from - 2 && b.x < FIELD.to + 2 && b.back > 0 && b.back < FIELD.deep, `${b.x}, ${b.back}`)
        doing.set(b.doing, (doing.get(b.doing) ?? 0) + DT)
        walked += v * DT
      })
    }
    const all = 3600 * h.beasts.length
    assert.ok((doing.get('graze') ?? 0) > all * 0.35, `grazing ${(doing.get('graze') ?? 0) / all}`)
    for (const d of ['stand', 'walk', 'lie']) assert.ok((doing.get(d) ?? 0) > 0, `${seed}: never ${d}`)
    assert.ok(walked / h.beasts.length > 30 && walked / h.beasts.length < 1500, `${walked / h.beasts.length} m each`)
  }
})

test('nobody is a statue: in any five seconds something of each one moves', () => {
  const h = herdAt(6)
  const a = new Angler(6)
  for (let i = 0; i < 600; i += 1) h.step(DT)
  for (let k = 0; k < 60; k += 1) {
    const lo = h.beasts.map((b) => [b.tail, b.bite, b.x, b.head])
    const most = h.beasts.map(() => 0)
    const [rod, lean] = [a.rod, a.lean]
    let angler = 0
    for (let i = 0; i < 5 / DT; i += 1) {
      h.step(DT)
      a.step(DT, () => {})
      angler = Math.max(angler, Math.abs(a.rod - rod), Math.abs(a.lean - lean))
      h.beasts.forEach((b, n) => (most[n] = Math.max(most[n], ...[b.tail, b.bite, b.x, b.head].map((v, j) => Math.abs(v - lo[n][j])))))
    }
    assert.ok(Math.min(...most) > 0.15, `${k}: ${most.map((m) => m.toFixed(2))}`)
    assert.ok(angler > 0.03, `${k}: the angler ${angler}`)
  }
})

test('they go home at dusk, on foot, and come back in the morning', () => {
  const h = herdAt(4)
  assert.ok(h.beasts.every((b) => !b.away))
  h.hours(-1, 0)
  assert.ok(h.beasts.every((b) => !b.away), 'nothing vanishes')
  for (let i = 0; i < 600 / DT; i += 1) h.step(DT)
  assert.ok(h.beasts.every((b) => b.away), h.beasts.map((b) => `${b.doing} ${b.x.toFixed(0)}`).join(' '))
  h.hours(5, 0)
  assert.ok(h.beasts.every((b) => !b.away && b.x < -FIELD.edge))
  for (let i = 0; i < 400 / DT; i += 1) h.step(DT)
  assert.ok(h.beasts.every((b) => b.x > FIELD.from - 2 && b.x < FIELD.to + 2))
  // Opened at night there is nobody there, and nobody walks in.
  assert.ok(herdAt(4, -30).beasts.every((b) => b.away))
})

test('the angler mostly waits, casts now and then, and the rod never jumps', () => {
  const a = new Angler(7)
  let waited = 0
  let casts = 0
  let was = a.rod
  let float = a.float
  for (let i = 0; i < 1800 / DT; i += 1) {
    a.step(DT, (_, s) => (casts += s === 0.3 ? 1 : 0))
    if (a.act === 'wait') waited += DT
    assert.ok(Math.abs(a.rod - was) < 0.35, `${a.act}: ${was} to ${a.rod}`)
    assert.ok(Math.hypot(a.float[0] - float[0], a.float[1] - float[1]) < 1.3, `${a.act}: the float jumped`)
    was = a.rod
    float = a.float
  }
  assert.ok(waited > 1800 * 0.65 && casts > 30 && casts < 100, `${waited} s, ${casts} casts`)
})
