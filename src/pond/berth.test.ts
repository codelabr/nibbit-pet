// node --test src/pond/berth.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { BERTHS, berthAt, berthOf, type Pond, roomAt, through, wayTo } from './berth.ts'
import { CRAFTS, HALF, styleOf } from './boatArt.ts'
import { downAt, metreAt, Tris } from './far.ts'
import { createFisher } from './fisher.ts'
import type { Round } from './log.ts'
import { dice } from './weather.ts'

const pondOf = (width: number, height: number): Pond => ({ width, water: Math.round((height - 4) * 0.66), leaf: { x: width - 112, y: 48 }, hump: 90 })
const SIZES = [[1024, 700], [1280, 680], [1536, 816], [1920, 1040], [2560, 1400], [3440, 1400]] as const

test('every berth is on the screen, this side of the pond, and out of the way of the frog and its dive', () => {
  for (const [w, h] of SIZES)
    for (const kind of BERTHS)
      for (const craft of CRAFTS)
        for (const u of [0, 0.5, 1]) {
          const pond = pondOf(w, h)
          const b = berthAt(kind, HALF[craft], pond, u)
          const what = `${kind} ${craft} ${w}x${h} at ${u}`
          assert.ok(b.d > 0.45 && b.d < 0.96, `${what}: ${b.d}`)
          assert.ok(roomAt(b, HALF[craft], pond, []) >= 0, what)
          const right = b.x + HALF[craft] * metreAt(b.d)
          const y = pond.water * (1 - b.d)
          // Its leaf, and where it goes in beside it, down at the front.
          if (y < 100) assert.ok(right < pond.leaf.x - 86 - 50, `${what}: ${right}`)
          else if (y < 140) assert.ok(right < pond.leaf.x - 86, `${what}: ${right}`)
        }
})

test('another place every day, the same one all day, never in the lotus, and two boats keep apart', () => {
  const r = dice(5)
  const pond = pondOf(1536, 816)
  const seen = new Set<string>()
  let crowded = 0
  for (let day = 0; day < 300; day += 1) {
    const round: Round[] = Array.from({ length: 7 }, () => {
      const y = pond.water * 0.7 * r()
      return { x: 380 + 1100 * r(), y, r: 100 * (1 - (0.8 * y) / pond.water) * 0.8 }
    })
    const o = { seed: 77, day, half: HALF.hooded, pond, round }
    const b = berthOf(o)
    assert.deepEqual(berthOf(o), b)
    seen.add(b.kind)
    const free = roomAt(b, o.half, pond, round) >= 0
    if (!free) crowded += 1
    const other = berthOf({ ...o, seed: 178, not: [b] })
    if (roomAt(other, o.half, pond, round) >= 0) assert.ok(Math.abs(other.x - b.x) > 60 || Math.abs(other.d - b.d) > 0.05, `day ${day}`)
  }
  assert.equal(seen.size, BERTHS.length)
  assert.ok(crowded < 9, `${crowded} in something`)
  for (let day = 0; day < 40; day += 1) assert.notEqual(berthOf({ seed: 1, day, half: 2, pond, round: [], has: (k) => k !== 'hump' }).kind, 'hump')
})

test('the way there goes round what is in it', () => {
  const rock = (x: number, out: number) => Math.hypot(x, out - 100) < 6
  const [a, b] = [{ x: 0, out: 170 }, { x: 0, out: 60 }]
  assert.ok(through(a, b, rock) > 3)
  const way = wayTo(dice(3), a, b, rock, 0)
  assert.equal(way.length, 2)
  assert.equal(through(a, way[0], rock) + through(way[0], b, rock), 0)
  assert.equal(wayTo(dice(3), a, { x: 80, out: 160 }, rock, 0).length, 1)
})

