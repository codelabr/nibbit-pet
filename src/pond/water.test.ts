// node --test src/pond/water.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { sizeAt, slantAt } from './depth.ts'
import { force, MAX_CELLS, PUSH_FROM, SPEED, Water } from './water.ts'

const W = 704
const H = 320
type Path = (t: number) => [number, number]

/** A hand along `path` for `seconds`, its mouse reporting at `hz`, on a pond drawn at 60. */
function sweep(path: Path, seconds: number, hz = 60): Water {
  const w = new Water()
  w.resize(W, H)
  let sent = 1
  for (let f = 1; f <= Math.round(seconds * 60); f += 1) {
    for (; sent / hz <= f / 60 + 1e-9; sent += 1) w.push(...path((sent - 1) / hz), ...path(sent / hz), 1 / hz)
    w.step(1 / 60)
  }
  return w
}
const wait = (w: Water, seconds: number) => {
  for (let i = 0; i < seconds * 60; i += 1) w.step(1 / 60)
}
const most = (w: Water) => w.h.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
/** The height at (x, y), between the rows it lies between: they are not where a test's round numbers are. */
const at = (w: Water, x: number, y: number) => {
  const row = w.rowAt(y)
  const r = Math.floor(row)
  const h = (q: number) => w.h[q * w.cols + Math.round(x / w.cell)] ?? 0
  return h(r) + (h(r + 1) - h(r)) * (row - r)
}
/** The steepest step from a cell to the one beside it, and to the one behind: a row is hardly more than a pixel. */
function steepest(w: Water): [number, number] {
  const m: [number, number] = [0, 0]
  for (let r = 1; r < w.rows; r += 1) {
    for (let c = 1; c < w.cols; c += 1) {
      const i = r * w.cols + c
      m[0] = Math.max(m[0], Math.abs(w.h[i] - w.h[i - 1]))
      m[1] = Math.max(m[1], Math.abs(w.h[i] - w.h[i - w.cols]))
    }
  }
  return m
}
const soft = (w: Water, whole: number, what: string) => {
  const [x, y] = steepest(w)
  assert.ok(x < whole * 0.45 && y < whole * 0.6, `${what}: ${x} and ${y} of ${whole}`)
}

const across: Path = (t) => [80 + 700 * t, 160]
const zigzag: Path = (t) => {
  const u = (t / 0.3) % 2
  return [200 + 240 * (u < 1 ? u : 2 - u), 100 + 90 * t]
}

test('still water costs nothing, and a slow hand leaves it still', () => {
  const w = new Water()
  w.resize(W, H)
  assert.equal(w.step(1 / 60), false)
  w.push(10, 10, 10 + (PUSH_FROM * 0.9) / 60, 10, 1 / 60)
  assert.equal(w.moving, false)
})

test('a hand pushes harder the faster it goes, starting from nothing', () => {
  assert.equal(force(PUSH_FROM), 0)
  assert.ok(force(PUSH_FROM + 10) < 0.1, 'no step where it begins')
  assert.ok(force(200) < force(500) && force(500) < force(900))
  assert.equal(force(900), force(4000))
})

test('a stroke leaves two arms, the same on either side, opening behind the hand', () => {
  const w = sweep(across, 0.6)
  const arm = (x: number) => {
    let best = 0
    let y = 0
    for (let d = 0; d < 100; d += 1.6) if (at(w, x, 160 + d) > best) [best, y] = [at(w, x, 160 + d), d]
    return y
  }
  assert.ok(arm(200) > arm(400), 'wider the longer ago')
  for (const d of [8, 16, 24]) assert.ok(Math.abs(at(w, 300, 160 + d) - at(w, 300, 160 - d)) < 0.02)
})

test('it is soft: no hard edge anywhere, even at a sharp corner', () => {
  for (const [name, path] of Object.entries({ across, zigzag })) {
    const w = sweep(path, 0.9)
    assert.ok(most(w) > 0.15, `${name} shows: ${most(w)}`)
    assert.ok(most(w) < 1, `${name} fits the texture: ${most(w)}`)
    soft(w, 2 * most(w), name)
  }
})

test('the wake does not depend on how often the mouse reports', () => {
  const usual = most(sweep(across, 0.5, 60))
  for (const hz of [30, 125, 1000]) {
    const m = most(sweep(across, 0.5, hz))
    assert.ok(Math.abs(m - usual) < usual * 0.15, `${hz}Hz: ${m}, at 60Hz ${usual}`)
  }
})

test('it dies away, softening as it goes, and the pond is flat again', () => {
  const w = sweep(across, 0.6)
  const before = most(w)
  wait(w, 1)
  assert.ok(most(w) < before * 0.5)
  wait(w, 5)
  assert.equal(w.moving, false)
  assert.equal(most(w), 0)
})

test('a frantic hand does not blow it up', () => {
  const w = sweep((t) => [350 + 300 * Math.sin(t * 40), 160 + 90 * Math.sin(t * 31)], 6)
  assert.ok(Number.isFinite(most(w)) && most(w) < 4, String(most(w)))
})

test('a wave is let out at the shore, not thrown back', () => {
  const w = sweep((t) => [110 - 100 * Math.min(1, t * 5), 160], 0.3)
  // Long enough to come back from the near side, were it to come back.
  wait(w, 160 / SPEED)
  assert.ok(Math.abs(at(w, 100, 160)) < 0.05)
})

