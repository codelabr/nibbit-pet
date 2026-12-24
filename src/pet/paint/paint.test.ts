// node --test src/pet/paint/paint.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { drawFloats, growClump } from '../../pond/clumpArt.ts'
import { guestPx } from '../beast.ts'
import { BRANCH_PX } from '../blossom.ts'
import { LOTUS_PX } from '../corner.ts'
import { GUESTS } from '../guestArt.ts'
import { boxOf, buildLotus, drawLotus, drawStandingLeaf, type LotusPaints, type LotusStage, piecesIn } from '../lotus.ts'
import { Shelves } from './atlas.ts'
import { blankAlbum } from './blank.ts'
import type { Ctx } from './brush.ts'
import { CATALOG, fineness, fitting, frame, paint, ROOM, type SpriteName, subject, texels } from './catalog.ts'
import { BEASTS } from './beasts.ts'
import { LAND } from './land.ts'
import { PLANTS } from './plants.ts'
import { THINGS } from './things.ts'
import { placeSprites, type Sprite } from './sprites.ts'

const NAMES = Object.keys(CATALOG) as SpriteName[]

/** A canvas that keeps only how far the paint went, and every style it was given. */
function witness() {
  let m = [1, 0, 0, 1, 0, 0]
  let clipped = 0
  const kept: { m: number[]; clipped: number }[] = []
  let path: [number, number][] = []
  let last: [number, number] = [0, 0]
  const seen = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, styles: new Set<string>(), log: [] as string[] }
  const put = (x: number, y: number) => {
    assert.ok(Number.isFinite(x) && Number.isFinite(y), `${x}, ${y}`)
    path.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]])
    last = [x, y]
  }
  const mul = (n: number[]) => {
    m = [
      m[0] * n[0] + m[2] * n[1],
      m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3],
      m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4],
      m[1] * n[4] + m[3] * n[5] + m[5],
    ]
  }
  const c = {
    fillStyle: '' as unknown,
    strokeStyle: '' as unknown,
    lineWidth: 1,
    globalCompositeOperation: 'source-over',
    save: () => kept.push({ m, clipped }),
    restore: () => ({ m, clipped } = kept.pop()!),
    scale: (x: number, y: number) => mul([x, 0, 0, y, 0, 0]),
    translate: (x: number, y: number) => mul([1, 0, 0, 1, x, y]),
    rotate: (a: number) => mul([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]),
    beginPath: () => (path = []),
    closePath: () => {},
    moveTo: put,
    lineTo: put,
    quadraticCurveTo(ax: number, ay: number, x: number, y: number) {
      const [px, py] = last
      for (let i = 1; i <= 8; i += 1) {
        const t = i / 8
        const q = 1 - t
        put(q * q * px + 2 * q * t * ax + t * t * x, q * q * py + 2 * q * t * ay + t * t * y)
      }
    },
    bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number) {
      const [px, py] = last
      for (let i = 1; i <= 12; i += 1) {
        const t = i / 12
        const q = 1 - t
        const [k0, k1, k2, k3] = [q * q * q, 3 * q * q * t, 3 * q * t * t, t * t * t]
        put(k0 * px + k1 * ax + k2 * bx + k3 * x, k0 * py + k1 * ay + k2 * by + k3 * y)
      }
    },
    ellipse(x: number, y: number, rx: number, ry: number, _: number, a0: number, a1: number) {
      for (let i = 0; i <= 12; i += 1) {
        const a = a0 + ((a1 - a0) * i) / 12
        put(x + rx * Math.cos(a), y + ry * Math.sin(a))
      }
    },
    clip: () => (clipped += 1),
    fill() {
      mark(0, this.fillStyle)
    },
    stroke() {
      mark((this.lineWidth * Math.hypot(m[0], m[1])) / 2, this.strokeStyle)
    },
    fillRect(x: number, y: number, w: number, h: number) {
      path = []
      put(x, y)
      put(x + w, y + h)
      mark(0, this.fillStyle)
    },
    createLinearGradient: () => ({ addColorStop: (_: number, s: string) => seen.styles.add(s) }),
    createRadialGradient: () => ({ addColorStop: (_: number, s: string) => seen.styles.add(s) }),
  }
  function mark(half: number, style: unknown) {
    if (typeof style === 'string') seen.styles.add(style)
    seen.log.push(path.map((p) => p.map((v) => v.toFixed(3)).join(' ')).join(';'))
    // Inside a clip it goes no further than the shape did.
    if (clipped || c.globalCompositeOperation === 'source-atop') return
    for (const [x, y] of path) {
      seen.x0 = Math.min(seen.x0, x - half)
      seen.x1 = Math.max(seen.x1, x + half)
      seen.y0 = Math.min(seen.y0, y - half)
      seen.y1 = Math.max(seen.y1, y + half)
    }
  }
  return { c: c as unknown as Ctx, seen, depth: () => kept.length }
}

