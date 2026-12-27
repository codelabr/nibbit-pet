// node --test src/pond/boat.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { Angler, LINE, ROD } from './angler.ts'
import { Boat, broadside, newPlace, paddleAt, poseAt, PULL, SHAFT, wrap } from './boat.ts'
import { CORNERS, CRAFTS, drawBoat, fleet, styleOf } from './boatArt.ts'
import { downAt, metreAt, outAt, Tris } from './far.ts'
import { dice } from './weather.ts'

const DT = 1 / 60
/** Sends one from `way` to a place `x`, `out` away, and says how it went. */
function trip(way: number, x: number, out: number, dt = DT) {
  const b = new Boat()
  Object.assign(b, { way, x: 0, out: 100 })
  b.go({ x, out: 100 + out })
  const speeds: number[] = []
  let turned = 0
  let t = 0
  let there = false
  while (!there && t < 240) {
    const was = { x: b.x, out: b.out, way: b.way }
    there = b.step(dt)
    t += dt
    const v = Math.hypot(b.x - was.x, b.out - was.out) / dt
    speeds.push(v)
    turned = Math.max(turned, Math.abs(wrap(b.way - was.way)) / dt)
  }
  return { b, t, speeds, turned, off: Math.hypot(b.x - x, b.out - 100 - out) }
}

test('it gets where it is going from any heading, and lies broadside on there', () => {
  for (const way of [0, 0.4, 1.6, 3.1, -2.4, -1.2])
    for (const [x, out] of [[30, 4], [-22, -9], [16, 0], [-40, 12], [8, 26], [-5, -24]]) {
      const { b, t, off } = trip(way, x, out)
      const what = `from ${way} to ${x}, ${out}`
      assert.ok(t < 200, `${what}: still going after ${t} s`)
      assert.ok(off < 5.5, `${what}: ${off.toFixed(1)} m off`)
      assert.ok(Math.abs(Math.cos(b.way)) > 0.85, `${what}: end on, ${b.way}`)
      assert.equal(b.going, false)
    }
})

test('it is moved by strokes: it gathers way, comes and goes with them, and is never jerked', () => {
  const { speeds, turned, t } = trip(0.2, 38, 3)
  const top = Math.max(...speeds)
  assert.ok(top > 0.7 && top < 1.5, `${top} m/s`)
  assert.ok(speeds[60] < 0.35, `off like a shot: ${speeds[60]}`)
  assert.ok(turned < 0.6, `${turned} rad/s`)
  for (let i = 1; i < speeds.length - 1; i += 1) assert.ok(Math.abs(speeds[i] - speeds[i - 1]) / DT < 1, `at ${i}`)
  // On the way it surges with each stroke and slows between them.
  let peaks = 0
  for (let i = 2; i < speeds.length - 1; i += 1) if (speeds[i] > speeds[i - 1] && speeds[i] >= speeds[i + 1] && speeds[i] > 0.6) peaks += 1
  assert.ok(peaks >= 6 && peaks < t / 2, `${peaks} surges in ${t.toFixed(0)} s`)
})

test('it does not slide sideways, and the frame rate makes little difference', () => {
  const b = new Boat()
  b.go({ x: -30, out: 108 })
  for (let i = 0; i < 80 / DT && b.going; i += 1) {
    const was = { x: b.x, out: b.out }
    b.step(DT)
    const side = -(b.x - was.x) * Math.sin(b.way) + (b.out - was.out) * Math.cos(b.way)
    assert.ok(Math.abs(side) / DT < 0.01)
  }
  const [a, c] = [trip(0, 30, 4, 1 / 60), trip(0, 30, 4, 1 / 30)]
  assert.ok(Math.abs(a.t - c.t) < 8, `${a.t} and ${c.t}`)
})

test('the paddle is in the water while it pulls, out of it while it goes forward, and never jumps', () => {
  let last = paddleAt(poseAt('stroke', 0, 1))
  for (let i = 1; i <= 400; i += 1) {
    const p = i / 400
    const now = paddleAt(poseAt('stroke', p % 1, 1))
    for (const k of [0, 1, 2]) assert.ok(Math.abs(now.blade[k] - last.blade[k]) < 0.06, `${p}`)
    const long = Math.hypot(...now.blade.map((v, k) => v - now.top[k]))
    assert.ok(Math.abs(long - SHAFT) < 1e-9, `a shaft of ${long} m`)
    assert.ok(now.top[1] > 0.6 && now.top[1] < 1.25, `a hand at ${now.top[1]} m`)
    const mid = (PULL[0] + PULL[1]) / 2
    if (Math.abs(p - mid) < 0.1) {
      assert.ok(now.blade[1] < -0.05, `${now.blade[1]}`)
      assert.ok(now.blade[0] < last.blade[0], 'pulls back')
    }
    if (p > 0.65 && p < 0.95) assert.ok(now.blade[1] > 0.05)
    last = now
  }
})

