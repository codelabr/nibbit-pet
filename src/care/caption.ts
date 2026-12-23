/**
 * What the frog says when the pointer rests on a plant, a pod or a guest in
 * the corner pond (UX §8, "Phần thưởng phải nói nguồn gốc"): when it came,
 * and which break brought it. The reward explaining itself is how somebody
 * learns that breaks grow the pond, without being told.
 *
 * Pure, like `text.ts`: a table, a language and a clock in, a sentence out.
 */
import { clockTime, format, pick, type Table } from './text.ts'

/** Rust's naive local wall time, "2027-03-01T09:43:00", read as local time. */
export function wall(iso: string): Date {
  const [d, t = '00:00:00'] = iso.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [h, min, s] = t.split(':').map(Number)
  return new Date(y, (m || 1) - 1, day || 1, h || 0, min || 0, Math.floor(s || 0))
}

const dayNumber = (d: Date) => Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000)

/**
 * `{when}`: "at 09:43" today, "yesterday at 09:43", "on Tuesday at 09:43"
 * within the week, and the date itself further back — the line set `when`
 * holds those three shapes, and the third takes a date as readily as a
 * weekday. Built with `Intl`, so the clock and the date come out the way the
 * language writes them.
 */
export function when(iso: string, now: Date, lang: string, table: Table): string {
  const at = wall(iso)
  const hhmm = `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
  const time = clockTime(hhmm, lang)
  const set = table.when ?? ['{time}', '{time}', '{weekday} {time}']
  const ago = dayNumber(now) - dayNumber(at)
  if (ago <= 0) return format(set[0], { time }, lang)
  if (ago === 1) return format(set[1] ?? set[0], { time }, lang)
  let day: string
  try {
    day =
      ago < 7
        ? new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(at)
        : new Intl.DateTimeFormat(lang, {
            day: 'numeric',
            month: 'long',
            ...(at.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
          }).format(at)
  } catch {
    day = iso.slice(0, 10)
  }
  return format(set[2] ?? set[0], { time, weekday: day }, lang)
}

/** The Monday a guest came for, as the language writes a day of a month. */
export function weekOf(iso: string, lang: string): string {
  const d = wall(iso)
  try {
    return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long' }).format(d)
  } catch {
    return iso.slice(0, 10)
  }
}

export type Captioned =
  | { kind: 'plant'; plant: { stage: number; born: string; bloomed?: string; minutes?: number } }
  | { kind: 'pod'; pod: { at: string; seeds: number } }
  | { kind: 'guest'; guest: { kind: string; week: string; why: { count?: number; minutes?: number; days?: number } }; years?: number }

/**
 * The sentence for one thing, or null when the language has none for it.
 * `last` is the caller's memory of which line of a set it said last.
 */
export function captionFor(
  item: Captioned,
  now: Date,
  lang: string,
  table: Table,
  last: Map<string, number>,
  random: () => number = Math.random,
): string | null {
  const say = (key: string, params: Record<string, string | number>) => {
    const line = pick(table, key, last, random)
    return line === null ? null : format(line, params, lang)
  }
  switch (item.kind) {
    case 'plant': {
      const p = item.plant
      if (p.stage >= 4 && p.bloomed) {
        // The two lines of `hover.lotus` both need the break's length; a
        // flower from before that was written down falls back to the bud's.
        if (p.minutes !== undefined) return say('hover.lotus', { when: when(p.bloomed, now, lang, table), minutes: p.minutes })
      }
      return say('hover.bud', { when: when(p.born, now, lang, table) })
    }
    case 'pod':
      return say('hover.pod', { when: when(item.pod.at, now, lang, table), seeds: item.pod.seeds })
    case 'guest': {
      const g = item.guest
      const key = g.kind === 'heron' && item.years && item.years > 1 ? 'hover.guest.heron.back' : `hover.guest.${g.kind}`
      return say(key, {
        week: weekOf(g.week, lang),
        count: g.why.count ?? 0,
        minutes: g.why.minutes ?? 0,
        days: g.why.days ?? 0,
        years: item.years ?? 1,
      })
    }
  }
}
