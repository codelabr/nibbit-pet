// node --test src/pond/berth.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { BERTHS, berthAt, berthOf, middleOf, type Pond, roomAt, through, wayTo } from './berth.ts'
import { CRAFTS, ENDS, HALF, styleOf } from './boatArt.ts'
import { boatAt, downAt, metreAt, Tris } from './far.ts'
import { drawnUp, livesAt, sizeAt, slantAt } from './depth.ts'
import { createFisher } from './fisher.ts'
import { clearOfLanding, LANDING_OUT, landingRound, landingX, underLanding } from './landing.ts'
import type { Round } from './log.ts'
import { steppingStones } from './stepping.ts'
import { BANK_AT } from './bankArt.ts'
import { dice } from './weather.ts'

const pondOf = (width: number, height: number): Pond => ({ width, water: Math.round((height - 4) * 0.66), hump: 80 })
const SIZES = [[1024, 700], [1280, 680], [1536, 816], [1920, 1040], [2560, 1400], [3440, 1400]] as const

/** The dry places there are: the slabs of the path, the willow's hump, and the landing. */
const dry = (pond: Pond) => [
  ...steppingStones(pond.width, pond.water).map(({ x, d }) => ({ x, y: pond.water * (1 - d), rx: 34 * sizeAt(d), ry: 34 * slantAt(d) })),
  { x: BANK_AT.willow.x * pond.width, y: pond.water * (1 - BANK_AT.willow.y), rx: pond.hump, ry: pond.hump * 0.22 },
  { ...landingRound(pond.width)[1], rx: landingRound(pond.width)[1].r, ry: LANDING_OUT * 0.6 },
]

test('every berth is on the screen, this side of the pond, and clear of the frog', () => {
  for (const [w, h] of SIZES)
    for (const kind of BERTHS)
      for (const craft of CRAFTS)
        for (const u of [0, 0.5, 1]) {
          const pond = pondOf(w, h)
          const b = berthAt(kind, pond, u)
          const what = `${kind} ${craft} ${w}x${h} at ${u}`
          assert.ok(b.d > 0.45 && b.d < 0.96, `${what}: ${b.d}`)
          assert.ok(roomAt(b, HALF[craft], pond, []) >= 0, what)
          assert.ok(middleOf(b, HALF[craft]) + HALF[craft] * boatAt(b.d) < w - 112 - 86 - 64, what)
        }
})

test('one end of it lies against dry land, near enough to step out', () => {
  for (const [w, h] of SIZES)
    for (const kind of BERTHS)
      for (const craft of CRAFTS)
        for (const u of [0, 0.3, 0.7, 1]) {
          const pond = pondOf(w, h)
          const b = berthAt(kind, pond, u)
          const y = pond.water * (1 - b.d)
          // Not one of them short of it, nor further on to it than an end would be drawn up.
          const over = dry(pond).map((o) => 1 - Math.hypot((b.x - o.x) / o.rx, (b.x === o.x ? 0 : y - o.y) / o.ry))
          assert.ok(Math.max(...over) > 0 && Math.max(...over) < 0.75, `${kind} ${craft} ${w}x${h} at ${u}: ${Math.max(...over).toFixed(2)}`)
        }
})

test('the landing leaves the frog its water, and the lotus leaves the landing its own', () => {
  for (const [w, h] of SIZES) {
    const pond = pondOf(w, h)
    // Its leaf is 86 px round, and it dives in beside it.
    for (const o of landingRound(w)) assert.ok(o.x + o.r < w - 112 - 170, `${w}`)
    const most = pond.water * 0.46
    let last = -1
    for (let up = 10; up < most; up += 5) {
      const y = clearOfLanding(landingX(w) - 150, up, w, most)
      assert.ok(y > last && y >= up - 1e-9 && y <= most, `${w}x${h}: ${up} to ${y}`)
      last = y
      // With a clump beside it anywhere, a boat still has room there.
      const r = 100 * livesAt(1 - y / pond.water)
      for (const craft of CRAFTS) for (const dx of [-330, -150, 0, 120]) assert.ok(roomAt(berthAt('landing', pond), HALF[craft], pond, [{ x: landingX(w) + dx, y, r }]) >= 0, `${craft} ${w}x${h} at ${up}, ${dx}`)
    }
    // Further along nothing is moved.
    assert.equal(clearOfLanding(landingX(w) - 400, 40, w, most), 40)
    assert.ok(underLanding(landingX(w) + 20, w) && !underLanding(landingX(w) + 100, w))
  }
})

test('near by it is as big as what it lies beside, and far out as big as a boat is', () => {
  assert.ok(Math.abs(boatAt(0.1) / metreAt(0.1) - 1) < 1e-9)
  // The least of them but the basket is longer than the frog's leaf is wide.
  for (const craft of CRAFTS) if (craft !== 'basket') assert.ok(2 * HALF[craft] * boatAt(0.9) > 230, craft)
  for (let d = 0.05; d < 1; d += 0.01) assert.ok(boatAt(d + 0.01) > boatAt(d))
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
    if (roomAt(other, o.half, pond, round) >= 0) assert.ok(Math.abs(middleOf(other, 3.15) - middleOf(b, 3.15)) > 60 || Math.abs(other.d - b.d) > 0.05, `day ${day}`)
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

/** Whether its tied end is where the berth says, px. */
const off = (craft: (typeof CRAFTS)[number], at: { x: number; d: number; way: number }, b: { x: number; d: number; end: number }) => {
  const ahead = b.end * Math.cos(at.way) > 0 ? ENDS[craft][0] : -ENDS[craft][1]
  return Math.abs(at.x + ahead * Math.cos(at.way) * metreAt(at.d) * drawnUp(b.d) - b.x)
}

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
    assert.ok(off(craft, o.at(), b) < 14 && Math.abs(o.at().d - b.d) < 0.05, `${craft}: ${off(craft, o.at(), b)}`)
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
    assert.ok(off(craft, at, b) < 15 && Math.abs(at.d - b.d) < 0.05, `${craft}: ${JSON.stringify(at)}`)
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