test('a new place is on the pond, a way off, and with nothing in it', () => {
  const r = dice(7)
  const room = { x: [-60, 35] as const, out: [70, 110] as const }
  const reeds = (x: number, out: number) => Math.hypot(x - 5, (out - 90) / 3) < 6
  const at = { x: -20, out: 88 }
  for (let i = 0; i < 300; i += 1) {
    const to = newPlace(r, at, room, reeds)
    assert.ok(to)
    assert.ok(to.x >= -60 && to.x <= 35 && to.out >= 70 && to.out <= 110)
    assert.ok(Math.abs(to.x - at.x) >= 14 && !reeds(to.x, to.out))
    Object.assign(at, to)
  }
})

test('broadside is the nearest way of showing its side', () => {
  for (let a = -3.1; a < 3.1; a += 0.1) {
    const b = broadside(a)
    assert.ok(Math.abs(Math.cos(b)) > 0.95)
    assert.ok(Math.abs(wrap(b - a)) < 1.3)
  }
})

test('the angler winds in, lays the rod down, paddles, and fishes again', () => {
  for (const seed of [1, 2, 3]) {
    const a = new Angler(seed)
    const seen = new Set<string>()
    let tip = a.tip()
    let t = 0
    const step = () => {
      a.step(DT, () => {})
      t += DT
      seen.add(a.act)
      const now = a.tip()
      assert.ok(Math.hypot(now[0] - tip[0], now[1] - tip[1]) / DT < 3 * ROD * 6, `${a.act}`)
      tip = now
    }
    for (let i = 0; i < 20 / DT; i += 1) step()
    a.leave()
    t = 0
    while (a.act !== 'row' && t < 30) step()
    assert.equal(a.act, 'row')
    assert.equal(a.laid, 1)
    assert.equal(a.oar, 1)
    for (let i = 0; i < 40 / DT; i += 1) step()
    assert.equal(a.act, 'row')
    a.arrive()
    t = 0
    const doing = (): string => a.act
    while (doing() !== 'wait' && t < 20) step()
    assert.equal(doing(), 'wait')
    assert.ok(a.laid < 0.001 && a.oar < 0.001, `${a.laid} ${a.oar}`)
    for (const act of ['stow', 'take', 'put', 'ready', 'cast']) assert.ok(seen.has(act), act)
  }
})

test('the boat is as long as a boat from the side, shorter end on, and all of it fits', () => {
  const a = new Angler(1)
  a.board()
  const wide = (way: number) => {
    const b = new Boat()
    b.go({ x: 50, out: 0 })
    b.phase = 0.3
    const t = new Tris(4200)
    drawBoat(t, b, a, { x: 0, y: 0, metre: 20, slant: 0.1, way, heel: 0 }, { who: 1, lamp: 1, mirror: 0 })
    drawBoat(t, b, a, { x: 0, y: 0, metre: 20, slant: 0.1, way, heel: 0 }, { who: 1, lamp: 0 })
    assert.ok(t.n < 4200 - 600, `${t.n}`)
    let [x0, x1] = [Infinity, -Infinity]
    for (let i = 0; i < t.n; i += 1) {
      assert.ok(Number.isFinite(t.data[i * 4]) && Number.isFinite(t.data[i * 4 + 1]))
      if (t.data[i * 4 + 2] === 2) continue
      x0 = Math.min(x0, t.data[i * 4])
      x1 = Math.max(x1, t.data[i * 4])
    }
    return (x1 - x0) / 20
  }
  assert.ok(wide(0) > 4.3 && wide(0) < 5.6, `${wide(0)}`)
  assert.ok(wide(Math.PI / 2) < 2.6, `${wide(Math.PI / 2)}`)
})