test('every painting stays inside its own picture, in lightness alone, and is the same one every time', () => {
  for (const name of NAMES) {
    const s = subject(name)
    const all = new Set<string>()
    for (let v = 0; v < s.variants; v += 1) {
      const { c, seen, depth } = witness()
      paint(c, name, v, 2)
      assert.equal(depth(), 0, `${name}: a save without its restore`)
      const { w, h } = texels(name, 2)
      if (s.strip) assert.ok(seen.x0 >= 0 && seen.x1 <= w && seen.y0 <= 0 && seen.y1 >= h, `${name} ${v}: the strip is not full`)
      else {
        // The room is for the halo: a painting may lean into it, not fill it.
        const in2 = (ROOM - 3.5) * 2
        assert.ok(
          seen.x0 >= in2 && seen.y0 >= in2 && seen.x1 <= w - in2 && seen.y1 <= h - in2,
          `${name} ${v}: ${JSON.stringify([seen.x0, seen.y0, seen.x1, seen.y1])} in ${w} by ${h}`,
        )
      }
      for (const style of seen.styles) assert.match(style, /^rgba\(\d+,\d+,0,[\d.]+\)$/, `${name}: ${style} is a colour`)
      const again = witness()
      paint(again.c, name, v, 2)
      assert.deepEqual(again.seen.log, seen.log)
      all.add(seen.log.join('|'))
    }
    assert.equal(all.size, s.variants, `${name}: two variants are one painting`)
  }
})

test('a picture is painted a little finer than it is seen, in few sizes', () => {
  for (const px of [0.3, 0.75, 1, 1.1, 1.8, 2.9, 5]) {
    const f = fineness(px)
    assert.ok(f >= Math.max(1, px) - 1e-6 && f <= Math.max(1, px * 1.4143), `${px}: ${f}`)
  }
  const sizes = new Set(Array.from({ length: 200 }, (_, i) => fineness(0.6 + i * 0.006).toFixed(3)))
  assert.ok(sizes.size <= 3, `${[...sizes]}`)
})

test('pictures never overlap on a page and keep their distance', () => {
  const page = new Shelves(512, 512, 8)
  const put: { x: number; y: number; w: number; h: number }[] = []
  let seed = 5
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 400; i += 1) {
    const w = 8 + Math.floor(r() * 90)
    const h = 8 + Math.floor(r() * 90)
    const at = page.place(w, h)
    if (at) put.push({ ...at, w, h })
  }
  assert.ok(put.length > 40)
  for (const [i, a] of put.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 512 && a.y + a.h <= 512)
    for (const b of put.slice(i + 1))
      assert.ok(a.x + a.w + 8 <= b.x || b.x + b.w + 8 <= a.x || a.y + a.h + 8 <= b.y || b.y + b.h + 8 <= a.y, JSON.stringify([a, b]))
  }
  assert.ok(page.used() > 0.7, `only ${page.used()} used`)
  assert.equal(new Shelves(64, 64).place(65, 10), null)
})

/** How big a unit of a guest's part is beside the frog. */
const guestScale = (name: string) => guestPx(GUESTS.find((k) => name.startsWith(k)) ?? 'firefly')
const PARTS = Object.keys(BEASTS) as SpriteName[]

