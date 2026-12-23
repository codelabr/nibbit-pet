import { context } from './audio'

/**
 * The laugh, and the one recorded sound in the whole pet.
 *
 * Everything else the frog does is synthesised — the croak, the fart, the fly's
 * buzz — for the reason written out in `croak.ts`: one recording played twenty
 * times stops being funny after three, and a synthesiser is never the same
 * twice. That argument lost here, and it is worth saying why rather than
 * quietly making an exception.
 *
 * A laugh was rebuilt five times as a synthesiser. The last attempt was not
 * close by taste and *was* close by measurement — its eight syllables landed
 * within 6–19ms of a reference recording's, its pitch followed the same jumps,
 * its formants sat in the same places — and it still did not sound like a
 * laugh. What was missing is in none of the numbers being matched: the breath,
 * the grain, the room, the particular throat. A recording has those; a model of
 * a vocal tract does not, and no further tuning of the model was going to add
 * them.
 *
 * So: 1.33 seconds, cut out of a cartoon laugh. Cut at the **frame** level — an
 * mp3 is a run of self-contained frames, so the wanted seconds become a list of
 * frames written straight out, with no re-encoding and nothing lost. It decodes
 * to exactly what that stretch of the original decodes to: eight syllables,
 * onsets within a millisecond of where they are in the source.
 *
 * The one concession to the argument it lost: **the playback rate is nudged a
 * few percent each time**. On a laugh that shifts pitch and pace together,
 * which is what actually differs between two real ones, and it costs a line.
 *
 * Source: "Cartoon Laugh" by JohnsonBrandEditing, Freesound 173933, released
 * under Creative Commons 0 — free to copy, change and ship, no credit needed
 * (https://freesound.org/people/JohnsonBrandEditing/sounds/173933/). The file
 * came by way of Pixabay's "freesound_community" copy of it. Licence read on
 * the Freesound page on 2026-12-23.
 */

const CLIP = '/laugh.mp3'

/**
 * Where the syllables are inside the clip: `[start, how long]`, in seconds.
 *
 * Measured off the file itself — onsets found by threshold, lengths by where
 * each one falls back under a quarter of its own peak — and the 36ms of silence
 * the cut leaves at the front is already in the numbers. It lives here rather
 * than in the pet because it is a property *of this recording*: replace the mp3
 * and this is wrong, and having them in one file is what makes that obvious.
 *
 * It exists so the frog's mouth can move **with** the laugh instead of flapping
 * near it. A grin that holds still while a recording laughs is a puppet with
 * the sound coming from somewhere else; a mouth that opens on every syllable is
 * the animal making the noise.
 */
const SYLLABLES: readonly (readonly [number, number])[] = [
  [0.036, 0.224],
  [0.327, 0.057],
  [0.459, 0.029],
  [0.593, 0.038],
  [0.710, 0.051],
  [0.864, 0.028],
  [0.989, 0.039],
  [1.142, 0.019],
] as const

/**
 * How long the laugh lasts, from the first syllable to the end of the last.
 *
 * Exported so the face can be held for exactly that long. The grin used to be
 * a kick that decayed on its own in about six tenths of a second, which was
 * fine when it followed a fart and wrong the moment it had to carry a 1.33
 * second recording: the mouth opened, shut, and the laughing went on without
 * it. One number, read by both, and they cannot drift apart.
 */
export const LAUGH_LENGTH = 1.161

/** When the clip started, on the same clock the animation loop reads. */
let startedAt = 0
/** The rate it was started at: the mouth has to follow the same stretch. */
let startedRate = 1

/** Decoded once and kept: decoding takes long enough to miss the joke. */
let clip: AudioBuffer | null = null
let loading: Promise<AudioBuffer | null> | null = null

function load(): Promise<AudioBuffer | null> {
  if (clip) return Promise.resolve(clip)
  if (loading) return loading
  const audio = context()
  if (!audio) return Promise.resolve(null)
  loading = fetch(CLIP)
    .then((answer) => answer.arrayBuffer())
    .then((bytes) => audio.decodeAudioData(bytes))
    .then((decoded) => {
      clip = decoded
      return decoded
    })
    .catch(() => null)
  return loading
}

/**
 * Fetch and decode it ahead of time.
 *
 * Called when sound is switched on, which is both the moment a browser will let
 * an audio context open and a moment nobody is waiting for a laugh. Left to the
 * first laugh itself, the network and the decoder happen *during* the joke.
 */
export function primeLaugh() {
  void load()
}

/**
 * Play it, well under the croak.
 *
 * The clip peaks at 0.402 of full scale on its own, so this lands it near 0.10
 * against the croak's 0.50 — and that is not timidity, it is the same rule the
 * fly's buzz is set by (rule 41h). The croak is half a second; this runs for
 * **1.33**, eight syllables without a gap long enough to rest in, and a
 * sustained sound is far louder to a listener than a transient at the same
 * amplitude. It also lands a beat after a fart, so the two arrive together.
 */
export function playLaugh(level = 0.25) {
  const audio = context()
  if (!audio) return
  void load().then((buffer) => {
    if (!buffer) return
    const source = audio.createBufferSource()
    source.buffer = buffer
    // Pitch and pace together, which is what differs between two real laughs.
    const rate = 0.96 + Math.random() * 0.08
    source.playbackRate.value = rate
    const gain = audio.createGain()
    gain.gain.value = level
    source.connect(gain).connect(audio.destination)
    source.start()
    // Recorded on `performance.now()`, not on the audio clock, because what
    // reads this is the animation loop. The two are within a frame of each
    // other here and the difference does not survive being looked at.
    startedAt = performance.now()
    startedRate = rate
  })
}

/**
 * How far open the mouth should be right now, 0 to 1, for the laugh playing.
 *
 * Zero when nothing is playing, so the caller can use it as a modulation and
 * fall back to something of its own. Each syllable is a fast open and a slower
 * close, which is the shape of a mouth rather than of a gate: opening late
 * makes the frog look like it is miming, and closing instantly makes it snap.
 */
export function laughMouth(nowMs: number): number {
  if (!startedAt) return 0
  const t = ((nowMs - startedAt) / 1000) * startedRate
  const last = SYLLABLES[SYLLABLES.length - 1]
  if (t < 0 || t > last[0] + last[1] + 0.1) return 0
  for (const [at, span] of SYLLABLES) {
    if (t < at) return 0
    if (t <= at + span) {
      const through = (t - at) / span
      return through < 0.3 ? through / 0.3 : 1 - ((through - 0.3) / 0.7) ** 0.8
    }
  }
  return 0
}
