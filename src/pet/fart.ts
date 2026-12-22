import { context, rand } from './audio'

/**
 * The other noise.
 *
 * Built the same way as the croak and for the same reason — no sample file,
 * and a single recording played twenty times stops being funny after three —
 * but the physics is different enough to be its own module. A croak is a
 * resonating cavity: a tuned thing. This is two slack surfaces flapping against
 * each other, which is an *untuned* thing, and every interesting part of it is
 * in how badly it fails to hold a pitch.
 *
 * So where the croak jitters its rate by 14% to stop sounding synthetic, this
 * jitters by up to 40% and sputters its amplitude as well. The regularity that
 * would merely make a croak sound artificial would make this sound like a
 * kazoo.
 *
 * Three things carry the joke:
 *
 * - **The glide.** Most of them fall in pitch, which is the sound of pressure
 *   running out. A few rise, which is funnier and should stay rare.
 * - **The sputter.** Amplitude is stepped through random values rather than
 *   held, so it breaks up instead of buzzing evenly.
 * - **The squeak.** About a third end with a short high pip. It is the single
 *   most recognisable part of the cartoon version and costs four nodes.
 */

export interface FartPlan {
  /** Seconds, end to end, not counting the squeak. */
  duration: number
  /** Flaps per second at the start and at the end. */
  rate: number
  rateEnd: number
  /** How badly it holds a pitch, 0–1. */
  wobble: number
  /** A short high pip at the end. */
  squeak: boolean
  /** How many clouds the drawing should make of it. */
  puffs: number
}

/**
 * How long the whole noise lasts, squeak included — `duration` deliberately
 * does not count the pip (see the field), and anything scheduling *around* the
 * fart needs the end of the sound rather than the end of the flap. The 0.11 is
 * the pip's own window: it starts 0.02 before `end` and runs 0.13.
 */
export function fartLength(plan: FartPlan): number {
  return plan.duration + (plan.squeak ? 0.11 : 0)
}

export function planFart(): FartPlan {
  const long = Math.random() < 0.3
  const duration = long ? rand(0.62, 0.95) : rand(0.3, 0.5)
  const rate = rand(48, 92)
  // Falling most of the time: that is pressure running out. Rising is funnier
  // and is kept rare so that it stays funny.
  const up = Math.random() < 0.22
  return {
    duration,
    rate,
    rateEnd: up ? rate * rand(1.25, 1.7) : rate * rand(0.5, 0.78),
    wobble: rand(0.18, 0.4),
    squeak: Math.random() < 0.34,
    puffs: long ? 9 : 6,
  }
}

/**
 * Measured, not chosen. See the note on `VOICE_TRIM` in `croak.ts`: the filter
 * chain's gain is whatever it is, and the only honest way to know is to render
 * it offline and read the peak.
 */
const FART_TRIM = 0.72

export function fartInto(
  audio: BaseAudioContext,
  at: number,
  plan: FartPlan,
  gain: number,
  into: AudioNode = audio.destination,
) {
  const end = at + plan.duration
  const loud = gain * FART_TRIM

  // ── The flap ─────────────────────────────────────────────────────────────
  const flap = audio.createOscillator()
  flap.type = 'sawtooth'
  const STEPS = 30
  for (let i = 0; i <= STEPS; i += 1) {
    const through = i / STEPS
    const base = plan.rate + (plan.rateEnd - plan.rate) * through
    const wobbled = base * (1 + (Math.random() - 0.5) * plan.wobble)
    flap.frequency.setValueAtTime(Math.max(20, wobbled), at + through * plan.duration)
  }

  // Dull. A fart has almost nothing above a kilohertz, and what it does have
  // up there is the difference between this and a trumpet.
  const roof = audio.createBiquadFilter()
  roof.type = 'lowpass'
  roof.frequency.value = rand(520, 820)
  roof.Q.value = 0.8

  // One loose resonance for body. Low Q, because there is no cavity here doing
  // anything as organised as ringing.
  const body = audio.createBiquadFilter()
  body.type = 'bandpass'
  body.frequency.value = rand(150, 260)
  body.Q.value = 3.5
  const bodyTrim = audio.createGain()
  bodyTrim.gain.value = 0.7

  // ── The air ──────────────────────────────────────────────────────────────
  const frames = Math.max(1, Math.ceil(audio.sampleRate * plan.duration))
  const buffer = audio.createBuffer(1, frames, audio.sampleRate)
  const noise = buffer.getChannelData(0)
  for (let i = 0; i < frames; i += 1) noise[i] = Math.random() * 2 - 1
  const hiss = audio.createBufferSource()
  hiss.buffer = buffer
  const hissBand = audio.createBiquadFilter()
  hissBand.type = 'lowpass'
  hissBand.frequency.value = 900
  const hissTrim = audio.createGain()
  hissTrim.gain.value = 0.26

  // ── The sputter ──────────────────────────────────────────────────────────
  // Amplitude stepped through random values rather than held. This is what
  // makes it break up instead of buzzing, and it is most of the character.
  const level = audio.createGain()
  level.gain.setValueAtTime(0.0001, at)
  level.gain.exponentialRampToValueAtTime(loud, at + 0.02)
  const bursts = Math.max(3, Math.round(plan.duration * 14))
  for (let i = 1; i < bursts; i += 1) {
    const when = at + (i / bursts) * (plan.duration - 0.05)
    const fade = 1 - (i / bursts) * 0.45
    level.gain.setValueAtTime(loud * fade * rand(0.45, 1.15), when)
  }
  level.gain.setValueAtTime(loud * 0.4, end - 0.05)
  level.gain.exponentialRampToValueAtTime(0.0001, end)

  flap.connect(roof)
  flap.connect(body)
  body.connect(bodyTrim)
  hiss.connect(hissBand)
  hissBand.connect(hissTrim)
  roof.connect(level)
  bodyTrim.connect(level)
  hissTrim.connect(level)
  level.connect(into)

  flap.start(at)
  flap.stop(end + 0.02)
  hiss.start(at)

  if (!plan.squeak) return

  // ── The pip ──────────────────────────────────────────────────────────────
  const pipAt = end - 0.02
  const pipEnd = pipAt + 0.13
  const pip = audio.createOscillator()
  pip.type = 'sawtooth'
  pip.frequency.setValueAtTime(rand(180, 260), pipAt)
  pip.frequency.exponentialRampToValueAtTime(rand(380, 620), pipEnd)
  const pipBand = audio.createBiquadFilter()
  pipBand.type = 'bandpass'
  pipBand.frequency.value = 900
  pipBand.Q.value = 4
  const pipLevel = audio.createGain()
  pipLevel.gain.setValueAtTime(0.0001, pipAt)
  pipLevel.gain.exponentialRampToValueAtTime(loud * 1.1, pipAt + 0.02)
  pipLevel.gain.exponentialRampToValueAtTime(0.0001, pipEnd)
  pip.connect(pipBand)
  pipBand.connect(pipLevel)
  pipLevel.connect(into)
  pip.start(pipAt)
  pip.stop(pipEnd + 0.02)
}

export function playFart(plan: FartPlan) {
  const audio = context()
  if (!audio) return
  fartInto(audio, audio.currentTime + 0.01, plan, 0.3)
}
