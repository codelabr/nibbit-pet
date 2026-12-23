/**
 * The words in a bubble: which line, filled in how, and how fast it appears.
 *
 * Pure, so it can be tested without a page — `node --test` runs the file
 * beside it. Nothing here knows about the DOM or the frog.
 */

/** One language's lines: a key to the set it picks from (UX 14). */
export type Table = Record<string, string[]>

/**
 * A line from a set, never the one this key used last time (UX 14, "Bộ câu
 * ngẫu nhiên"). `last` is the caller's memory, keyed by line key.
 */
export function pick(
  table: Table,
  key: string,
  last: Map<string, number>,
  random: () => number = Math.random,
): string | null {
  const set = table[key]
  if (!set?.length) return null
  if (set.length === 1) return set[0]
  const before = last.get(key)
  let i = Math.floor(random() * (set.length - (before === undefined ? 0 : 1)))
  if (before !== undefined && i >= before) i += 1
  last.set(key, i)
  return set[i]
}

export type Params = Record<string, string | number>

/**
 * Fill a line in: `{minutes}`, and ICU plurals —
 * `{seeds, plural, one {# lotus seed} other {# lotus seeds}}` — which Russian,
 * Ukrainian and Arabic need for every count of minutes. `{When}` is `{when}`
 * with a capital, for a sentence that starts with it.
 */
export function format(text: string, params: Params, lang: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const open = text.indexOf('{', i)
    if (open < 0) {
      out += text.slice(i)
      break
    }
    out += text.slice(i, open)
    const close = matching(text, open)
    if (close < 0) {
      out += text.slice(open)
      break
    }
    out += field(text.slice(open + 1, close), params, lang)
    i = close + 1
  }
  return out
}

/** The `}` that closes the `{` at `open`, counting the ones nested inside. */
function matching(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i
  }
  return -1
}

function field(body: string, params: Params, lang: string): string {
  const comma = body.indexOf(',')
  if (comma < 0) return value(body.trim(), params) ?? `{${body}}`
  const name = body.slice(0, comma).trim()
  const rest = body.slice(comma + 1)
  const kind = rest.slice(0, rest.indexOf(',')).trim()
  if (kind !== 'plural') return `{${body}}`
  const n = Number(params[name])
  const options = rest.slice(rest.indexOf(',') + 1)
  const forms = new Map<string, string>()
  let i = 0
  while (i < options.length) {
    const open = options.indexOf('{', i)
    if (open < 0) break
    const close = matching(options, open)
    if (close < 0) break
    forms.set(options.slice(i, open).trim(), options.slice(open + 1, close))
    i = close + 1
  }
  const exact = forms.get(`=${n}`)
  const category = new Intl.PluralRules(lang).select(n)
  const chosen = exact ?? forms.get(category) ?? forms.get('other') ?? ''
  const number = new Intl.NumberFormat(lang).format(n)
  return format(chosen.replaceAll('#', number), params, lang)
}

function value(name: string, params: Params): string | null {
  if (name in params) return String(params[name])
  const lower = name[0].toLowerCase() + name.slice(1)
  if (lower !== name && lower in params) {
    const v = String(params[lower])
    return v[0].toLocaleUpperCase() + v.slice(1)
  }
  return null
}

/** User-perceived characters: a Thai vowel or a Hindi conjunct is not cut in two. */
export function graphemes(text: string, lang: string): string[] {
  const seg = new Intl.Segmenter(lang, { granularity: 'grapheme' })
  return Array.from(seg.segment(text), (s) => s.segment)
}

/** About 35 characters a second (UX 5). */
export const PER_CHAR = 1 / 35
const AFTER_COMMA = 0.18
const AFTER_STOP = 0.32
const COMMAS = new Set([',', '，', '、', '،', ';', '؛'])
const STOPS = new Set(['.', '!', '?', '。', '！', '？', '؟', '।', '…', '—', '–'])

/**
 * When each character appears, in seconds from the start: a beat a character,
 * and a breath after commas and full stops. A stop inside a number ("9.43") or
 * a run of them ("...") is one pause, not three.
 */
export function timeline(chars: string[]): number[] {
  const at: number[] = []
  let t = 0
  for (let i = 0; i < chars.length; i++) {
    at.push(t)
    t += PER_CHAR
    const c = chars[i]
    const next = chars[i + 1]
    if (next === undefined || next.trim() === '' || !(STOPS.has(next) || COMMAS.has(next))) {
      if (STOPS.has(c) && (next === undefined || next.trim() === '')) t += AFTER_STOP
      else if (COMMAS.has(c)) t += AFTER_COMMA
    }
  }
  return at
}

/** How long a finished line stays: 1.2 s and 60 ms a character, 3 to 9 s (UX 5). */
export function linger(chars: number): number {
  return Math.min(9, Math.max(3, 1.2 + 0.06 * chars))
}

/** Scripts the bubble needs another face for, by the language it is in. */
export function fontFor(lang: string): string {
  const base = lang.split('-')[0]
  const tagged: Record<string, string> = {
    ja: "'Yu Gothic UI', 'Meiryo UI'",
    zh: lang === 'zh-Hant' ? "'Microsoft JhengHei UI'" : "'Microsoft YaHei UI'",
    ko: "'Malgun Gothic'",
    th: "'Leelawadee UI'",
    hi: "'Nirmala UI'",
  }
  const first = tagged[base]
  const tail = "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
  return first ? `${first}, ${tail}` : tail
}

/**
 * "15:40" from Rust, as the reader's language writes a time of day: "3:40 PM"
 * in English, "15:40" in Vietnamese. By the language and not by the Windows
 * setting, which a page cannot read; for the twenty languages here the two
 * agree far more often than not.
 */
export function clockTime(hhmm: string, lang: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm
  const at = new Date(2000, 0, 1, h, m)
  try {
    const plain = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' })
    // A 24-hour clock keeps its leading zero ("09:05"); a 12-hour one does
    // not ("9:05 AM").
    const cycle = plain.resolvedOptions().hourCycle
    if (cycle === 'h23' || cycle === 'h24') {
      return new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(at)
    }
    return plain.format(at)
  } catch {
    return hhmm
  }
}
