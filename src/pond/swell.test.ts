// node --test src/pond/swell.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Rock } from './rock.ts'
import { heave } from './swell.ts'

const [W, H] = [1511, 512]

test('the water goes up and down everywhere, a few px, and not all of it at once', () => {
  for (const [x, y] of [[270, 20], [230, 200], [900, 120]]) {
    const all = Array.from({ length: 1200 }, (_, i) => heave(x, y, i / 20, W, H))
    assert.ok(Math.max(...all) > 2 && Math.max(...all) < 4.4)
    assert.ok(Math.min(...all) < -2)
  }
  assert.ok(Math.abs(heave(270, 20, 5, W, H) - heave(270, 60, 5, W, H)) > 0.2)
})

test('a log goes with the swell under it: about as high, a little late, and tipped less than a leaf would be', () => {
  const log = new Rock(true)
  let t = 0
  const sea = { moving: false, level: () => 0, swell: (x: number, y: number) => heave(x, y, t, W, H) }
  let [with_, high, own, tip] = [0, 0, 0, 0]
  for (let i = 0; i < 60 * 90; i += 1) {
    t += 1 / 60
    log.step(1 / 60, sea, 760, 180, 74, 0.25, 0.8)
    if (i < 300) continue
    const w = heave(760, 180, t, W, H) * 0.8
    with_ += w * log.lift
    high += w * w
    own += log.lift ** 2
    tip = Math.max(tip, Math.abs(log.across) / 74)
  }
  const k = with_ / Math.sqrt(high * own)
  assert.ok(k > 0.8, `it keeps step with the water: ${k}`)
  assert.ok(Math.sqrt(own / high) > 0.6 && Math.sqrt(own / high) < 1.3, `${Math.sqrt(own / high)}`)
  assert.ok(tip > 0.008 && tip < 0.12, `${tip}`)
})