test('metres out over the water and px down it are the same place', () => {
  for (const d of [0.02, 0.1, 0.19, 0.5]) assert.ok(Math.abs(downAt(outAt(d, 640), 640) - d) < 1e-9)
  // Twice as far off, half as big.
  const [near, far] = [outAt(0.3, 640), outAt(0.05, 640)]
  assert.ok(Math.abs(metreAt(0.3) / metreAt(0.05) - far / near) < 1e-9)
})

test('from the last fish to the first stroke and back, nothing in the boat jumps', () => {
  for (const seed of [1, 2, 3, 4]) {
    const a = new Angler(seed)
    const b = new Boat()
    Object.assign(b, { x: 0, out: 90, way: seed })
    // The hand on the shaft, the blade, the back: how fast each goes, and how suddenly that changes.
    const parts = () => {
      const p = paddleAt(b.pose)
      const lean = a.lean + (b.pose.reach - a.lean) * a.oar
      return [...p.top, ...p.blade, lean * 0.7, a.laid, a.oar, a.reach, ...a.along(0.5)]
    }
    let was = parts()
    let v = was.map(() => 0)
    let going = 0
    let trips = 0
    const doing = (): string => a.act
    for (let i = 0; i < 260 / DT; i += 1) {
      if (i === Math.round(20 / DT) || i === Math.round(150 / DT)) a.leave()
      a.step(DT, () => {})
      if (doing() === 'row' && !b.going && going === 0) {
        b.go({ x: b.x + (trips % 2 ? -22 : 22), out: 95 - 8 * (trips % 2) })
        going = 1
        trips += 1
      }
      if (b.step(DT)) {
        a.arrive()
        going = 0
      }
      const now = parts()
      const speed = now.map((n, k) => (n - was[k]) / DT)
      speed.forEach((s, k) => {
        assert.ok(Math.abs(s) < 7, `${a.act} ${b.doing} ${b.phase.toFixed(2)}: part ${k} at ${s.toFixed(1)}`)
        assert.ok(Math.abs(s - v[k]) < 1.6, `${a.act} ${b.doing} ${b.phase.toFixed(2)}: part ${k} jerks by ${(s - v[k]).toFixed(1)}`)
      })
      was = now
      v = speed
    }
    assert.equal(trips, 2)
  }
})

test('a fish comes to the hand because the rod stands up, on a line that is as long as it is', () => {
  let caught = 0
  for (const seed of [3, 7, 11]) {
    const a = new Angler(seed)
    for (let i = 0; i < 400 / DT; i += 1) {
      const was: string = a.act
      a.step(DT, () => {})
      const [tx, ty] = a.tip()
      const far = Math.hypot(a.float[0] - tx, a.float[1] - ty)
      if (a.act === 'lift' || a.act === 'cast') assert.ok(far < LINE * 1.01, `${a.act}: ${far} m of line`)
      if (a.act === 'hold' && was === 'take in' && a.fish) {
        caught += 1
        assert.ok(a.rod > 1.5, `the rod at ${a.rod}`)
        assert.ok(Math.abs(a.float[0] + 0.3) < 0.8, `the fish at ${a.float}`)
      }
    }
  }
  assert.ok(caught >= 3, `${caught} fish`)
})

test('no two boats out are the same, and each kind keeps within what there is to draw with', () => {
  const seen = new Set<string>()
  for (let seed = 1; seed < 60; seed += 1)
    for (let day = 0; day < 20; day += 1) {
      const two = fleet(seed, day, 2)
      assert.equal(two.length, 2)
      assert.notEqual(two[0].craft, two[1].craft)
      assert.notEqual(two[0].shirt, two[1].shirt)
      assert.equal(two[0].craft, fleet(seed, day + 7, 2)[0].craft, 'the first is always theirs')
      for (const s of two) seen.add(s.craft)
    }
  assert.equal(seen.size, CRAFTS.length)
  for (const craft of CRAFTS)
    for (const way of [0, 0.9, 1.57, 2.6, 3.14, 4.2, 5.5]) {
      const b = new Boat()
      b.way = way
      const t = new Tris(CORNERS)
      for (const mirror of [0.3, undefined]) drawBoat(t, b, new Angler(4), { x: 0, y: 0, metre: 60, slant: 0.1, way, heel: 0.03 }, { who: 1, lamp: 1, mirror, style: styleOf(craft, 5) })
      assert.ok(t.n > 500 && t.n < CORNERS - 1500, `${craft}: ${t.n}`)
      for (let i = 0; i < t.n * 4; i += 1) assert.ok(Number.isFinite(t.data[i]), craft)
    }
})
