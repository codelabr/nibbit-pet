// node --test src/pet/lotus.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, bounds, mul, Pen, ribbon, rotate, translate } from './ink.ts'
import { drawLotus, drawStandingLeaf, heightOf, type LotusStage } from './lotus.ts'

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps

/** The area a list of triangles covers, counting overlaps more than once. */
function area(xy: number[]): number {
  let sum = 0
  for (let i = 0; i < xy.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = xy.slice(i, i + 6)
    sum += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
  }
  return sum
}

test('transforms read the way SVG reads them', () => {
  // rotate(90) turns +x onto +y, which is clockwise on a y-down screen.
  const p = apply(rotate(90), [1, 0])
  assert.ok(near(p[0], 0) && near(p[1], 1), String(p))
  // translate(10 0) rotate(90): rotate first, then move, as in transform="…".
  const q = apply(mul(translate(10, 0), rotate(90)), [1, 0])
  assert.ok(near(q[0], 10) && near(q[1], 1), String(q))
  // About a centre.
  const r = apply(rotate(180, 5, 5), [5, 0])
  assert.ok(near(r[0], 5) && near(r[1], 10), String(r))
})

test('a stroke is a ribbon with round caps', () => {
  const xy = ribbon([
    [0, 0],
    [10, 0],
  ], 2)
  // The body is 10 × 2; the caps are two half discs drawn as whole ones,
  // and a 10-sided disc of radius 1 has area 5 sin(36°)·2 ≈ 2.94.
  const disc = 5 * Math.sin((2 * Math.PI) / 10)
  assert.ok(near(area(xy), 20 + 2 * disc, 1e-9), String(area(xy)))
  // Every point is within half the width of the line (plus nothing).
  for (let i = 0; i < xy.length; i += 2) {
    const x = Math.min(10, Math.max(0, xy[i]))
    assert.ok(Math.hypot(xy[i] - x, xy[i + 1]) <= 1 + 1e-9)
  }
})

test('a closed run joins round all the way round and has no caps', () => {
  const square = new Pen().M(0, 0).L(10, 0).L(10, 10).L(0, 10).Z().done()[0]
  const xy = ribbon(square, 2)
  // Four sides and four corner discs; no end caps on a loop.
  assert.equal(xy.length / 6, 4 * 2 + 4 * 10)
})

test('every stage stands on the water with its head on its stem', () => {
  for (const stage of [1, 2, 3, 4, 5, 6] as LotusStage[]) {
    const d = drawLotus(stage)
    assert.ok(d.marks.length > 3, `stage ${stage}`)
    for (const m of d.marks)
      for (const run of m.runs) for (const [x, y] of run) assert.ok(Number.isFinite(x) && Number.isFinite(y))
    const b = bounds(d.marks)
    // Nothing below the water but the ring that lies on it and the stem's ink.
    assert.ok(b.y1 <= 6, `stage ${stage} reaches ${b.y1} below the water`)
    // The stem's last point is where the head hangs.
    const stem = d.marks.find((m) => m.part === 'stem')!
    const run = stem.runs[0]
    const [tx, ty] = run[run.length - 1]
    assert.ok(Math.hypot(tx - d.anchor[0], ty - d.anchor[1]) <= 2.5, `stage ${stage}: ${tx},${ty} vs ${d.anchor}`)
  }
})

test('the bloom is three quarters of a bud and much taller than a shoot', () => {
  const h = (s: LotusStage) => heightOf(drawLotus(s))
  // Appendix A: a young bud is about a third of the frog, a bloom three
  // quarters; the full bud stands tallest of all.
  assert.ok(h(1) < h(3) && h(3) < h(2), `${h(1)} ${h(3)} ${h(2)}`)
  assert.ok(h(4) / h(1) > 1.3 && h(4) / h(1) < 1.6, `${h(4) / h(1)}`)
})

test('the double bloom hides its pod and has more petals', () => {
  const single = drawLotus(4)
  const double = drawLotus(4, { double: true })
  const pads = (d: typeof single) => d.marks.filter((m) => m.part === 'head' && m.paint === 'pad').length
  assert.equal(pads(double), 0)
  assert.ok(pads(single) >= 1)
  assert.ok(double.marks.length > single.marks.length + 10)
})

test('a standing leaf is a bowl on a stalk, tipped about its rim', () => {
  const flat = drawStandingLeaf(60)
  const tipped = drawStandingLeaf(60, 17, 4, 20)
  assert.ok(near(heightOf(flat), heightOf(flat)))
  assert.ok(heightOf(flat) > 60 && heightOf(flat) < 72, String(heightOf(flat)))
  // Tipping turns the bowl but leaves the stalk where it was.
  const stalk = (d: typeof flat) => d.marks.find((m) => m.part === 'stem')!.runs[0]
  assert.deepEqual(stalk(flat), stalk(tipped))
  assert.notDeepEqual(bounds(flat.marks), bounds(tipped.marks))
})
