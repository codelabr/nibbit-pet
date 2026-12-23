import assert from 'node:assert/strict'
import test from 'node:test'
import { brushStrand, fall, hang, NODES, STEP, type Strand } from './strand.ts'

const TIP = NODES - 1
const run = (s: Strand, seconds: number, wind = 0, each?: (t: number) => void) => {
  for (let i = 0; i < Math.round(seconds / STEP); i += 1) {
    fall(s, wind, wind)
    each?.(i * STEP)
  }
}

test('a strand hangs straight down, fixed at the top, and stays there', () => {
  const s = hang(10, -80, 60)
  run(s, 20)
  assert.equal(s.x[0], 10)
  assert.equal(s.y[0], -80)
  for (let i = 0; i < NODES; i += 1) assert.ok(Math.abs(s.x[i] - 10) < 1e-6)
  assert.ok(Math.abs(s.y[TIP] - -20) < 1.5, `tip at ${s.y[TIP]}`)
})

test('a hand through the tip moves the tip, and the top hardly: it bends, it does not turn', () => {
  const s = hang(0, 0, 60)
  run(s, 1)
  for (let k = 0; k < 4; k += 1) {
    brushStrand(s, { x: -12 + k * 6, y: 56 }, { x: -6 + k * 6, y: 56 }, 200, 0)
    run(s, 0.016)
  }
  let far = 0
  let atTop = 0
  run(s, 1.2, 0, () => {
    if (Math.abs(s.x[TIP]) > Math.abs(far)) [far, atTop] = [s.x[TIP], s.x[2]]
  })
  assert.ok(far > 6, `the way the hand went: ${far}`)
  // A stick turning about its top would have this at 2 / 7 of the tip.
  assert.ok(Math.abs(atTop) < far * 0.27, `${atTop} of ${far}`)
  // Its length is its length.
  let len = 0
  for (let i = 1; i < NODES; i += 1) len += Math.hypot(s.x[i] - s.x[i - 1], s.y[i] - s.y[i - 1])
  assert.ok(len < 60 * 1.05, `stretched to ${len}`)
})

test('it swings back past the middle, less each time, and is still within ten seconds', () => {
  const s = hang(0, 0, 60)
  run(s, 1)
  brushStrand(s, { x: -10, y: 50 }, { x: 10, y: 50 }, 260, 0)
  const peaks: number[] = []
  let was = 0
  let dir = 1
  run(s, 10, 0, () => {
    const d = Math.sign(s.x[TIP] - was)
    if (d && d !== dir) [peaks[peaks.length], dir] = [was, d]
    was = s.x[TIP]
  })
  assert.ok(peaks[0] > 2 && peaks.some((p) => p < -0.5), peaks.slice(0, 4).map((p) => p.toFixed(1)).join(' '))
  assert.ok(Math.abs(s.x[TIP]) < 0.3)
  assert.ok(Math.abs(s.x[TIP] - s.px[TIP]) / STEP < 1)
})

test('wind leans it downwind, the long ones slower, and it never comes apart', () => {
  const swing = (len: number) => {
    const s = hang(0, 0, len)
    run(s, 1)
    // Let go from one side: the time to cross the middle.
    run(s, 4, 0.1)
    assert.ok(s.x[TIP] > len * 0.08 && s.x[TIP] < len * 0.4, `${len}: ${s.x[TIP]}`)
    let t = 0
    while (s.x[TIP] > 0 && t < 5) {
      fall(s, 0, 0)
      t += STEP
    }
    return t
  }
  assert.ok(swing(80) > swing(35) * 1.2)
  const s = hang(0, 0, 60)
  for (let i = 0; i < 6000; i += 1) {
    if (i % 7 === 0) brushStrand(s, { x: -20, y: 30 }, { x: 20, y: 34 }, i % 14 ? 1e5 : -1e5, 1e4)
    fall(s, 0.2, 0.2)
  }
  for (let i = 1; i < NODES; i += 1) assert.ok(Math.hypot(s.x[i] - s.x[i - 1], s.y[i] - s.y[i - 1]) < s.seg * 1.3)
})
