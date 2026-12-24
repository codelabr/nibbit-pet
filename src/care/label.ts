/**
 * The label on a plant or a guest in the corner pond (UX 9): when it came and
 * which break brought it.
 *
 * It stands at the thing it is about, not over the frog. It used to borrow the
 * frog's own bubble, and pointing at a flower made something pop up somewhere
 * else on the screen, beside an animal nobody was pointing at.
 *
 * It fades in and it fades out and that is all it does. Going from one flower
 * to the next is one fading out and the other fading in at its own place; it
 * never slides between them. A hand only passing through shows nothing.
 */
import { fontFor } from './text.ts'

/** What it stands on, in CSS pixels. */
export interface Spot {
  x: number
  y: number
  w: number
  h: number
}

export interface Label {
  show: (line: { text: string; lang: string; rtl: boolean }, at: () => Spot | null) => void
  hide: () => void
  dispose: () => void
}

const FADE_MS = 160
/** The pointer has to stay this long: sweeping across the pond is not asking. */
const REST_MS = 90
const TAIL = 7
const GAP = 3
const MARGIN = 6
/** Plants rock in the water. The words hold still until it is a real move. */
const SLACK = 7

export function createLabel(calm: boolean): Label {
  const el = document.createElement('div')
  el.className = 'bubble'
  el.dataset.kind = 'caption'
  el.setAttribute('role', 'tooltip')
  const words = document.createElement('span')
  const tail = document.createElement('div')
  tail.className = 'bubble-tail'
  el.append(words, tail)
  document.body.appendChild(el)

  type Asked = { text: string; lang: string; rtl: boolean; at: () => Spot | null }
  let want: Asked | null = null
  let shown: Asked | null = null
  let timer = 0
  let frame = 0
  let x = 0
  let y = 0
  let moving = false
  let then = 0

  /** Over its head; under it when there is no room above. */
  function aim(spot: Spot) {
    const w = el.offsetWidth
    const h = el.offsetHeight
    const middle = spot.x + spot.w / 2
    let top = spot.y - GAP - TAIL - h
    const below = top < MARGIN
    if (below) top = spot.y + spot.h + GAP + TAIL
    const left = Math.min(Math.max(middle - w / 2, MARGIN), window.innerWidth - MARGIN - w)
    return { left, top, below, middle, w }
  }

  function put(spot: Spot) {
    const to = aim(spot)
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
    el.classList.toggle('is-below', to.below)
    el.style.setProperty('--tail-x', `${Math.round(Math.min(Math.max(to.middle - x, 16), to.w - 16))}px`)
  }

  function follow(now: number) {
    frame = 0
    if (!shown) return
    const spot = shown.at()
    if (spot) {
      const to = aim(spot)
      const off = Math.hypot(to.left - x, to.top - y)
      if (off > SLACK) moving = true
      if (moving) {
        const k = 1 - Math.exp(-Math.min(0.1, (now - then) / 1000) * 9)
        x += (to.left - x) * k
        y += (to.top - y) * k
        if (off < 0.6) moving = false
        put(spot)
      }
    }
    then = now
    frame = requestAnimationFrame(follow)
  }

  function settle() {
    window.clearTimeout(timer)
    if (want === shown) {
      // Back on the same one before it had gone.
      if (shown) el.classList.add('is-shown')
      return
    }
    if (shown) {
      el.classList.remove('is-shown')
      timer = window.setTimeout(() => {
        shown = null
        settle()
      }, calm ? 0 : FADE_MS)
      return
    }
    timer = window.setTimeout(() => {
      const spot = want?.at()
      if (!want || !spot) return
      shown = want
      words.textContent = want.text
      el.lang = want.lang
      el.dir = want.rtl ? 'rtl' : 'ltr'
      el.style.fontFamily = fontFor(want.lang)
      const to = aim(spot)
      x = to.left
      y = to.top
      moving = false
      put(spot)
      el.classList.add('is-shown')
      then = performance.now()
      if (!frame) frame = requestAnimationFrame(follow)
    }, REST_MS)
  }

  return {
    show(line, at) {
      want = { ...line, at }
      settle()
    },
    hide() {
      want = null
      settle()
    },
    dispose() {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
      el.remove()
    },
  }
}
