import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { blankAlbum } from '../pet/paint/blank.ts'
import { growClump } from './clumpArt.ts'
import { type At, buildFarYear } from './farYear.ts'

const parts = [3, 4, 5].map((shape) => growClump(shape, { seeds: 3, season: 'summer' }))
const at: At[] = [
  { x: 100, y: 60, z: -790, s: 0.3 },
  { x: 300, y: 50, z: -780, s: 0.35 },
  { x: 500, y: 40, z: -770, s: 0.4 },
]
const boxOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o, true)

test('a far year is its clumps where they are put, as big as things are there', () => {
  const year = buildFarYear(2020, 'a', parts, blankAlbum(), 1.45, 0.4)
  year.aim(at, false)
  const box = boxOf(year.root)
  assert.ok(box.min.x > 100 - 60 && box.max.x < 500 + 60, JSON.stringify(box))
  // On the water, and no taller than a clump a third of its size.
  assert.ok(box.min.y > 25 && box.max.y < 110, JSON.stringify(box))
  assert.ok(box.max.z <= -769.9 && box.min.z >= -790.1, JSON.stringify(box))
})

test('going back a band it goes all the way in small steps, from where it is even half way', () => {
  const year = buildFarYear(2020, 'a', parts, blankAlbum(), 1.45, 0.4)
  year.aim(at, false)
  const back = at.map((a) => ({ x: a.x * 0.9 + 60, y: a.y + 40, z: a.z - 32, s: a.s * 0.7 }))
  year.aim(back, true)
  let was = boxOf(year.root)
  const start = was.clone()
  for (let i = 1; i <= 50; i += 1) {
    year.step(i / 50)
    const now = boxOf(year.root)
    assert.ok(Math.abs(now.min.x - was.min.x) < 3 && Math.abs(now.max.y - was.max.y) < 3)
    was = now
  }
  assert.ok(start.max.y < was.max.y + 40)
  const there = buildFarYear(2020, 'a', parts, blankAlbum(), 1.45, 0.4)
  there.aim(back, false)
  assert.ok(boxOf(there.root).min.distanceTo(was.min) < 1e-3)
  year.step(0.5)
  const half = boxOf(year.root)
  year.aim(at, true)
  assert.ok(boxOf(year.root).min.distanceTo(half.min) < 1e-3)
})