/** One of them on a pond, without the pond. */
function outing(craft: (typeof CRAFTS)[number], day: number, calm = false) {
  let pond = pondOf(1536, 816)
  let time = 0
  const seen = (x: number, out: number) => {
    const d = downAt(out, pond.water)
    return { x: pond.width / 2 + x * metreAt(d), y: pond.water * (1 - d), d, metre: metreAt(d) }
  }
  const it = createFisher({
    seed: 9,
    style: styleOf(craft, 3),
    calm,
    layer: { tris: new Tris(0), mesh: { position: {} } as never, send() {}, air() {} },
    surface: { ripple() {}, stir() {}, taken: () => false },
    seen,
    world: () => ({ width: pond.width, horizon: pond.water, time, lamp: 0 }),
    near: () => false,
    berth: (half) => berthOf({ seed: 9, day, half, pond, round: [] }),
    blocked: () => false,
  })
  return {
    it,
    at: () => it.debug() as { x: number; y: number; d: number; who: number; tied: number; berth?: string; going: boolean; way: number },
    /** For so long, seconds, or till that is so. */
    run(s: number, each: () => boolean | void = () => {}) {
      for (let i = 0; i < s * 30; i += 1) {
        time += 1 / 30
        it.step(1 / 30)
        if (each()) return i / 30
      }
      return s
    },
    resize(w: number, h: number) {
      const next = pondOf(w, h)
      it.resize(next.width, next.water)
      pond = next
    },
  }
}

test('with nobody out it is tied up when the pond is opened, and stays there', () => {
  for (const craft of CRAFTS) {
    const o = outing(craft, 4)
    o.it.want(true, false)
    const was = o.at()
    assert.equal(was.who, 0)
    assert.equal(was.tied, 1)
    assert.ok(was.d > 0.45, craft)
    o.run(40)
    const { x, y } = o.at()
    assert.ok(Math.hypot(x - was.x, y - was.y) < 0.01, craft)
    // On another size of screen it is by the bank there.
    o.resize(1920, 1040)
    o.it.want(true, false)
    const b = o.it.berth!
    assert.ok(Math.abs(o.at().x - b.x) < 0.01 && Math.abs(o.at().d - b.d) < 1e-6, craft)
  }
})

test('late in the evening it is rowed in and pulled up, without a jump; and in the morning it goes out again', () => {
  for (const [day, craft] of (['basket', 'hooded', 'raft'] as const).entries()) {
    const o = outing(craft, day)
    o.it.want(true, true)
    assert.ok(o.at().d < 0.2)
    assert.equal(o.at().berth, undefined)
    o.run(5)
    o.it.want(true, false)
    let last = { ...o.it.craft }
    const steady = (done: () => boolean) => () => {
      const now = o.it.craft
      assert.ok(Math.hypot(now.x - last.x, now.out - last.out) < 0.07, `${craft} jumped`)
      assert.ok(Math.abs(Math.atan2(Math.sin(now.way - last.way), Math.cos(now.way - last.way))) < 0.03, `${craft} spun`)
      last = { ...now }
      return done()
    }
    const took = o.run(420, steady(() => o.at().who === 0 && o.at().tied === 1))
    assert.ok(took > 40 && took < 400, `${craft} took ${took} s`)
    const b = o.it.berth!
    const at = o.at()
    assert.ok(Math.abs(at.x - b.x) < 1 && Math.abs(at.d - b.d) < 0.002, `${craft}: ${JSON.stringify(at)}`)
    assert.equal(at.tied, 1)
    assert.equal(at.who, 0)
    o.it.want(true, true)
    o.run(420, steady(() => o.at().who === 1 && !o.at().going && o.at().d < 0.3))
    o.run(20)
    assert.equal(o.at().who, 1)
    assert.ok(o.at().d < 0.22, `${craft} out at ${o.at().d}`)
    assert.equal(o.it.berth, null)
  }
})

test('where nothing moves it is in the one place or in the other', () => {
  const o = outing('sampan', 2, true)
  o.it.want(true, true)
  assert.ok(o.at().d < 0.2)
  o.it.want(true, false)
  assert.equal(o.at().tied, 1)
  assert.equal(o.at().who, 0)
  o.it.want(true, true)
  assert.ok(o.at().d < 0.2 && o.at().who === 1 && o.at().tied === 0)
})
