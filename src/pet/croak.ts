import { context, rand } from './audio'

/**
 * A frog, synthesised.
 *
 * No sample file: a recording of a real frog is someone's property, and a
 * single one played twenty times is worse than a synthetic one anyway — the
 * ear learns a loop after about three repeats and stops hearing an animal.
 *
 * What a croak actually is, physically: the vocal folds snap open and shut
 * twenty-odd times a second, and each snap rings the inflated throat sac. So
 * that is what this builds — a sawtooth at the *snap* rate (not at an audible
 * pitch; 20Hz is the rattle you hear) pushed through filters standing in for
 * the sac. Nothing here is an oscillator playing a note, which is why it does
 * not sound like a synthesiser playing a note.
 *
 * The first version did sound like one anyway, and the three things that fixed
 * it are worth keeping straight, because each addresses a different tell:
 *
 * - **Jitter.** The fold rate is stepped through sixteen randomly-deviated
 *   values instead of ramped smoothly. A mathematically even pulse train is the
 *   single thing that most gives a synthesiser away; hearing is very good at
 *   spotting perfect regularity and nothing wet is ever regular.
 * - **Turbulence.** Noise runs under the whole croak, gated by its own
 *   oscillator at the fold rate so it rattles in step. Air moving through a wet
 *   throat is the difference between an animal and a filter sweep. The first
 *   version had noise only as a breath at the onset.
 * - **A roof.** One low-pass over the sum at 1.6kHz. A sawtooth's harmonics run
 *   to the top of the spectrum, and whatever gets past the formants up there is
 *   fizz that reads as electronic however good the rest is.
 *
 * Depth on top of that is the chest: the fold train low-passed at 190Hz, which
 * is the thump under each snap rather than its ring. Measured as spectral
 * centroid, the three fixes plus a lower sac took the croak from 886Hz to
 * 539Hz.
 *
 * Every croak is planned before it is played, and the plan is returned whether
 * or not the sound is switched on: the throat still has to bulge in time with a
 * croak nobody can hear, or a muted frog looks broken rather than quiet.
 */

export interface CroakPlan {
  /** Seconds, end to end. */
  duration: number
  /** Snaps per second at the start, and at the end — a frog accelerates. */
  rate: number
  rateEnd: number
  /** The throat sac's main resonance, in Hz. Bigger frog, lower number. */
  formant: number
  /** A second croak follows this many seconds after the first, or 0 for none. */
  echo: number
  /** 0–1, how far the throat inflates. Follows loudness. */
  swell: number
}

/**
 * Plan one croak. The ranges are what make two of them different; keeping them
 * narrow enough to sound like the *same* frog is the only constraint.
 */
export function planCroak(): CroakPlan {
  const long = Math.random() < 0.35
  const duration = long ? rand(0.52, 0.78) : rand(0.26, 0.42)
  // Slower folds and a lower sac than the first version, which was a small
  // frog and sounded like one: at 30 snaps a second through a 600Hz resonance
  // you get a doorbell. A big frog rattles slowly and resonates low.
  const rate = rand(16, 26)
  return {
    duration,
    rate,
    rateEnd: rate * rand(1.04, 1.22),
    formant: rand(250, 400),
    echo: Math.random() < 0.28 ? duration + rand(0.1, 0.22) : 0,
    swell: long ? rand(0.8, 1) : rand(0.55, 0.85),
  }
}

/**
 * What the whole chain does to the level, measured rather than guessed.
 *
 * It has been both signs. With only the two band-passes it *lost*: a 20Hz
 * sawtooth carries almost nothing at 600Hz, and a requested 0.16 came back as
 * a peak of 0.032 — a croak nobody could hear over a laptop fan. Adding the
 * chest low-pass reversed it, because that band is where a sawtooth keeps all
 * its energy, and the same request then clipped at 1.6.
 *
 * So this is not a constant with a meaning, it is a measurement: render into an
 * `OfflineAudioContext`, read the peak, and put the number here so `gain` means
 * roughly the peak amplitude it says. Re-measure it after touching any filter.
 */
const VOICE_TRIM = 0.95

/**
 * Build one croak into any audio graph, at any time.
 *
 * Exported and taking its context as an argument rather than reaching for the
 * module's own: that is what lets the sound be *measured* instead of taken on
 * faith. Rendered into an `OfflineAudioContext` it can be checked for actual
 * energy in the band it claims to be in, which is the difference between a
 * synthesiser and a graph that is wired up wrong and silent.
 */
