/**
 * The pond's one noise: a drop into water, for a touch on the surface and for
 * a sowing. Synthesised like the frog's croak and for the same reason — one
 * recording played every click stops being water after three — and only with
 * sound switched on (`Prefs.sound`), which is off by default.
 *
 * A plop is a short sine whose pitch rises as the cavity it makes closes, with
 * a click of noise at the front for the surface breaking.
 */

let ctx: AudioContext | null = null

function context(): AudioContext | null {
  if (ctx) return ctx
  try {
    ctx = new AudioContext()
  } catch {
    ctx = null
  }
  return ctx
}

export function plop(strength = 1, enabled = true) {
  if (!enabled) return
  const c = context()
  if (!c) return
  void c.resume()
  const t = c.currentTime + 0.01
  const level = 0.05 * Math.min(1, Math.max(0.2, strength))
  const f0 = 380 + Math.random() * 160
  const osc = c.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(f0, t)
  osc.frequency.exponentialRampToValueAtTime(f0 * 2.4, t + 0.06)
  const gain = c.createGain()
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(level, t + 0.006)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14)
  osc.connect(gain).connect(c.destination)
  osc.start(t)
  osc.stop(t + 0.16)
  // The surface breaking: a few milliseconds of filtered noise.
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * 0.02), c.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length)
  const noise = c.createBufferSource()
  noise.buffer = buf
  const band = c.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = 2400
  const ng = c.createGain()
  ng.gain.value = level * 0.5
  noise.connect(band).connect(ng).connect(c.destination)
  noise.start(t)
}

/**
 * A stone on something: a click with a short ring to it, high for another
 * stone, low and hollow for wood, and for a leaf only the pat of it.
 */
export function knock(on: 'stone' | 'wood' | 'leaf', strength = 1, enabled = true) {
  if (!enabled) return
  const c = context()
  if (!c) return
  void c.resume()
  const t = c.currentTime + 0.005
  const level = 0.045 * Math.min(1, Math.max(0.25, strength))
  const rings = { stone: [2300, 3700], wood: [430, 910], leaf: [210] }[on]
  const last = { stone: 0.05, wood: 0.09, leaf: 0.05 }[on]
  const pitch = 0.92 + 0.16 * Math.random()
  rings.forEach((f, i) => {
    const osc = c.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = f * pitch
    const gain = c.createGain()
    gain.gain.setValueAtTime(level / (1 + i), t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + last / (1 + 0.6 * i))
    osc.connect(gain).connect(c.destination)
    osc.start(t)
    osc.stop(t + last + 0.02)
  })
}

export function closeSound() {
  void ctx?.close()
  ctx = null
}
