/**
 * What the pond has to say, in one place: at the foot of the screen, in the
 * middle, standing in the water as the stones' numbers do (`skipview.ts`),
 * with what the water shows of it below. Whose clump this is, how a stone is
 * thrown, the way back: one line at a time, no box round it and nothing in
 * front of what is being looked at.
 *
 * Each of those is a voice. The one that matters most is heard; the others
 * wait behind it and are there again when it has stopped.
 */

/** First to last: what is pointed at, how to do what is being done, and what is said on the way in. */
const VOICES = ['hover', 'how', 'hello'] as const
export type Voice = (typeof VOICES)[number]

/** A pointer on its way somewhere else asks for nothing... */
const DWELL = 130
/** ...and one that slips off for a moment has not finished reading. */
const LINGER = 260
const GONE = 420

export interface Words {
  /** `ms`: for so long; for good without. */
  say: (voice: Voice, text: string | null, ms?: number) => void
  dispose: () => void
}

export function createWords(page: HTMLElement, lang: string, rtl: boolean): Words {
  const root = document.createElement('div')
  root.className = 'pond-words'
  root.lang = lang
  root.dir = rtl ? 'rtl' : 'ltr'
  root.setAttribute('aria-live', 'polite')
  page.append(root)
  const said = new Map<Voice, string>()
  const until = new Map<Voice, number>()
  let line: { el: HTMLElement; text: string } | null = null
  let change = 0

  function show() {
    const voice = VOICES.find((v) => said.has(v))
    const text = voice ? said.get(voice)! : null
    if ((line?.text ?? null) === text) return
    if (line) {
      const { el } = line
      el.classList.add('is-gone')
      window.setTimeout(() => el.remove(), GONE)
      line = null
    }
    if (!text) return
    const el = document.createElement('div')
    el.className = 'pond-line'
    for (const part of ['pond-line-face', 'pond-line-below']) {
      const p = document.createElement('span')
      p.className = part
      p.textContent = text
      if (part !== 'pond-line-face') p.ariaHidden = 'true'
      el.append(p)
    }
    root.append(el)
    line = { el, text }
  }

  return {
    say(voice, text, ms) {
      window.clearTimeout(until.get(voice))
      if (text) said.set(voice, text)
      else said.delete(voice)
      if (text && ms) until.set(voice, window.setTimeout(() => this.say(voice, null), ms))
      window.clearTimeout(change)
      change = window.setTimeout(show, text ? DWELL : LINGER)
    },
    dispose() {
      window.clearTimeout(change)
      for (const t of until.values()) window.clearTimeout(t)
      root.remove()
    },
  }
}
