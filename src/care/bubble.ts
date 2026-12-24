/**
 * The speech bubble: one DOM element over the frog's head (UX 5).
 *
 * Three kinds, and never two at once. **Speech** has a tail, types itself out
 * and is voiced; **caption** is the hover label — paler, no shadow, all at
 * once; **reward** is a pill with no tail that rises and goes. Speech and
 * reward queue behind each other; a caption only shows when nothing else is.
 *
 * It never takes the mouse: the overlay is click-through outside the frog, and
 * a bubble that swallowed clicks would be a patch of somebody's screen that
 * stopped working.
 *
 * Placed from the top of the frog's **head**, not from its grab box: the box
 * has slack round it for an easy grip, and a bubble anchored to the box would
 * sit a distance from the head that changed with the size and the pose
 * (architecture 7, "Bong bóng cách ếch"). While the frog is in the air the
 * bubble fades and waits; it comes back where it lands. A bubble flying along
 * an arc is a bubble nobody can read.
 */

import { beats, type Beat } from './babble.ts'
import { fontFor, graphemes, linger, timeline } from './text.ts'

export type Kind = 'speech' | 'caption' | 'reward'

export interface Line {
  kind: Kind
  text: string
  lang: string
  rtl?: boolean
  /** Called once, when it is really on screen — for teaching (`care_said`). */
  onShown?: () => void
  /**
   * An invitation: the bubble takes the mouse and a click on it calls this.
   * It stays up `stay` seconds rather than the usual reading time.
   */
  onClick?: () => void
  stay?: number
}

export interface Anchor {
  x: number
  y: number
  feet: number
  flying: boolean
}

export interface Bubble {
  say: (line: Line) => void
  /** The hover caption, or null to take it down. */
  caption: (line: Line | null) => void
  /** Hover holds a bubble on screen. */
  hold: (on: boolean) => void
  /** A click on the frog while it is typing: all of it, now. */
  finish: () => void
  /** Quiet started: everything goes, nothing queued is kept. */
  clear: () => void
  /** Something is up, or waiting to be. */
  busy: () => boolean
  /** Where a clickable line is on screen, for the hit region; null when there is none. */
  clickRect: () => DOMRect | null
  dispose: () => void
}

const GAP = 0.25
const TAIL = 7
const MARGIN = 6
const FADE_MS = 160
const REWARD_S = 2.5

