// node --test src/pond/sky.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { type Body, heightAt, nightness, shineThrough, type Sky, skyAt, where } from './sky.ts'
import { placeOf } from './zones.ts'

const SAIGON = placeOf('Asia/Ho_Chi_Minh')!
const LONDON = placeOf('Europe/London')!
const SYDNEY = placeOf('Australia/Sydney')!

/** Minutes after midnight UTC on a day at which something crosses the horizon, going up or down. */
function crosses(y: number, m: number, d: number, at: { lat: number; lon: number }, pick: (s: Sky) => Body, rim: number, up: boolean): number | null {
  const of = (min: number) => pick(skyAt(new Date(Date.UTC(y, m - 1, d, 0, min)), at)).alt + rim
  for (let min = 0; min < 1440; min += 1) {
    const [a, b] = [of(min), of(min + 1)]
    if (up ? a < 0 && b >= 0 : a >= 0 && b < 0) return min
  }
  return null
}
const near = (got: number | null, h: number, m: number, by: number, what: string) =>
  assert.ok(got !== null && Math.abs(got - (h * 60 + m)) <= by, `${what}: ${got === null ? 'never' : `${Math.floor(got / 60)}:${got % 60}`}, wanted ${h}:${m}`)

test('the sun is on the horizon at sunrise and sunset', () => {
  const sun = (s: Sky) => s.sun
  // London, midsummer 2024: 04:43 and 21:21 BST, which is an hour less in UTC.
  near(crosses(2024, 6, 20, LONDON, sun, 0.833, true), 3, 43, 3, 'London rises')
  near(crosses(2024, 6, 20, LONDON, sun, 0.833, false), 20, 21, 3, 'London sets')
  // On an equinox it is up for twelve hours anywhere, and a few minutes over.
  for (const at of [SAIGON, SYDNEY]) {
    let up = 0
    for (let m = 0; m < 1440; m += 1) if (skyAt(new Date(Date.UTC(2024, 2, 20, 0, m)), at).sun.alt > -0.833) up += 1
    assert.ok(Math.abs(up - 727) < 6, `${up} minutes of sun`)
  }
})

test('the moon has its phases when it had them', () => {
  const phase = (...t: [number, number, number, number, number]) => skyAt(new Date(Date.UTC(...t)), SAIGON).moon
  // Full 25 Dec 2015 11:11 UTC, new 11 Jan 2024 11:57 UTC, first quarter 18 Jan 2024 03:53 UTC.
  assert.ok(Math.abs(phase(2015, 11, 25, 11, 11).phase - 0.5) < 0.003)
  assert.ok(phase(2015, 11, 25, 11, 11).lit > 0.99)
  assert.ok(phase(2024, 0, 11, 11, 57).lit < 0.01)
  assert.ok(Math.abs(phase(2024, 0, 18, 3, 53).phase - 0.25) < 0.003)
})

test('a full moon comes up as the sun goes down; the others keep their own hours', () => {
  const evening = (day: number) => {
    // Six in the evening, Saigon, over the moon that was full on 25 January 2024.
    return skyAt(new Date(Date.UTC(2024, 0, day, 11)), SAIGON).moon
  }
  assert.ok(Math.abs(evening(25).alt) < 12, `full, at dusk: ${evening(25).alt}`)
  // A week before, half lit, it is already high; a week after, it is not up at all.
  assert.ok(evening(18).alt > 55 && evening(18).across > 0.4, `first quarter: ${evening(18).alt}`)
  assert.ok(evening(31).alt < -10)
  // Later every day, by the better part of an hour.
  const rises = [25, 26, 27].map((d) => crosses(2024, 1, d, SAIGON, (s) => s.moon, 0.833, true)!)
  for (let i = 1; i < 3; i += 1) assert.ok(rises[i] - rises[i - 1] > 35 && rises[i] - rises[i - 1] < 70, String(rises))
})

test('the lit side faces the sun', () => {
  // Three days old over a Saigon sunset: the sun is below it, so it lies on its back, like a boat.
  const young = skyAt(new Date(Date.UTC(2024, 0, 14, 11, 15)), SAIGON).moon
  assert.ok(young.lit > 0.05 && young.lit < 0.25 && young.alt > 10)
  assert.ok(Math.sin(young.towards) < -0.7, `${young.towards}`)
  // From further north the same moon leans over to the right.
  const north = skyAt(new Date(Date.UTC(2024, 0, 14, 16, 45)), LONDON).moon
  assert.ok(Math.cos(north.towards) > 0.4, `${north.towards}`)
  // And from the south it leans to the left.
  const south = skyAt(new Date(Date.UTC(2024, 6, 9, 7, 30)), SYDNEY).moon
  assert.ok(south.lit < 0.25 && Math.cos(south.towards) < -0.3, `${south.towards}`)
})

test('it crosses the picture from one side to the other, the other way round in the south', () => {
  const at = (h: number, place = SAIGON) => skyAt(new Date(Date.UTC(2026, 11, 23, h)), place).sun.across
  // Seven, noon and five in the afternoon in Saigon.
  assert.ok(at(0) < 0.15 && Math.abs(at(5) - 0.5) < 0.05 && at(10) > 0.85)
  assert.ok(at(20, SYDNEY) > 0.85 && at(6, SYDNEY) < 0.25)
})

test('a disc is just gone at sunset, and highest overhead', () => {
  assert.ok(Math.abs(heightAt(-0.833, 19, 220) + 19) < 1e-9, 'its top is on the far edge of the water')
  assert.ok(heightAt(-3, 19, 220) < -19)
  assert.ok(Math.abs(heightAt(89.167, 19, 220) - 220) < 1e-9)
})

test('night is night, noon is Paper, and a Night-theme user never gets more than the middle', () => {
  assert.equal(nightness(50, false), 0)
  assert.equal(nightness(-30, false), 1)
  assert.ok(Math.abs(nightness(-0.833, false) - 0.5) < 1e-9)
  assert.equal(nightness(50, true), 0.5)
  assert.equal(nightness(-30, true), 1)
})

test('a zone has a place, by its old name too, and one that names none still gets a sky', () => {
  assert.deepEqual(placeOf('Asia/Saigon'), SAIGON)
  assert.ok(Math.abs(SAIGON.lat - 10.8) < 0.1 && Math.abs(SAIGON.lon - 106.7) < 0.1)
  assert.ok(placeOf('America/Argentina/Buenos_Aires')!.lat < -30)
  assert.equal(placeOf('UTC'), null)
  assert.equal(placeOf('Mars/Olympus'), null)
  const d = new Date()
  assert.deepEqual(where('Etc/Unknown', d, 'south'), { lat: -30, lon: -d.getTimezoneOffset() / 4 })
})

test('the sun comes through a petal early and late, not at noon and not at night', () => {
  assert.equal(shineThrough(60), 0)
  assert.equal(shineThrough(-6), 0)
  assert.equal(shineThrough(5), 1)
  assert.ok(shineThrough(15) > 0.3 && shineThrough(15) < 1)
})
