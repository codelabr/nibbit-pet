// node --test src/pet/lotus.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boxOf, drawLotus, drawStandingLeaf, type LotusStage } from './lotus.ts'

const STAGES = [1, 2, 3, 4, 5, 6] as LotusStage[]
const tall = (s: LotusStage) => -boxOf(drawLotus(s)).y0

test('every stage stands on the water with its head on its stem', () => {
  for (const stage of STAGES) {
    const d = drawLotus(stage)
    const b = boxOf(d)
    const [ax, ay] = d.anchor
    assert.ok(ay < -30 && ay > -60, `stage ${stage}: its stem is ${-ay} tall`)
    // Its head takes over from the stem: the stem's tip is inside the picture.
    assert.ok(b.x0 < ax && ax < b.x1 && b.y0 < ay && ay < b.y1, `stage ${stage}: ${ax},${ay} in ${JSON.stringify(b)}`)
    assert.ok(b.y1 < 0, `stage ${stage} reaches ${b.y1} below the water`)
    assert.ok(d.art.stem && d.art.head?.length === 1)
  }
})

test('a stage is as big as Appendix A has it', () => {
  // Its head, left, top, right and bottom, as `docs/tools/cast.py` drew it.
  const drawn: Record<LotusStage, [number, number, number, number]> = {
    1: [-11.2, -65.1, 11.2, -28.9],
    2: [-15.4, -107.2, 15.4, -44.8],
    3: [-34.2, -103.1, 34.2, -42.7],
    4: [-43.4, -91.1, 43.4, -37.8],
    5: [-21.2, -91.7, 21.2, -56.8],
    6: [7.2, -93.2, 48.3, -52],
  }
  for (const stage of STAGES) {
    const b = boxOf(drawLotus(stage))
    // Turned, its box is the box of a turned box.
    const loose = stage === 6 ? 13 : 9
    ;[b.x0, b.y0, b.x1, b.y1].forEach((v, i) => assert.ok(Math.abs(v - drawn[stage][i]) < loose, `stage ${stage}: ${v} was ${drawn[stage][i]}`))
  }
  // A young bud is about a third of the frog, a bloom three quarters; the full bud is tallest of all.
  assert.ok(tall(1) < tall(4) && tall(4) < tall(3) && tall(3) < tall(2))
})

test('the double bloom is a flower of its own, and only an open flower is double', () => {
  const name = (s: LotusStage, double: boolean) => drawLotus(s, { double }).art.head![0].name
  assert.equal(name(4, false), 'bloom')
  assert.equal(name(4, true), 'double')
  assert.equal(name(2, true), name(2, false))
})

test('a standing leaf is a bowl on a stalk, tipped about its rim', () => {
  const flat = drawStandingLeaf(60)
  const tipped = drawStandingLeaf(60, 17, 4, 20)
  const b = boxOf(flat)
  assert.ok(-b.y0 > 60 && -b.y0 < 72, String(b.y0))
  // Tipping turns the bowl but leaves the stalk where it was.
  assert.deepEqual(flat.art.stem, tipped.art.stem)
  assert.deepEqual(flat.anchor, tipped.anchor)
  assert.notDeepEqual(b, boxOf(tipped))
})

test('every head sits on the end of its stem, with no light between them', () => {
  for (const stage of [1, 2, 3, 4, 5, 6] as LotusStage[]) {
    const { anchor, art } = drawLotus(stage)
    const h = art.head![0]
    const a = (-(h.turn ?? 0) * Math.PI) / 180
    const [dx, dy] = [anchor[0] - h.x, anchor[1] - h.y]
    // Where the stem ends, in the picture's own units: the paint goes on down to about 2.
    const y = dx * Math.sin(a) + dy * Math.cos(a)
    assert.ok(y <= 1, `stage ${stage}: the stem ends ${y.toFixed(1)} below the head`)
  }
})
