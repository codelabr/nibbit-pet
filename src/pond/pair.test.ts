import assert from 'node:assert/strict'
import { test } from 'node:test'
import { landOf } from './mound.ts'
import { Pair, TOGETHER } from './pair.ts'
import { gap, standable } from './walk.ts'
import { dice } from './weather.ts'

const STONES = 9
const far = (a: number, b: number) => (a === b ? 0 : 1.1)

test('they come over the stones, stand side by side under the willow, and go home: never one inside the other', () => {
  for (const land of [landOf(1.81, 62, 21), landOf(1.23, 62, 31)])
    for (let seed = 1; seed <= 12; seed += 1) {
      const p = new Pair({ r: dice(seed), stones: STONES, far, land: () => land, lasts: 60 })
      const seen = new Set<string>()
      let t = 0
      for (; p.mood !== 'gone' && t < 400; t += 1 / 30) {
        const was = p.who.map((w) => ({ ...w }))
        p.step(1 / 30)
        const [a, b] = p.who
        const [upA, upB] = [a, b].map((w) => w.at === p.hump && w.to === p.hump)
        if (upA && upB) assert.ok(gap(a, b) > 0.3, `${seed}: ${gap(a, b)} m at ${t}`)
        else if (a.at !== 0 && a.at === a.to && b.at === b.to) assert.notEqual(a.at, b.at, 'two on one stone')
        p.who.forEach((w, i) => {
          if (w.at !== p.hump || w.to !== p.hump) return
          if (!w.path) assert.ok(standable(land, w) || gap(w, land.door) < 0.05, 'a foot in the water')
          if (was[i].at === p.hump && was[i].to === p.hump) assert.ok(gap(w, was[i]) < 0.06, 'no jump')
        })
        if (p.mood === 'stay') {
          seen.add(p.doing)
          assert.ok(Math.abs(gap(a, b) - TOGETHER) < 0.12, `${gap(a, b)} m side by side`)
        }
      }
      assert.equal(p.mood, 'gone', `${seed}: home in the end`)
      assert.ok(seen.size >= 3)
    }
})