export function croakInto(
  audio: BaseAudioContext,
  at: number,
  plan: CroakPlan,
  gain: number,
  into: AudioNode = audio.destination,
) {
  const end = at + plan.duration
  const loud = gain * VOICE_TRIM

  // ── The snap train ───────────────────────────────────────────────────────
  // A sawtooth at the *snap* rate: not a note, twenty-odd edges a second, each
  // one a click with harmonics all the way up.
  const folds = audio.createOscillator()
  folds.type = 'sawtooth'
  // Jittered, in steps, rather than ramped smoothly. Vocal folds are wet
  // tissue and never hit the same interval twice; a mathematically even train
  // is the single thing that most gives a synthesiser away, and hearing is
  // very good at spotting it. Steps rather than ramps because the tiny
  // discontinuities are themselves part of the texture.
  const STEPS = 16
  for (let i = 0; i <= STEPS; i += 1) {
    const through = i / STEPS
    const base = plan.rate + (plan.rateEnd - plan.rate) * through
    folds.frequency.setValueAtTime(base * (1 + (Math.random() - 0.5) * 0.14), at + through * plan.duration)
  }

  // ── The throat sac ───────────────────────────────────────────────────────
  // Two resonances in parallel. One formant is a tone; two is a body.
  const low = audio.createBiquadFilter()
  low.type = 'bandpass'
  low.frequency.setValueAtTime(plan.formant, at)
  low.frequency.linearRampToValueAtTime(plan.formant * 1.15, end)
  low.Q.value = 6

  const mid = audio.createBiquadFilter()
  mid.type = 'bandpass'
  mid.frequency.setValueAtTime(plan.formant * 1.85, at)
  mid.frequency.linearRampToValueAtTime(plan.formant * 2.1, end)
  mid.Q.value = 7
  const midTrim = audio.createGain()
  midTrim.gain.value = 0.22

  // The chest: the fold train low-passed hard, which is the thump under each
  // snap rather than its ring. This is most of what "ồm" means.
  const chest = audio.createBiquadFilter()
  chest.type = 'lowpass'
  chest.frequency.value = 190
  chest.Q.value = 1.2
  const chestTrim = audio.createGain()
  chestTrim.gain.value = 0.85

  // ── Turbulence ───────────────────────────────────────────────────────────
  // Noise for the whole croak, not just a breath at the front, gated by its own
  // oscillator at the fold rate so it rattles in step. Air moving through a
  // wet throat is the difference between an animal and a filter sweep.
  const frames = Math.max(1, Math.ceil(audio.sampleRate * plan.duration))
  const buffer = audio.createBuffer(1, frames, audio.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1
  const hiss = audio.createBufferSource()
  hiss.buffer = buffer

  const hissBand = audio.createBiquadFilter()
  hissBand.type = 'bandpass'
  hissBand.frequency.value = plan.formant * 1.4
  hissBand.Q.value = 2.2

  const hissGate = audio.createGain()
  hissGate.gain.value = 0.5
  const gateOsc = audio.createOscillator()
  gateOsc.type = 'sawtooth'
  gateOsc.frequency.setValueAtTime(plan.rate, at)
  gateOsc.frequency.linearRampToValueAtTime(plan.rateEnd, end)
  const gateDepth = audio.createGain()
  gateDepth.gain.value = 0.5
  gateOsc.connect(gateDepth)
  gateDepth.connect(hissGate.gain)

  const hissTrim = audio.createGain()
  hissTrim.gain.value = 0.3

  // ── Sum, roof, envelope ──────────────────────────────────────────────────
  // A low-pass over everything. The sawtooth's harmonics run to the top of the
  // spectrum and what gets through the formants above ~2kHz is fizz, which
  // reads as electronic however good the rest is.
  const roof = audio.createBiquadFilter()
  roof.type = 'lowpass'
  roof.frequency.value = 1600
  roof.Q.value = 0.7

  const body = audio.createGain()
  body.gain.setValueAtTime(0.0001, at)
  body.gain.exponentialRampToValueAtTime(loud, at + 0.04)
  body.gain.setValueAtTime(loud, end - 0.1)
  body.gain.exponentialRampToValueAtTime(0.0001, end)

  folds.connect(low)
  folds.connect(mid)
  folds.connect(chest)
  mid.connect(midTrim)
  chest.connect(chestTrim)
  hiss.connect(hissBand)
  hissBand.connect(hissGate)
  hissGate.connect(hissTrim)

  low.connect(roof)
  midTrim.connect(roof)
  chestTrim.connect(roof)
  hissTrim.connect(roof)
  roof.connect(body)
  body.connect(into)

  folds.start(at)
  folds.stop(end + 0.02)
  gateOsc.start(at)
  gateOsc.stop(end + 0.02)
  hiss.start(at)
}

/** Play a planned croak. Silently does nothing where there is no audio at all. */
export function playCroak(plan: CroakPlan) {
  const audio = context()
  if (!audio) return
  const now = audio.currentTime + 0.01
  // The loudest thing the pet does, and it should be: it is the animal's voice,
  // it lasts half a second, and it happens a few times an hour. `VOICE_TRIM`
  // makes this roughly the peak amplitude, so 0.5 is half of full scale.
  croakInto(audio, now, plan, 0.5)
  if (plan.echo) {
    croakInto(audio, now + plan.echo, { ...plan, duration: plan.duration * 0.7 }, 0.32)
  }
}


/**
 * One syllable of the frog talking (care/babble.ts): a croak cut down to a
 * click or two, its resonance moved by `pitch` so a sentence has a tune. Far
 * quieter than a croak — it is a voice under words somebody is reading.
 */
export function playChirp(pitch: number) {
  const audio = context()
  if (!audio) return
  const rate = 24 * pitch
  croakInto(
    audio,
    audio.currentTime + 0.005,
    {
      duration: 0.075,
      rate,
      rateEnd: rate * 1.05,
      formant: 360 * pitch,
      echo: 0,
      swell: 0.35,
    },
    0.16,
  )
}
