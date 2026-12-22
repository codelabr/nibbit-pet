import { context } from './audio'

/**
 * A fly, heard.
 *
 * Built like the croak and the fart — synthesised, not a sample — for the same
 * reason: one recording looped is one recording, and this one would be looping
 * for ten seconds at a time a few feet from somebody's ear.
 *
 * What makes it a fly rather than a tone is that **it never holds still**. A
 * wing at two hundred beats a second is a pitch, but the insect carrying it is
 * turning, dashing and stopping, so the pitch slides constantly and the volume
 * with it. Two modulators do that work: a fast one for the wing itself and a
 * slow, shallower one underneath so the fast wobble is never on the same beat
 * twice.
 *
 * The one thing tied to the drawing is `set(dash)`: a fly hanging in the air
 * hums low and quiet, and rises as it goes. That single link is what stops it
 * being a drone that happens to play while something moves on screen.
 *
 * It is very quiet on purpose — a sixth of the croak. It is meant to be the
 * thing you notice *after* you have noticed the frog looking at something.
 */

/** Wing rate at rest and flat out, in Hz. */
const LOW = 152
const HIGH = 248
/**
 * Loud enough to be there, quiet enough not to be an alarm.
 *
 * A twentieth of the croak, which looks wrong written down and is not: the
 * croak is half a second and this runs for ten, and a *sustained* sound at a
 * given amplitude is far louder to a listener than a transient at the same one.
 * Set by ear against the croak rather than by arithmetic, and the first attempt
 * at 0.021 was too much for exactly that reason.
 */
const PEAK = 0.0105

export interface Buzz {
  /** `dash` is 0 while hovering and 1 at full speed. */
  set: (dash: number) => void
  /** `bitten` cuts it dead; otherwise it fades out the way it faded in. */
  stop: (bitten: boolean) => void
}

export function startBuzz(): Buzz | null {
  const ctx = context()
  if (!ctx) return null

  const now = ctx.currentTime
  const wing = ctx.createOscillator()
  wing.type = 'sawtooth'
  wing.frequency.value = LOW

  // A fly is buzzy, not bright: most of what a sawtooth has above 2kHz belongs
  // to a wasp. The resonance at the corner is what keeps it from sounding like
  // a muted engine.
  const body = ctx.createBiquadFilter()
  body.type = 'lowpass'
  // Darker than a first guess at "buzzy", because speech carries its consonants
  // between 1.5 and 4kHz and a continuous drone through that band masks them
  // however low its level is. Not as dark as the *second* guess either: at
  // 1150Hz and 0.017 the fly stopped being audible at all, which is not a fix,
  // it is the feature quietly removed. The reading is protected by silence
  // now — see `reading()` in pet.ts — so this only has to be a fly.
  body.frequency.value = 1400
  body.Q.value = 3.4

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0, now)
  gain.gain.linearRampToValueAtTime(PEAK * 0.6, now + 0.22)

  // The wobble. Fast one is the wing loading up and unloading as the insect
  // turns; the slow one keeps the fast one off the beat.
  const fast = ctx.createOscillator()
  fast.type = 'sine'
  fast.frequency.value = 9.5
  const fastDepth = ctx.createGain()
  fastDepth.gain.value = 13
  fast.connect(fastDepth).connect(wing.frequency)

  const slow = ctx.createOscillator()
  slow.type = 'sine'
  slow.frequency.value = 2.3
  const slowDepth = ctx.createGain()
  slowDepth.gain.value = 22
  slow.connect(slowDepth).connect(wing.frequency)

  // And a tremolo, shallow, so the loudness breathes too.
  const tremolo = ctx.createOscillator()
  tremolo.type = 'sine'
  tremolo.frequency.value = 6.1
  const tremoloDepth = ctx.createGain()
  tremoloDepth.gain.value = PEAK * 0.18
  tremolo.connect(tremoloDepth).connect(gain.gain)

  wing.connect(body).connect(gain).connect(ctx.destination)
  for (const node of [wing, fast, slow, tremolo]) node.start(now)

  let alive = true

  return {
    set(dash: number) {
      if (!alive) return
      const at = Math.min(1, Math.max(0, dash))
      const t = ctx.currentTime
      // Short ramps, not steps: a frequency written straight to the parameter
      // clicks, and sixty clicks a second is a broken speaker, not a fly.
      wing.frequency.setTargetAtTime(LOW + (HIGH - LOW) * at, t, 0.05)
      gain.gain.setTargetAtTime(PEAK * (0.45 + 0.55 * at), t, 0.08)
      body.frequency.setTargetAtTime(1200 + 800 * at, t, 0.08)
    },

    stop(bitten: boolean) {
      if (!alive) return
      alive = false
      const t = ctx.currentTime
      // Bitten: off inside a frame. Anything longer and the buzz outlives the
      // fly, which is the one detail that would make the catch look fake.
      const tail = bitten ? 0.012 : 0.25
      gain.gain.cancelScheduledValues(t)
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + tail)
      for (const node of [wing, fast, slow, tremolo]) node.stop(t + tail + 0.02)
    },
  }
}
