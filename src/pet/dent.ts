import { advance, spring } from './physics'

/**
 * The give under a landing: what is on screen under the frog, bent.
 *
 * The web app made the card itself drop a few pixels and rebound (its rule
 * 41), by writing a transform to the card. Here the card is somebody else's
 * window, or a block in somebody else's page, and moving either is not a
 * liberty this app takes. A line drawn bowing under the frog was tried first
 * and read as fake, for the reason the web app's rule 41 gives about its own
 * failed attempts: the edge moved while the content printed on it stayed
 * rigid. So this bends the content.
 *
 * On landing, a strip of the screen under the frog is copied (`grab_strip`,
 * without the overlay in it — see `desktop::grab`) and laid over the real
 * thing on a canvas under the frog. Every column of it is then remapped: the
 * part above the edge stretched down by the dent's depth there and the part
 * below squeezed by the same, along a bell that is deepest under the frog and
 * nothing at either end. At depth zero the copy is pixel for pixel the screen,
 * so it can appear and vanish without a seam. The frog sinks by the same depth.
 *
 * Same physics as the web app's card, and for the same reason: an impact, not
 * a weight — a spring kicked by the landing, rebounding a little past level,
 * settled inside a second, and nothing held while the frog sits there.
 *
 * The copy is taken once, so anything moving underneath (a video, a page
 * scrolling) is frozen for the length of the bounce. If the edge itself moves
 * — the frog is riding a scroll or a drag — the copy is dropped at once rather
 * than drawn in the wrong place, and only the frog finishes its bounce.
 */

/** Stiffness and damping: a period of about 0.28s, settled in about 0.7s. */
const STIFF = 520
const DAMP = 14
/** The softest landing still visibly gives (about 3px); a hard one more than doubles it. */
const KICK_MIN = 95
const KICK_MAX = 230
/** Half the width of the bend, in CSS px, at most. */
const HALF_SPAN = 120
/** How much of the screen above and below the edge takes part in the bend. */
const ABOVE = 26
const BELOW = 64
/** Below this the dent is over. */
const REST = 0.05

export type Grab = (x: number, y: number, w: number, h: number) => Promise<ImageBitmap | null>

export interface Dent {
  /** A landing at screen x on an edge at screen y, spanning left..right. */
  kick: (x: number, edgeY: number, left: number, right: number, impact: number) => void
  /** Where the edge under the frog is now, while it rides it. */
  follow: (x: number, edgeY: number) => void
  /** Advances the spring and redraws; returns how far down it is, in px. */
  step: (dt: number) => number
  dispose: () => void
}

interface Copy {
  image: ImageBitmap
  /** The strip, in CSS px. */
  x: number
  y: number
  /** Rows of the image above the edge. */
  above: number
  /** Where the edge was when the copy was taken, to notice it moving. */
  edgeX: number
  edgeY: number
}

export function createDent(before: Element, grab: Grab): Dent {
  const canvas = document.createElement('canvas')
  canvas.className = 'pet-warp'
  canvas.setAttribute('aria-hidden', 'true')
  // Under the pet's canvas, so the frog is drawn over its own dent.
  before.parentElement?.insertBefore(canvas, before)
  const ctx = canvas.getContext('2d')

  const depth = spring(0)
  let copy: Copy | null = null
  let token = 0
  let drawn: [number, number, number, number] | null = null

  function clear() {
    if (ctx && drawn) ctx.clearRect(...drawn)
    drawn = null
  }

  function drop() {
    clear()
    copy?.image.close()
    copy = null
    canvas.style.display = 'none'
  }

  function draw(d: number) {
    if (!ctx || !copy) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.round(window.innerWidth * dpr)
    const h = Math.round(window.innerHeight * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const { image } = copy
    const iw = image.width
    const ih = image.height
    const ia = copy.above
    const x0 = Math.round(copy.x * dpr)
    const y0 = Math.round(copy.y * dpr)
    clear()
    drawn = [x0, y0, iw, ih]
    const half = iw / 2
    for (let c = 0; c < iw; c++) {
      const t = (c + 0.5 - half) / half
      // A bell: deepest under the frog, flat and zero at both ends, so the
      // copy meets the real screen without a step.
      const dd = d * dpr * 0.5 * (1 + Math.cos(Math.PI * Math.max(-1, Math.min(1, t))))
      // Half a pixel of overlap: two antialiased edges meeting at a fraction
      // leave a faint seam along the edge, which is exactly where the eye is.
      ctx.drawImage(image, c, 0, 1, ia, x0 + c, y0, 1, ia + dd + 0.5)
      ctx.drawImage(image, c, ia, 1, ih - ia, x0 + c, y0 + ia + dd, 1, ih - ia - dd)
    }
  }

  return {
    kick(x, edgeY, left, right, impact) {
      const mine = ++token
      drop()
      const half = Math.max(24, Math.min(HALF_SPAN, x - left, right - x))
      const top = Math.max(0, edgeY - ABOVE)
      const bottom = Math.min(window.innerHeight, edgeY + BELOW)
      if (bottom - edgeY < 8) return
      const kick = KICK_MIN + Math.min(KICK_MAX - KICK_MIN, impact * 0.1)
      // The surface gives when the copy is in hand (a few tens of ms), and the
      // frog sinks with it then, not before: a frog sinking into a surface
      // that has not moved yet is the fake this replaced.
      void grab(x - half, top, half * 2, bottom - top)
        .then((image) => {
          if (!image) return
          if (mine !== token) {
            image.close()
            return
          }
          const above = Math.round((image.height * (edgeY - top)) / (bottom - top))
          copy = { image, x: x - half, y: top, above, edgeX: x, edgeY }
          canvas.style.display = 'block'
          depth.velocity += kick
        })
        .catch(() => {})
    },

    follow(x, edgeY) {
      if (copy && (Math.abs(edgeY - copy.edgeY) > 1 || Math.abs(x - copy.edgeX) > 1)) drop()
    },

    step(dt) {
      if (Math.abs(depth.value) < REST && Math.abs(depth.velocity) < REST * 10) {
        // At rest only with neither displacement nor speed: at the moment of
        // the kick the value is still zero.
        depth.value = 0
        depth.velocity = 0
        if (copy) drop()
        return 0
      }
      advance(depth, 0, STIFF, DAMP, dt)
      draw(depth.value)
      return depth.value
    },

    dispose() {
      token++
      drop()
      canvas.remove()
    },
  }
}
