import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { WILLOW_STAGES } from './age.ts'
import type { LotusPaints } from '../pet/lotus.ts'
import { blankAlbum } from '../pet/paint/blank.ts'
import { subject } from '../pet/paint/catalog.ts'
import { BANK_AT, BANK_KINDS, drawBank, drawStep, DUCKWEED_SPECKS, duckweedAt, perchOn } from './bankArt.ts'
import { buildStanding } from './bankMesh.ts'
import { restAt, willowStrands } from './willowArt.ts'

test('all twelve things on the bank are painted, about the size Appendix A draws them, standing on the water', () => {
  assert.equal(BANK_KINDS.length, 12)
  for (const kind of BANK_KINDS)
    for (const stage of [0, 1, 2])
      for (const p of drawBank(kind, stage).pictures) {
        const [x0, y0, x1, y1] = subject(p.name).box
        assert.ok(p.x + x0 > -72 && p.x + x1 < 72, `${kind}: ${x0}..${x1}`)
        assert.ok(p.y + y0 > -115 && p.y + y1 < 26, `${kind}: ${y0}..${y1}`)
      }
})

test('a stage thickens what grows, and leaves the rest as it was', () => {
  for (const kind of ['reeds', 'cattail', 'fern', 'bamboo', 'pebbles'] as const) {
    const { name } = drawBank(kind).pictures[0]
    assert.equal(subject(name).variants, 3, kind)
    assert.deepEqual([0, 1, 2, 3].map((n) => drawBank(kind, n).pictures[0].variant), [0, 1, 2, 2])
  }
  // The willow goes on for years.
  assert.equal(subject(drawBank('willow').pictures[0].name).variants, WILLOW_STAGES)
  assert.deepEqual([0, 3, 6, 9].map((n) => drawBank('willow', n).pictures[0].variant), [0, 3, 6, 6])
  // The stones of the path only get mossier: four of them, three ages each.
  assert.equal(subject('slab').variants, 12)
  assert.deepEqual([0, 1, 2, 3].map((n) => drawStep(5, n).pictures[0].variant), [3, 4, 5, 5])
  assert.equal(subject(drawBank('bridge', 2).pictures[0].name).variants, 1)
  for (const [n, many] of DUCKWEED_SPECKS.entries()) assert.equal(duckweedAt(n).length, many)
  assert.deepEqual(duckweedAt(2).slice(0, DUCKWEED_SPECKS[0]), duckweedAt(0))
})

test('the bank keeps clear of the frog: nothing stands in the bottom-right corner', () => {
  for (const kind of BANK_KINDS) {
    const at = BANK_AT[kind]
    assert.ok(!(at.x > 0.8 && at.y > 0.7), kind)
  }
})

const paints = { album: blankAlbum() } as unknown as LotusPaints

test('what sways is cut in rows and bends from its ground, and the water shows what stands in it upside down', () => {
  const m = buildStanding(drawBank('bamboo', 2), paints, 1, 1)
  const at = m.meshes[0].geometry.getAttribute('position')
  assert.ok(at.count > 20)
  assert.ok(m.height > 70 && m.height < 100, `${m.height}`)
  m.root.updateMatrixWorld(true)
  const mirror = m.root.children.at(-1)!.children[0] as THREE.Mesh
  const under = mirror.geometry.getAttribute('position')
  const top = Math.max(...Array.from({ length: at.count }, (_, i) => at.getY(i)))
  const low = Math.min(...Array.from({ length: under.count }, (_, i) => under.getY(i)))
  assert.ok(low < 0 && -low > top * 0.7 && -low < top, `${top} above, ${low} below`)
  // Higher up in the thing, fainter in the water.
  for (let i = 0; i < under.count; i += 1) assert.ok(under.getZ(i) >= 0 && (under.getY(i) > -20 || under.getZ(i) > 5))
  m.setMirror(false)
  assert.equal(m.root.children.at(-1)!.visible, false)
  m.dispose()
  assert.equal(buildStanding(drawBank('stone'), paints, 1, 1).meshes[0].geometry.getAttribute('position').count, 4)
})

test('the willow hangs down: every strand from its crown, none into the water, a stage only adding', () => {
  const at = (n: number) => new Map(willowStrands(n).map((q) => [q.x.toFixed(2), q.len]))
  for (let n = 0; n < WILLOW_STAGES - 1; n += 1) {
    const next = at(n + 1)
    assert.ok(next.size > at(n).size, `stage ${n}`)
    for (const [x, len] of at(n)) assert.ok(next.get(x)! >= len)
  }
  for (const q of [0, 2, WILLOW_STAGES - 1].flatMap(willowStrands)) {
    assert.ok(q.y < -50 && q.len > 18 && q.len < 84, `${q.x}: from ${q.y}, ${q.len} long`)
    assert.ok(restAt(q, 1)[1] < 4, `${q.x}: down to ${q.y + q.len}`)
  }
  for (const i of [0, 1, 2]) assert.ok(perchOn('willow', i)[1] < -70)
})
