// node --test src/pet/guests.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Beast, guestPx, type Mood } from './beast.ts'
import { FACING, GUESTS, type GuestKind } from './guestArt.ts'
import { dash, phaseAt, POKE_WINDOW, POKES, Shy, STAY, Visit } from './guests.ts'
import type { LotusPaints } from './lotus.ts'
import { blankAlbum } from './paint/blank.ts'

const album = blankAlbum()
const paints = { album } as unknown as LotusPaints

/** Every corner of it, px about its own point: what a jump would show in. */
function corners(b: Beast): number[] {
  const mesh = b.root.children[0] as unknown as { geometry: { getAttribute: (name: string) => { array: Float32Array } } }
  return [...mesh.geometry.getAttribute('position').array]
}

const MOODS: [GuestKind, Mood[]][] = [
  ['dragonfly', [{}, { up: 1 }]],
  ['butterfly', [{}, { up: 1 }, { open: 1 }]],
  ['fish', [{}, { go: 1 }, { gulp: 1 }]],
  ['snail', [{ go: 1 }, { hide: 1 }]],
  ['firefly', [{}, { up: 1, lit: 1 }]],
  ['tadpole', [{}, { go: 1 }]],
  ['turtle', [{}, { hide: 1 }]],
  ['kingfisher', [{}, { up: 1 }, { dive: 1 }]],
  ['heron', [{}, { swap: 1 }]],
]

test('guests are the size Appendix A says, beside a 72px frog, and stand on their own point', () => {
  // "Cỡ" in Appendix A, as a share of the frog, with room for how each is measured.
  const want: Record<GuestKind, [number, number]> = {
    dragonfly: [0.4, 0.75],
    butterfly: [0.25, 0.5],
    fish: [0.6, 0.9],
    snail: [0.2, 0.35],
    firefly: [0.06, 0.16],
    tadpole: [0.2, 0.35],
    turtle: [1.0, 1.4],
    kingfisher: [0.55, 0.9],
    heron: [0.8, 1.2],
  }
  for (const kind of GUESTS) {
    const b = new Beast(kind, album, guestPx(kind), { seat: kind === 'turtle' })
    const box = b.bounds!
    const share = Math.max(box.right - box.left, box.top - box.bottom) / 72
    const [lo, hi] = want[kind]
    assert.ok(share >= lo && share <= hi, `${kind}: ${share.toFixed(2)} of the frog`)
    if (kind !== 'fish' && kind !== 'tadpole') assert.ok(box.bottom > -8 && box.bottom < 3, `${kind}: its feet are at ${box.bottom.toFixed(1)}`)
    b.dispose()
  }
})

test('no guest jumps from one thing to another: every change goes through what is between', () => {
  for (const [kind, moods] of MOODS) {
    // Two of the same, a sixtieth of a second apart, one told to change.
    const b = new Beast(kind, album, 1, {}, 3)
    const was = new Beast(kind, album, 1, {}, 3)
    for (let i = 0; i < 90; i += 1) for (const o of [b, was]) o.step(1 / 60, moods[0])
    for (const next of [...moods.slice(1), moods[0]]) {
      let far = 0
      for (let i = 0; i < 60; i += 1) {
        const before = corners(b)
        b.step(1 / 60, next)
        const now = corners(b)
        for (let k = 0; k < now.length; k += 3) {
          // A part that has just come, or gone, was nowhere.
          if ((!before[k] && !before[k + 1]) || (!now[k] && !now[k + 1])) continue
          far = Math.max(far, Math.hypot(now[k] - before[k], now[k + 1] - before[k + 1]))
        }
      }
      // Wings beat, and a beat is fast; nothing else moves a fifth of its own length in a frame.
      const most = kind === 'dragonfly' || kind === 'kingfisher' || kind === 'butterfly' ? 60 : 12
      assert.ok(far > 0.05 && far < most, `${kind} moved ${far.toFixed(1)} units in one frame`)
    }
    b.dispose()
    was.dispose()
  }
})

test('a calm guest keeps still and still changes', () => {
  const b = new Beast('turtle', album, 1, { seat: true })
  b.step(1 / 60, {}, true)
  const still = corners(b)
  b.step(1 / 60, {}, true)
  assert.deepEqual(corners(b), still)
  b.step(1 / 60, { hide: 1 }, true)
  const hidden = corners(b)
  assert.notDeepEqual(hidden, still)
  b.step(1 / 60, { hide: 1 }, true)
  assert.deepEqual(corners(b), hidden)
})

test('the water shows a heron upside down and as wide as it is', () => {
  const b = new Beast('heron', album, 1, { mirror: true })
  const [up, under] = [b.root.children[0], b.root.children[1].children[0]].map((m) => (m as never as { geometry: { getAttribute: (n: string) => { array: Float32Array } } }).geometry.getAttribute('position').array)
  for (let i = 0; i < up.length; i += 3) {
    assert.equal(under[i], up[i])
    assert.ok(Math.abs(under[i + 1] + up[i + 1] * 0.8) < 1e-4)
  }
  b.setMirror(false)
  assert.equal(b.root.children[1].visible, false)
})

