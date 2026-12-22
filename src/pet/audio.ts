/**
 * The one audio context, shared by everything the frog does with air.
 *
 * Lifted out of `croak.ts` when a second noise arrived. Two modules each
 * building their own `AudioContext` is not a tidiness problem, it is a bug:
 * browsers cap how many a page may have, and the second one would start
 * suspended with nothing to explain why half the pet is silent.
 */

let ctx: AudioContext | null = null

/**
 * The context is built on the first sound and not before. Browsers refuse to
 * start one outside a user gesture, and a refused context stays permanently
 * "suspended" — building it eagerly at import time means the first sound is
 * silent for reasons nothing in the UI can explain.
 */
export function context(): AudioContext | null {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  }
  const Ctor =
    window.AudioContext ??
    (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    ctx = new Ctor()
    return ctx
  } catch {
    return null
  }
}

/**
 * Open the context while a real click is still on the stack.
 *
 * Called from the sound switch in Cấu hình: switching sound on *is* the gesture
 * the browser wants, and using it means the first noise after that is audible
 * rather than the one after the one after.
 */
export function warmAudio() {
  context()
}

/** Somewhere between low and high, uniformly. */
export const rand = (low: number, high: number) => low + Math.random() * (high - low)
