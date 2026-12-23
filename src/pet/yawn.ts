import { context, rand } from './audio'

/**
 * The yawn that goes with the stretch (UX 4, rung 1).
 *
 * Three things one after another, and the order is what makes it a yawn rather
 * than a groan: air going in, rising; the voice, starting high and sliding down
 * for as long as the breath lasts; and breath left over once the voice has let
 * go. The slide is the part everybody recognises, so it is one long fall with
 * nothing in the middle of it.
 *
 * The voice is the frog's: folds slower and rougher than a person's, through
 * peaking filters in series. Those lift parts of the spectrum and take nothing
 * out, and the harmonics left between the formants are what is heard as a
 * throat; band-passes there leave two whistles. The formants follow the mouth,
 * which `pet.ts` opens and shuts over the same YAWN_LENGTH.
 */

/** Seconds, for the sound and for the mouth: read by both, so they cannot drift apart. */
export const YAWN_LENGTH = 1.3
/** The arms go up first: how far into the stretch the yawn starts, seconds. */
export const YAWN_AFTER = 0.5

export interface YawnPlan {
  /** Where the voice starts and where the breath leaves it, Hz. */
  high: number
  low: number
  /** How breathy, 0–1. */
  air: number
}

/** Narrow ranges: every yawn is a different one, by the same frog. */
export function planYawn(): YawnPlan {
  const high = rand(165, 205)
  return { high, low: high * rand(0.42, 0.5), air: rand(0.4, 0.65) }
}

/** Measured, like the croak's VOICE_TRIM: rendered offline, so `gain` is about the peak. */
const YAWN_TRIM = 0.3

/** Build one yawn into any audio graph; it takes its context so that it can be measured. */
export function yawnInto(
  audio: BaseAudioContext,
  at: number,
  plan: YawnPlan,
  gain: number,
  into: AudioNode = audio.destination,
) {
  const loud = gain * YAWN_TRIM
  const end = at + YAWN_LENGTH
  const voiced = at + 0.3
  const spent = end - 0.12

  // ── The voice ──
  const folds = audio.createOscillator()
  folds.type = 'sawtooth'
  const STEPS = 40
  for (let i = 0; i <= STEPS; i += 1) {
    const k = i / STEPS
    // Up a little as it catches, then down all the way.
    const rise = Math.min(1, k / 0.14)
    const fall = Math.max(0, (k - 0.14) / 0.86) ** 0.85
    const hz = plan.high * (0.86 + 0.14 * rise) * (plan.low / plan.high) ** fall
    folds.frequency.linearRampToValueAtTime(hz * (1 + (Math.random() - 0.5) * 0.035), voiced + k * (spent - voiced))
  }
  folds.frequency.setValueAtTime(plan.high * 0.86, voiced)
  const voice = audio.createGain()
  voice.gain.setValueAtTime(0.0001, voiced)
  voice.gain.exponentialRampToValueAtTime(1, voiced + 0.16)
  voice.gain.setValueAtTime(1, voiced + 0.26)
  // It thins as the breath runs out, and only then lets go.
  voice.gain.exponentialRampToValueAtTime(0.3, spent - 0.14)
  voice.gain.exponentialRampToValueAtTime(0.0001, spent)

  // ── The breath: in, then out with the voice, then on its own ──
  const frames = Math.ceil(audio.sampleRate * YAWN_LENGTH)
  const buffer = audio.createBuffer(1, frames, audio.sampleRate)
  const noise = buffer.getChannelData(0)
  for (let i = 0; i < frames; i += 1) noise[i] = Math.random() * 2 - 1
  const breath = audio.createBufferSource()
  breath.buffer = buffer
  const band = audio.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.value = 0.9
  band.frequency.setValueAtTime(600, at)
  band.frequency.exponentialRampToValueAtTime(1500, at + 0.3)
  band.frequency.exponentialRampToValueAtTime(900, at + 0.55)
  band.frequency.exponentialRampToValueAtTime(450, end)
  const air = audio.createGain()
  air.gain.setValueAtTime(0.0001, at)
  air.gain.exponentialRampToValueAtTime(2.2 * plan.air, at + 0.2)
  air.gain.exponentialRampToValueAtTime(0.6 * plan.air, voiced + 0.08)
  air.gain.exponentialRampToValueAtTime(1.9 * plan.air, end - 0.3)
  air.gain.exponentialRampToValueAtTime(0.0001, end)

  // ── The throat: "ơ" opening to "a" and closing again ──
  const peak = (from: number, open: number, shut: number, lift: number, q: number) => {
    const f = audio.createBiquadFilter()
    f.type = 'peaking'
    f.Q.value = q
    f.gain.value = lift
    f.frequency.setValueAtTime(from, at)
    f.frequency.linearRampToValueAtTime(open, at + YAWN_LENGTH * 0.5)
    f.frequency.linearRampToValueAtTime(shut, end)
    return f
  }
  const first = peak(360, 700, 340, 13, 2.4)
  const second = peak(900, 1150, 760, 9, 3)
  // A sawtooth is all fundamental; lips lose the bottom of a real voice.
  const floor = audio.createBiquadFilter()
  floor.type = 'highpass'
  floor.frequency.value = 170
  floor.Q.value = 0.5
  const roof = audio.createBiquadFilter()
  roof.type = 'lowpass'
  roof.frequency.value = 1900
  roof.Q.value = 0.6
  const level = audio.createGain()
  level.gain.value = loud

  folds.connect(voice).connect(first)
  breath.connect(band).connect(air).connect(first)
  first.connect(second).connect(floor).connect(roof).connect(level).connect(into)

  folds.start(voiced)
  folds.stop(spent + 0.02)
  breath.start(at)
}

/**
 * Play one. As quiet as the laugh and for the same reason: it is well over a
 * second long, and it comes when somebody is still at work.
 */
export function playYawn() {
  const audio = context()
  if (!audio) return
  yawnInto(audio, audio.currentTime + 0.01, planYawn(), 0.1)
}