test('a visit comes, stays twenty seconds, and goes', () => {
  assert.equal(phaseAt(0), 'in')
  assert.equal(phaseAt(5), 'stay')
  assert.equal(phaseAt(3 + STAY - 0.1), 'stay')
  assert.equal(phaseAt(3 + STAY + 1), 'out')
  assert.equal(phaseAt(3 + STAY + 3), 'gone')
  // Startled at 8s: out at once, and gone soon after.
  assert.equal(phaseAt(8.5, 8), 'out')
  assert.equal(phaseAt(10, 8), 'gone')
})

test('a dragonfly dashes and stops dead three times on the way', () => {
  let prev = 0
  let still = 0
  for (let i = 1; i <= 300; i += 1) {
    const now = dash(i / 300)
    assert.ok(now >= prev - 1e-12, 'it went backwards')
    if (now - prev < 1e-6) still += 1
    prev = now
  }
  assert.ok(Math.abs(prev - 1) < 1e-6)
  // Close to half the time it hangs in the air.
  assert.ok(still > 100 && still < 170, String(still))
})

test('clicks make it shy; four in six seconds send it away', () => {
  const shy = new Shy()
  assert.equal(shy.poke(0), false)
  assert.equal(shy.poke(1), false)
  assert.equal(shy.poke(2), false)
  assert.equal(shy.poke(3), true)
  const patient = new Shy()
  for (let i = 0; i < 10; i += 1) assert.equal(patient.poke(i * (POKE_WINDOW / (POKES - 1) + 0.1)), false)
})

test('a visit flies in to its perch, stays, and leaves the screen', () => {
  for (const kind of ['dragonfly', 'butterfly', 'fish', 'turtle', 'snail'] as const) {
    const at = { x: 1100, y: 120 }
    const v = new Visit(paints, { kind, at, width: 1280, petPx: 72, seed: 5 })
    const xs: number[] = []
    let t = 0
    const run = (until: number) => {
      while (t < until) {
        v.step(1 / 60)
        t += 1 / 60
        xs.push(v.root.position.x)
      }
    }
    run(3 + 1)
    assert.equal(v.phase, 'stay', kind)
    assert.ok(Math.hypot(v.root.position.x - at.x, v.root.position.y - at.y) < 12, `${kind} at its spot`)
    assert.ok(v.bounds(), `${kind} can be pointed at`)
    run(3 + STAY + 3)
    assert.equal(v.phase, 'gone', kind)
    if (kind === 'dragonfly' || kind === 'butterfly') {
      assert.ok(xs[0] < 0 || xs[0] > 1280, `${kind} came from off the screen: ${xs[0]}`)
      const end = v.root.position.x
      assert.ok(end < 0 || end > 1280, `${kind} left the screen: ${end}`)
    }
    v.dispose()
  }
  // Startled: a dragonfly leaves at once, a turtle only hides.
  const fly = new Visit(paints, { kind: 'dragonfly', at: { x: 600, y: 100 }, width: 1280, petPx: 72 })
  for (let i = 0; i < 300; i += 1) fly.step(1 / 60)
  assert.equal(fly.startle(), true)
  for (let i = 0; i < 120; i += 1) fly.step(1 / 60)
  assert.equal(fly.phase, 'gone')
  const turtle = new Visit(paints, { kind: 'turtle', at: { x: 600, y: 40 }, width: 1280, petPx: 72 })
  for (let i = 0; i < 300; i += 1) turtle.step(1 / 60)
  assert.equal(turtle.startle(), false)
  assert.equal(turtle.phase, 'stay')
  assert.equal(turtle.startle(), false)
  assert.equal(turtle.startle(), false)
  assert.equal(turtle.startle(), true, 'four in six seconds and even the turtle goes')
})

test('what swims or flies goes head first: the tail and the light are behind', () => {
  /** Which side of its own point most of it is on, + to the right. */
  const lean = (kind: GuestKind, mood: Mood) => {
    const b = new Beast(kind, album, 1)
    b.step(1 / 60, mood)
    const box = b.bounds!
    return box.left + box.right
  }
  // A dragonfly and a tadpole are a head and then all tail.
  for (const [kind, mood] of [['dragonfly', { up: 1 }], ['tadpole', { go: 1 }], ['butterfly', { up: 1 }]] as [GuestKind, Mood][])
    assert.equal(Math.sign(lean(kind, mood)), -FACING[kind], kind)
  // A fish swims with its tail, from side to side: seen from the side that end
  // gets shorter and longer, and its head hardly does; and it does not flap up and down.
  const f = new Beast('fish', album, 1)
  const ends = [0, 14 * 6].map((i) => ({ i, x: [Infinity, -Infinity], y: [Infinity, -Infinity] }))
  for (let i = 0; i < 120; i += 1) {
    f.step(1 / 60, { go: 1 })
    const xyz = corners(f)
    // Its first slice's top corner and its last one's.
    for (const e of ends)
      for (const [k, to] of [[0, e.x], [1, e.y]] as const) {
        to[0] = Math.min(to[0], xyz[e.i + k])
        to[1] = Math.max(to[1], xyz[e.i + k])
      }
  }
  const [head, tail] = ends.map((e) => e.x[1] - e.x[0])
  const [, flap] = ends.map((e) => e.y[1] - e.y[0])
  assert.equal(FACING.fish, -1)
  assert.ok(tail > head * 4 && tail > 8 && flap < tail, `head ${head.toFixed(1)}, tail ${tail.toFixed(1)}, up and down ${flap.toFixed(1)}`)
})
