/**
 * The frog's voice while a bubble types out: one short croak a syllable, the
 * way the old game dialogue boxes beeped once a letter — only a frog does not
 * read letters, so it is a syllable (UX 5, "Giọng ếch").
 *
 * There is no syllable splitter in the platform, so this is one per script:
 * `Intl.Segmenter` finds the words — which is what Thai and Japanese need,
 * having no spaces — and each word is counted in the unit its script is
 * spoken in: kana and hangul a block at a time, Han a character, Vietnamese a
 * word, the alphabets a vowel group. It is a voice for a cartoon, not a
 * phonetic analysis; what matters is that a long word gets more croaks than a
 * short one and that a sentence in Thai does not come out as one croak.
 *
 * Pitch follows the line: Vietnamese tones nudge a syllable up or down, and a
 * question rises at the end.
 */

import { graphemes } from './text.ts'

export interface Beat {
  /** The character index (in graphemes) where this syllable starts. */
  at: number
  /** Relative pitch, about 1. */
  pitch: number
}

const SMALL_KANA = new Set('ゃゅょぁぃぅぇぉゎャュョァィゥェォヮっッーゝゞヽヾ')
const VOWELS = /[aeiouyàáâãäåæèéêëìíîïòóôõöøùúûüýÿăąęėěīįıōőœūůűųơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹаеёиоуыэюяіїєαεηιουωάέήίόύώ]+/giu
const THAI_VOWEL = /[\u0E30-\u0E39\u0E40-\u0E44\u0E47]/gu
const THAI_CONSONANT = /[\u0E01-\u0E2E]/gu

/** How many syllables a word has, by its script. */
export function syllables(word: string, lang: string): number {
  const base = lang.split('-')[0]
  if (base === 'vi') return 1
  let kana = 0
  let han = 0
  let hangul = 0
  for (const ch of word) {
    const c = ch.codePointAt(0) ?? 0
    if ((c >= 0x3041 && c <= 0x30ff) || (c >= 0x31f0 && c <= 0x31ff)) {
      if (!SMALL_KANA.has(ch)) kana++
    } else if (c >= 0x4e00 && c <= 0x9fff) han++
    else if (c >= 0xac00 && c <= 0xd7a3) hangul++
  }
  if (kana + han + hangul > 0) return kana + han + hangul
  if (/[\u0E00-\u0E7F]/u.test(word)) {
    const marks = word.match(THAI_VOWEL)?.length ?? 0
    const consonants = word.match(THAI_CONSONANT)?.length ?? 0
    return Math.max(1, marks, Math.round(consonants / 2.2))
  }
  if (/[\u0900-\u097F]/u.test(word)) {
    // A consonant carries a vowel unless a virama kills it; an independent
    // vowel is a syllable of its own.
    let n = 0
    const chars = [...word]
    chars.forEach((ch, i) => {
      const c = ch.codePointAt(0) ?? 0
      if (c >= 0x0905 && c <= 0x0914) n++
      else if (c >= 0x0915 && c <= 0x0939 && chars[i + 1] !== '\u094D') n++
    })
    return Math.max(1, n)
  }
  if (/[\u0600-\u06FF]/u.test(word)) {
    const letters = word.match(/[\u0621-\u064A]/gu)?.length ?? 1
    return Math.max(1, Math.round(letters / 2))
  }
  return Math.max(1, word.match(VOWELS)?.length ?? 1)
}

/** Vietnamese tone marks, decomposed: the pitch each one leans towards. */
const TONES: Record<string, number> = {
  '\u0301': 0.07, // sắc
  '\u0300': -0.06, // huyền
  '\u0309': -0.03, // hỏi
  '\u0303': 0.04, // ngã
  '\u0323': -0.09, // nặng
}
const QUESTION = /[?？؟]\s*$/u

/** Every syllable of a line, where it starts and how high. */
export function beats(text: string, lang: string, random: () => number = Math.random): Beat[] {
  const chars = graphemes(text, lang)
  // Grapheme index of each UTF-16 offset, to place a word's beats.
  const indexAt: number[] = []
  let offset = 0
  chars.forEach((g, i) => {
    for (let k = 0; k < g.length; k++) indexAt[offset + k] = i
    offset += g.length
  })
  const words = new Intl.Segmenter(lang, { granularity: 'word' })
  const out: Beat[] = []
  // Sentence ends, to raise the last two beats of a question.
  const sentences = new Intl.Segmenter(lang, { granularity: 'sentence' })
  const asks: Array<[number, number]> = []
  for (const s of sentences.segment(text)) {
    if (QUESTION.test(s.segment)) asks.push([s.index, s.index + s.segment.length])
  }
  for (const w of words.segment(text)) {
    if (!w.isWordLike) continue
    const n = syllables(w.segment, lang)
    const start = indexAt[w.index] ?? 0
    const span = graphemes(w.segment, lang).length
    let tone = 0
    if (lang.startsWith('vi')) {
      for (const ch of w.segment.normalize('NFD')) tone += TONES[ch] ?? 0
    }
    for (let k = 0; k < n; k++) {
      out.push({
        at: start + Math.floor((k * span) / n),
        pitch: 1 + tone + (random() - 0.5) * 0.08,
      })
    }
  }
  for (const [from, to] of asks) {
    const lo = indexAt[from] ?? 0
    const hi = indexAt[to - 1] ?? chars.length
    const inside = out.filter((b) => b.at >= lo && b.at <= hi)
    const last = inside.slice(-2)
    last.forEach((b, k) => {
      b.pitch += k === last.length - 1 ? 0.18 : 0.1
    })
  }
  return out
}