/** A drop in the middle, `y` px up the pond, `seconds` later. */
function dropped(strength: number, seconds: number, y = 160): Water {
  const w = new Water()
  w.resize(W, H)
  w.drop(352, y, strength)
  wait(w, seconds)
  return w
}
/** The top of the ring to one side, and how far out it is, px. */
function crest(w: Water, y = 160): { tall: number; out: number } {
  let tall = 0
  let out = 0
  for (let x = 352; x < W; x += w.cell) if (at(w, x, y) > tall) [tall, out] = [at(w, x, y), x - 352]
  return { tall, out }
}
/** How far up the screen the ring's far side is, px. */
function back(w: Water, y: number): number {
  let tall = 0
  let out = 0
  for (let d = 0; d < 90; d += 0.5) if (at(w, 352, y + d) > tall) [tall, out] = [at(w, 352, y + d), d]
  return out
}

test('what falls in sends out one round ring, wider and lower as it goes', () => {
  const soon = crest(dropped(0.8, 0.3))
  const later = crest(dropped(0.8, 0.8))
  assert.ok(later.out > soon.out + 30 * sizeAt(0.5), `${soon.out} to ${later.out}`)
  assert.ok(later.tall < soon.tall && later.tall > 0.03, `${soon.tall} to ${later.tall}`)
  const w = dropped(0.8, 0.5)
  const { tall, out } = crest(w)
  assert.ok(Math.abs(at(w, 352 - out, 160) - tall) < 0.02, 'the same to either side')
})

test('the same ring is smaller, flatter and slower the further off it is', () => {
  const ys = [70, 160, 260]
  const rings = ys.map((y) => {
    const later = dropped(1, 0.7, y)
    return { d: 1 - y / H, wide: crest(later, y).out, high: back(later, y), pace: crest(later, y).out - crest(dropped(1, 0.35, y), y).out }
  })
  for (let i = 1; i < rings.length; i += 1) {
    const [a, b] = [rings[i - 1], rings[i]]
    assert.ok(b.wide < a.wide * 0.9 && b.pace < a.pace, JSON.stringify([a, b]))
    // To within a row: at the back the whole ring is only a few of them high.
    assert.ok(b.high < a.high * 0.75, `flatter: ${JSON.stringify([a, b])}`)
  }
  // By the measure everything else on the pond goes by.
  for (const r of rings) {
    assert.ok(Math.abs(r.wide / rings[0].wide - sizeAt(r.d) / sizeAt(rings[0].d)) < 0.15, JSON.stringify(rings))
    assert.ok(Math.abs(r.high / r.wide - slantAt(r.d)) < 0.12, JSON.stringify(rings))
  }
})

test('a ring is a ring and not a patch: the water inside it is not above the pond', () => {
  for (const strength of [0.22, 0.35, 0.8, 1.3]) {
    const w = dropped(strength, 0.4)
    const { tall, out } = crest(w)
    for (let x = 0; x < out - 25; x += w.cell) assert.ok(at(w, 352 + x, 160) < tall * 0.15, `${strength} at ${x}`)
  }
})

test('a heavier thing makes a taller ring, none of them a hard one, and it does not appear all at once', () => {
  const tall = [0.22, 0.35, 0.8, 1.3].map((s) => crest(dropped(s, 0.3)).tall)
  assert.deepEqual(tall, [...tall].sort((a, b) => a - b))
  for (const s of [0.22, 0.35, 0.8, 1.3]) {
    const w = dropped(s, 0.3)
    // Against the whole wave: a ring falls from its crest into its hollow.
    const whole = w.h.reduce((m, v) => Math.max(m, v), 0) - w.h.reduce((m, v) => Math.min(m, v), 0)
    soft(w, whole, String(s))
  }
  assert.ok(most(dropped(1.3, 1 / 60)) < most(dropped(1.3, 0.1)) * 0.4)
})

test('rain for a minute neither fills the pond nor blows it up, and it is still again after', () => {
  const w = new Water()
  w.resize(W, H)
  for (let i = 0; i < 540; i += 1) {
    w.drop((i * 197) % W, (i * 83) % H, 0.35)
    wait(w, 0.11)
  }
  const level = w.h.reduce((a, b) => a + b, 0) / w.h.length
  assert.ok(Math.abs(level) < 0.02, `level ${level}`)
  assert.ok(most(w) < 1)
  wait(w, 6)
  assert.equal(w.moving, false)
})

test('a drop at the edge of the pond, or past it, is nothing special', () => {
  const w = new Water()
  w.resize(W, H)
  for (const [x, y] of [[0, 0], [W, H], [-40, 100], [300, H + 90], [W + 500, -300]]) w.drop(x, y, 1)
  wait(w, 0.5)
  assert.ok(Number.isFinite(most(w)))
})

test('a very large screen gets larger cells, not more of them', () => {
  const w = new Water()
  w.resize(3840, 1300)
  assert.ok(w.cols * w.rows < MAX_CELLS * 1.02)
  const [sw, sh] = w.span
  assert.ok(sw >= 3839 && sh >= 1299)
})

test('flat water is byte 128', () => {
  const w = new Water()
  w.resize(50, 20)
  const b = new Uint8Array(w.cols * w.rows)
  w.bytes(b)
  assert.ok(b.every((v) => v === 128))
})