export function createBubble(options: {
  /** Where the frog's head is; null while there is no frog. */
  anchor: () => Anchor | null
  petPx: () => number
  calm: boolean
  /** One syllable of speech has started. */
  onBeat: (pitch: number) => void
}): Bubble {
  const { anchor, petPx, calm, onBeat } = options
  const el = document.createElement('div')
  el.className = 'bubble'
  el.setAttribute('role', 'status')
  el.setAttribute('aria-live', 'polite')
  const shown = document.createElement('span')
  const rest = document.createElement('span')
  rest.className = 'bubble-rest'
  const tail = document.createElement('div')
  tail.className = 'bubble-tail'
  el.append(shown, rest, tail)
  document.body.appendChild(el)

  const queue: Line[] = []
  let current: Line | null = null
  let chars: string[] = []
  let at: number[] = []
  let voice: Beat[] = []
  let nextBeat = 0
  let revealed = 0
  /** Seconds into the current line; time only runs while it is on screen. */
  let clock = 0
  let doneAt = Number.POSITIVE_INFINITY
  let held = false
  let captionLine: Line | null = null
  let visible = false
  let hiding = false
  let lastFrame = performance.now()
  let frame = 0
  let flipped = false

  el.addEventListener('click', () => {
    const go = current?.onClick
    if (!go || !visible || hiding) return
    go()
    disappear(next)
  })

  function setText(line: Line) {
    el.dataset.kind = line.kind
    el.classList.toggle('is-clickable', !!line.onClick)
    el.lang = line.lang
    el.dir = line.rtl ? 'rtl' : 'ltr'
    el.style.fontFamily = fontFor(line.lang)
    chars = graphemes(line.text, line.lang)
    if (line.kind === 'speech' && !calm) {
      at = timeline(chars)
      voice = beats(line.text, line.lang)
      revealed = 0
    } else {
      at = chars.map(() => 0)
      voice = []
      revealed = chars.length
    }
    nextBeat = 0
    paint()
  }

  function paint() {
    shown.textContent = chars.slice(0, revealed).join('')
    rest.textContent = chars.slice(revealed).join('')
  }

  function start(line: Line) {
    current = line
    clock = 0
    doneAt = Number.POSITIVE_INFINITY
    setText(line)
    appear()
  }

  function appear() {
    visible = true
    hiding = false
    el.classList.remove('is-hiding')
    el.classList.add('is-shown')
    el.classList.remove('is-popping')
    // A caption only fades: it is a label, and a label does not jump at you.
    if (!calm && current?.kind !== 'caption') {
      // Restart the pop: a class re-added in the same frame does not animate.
      void el.offsetWidth
      el.classList.add('is-popping')
    }
    place(true)
    if (current && current.onShown && document.visibilityState === 'visible') {
      const told = current.onShown
      current.onShown = undefined
      told()
    }
    loop()
  }

  function disappear(then: () => void) {
    if (!visible) {
      then()
      return
    }
    hiding = true
    el.classList.add('is-hiding')
    window.setTimeout(
      () => {
        if (!hiding) return
        visible = false
        hiding = false
        el.classList.remove('is-shown', 'is-hiding', 'is-popping')
        then()
      },
      calm ? 0 : FADE_MS,
    )
  }

  function next() {
    current = null
    const line = queue.shift()
    if (line) start(line)
    else if (captionLine) start(captionLine)
  }

  /** Where it goes: over the head, the tail's tip GAP above it. */
  function place(fresh: boolean) {
    const a = anchor()
    if (!a) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    const gap = GAP * petPx()
    const tail = el.dataset.kind === 'reward' ? 0 : TAIL
    let top = a.y - gap - tail - h
    // Not enough room above: below its feet, the same distance away.
    const flip = top < MARGIN
    if (flip) top = a.feet + gap + tail
    if (flip !== flipped || fresh) {
      flipped = flip
      el.classList.toggle('is-below', flip)
    }
    const left = Math.min(Math.max(a.x - w / 2, MARGIN), window.innerWidth - MARGIN - w)
    // The tail slides along the bubble to keep pointing at the frog.
    const tailX = Math.min(Math.max(a.x - left, 16), w - 16)
    el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`
    el.style.setProperty('--tail-x', `${Math.round(tailX)}px`)
    // The pop grows out of the frog's mouth, wherever the tail happens to be.
    el.style.transformOrigin = `${Math.round(tailX)}px ${flip ? '0' : '100%'}`
  }

  function loop() {
    if (frame) return
    lastFrame = performance.now()
    const step = (now: number) => {
      frame = 0
      const dt = Math.min(0.1, (now - lastFrame) / 1000)
      lastFrame = now
      tick(dt)
      if (current || visible) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }

  /** Down while it flies, back where it lands. */
  let away = false

  function tick(dt: number) {
    const a = anchor()
    if (!current) return
    if (a?.flying) {
      if (!away && visible) {
        away = true
        el.classList.add('is-away')
      }
      return
    }
    if (away) {
      away = false
      el.classList.remove('is-away')
      place(true)
      if (!calm && current.kind !== 'caption') {
        el.classList.remove('is-popping')
        void el.offsetWidth
        el.classList.add('is-popping')
      }
    } else place(false)
    if (hiding) return
    clock += dt
    if (revealed < chars.length) {
      let n = revealed
      while (n < chars.length && at[n] <= clock) n++
      if (n !== revealed) {
        revealed = n
        paint()
      }
      while (nextBeat < voice.length && voice[nextBeat].at < revealed) {
        onBeat(voice[nextBeat].pitch)
        nextBeat++
      }
      if (revealed >= chars.length) doneAt = clock
    } else if (doneAt === Number.POSITIVE_INFINITY) doneAt = clock
    if (current.kind === 'caption') return
    const stay = current.stay ?? (current.kind === 'reward' ? REWARD_S : linger(chars.length))
    if (!held && clock - doneAt >= stay) disappear(next)
  }

  return {
    say(line) {
      if (line.kind === 'caption') return
      if (!current || current.kind === 'caption') {
        // A caption gives way at once; it is only a label.
        if (current?.kind === 'caption') {
          current = null
          start(line)
        } else start(line)
      } else queue.push(line)
    },
    caption(line) {
      captionLine = line
      if (line) {
        if (!current) start(line)
        else if (current.kind === 'caption') setText(line)
      } else if (current?.kind === 'caption') {
        const leaving = current
        disappear(() => {
          if (current === leaving) next()
        })
      }
    },
    hold(on) {
      held = on
    },
    finish() {
      if (!current || revealed >= chars.length) return
      revealed = chars.length
      nextBeat = voice.length
      doneAt = clock
      paint()
    },
    clear() {
      queue.length = 0
      captionLine = null
      if (current) disappear(() => {
        current = null
      })
    },
    busy: () => current !== null || queue.length > 0,
    clickRect: () => (current?.onClick && visible && !hiding ? el.getBoundingClientRect() : null),
    dispose() {
      cancelAnimationFrame(frame)
      el.remove()
    },
  }
}