test("the whole corner is on four pages of 512 at any scale, with every guest there is, and the pond's on three of its own", () => {
  for (const dpr of [1, 1.25, 1.5, 2]) {
    const pages = [0, 1, 2, 3].map(() => new Shelves(512, 512))
    // In the order they are asked for: the leaf first, and Tết when it comes.
    const corner: [SpriteName[], number][] = [
      [['home'], 1],
      [['shoot', 'bud', 'opening', 'bloom', 'pod', 'dry', 'stalk', 'dryStalk'], LOTUS_PX],
      [['branch', 'petal'], BRANCH_PX],
      [['envelope'], 1.4],
      ...PARTS.map((name): [SpriteName[], number] => [[name], guestScale(name)]),
    ]
    for (const [names, px] of corner)
      for (const name of names)
        for (let v = 0; v < subject(name).variants; v += 1) {
          const { w, h } = texels(name, fitting(name, px * dpr, 512))
          assert.ok(
            pages.some((p) => p.place(w, h)),
            `no room for ${name}, ${w} by ${h}, at ${dpr}`,
          )
        }
  }
  // The pond's pictures: the lotus in three sizes, and the bank once, as finely as it is seen on a big screen.
  const pages2 = [0, 1, 2].map(() => new Shelves(2048, 2048))
  const wanted: [SpriteName, number, number][] = []
  for (const name of Object.keys(PLANTS) as SpriteName[]) if (name !== 'home') for (const scale of [1, Math.SQRT2, 2]) for (let v = 0; v < subject(name).variants; v += 1) wanted.push([name, scale, v])
  for (const name of [...Object.keys(LAND), ...Object.keys(THINGS)] as SpriteName[]) for (let v = 0; v < subject(name).variants; v += 1) wanted.push([name, Math.SQRT2 * 2, v])
  for (const name of PARTS) for (let v = 0; v < subject(name).variants; v += 1) wanted.push([name, fineness(guestScale(name) * 1.25 * 1.1 * 2), v])
  for (const [name, scale] of wanted) {
    const { w, h } = texels(name, scale)
    assert.ok(pages2.some((p) => p.place(w, h)), `no room for ${name}`)
  }
})

const paints = { album: blankAlbum() } as unknown as LotusPaints

test('a lotus is as big as its pictures, and its head goes with its stem', () => {
  for (const stage of [1, 2, 3, 4, 5, 6] as LotusStage[]) {
    const d = drawLotus(stage, { variant: 1 })
    const mesh = buildLotus(d, paints, 2)
    const box = mesh.extent(new THREE.Box3())
    const b = boxOf(d)
    for (const [is, was] of [[box.min.x, b.x0], [box.max.x, b.x1], [box.min.y, -b.y1], [box.max.y, -b.y0]]) assert.ok(Math.abs(is - was * 2) < 1e-6, `stage ${stage}: ${is} was ${was * 2}`)
    // Leaning, the head goes with the tip, and its box with the head.
    mesh.pose(0.3, 0)
    assert.ok(mesh.extent(new THREE.Box3()).max.x > box.max.x)
    mesh.dispose()
  }
})

test('a stem runs from the water to its flower, wider than nothing all the way', () => {
  for (const d of [drawLotus(6), drawStandingLeaf(60, 17, 9, 10)]) {
    const mesh = buildLotus(d, paints, 1)
    const at = (mesh.stem.children[0] as THREE.Mesh).geometry.getAttribute('position')
    const mid = (i: number) => [(at.getX(i * 2) + at.getX(i * 2 + 1)) / 2, (at.getY(i * 2) + at.getY(i * 2 + 1)) / 2]
    assert.ok(Math.hypot(...mid(0)) < 1e-6)
    assert.ok(Math.hypot(mid(8)[0] - d.anchor[0], mid(8)[1] + d.anchor[1]) < 1e-4)
    for (let i = 0; i <= 8; i += 1) assert.ok(Math.hypot(at.getX(i * 2) - at.getX(i * 2 + 1), at.getY(i * 2) - at.getY(i * 2 + 1)) > 4)
    mesh.dispose()
  }
})

test('floating leaves are one mesh, and still move one by one', () => {
  const parts = growClump(11, { seeds: 5 })
  const n = parts.filter((p) => p.leaf).length
  const mesh = buildLotus(drawFloats(parts), paints, 1)
  assert.equal(mesh.base.children.length, 1)
  const pieces = piecesIn(mesh.base.children)
  assert.equal(pieces.count, n)
  const at = (mesh.base.children[0] as THREE.Mesh).geometry.getAttribute('position')
  const was = Array.from(at.array)
  pieces.move(1, 5, -2)
  for (let v = 0; v < at.count; v += 1) {
    const moved = v >= 4 && v < 8
    assert.ok(Math.abs(at.getX(v) - was[v * 3] - (moved ? 5 : 0)) < 1e-5 && Math.abs(at.getY(v) - was[v * 3 + 1] - (moved ? -2 : 0)) < 1e-5)
  }
})

test('pictures on two pages are two meshes, in the order they were put down', () => {
  const two = { ...blankAlbum(), sprite: (name: SpriteName, v: number): Sprite => ({ page: v, uv: [0, 0, 1, 1], frame: frame(name), box: subject(name).box }) }
  const meshes = placeSprites([0, 0, 1, 0].map((variant) => ({ name: 'flat' as const, variant, x: 0, y: 0 })), two, 1)
  assert.deepEqual(meshes.map((m) => m.geometry.index!.count / 6), [2, 1, 1])
  assert.ok(meshes[0].position.z < meshes[1].position.z && meshes[1].position.z < meshes[2].position.z)
})
