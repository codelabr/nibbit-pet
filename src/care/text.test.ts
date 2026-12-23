// node --test src/care/text.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { beats, syllables } from './babble.ts'
import { clockTime, format, graphemes, linger, pick, timeline, type Table } from './text.ts'

const dir = new URL('./lines/', import.meta.url)
const tables: Record<string, Table> = Object.fromEntries(
  readdirSync(dir).map((f) => [f.replace('.json', ''), JSON.parse(readFileSync(new URL(f, dir), 'utf8'))]),
)

test('every language has every line the frog says in the first milestone', () => {
  const keys = ['hello1', 'hello2', 'move.long', 'move.short', 'perch.long', 'snooze',
    'reward.prompted', 'reward.unprompted', 'hover.sitting', 'hover.idle',
    'quiet.call', 'quiet.focus', 'quiet.media', 'quiet.snoozed', 'quiet.warmup']
  assert.equal(Object.keys(tables).length, 20)
  for (const [tag, t] of Object.entries(tables)) {
    for (const k of keys) assert.ok(t[k]?.length, `${tag} ${k}`)
    // English decides the size of each set; a language with a set of a
    // different size picks from a different number of jokes.
    for (const k of keys) assert.equal(t[k].length, tables.en[k].length, `${tag} ${k}`)
  }
})

test('a set never gives the same line twice running', () => {
  const t: Table = { k: ['a', 'b', 'c'] }
  const last = new Map<string, number>()
  let prev = ''
  for (let i = 0; i < 200; i++) {
    const line = pick(t, 'k', last)!
    assert.notEqual(line, prev)
    prev = line
  }
  assert.equal(pick(t, 'missing', last), null)
})

test('plurals take the form the language needs', () => {
  const ru = tables.ru['hover.sitting'][0]
  assert.match(format(ru, { minutes: 1 }, 'ru'), /1 минуту/)
  assert.match(format(ru, { minutes: 3 }, 'ru'), /3 минуты/)
  assert.match(format(ru, { minutes: 52 }, 'ru'), /52 минуты/)
  assert.match(format(ru, { minutes: 55 }, 'ru'), /55 минут/)
  const ar = tables.ar['hover.sitting'][0]
  assert.match(format(ar, { minutes: 2 }, 'ar'), /دقيقتان/)
  assert.equal(format('{n, plural, one {# seed} other {# seeds}}', { n: 1 }, 'en'), '1 seed')
  assert.equal(format('{n, plural, one {# seed} other {# seeds}}', { n: 4 }, 'en'), '4 seeds')
  assert.equal(format('{When} you left', { when: 'yesterday' }, 'en'), 'Yesterday you left')
  assert.equal(format('Wake at {time}', {}, 'en'), 'Wake at {time}')
})

test('no line is left with an unfilled placeholder once its params are given', () => {
  const params = { minutes: 52, time: '9:43', when: 'at 9:43', seeds: 2, month: 12 }
  for (const [tag, t] of Object.entries(tables)) {
    for (const k of ['hover.sitting', 'quiet.snoozed', 'move.long', 'perch.long', 'snooze']) {
      for (const line of t[k]) assert.doesNotMatch(format(line, params, tag), /[{}]/, `${tag} ${k}`)
    }
  }
})

test('typing pauses after commas and stops, once', () => {
  const chars = graphemes('Hi, you. Ok...', 'en')
  const at = timeline(chars)
  const step = (i: number) => at[i + 1] - at[i]
  assert.ok(step(2) > 0.2, 'after the comma')
  assert.ok(step(7) > 0.3, 'after the full stop')
  assert.ok(step(1) < 0.05)
  // "..." is one pause at its end, not three.
  assert.ok(step(11) < 0.05 && step(12) < 0.05)
  assert.equal(linger(10), 3)
  assert.equal(linger(500), 9)
})

test('a Thai cluster is one character, not three', () => {
  assert.equal(graphemes('ที่', 'th').length, 1)
  assert.equal(graphemes('क्षि', 'hi').length, 1)
})

test('Japanese counts morae: small kana and the sokuon join the one before', () => {
  assert.equal(syllables('こんにちは', 'ja'), 5)
  assert.equal(syllables('ちょっと', 'ja'), 2)
  assert.equal(syllables('立って', 'ja'), 2)
})

test('Thai and Japanese lines are split into words, not left as one croak', () => {
  for (const tag of ['th', 'ja', 'zh-Hans']) {
    const line = tables[tag]['move.long'][0]
    const b = beats(line, tag, () => 0.5)
    assert.ok(b.length >= 8, `${tag}: ${b.length} beats for ${line}`)
    // In order, and every one inside the line.
    const n = graphemes(line, tag).length
    for (let i = 1; i < b.length; i++) assert.ok(b[i].at >= b[i - 1].at)
    assert.ok(b.every((x) => x.at >= 0 && x.at < n))
  }
  const th = new Intl.Segmenter('th', { granularity: 'word' })
  const words = [...th.segment('สวัสดีครับ')].filter((s) => s.isWordLike)
  assert.equal(words.length, 2)
})

test('Vietnamese is a syllable a word, and the tones move the pitch', () => {
  const b = beats('Đứng dậy chút nha?', 'vi', () => 0.5)
  assert.equal(b.length, 4)
  // dậy (nặng) under đứng (sắc); the question lifts the end.
  assert.ok(b[1].pitch < b[0].pitch)
  assert.ok(b[3].pitch > 1.1)
})

test('alphabets count vowel groups', () => {
  assert.equal(syllables('stretch', 'en'), 1)
  assert.equal(syllables('minute', 'en'), 3)
  assert.equal(syllables('Перерыв', 'ru'), 3)
})

test('a time of day is written the way the language writes it', () => {
  assert.equal(clockTime('15:40', 'vi'), '15:40')
  assert.match(clockTime('15:40', 'en'), /^3:40\s?PM$/)
  assert.equal(clockTime('09:05', 'de'), '09:05')
  assert.equal(clockTime('nonsense', 'en'), 'nonsense')
})
