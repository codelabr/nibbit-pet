// node --test src/care/caption.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { captionFor, type Captioned, wall, when } from './caption.ts'
import type { Table } from './text.ts'

const dir = new URL('./lines/', import.meta.url)
const tables: Record<string, Table> = Object.fromEntries(
  readdirSync(dir).map((f) => [f.replace('.json', ''), { ...JSON.parse(readFileSync(new URL('en.json', dir), 'utf8')), ...JSON.parse(readFileSync(new URL(f, dir), 'utf8')) }]),
)
const now = new Date(2027, 2, 10, 17, 45)

test('naive wall time is read as local time, not UTC', () => {
  const d = wall('2027-03-10T09:43:00')
  assert.equal(d.getHours(), 9)
  assert.equal(d.getMinutes(), 43)
  assert.equal(d.getDate(), 10)
})

test('when: today, yesterday, this week, and further back', () => {
  const en = tables.en
  assert.equal(when('2027-03-10T09:43:00', now, 'en', en), 'at 9:43 AM')
  assert.equal(when('2027-03-09T14:40:00', now, 'en', en), 'yesterday at 2:40 PM')
  assert.equal(when('2027-03-06T14:40:00', now, 'en', en), 'on Saturday at 2:40 PM')
  assert.equal(when('2027-02-01T14:40:00', now, 'en', en), 'on February 1 at 2:40 PM')
  assert.match(when('2026-12-24T08:05:00', now, 'en', en), /December 24, 2026/)
  assert.equal(when('2027-03-10T09:43:00', now, 'vi', tables.vi), 'lúc 09:43')
  assert.equal(when('2027-03-09T09:43:00', now, 'vi', tables.vi), 'hôm qua, 09:43')
})

const items: Captioned[] = [
  { kind: 'plant', plant: { stage: 4, born: '2027-03-10T09:00:00', bloomed: '2027-03-10T14:40:00', minutes: 8 } },
  { kind: 'plant', plant: { stage: 2, born: '2027-03-10T09:43:00' } },
  { kind: 'pod', pod: { at: '2027-03-08T11:00:00', seeds: 2 } },
  ...['dragonfly', 'butterfly', 'fish', 'snail', 'firefly', 'tadpole', 'turtle', 'kingfisher', 'heron'].map(
    (kind): Captioned => ({ kind: 'guest', guest: { kind, week: '2027-03-01', why: { count: 3, minutes: 15, days: 4 } } }),
  ),
  { kind: 'guest', guest: { kind: 'heron', week: '2028-03-01', why: {} }, years: 2 },
]

test('every plant, pod and guest has its sentence in all 20 languages, filled in', () => {
  assert.equal(Object.keys(tables).length, 20)
  for (const [lang, table] of Object.entries(tables)) {
    for (const item of items) {
      for (let i = 0; i < 3; i += 1) {
        const said = captionFor(item, now, lang, table, new Map(), () => i / 3)
        assert.ok(said, `${lang} ${JSON.stringify(item)}`)
        assert.doesNotMatch(said!, /[{}]/, `${lang}: ${said}`)
      }
    }
  }
  const vi = captionFor(items[0], now, 'vi', tables.vi, new Map(), () => 0)
  assert.equal(vi, 'Bông này nở lúc 14:40, khi bạn nghỉ 8 phút.')
  const bud = captionFor(items[1], now, 'vi', tables.vi, new Map())
  assert.equal(bud, 'Nụ này nhú lên lúc 09:43. Vài lần nghỉ nữa là nở nha.')
})
